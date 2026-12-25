// D1 spend ledger with generation-guarded reservations and upper-bound estimates.
import { ERR } from "../shared/contracts";
import { SarvamFailure } from "../shared/sarvam";
import type { Env } from "./types";
import { reservationScopes, type BudgetScope } from "./pricing";

export class LocalValidationError extends Error {
  constructor(message: string) { super(message); this.name = "LocalValidationError"; }
}

export class SpendError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 402) {
    super(message);
    this.name = "SpendError";
    this.code = code;
    this.status = status;
  }
}

export type ReserveRequest = {
  op: string;
  estimatePaise: number;
  visitorId?: string | null;
  idemKey?: string;
  nowMs?: number;
  ttlMs?: number;
};

export type Lease = {
  idemKey: string;
  estimatePaise: number;
  scopeNames: string[];
  generation: number;
  replay?: boolean;
  cached?: unknown;
  explicitIdemKey?: boolean;
};

type ReservationRow = {
  idem_key: string;
  scope: string;
  est_paise: number;
  actual_paise: number | null;
  state: string;
  generation: number;
  called_at: number | null;
  expires_at: number;
  scopes: string | null;
};

const DEFAULT_LEASE_MS = 180_000;
const IDEM_TTL_SECONDS = 3600;

function idemKvKey(idemKey: string): string {
  return `idempotency:${idemKey}`;
}

async function charge(env: Env, scope: BudgetScope, amount: number, now: number): Promise<boolean> {
  await env.DB.prepare("INSERT OR IGNORE INTO budget(scope, spent_paise, cap_paise, updated_at) VALUES(?,0,?,?)")
    .bind(scope.name, scope.capPaise, now)
    .run();
  const res = await env.DB.prepare(
    "UPDATE budget SET spent_paise = spent_paise + ?, updated_at = ? WHERE scope = ? AND spent_paise + ? <= cap_paise",
  )
    .bind(amount, now, scope.name, amount)
    .run();
  return res.meta.changes === 1;
}

async function releaseScopes(env: Env, names: string[], amount: number, now: number): Promise<void> {
  for (const name of names) {
    await env.DB.prepare("UPDATE budget SET spent_paise = MAX(0, spent_paise - ?), updated_at = ? WHERE scope = ?")
      .bind(amount, now, name)
      .run();
  }
}

async function addOverrun(env: Env, names: string[], extra: number, now: number): Promise<void> {
  for (const name of names) {
    await env.DB.prepare("UPDATE budget SET spent_paise = spent_paise + ?, updated_at = ? WHERE scope = ?")
      .bind(extra, now, name)
      .run();
  }
}

/** Expire pending rows past their lease: uncalled rows refund, called rows keep their spend. */
export async function sweepExpiredReservations(env: Env, nowMs: number): Promise<number> {
  const rows = await env.DB.prepare(
    "SELECT idem_key, est_paise, scopes, called_at, generation FROM reservation WHERE state = 'pending' AND expires_at < ?",
  ).bind(nowMs).all<ReservationRow>();
  let expired = 0;
  for (const row of rows.results) {
    const names = row.scopes ? (JSON.parse(row.scopes) as string[]) : [];
    if (row.called_at === null) {
      const res = await env.DB.prepare(
        "UPDATE reservation SET state = 'refunded' WHERE idem_key = ? AND generation = ? AND state = 'pending'",
      ).bind(row.idem_key, row.generation).run();
      if (res.meta.changes === 1) {
        await releaseScopes(env, names, row.est_paise, nowMs);
        expired++;
      }
    } else {
      const res = await env.DB.prepare(
        "UPDATE reservation SET state = 'expired' WHERE idem_key = ? AND generation = ? AND state = 'pending'",
      ).bind(row.idem_key, row.generation).run();
      if (res.meta.changes === 1) expired++;
    }
  }
  return expired;
}

export async function reserveBudget(env: Env, req: ReserveRequest): Promise<Lease> {
  const now = req.nowMs ?? Date.now();
  const idemKey = req.idemKey ?? crypto.randomUUID();
  const estimate = Math.max(1, Math.floor(req.estimatePaise));
  const prior = await env.DB.prepare("SELECT * FROM reservation WHERE idem_key = ?").bind(idemKey).first<ReservationRow>();
  if (prior) {
    if (prior.state === "committed") {
      let cached: unknown = undefined;
      if (env.AUDIO_CACHE) {
        const raw = await env.AUDIO_CACHE.get(idemKvKey(idemKey));
        if (raw !== null) {
          try { cached = JSON.parse(raw); } catch { cached = raw; }
        }
      }
      return { idemKey, estimatePaise: prior.est_paise, scopeNames: [], generation: prior.generation, replay: true, cached, explicitIdemKey: true };
    }
    if (prior.state === "pending") {
      if (prior.expires_at >= now) throw new SpendError(ERR.IN_PROGRESS, "An identical request is already running.", 409);
      if (prior.called_at !== null) {
        // The provider may have run: carry the same spend forward under a new generation.
        const generation = prior.generation + 1;
        const res = await env.DB.prepare(
          "UPDATE reservation SET generation = ?, expires_at = ? WHERE idem_key = ? AND generation = ? AND state = 'pending'",
        ).bind(generation, now + (req.ttlMs ?? DEFAULT_LEASE_MS), idemKey, prior.generation).run();
        if (res.meta.changes === 1) {
          return { idemKey, estimatePaise: prior.est_paise, scopeNames: prior.scopes ? JSON.parse(prior.scopes) : [], generation, explicitIdemKey: Boolean(req.idemKey) };
        }
        throw new SpendError(ERR.IN_PROGRESS, "An identical request is already running.", 409);
      }
    }
    await sweepExpiredReservations(env, now);
    await env.DB.prepare("DELETE FROM reservation WHERE idem_key = ? AND state IN ('refunded','expired')").bind(idemKey).run();
    if (await env.DB.prepare("SELECT 1 AS x FROM reservation WHERE idem_key = ?").bind(idemKey).first()) {
      throw new SpendError(ERR.IN_PROGRESS, "An identical request is already running.", 409);
    }
  }
  await sweepExpiredReservations(env, now);
  const scopes = reservationScopes(env, req.visitorId ?? null, now);
  const taken: BudgetScope[] = [];
  for (const scope of scopes) {
    if (!(await charge(env, scope, estimate, now))) {
      if (taken.length) await releaseScopes(env, taken.map((s) => s.name), estimate, now);
      throw new SpendError(ERR.CAP_REACHED, "The voice budget is used up right now; tap to continue instead.", 402);
    }
    taken.push(scope);
  }
  const names = taken.map((s) => s.name);
  await env.DB.prepare(
    "INSERT INTO reservation(idem_key, scope, est_paise, actual_paise, state, generation, called_at, expires_at, scopes) VALUES(?,?,?,?,?,?,?,?,?)",
  ).bind(idemKey, names[names.length - 1], estimate, null, "pending", 1, null, now + (req.ttlMs ?? DEFAULT_LEASE_MS), JSON.stringify(names)).run();
  return { idemKey, estimatePaise: estimate, scopeNames: names, generation: 1, explicitIdemKey: Boolean(req.idemKey) };
}

