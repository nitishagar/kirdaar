import { beforeEach, describe, expect, it } from "vitest";
import { SqliteD1 } from "../helpers/database";
import { makeEnv } from "../helpers/env";
import { LocalValidationError, SpendError, beginAttempt, markProviderCalled, releaseReservation, reserveBudget, settleReservation, sweepExpiredReservations, withReservation } from "../../src/server/ledger";
import { SarvamFailure } from "../../src/shared/sarvam";
import { ERR } from "../../src/shared/contracts";

let db: SqliteD1;
let env: ReturnType<typeof makeEnv>;
const NOW = Date.UTC(2026, 11, 25, 6, 0, 0);

async function spent(scope: string): Promise<number> {
  const row = await db.prepare("SELECT spent_paise FROM budget WHERE scope = ?").bind(scope).first<{ spent_paise: number }>();
  return row?.spent_paise ?? 0;
}

beforeEach(() => {
  db = new SqliteD1();
  env = makeEnv({ db, DAILY_CAP_PAISE: "10", TOTAL_CAP_PAISE: "1000", VISITOR_CAP_PAISE: "1000" });
});

describe("spend ledger", () => {
  it("20 racing reservations at cap-1 allow exactly 1 and never exceed cap", async () => {
    const seed = await withReservation(env, { op: "vision", estimatePaise: 9, nowMs: NOW }, async () => ({ ok: true }));
    expect(seed).toEqual({ ok: true });
    expect(await spent("day:2026-12-25")).toBe(9);
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) => reserveBudget(env, { op: "tts", estimatePaise: 1, idemKey: `r-${i}`, nowMs: NOW })),
    );
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(results.filter((r) => r.status === "rejected").length).toBe(19);
    for (const r of results) if (r.status === "rejected") expect((r.reason as SpendError).code).toBe(ERR.CAP_REACHED);
    expect(await spent("day:2026-12-25")).toBe(10);
  });

  it("definite 4xx refunds; timeout/5xx keeps; local validation refunds", async () => {
    await expect(withReservation(env, { op: "tts", estimatePaise: 5, nowMs: NOW }, async () => { throw new LocalValidationError("local validation failed"); })).rejects.toThrow("local validation failed");
    expect(await spent("day:2026-12-25")).toBe(0);
    await expect(withReservation(env, { op: "tts", estimatePaise: 5, nowMs: NOW }, async () => { throw new SarvamFailure(ERR.INVALID_INPUT, "bad", 400); })).rejects.toThrow("bad");
    expect(await spent("day:2026-12-25")).toBe(0);
    await expect(withReservation(env, { op: "tts", estimatePaise: 5, nowMs: NOW }, async () => { throw new SarvamFailure(ERR.PROVIDER_ERROR, "500", 500); })).rejects.toThrow("500");
    expect(await spent("day:2026-12-25")).toBe(5);
    await expect(withReservation(env, { op: "tts", estimatePaise: 5, nowMs: NOW }, async () => { throw new SarvamFailure(ERR.CREDIT_EMPTY, "no credit", 402); })).rejects.toThrow("no credit");
    expect(await spent("day:2026-12-25")).toBe(5);
  });

  it("renewed generation cannot refund and extension bumps generation", async () => {
    const lease = await reserveBudget(env, { op: "tts", estimatePaise: 5, nowMs: NOW });
    await markProviderCalled(env, lease, NOW);
    expect(await releaseReservation(env, lease, NOW)).toBe(true);
    expect(await spent("day:2026-12-25")).toBe(0);

    const live = await reserveBudget(env, { op: "tts", estimatePaise: 5, idemKey: "ext", nowMs: NOW });
    await markProviderCalled(env, live, NOW);
    const oldGeneration = live.generation;
    await beginAttempt(env, live, NOW + 1);
    expect(live.generation).toBe(oldGeneration + 1);
    const stale = { ...live, generation: oldGeneration };
    expect(await releaseReservation(env, stale, NOW + 2)).toBe(false);
    expect(await spent("day:2026-12-25")).toBe(5);
    // Replaying after expiry with called set bumps generation again without charging twice.
    const renewed = await reserveBudget(env, { op: "tts", estimatePaise: 5, idemKey: "ext", nowMs: NOW + 400_000 });
    expect(renewed.generation).toBeGreaterThan(live.generation);
    expect(await spent("day:2026-12-25")).toBe(5);
    await settleReservation(env, renewed, 5, { ok: "late" }, NOW + 400_001);
    const replay = await reserveBudget(env, { op: "tts", estimatePaise: 5, idemKey: "ext", nowMs: NOW + 400_002 });
    expect(replay.replay).toBe(true);
    expect(replay.cached).toEqual({ ok: "late" });
    expect(await spent("day:2026-12-25")).toBe(5);
  });

  it("sweeper refunds expired uncalled rows and keeps called ones", async () => {
    const uncalled = await reserveBudget(env, { op: "tts", estimatePaise: 4, nowMs: NOW });
    const called = await reserveBudget(env, { op: "tts", estimatePaise: 4, nowMs: NOW });
    await markProviderCalled(env, called, NOW);
    expect(await spent("day:2026-12-25")).toBe(8);
    expect(await sweepExpiredReservations(env, NOW + 400_000)).toBe(2);
    expect(await spent("day:2026-12-25")).toBe(4);
    const row1 = await db.prepare("SELECT state FROM reservation WHERE idem_key = ?").bind(uncalled.idemKey).first<{ state: string }>();
    const row2 = await db.prepare("SELECT state FROM reservation WHERE idem_key = ?").bind(called.idemKey).first<{ state: string }>();
    expect(row1?.state).toBe("refunded");
    expect(row2?.state).toBe("expired");
  });

  it("settling below the estimate credits the difference and only explicit idem keys write KV", async () => {
    const lease = await reserveBudget(env, { op: "stt", estimatePaise: 4, nowMs: NOW });
    await markProviderCalled(env, lease, NOW);
    await settleReservation(env, lease, 2, { ok: true }, NOW);
    expect(await spent("day:2026-12-25")).toBe(2);
    expect(env.kv.data.size).toBe(0);
    const explicit = await reserveBudget(env, { op: "stt", estimatePaise: 5, idemKey: "keep", nowMs: NOW });
    await markProviderCalled(env, explicit, NOW);
    await settleReservation(env, explicit, 5, { ok: 1 }, NOW);
    expect(Array.from(env.kv.data.keys())).toEqual(["idempotency:keep"]);
  });

  it("settling a reservation that was already closed gives nothing back twice", async () => {
    const lease = await reserveBudget(env, { op: "stt", estimatePaise: 10, nowMs: NOW });
    await markProviderCalled(env, lease, NOW);
    await settleReservation(env, lease, 4, { ok: true }, NOW);
    await settleReservation(env, lease, 4, { ok: true }, NOW);
    expect(await spent("day:2026-12-25")).toBe(4);
  });

  it("reservation rows store no result payload", async () => {
    const cols = await db.prepare("PRAGMA table_info(reservation)").all<{ name: string }>();
    const names = cols.results.map((c) => c.name);
    expect(names).not.toContain("result");
  });
});