export async function markProviderCalled(env: Env, lease: Lease, nowMs = Date.now()): Promise<void> {
  await env.DB.prepare(
    "UPDATE reservation SET called_at = ?, expires_at = ? WHERE idem_key = ? AND generation = ? AND state = 'pending'",
  ).bind(nowMs, nowMs + DEFAULT_LEASE_MS, lease.idemKey, lease.generation).run();
}

/** Call before each separate network attempt on the same lease. */
export async function beginAttempt(env: Env, lease: Lease, nowMs = Date.now()): Promise<Lease> {
  const nextGeneration = lease.generation + 1;
  const res = await env.DB.prepare(
    "UPDATE reservation SET generation = ?, called_at = COALESCE(called_at, ?), expires_at = ? WHERE idem_key = ? AND generation = ? AND state = 'pending'",
  ).bind(nextGeneration, nowMs, nowMs + DEFAULT_LEASE_MS, lease.idemKey, lease.generation).run();
  if (res.meta.changes !== 1) throw new SpendError(ERR.IN_PROGRESS, "Reservation is no longer pending.", 409);
  lease.generation = nextGeneration;
  return lease;
}

export async function settleReservation<T>(env: Env, lease: Lease, actualPaise: number | undefined, value: T, nowMs = Date.now()): Promise<void> {
  const actual = Math.max(1, Math.floor(actualPaise ?? lease.estimatePaise));
  if (actual > lease.estimatePaise && lease.scopeNames.length) await addOverrun(env, lease.scopeNames, actual - lease.estimatePaise, nowMs);
  const closed = await env.DB.prepare(
    "UPDATE reservation SET state = 'committed', actual_paise = ? WHERE idem_key = ? AND generation = ? AND state = 'pending'",
  ).bind(actual, lease.idemKey, lease.generation).run();
  // Give back the unused part only when this call closed the reservation; a swept or renewed one was handled elsewhere.
  if (closed.meta.changes === 1 && actual < lease.estimatePaise && lease.scopeNames.length) {
    await releaseScopes(env, lease.scopeNames, lease.estimatePaise - actual, nowMs);
  }
  if (env.AUDIO_CACHE && lease.explicitIdemKey) {
    await env.AUDIO_CACHE.put(idemKvKey(lease.idemKey), JSON.stringify(value ?? null), { expirationTtl: IDEM_TTL_SECONDS });
  }
}

/** Refund only a pending row from the exact generation that made no funded attempt. */
export async function releaseReservation(env: Env, lease: Lease, nowMs = Date.now()): Promise<boolean> {
  const res = await env.DB.prepare(
    "UPDATE reservation SET state = 'refunded' WHERE idem_key = ? AND generation = ? AND state = 'pending'",
  ).bind(lease.idemKey, lease.generation).run();
  if (res.meta.changes !== 1) return false;
  if (lease.scopeNames.length) await releaseScopes(env, lease.scopeNames, lease.estimatePaise, nowMs);
  return true;
}

function definiteProviderRejection(err: unknown): boolean {
  if (!(err instanceof SarvamFailure)) return false;
  return err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429;
}

/** Reserve, mark called, run fn, settle. Definite 4xx/402 refunds; timeout/5xx/local failures keep as specified. */
export async function withReservation<T>(
  env: Env,
  req: ReserveRequest,
  fn: (lease: Lease) => Promise<T>,
): Promise<T> {
  const lease = await reserveBudget(env, req);
  if (lease.replay) return lease.cached as T;
  await markProviderCalled(env, lease, req.nowMs ?? Date.now());
  try {
    const value = await fn(lease);
    await settleReservation(env, lease, req.estimatePaise, value, req.nowMs ?? Date.now());
    return value;
  } catch (err) {
    const quotaRefusal = typeof err === "object" && err !== null && (err as { code?: string }).code === ERR.QUOTA_REACHED;
    if (definiteProviderRejection(err) || err instanceof LocalValidationError || quotaRefusal) {
      await releaseReservation(env, lease, req.nowMs ?? Date.now());
    }
    throw err;
  }
}
