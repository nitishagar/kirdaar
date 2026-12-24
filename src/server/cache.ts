// Content-addressed KV cache with D1 metadata and single-flight lock rows.
import { ERR } from "../shared/contracts";
import type { Env } from "./types";

export class CacheBusyError extends Error {
  code = ERR.IN_PROGRESS;
  status = 409;
  constructor(message = "The same line is still being voiced. Try again shortly.") {
    super(message);
    this.name = "CacheBusyError";
  }
}

export type CacheSpec = {
  key: string;
  kind: string;
  ttlSeconds: number;
  nowMs?: number;
  ref?: string;
  lockTtlMs?: number;
  waitMs?: number;
  keepLockOnProviderFailure?: boolean;
  metadataOnly?: boolean;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readCached(env: Env, key: string, nowMs: number): Promise<string | null> {
  if (env.AUDIO_CACHE) {
    const kv = await env.AUDIO_CACHE.get(key);
    if (kv !== null) return kv;
  }
  const row = await env.DB.prepare("SELECT meta, expires_at FROM cache_meta WHERE key = ? AND expires_at > ?")
    .bind(key, nowMs)
    .first<{ meta: string | null; expires_at: number }>();
  if (row?.meta && row.meta !== "__kv_only__") return row.meta;
  return null;
}

async function writeCached(env: Env, spec: CacheSpec, payload: string, nowMs: number): Promise<void> {
  if (env.AUDIO_CACHE) await env.AUDIO_CACHE.put(spec.key, payload, { expirationTtl: Math.max(60, spec.ttlSeconds) });
  await env.DB.prepare(
    "INSERT OR REPLACE INTO cache_meta(key, kind, ref, meta, expires_at, created_at) VALUES(?,?,?,?,?,?)",
  ).bind(spec.key, spec.kind, spec.ref ?? null, spec.metadataOnly ? "__kv_only__" : payload, nowMs + spec.ttlSeconds * 1000, nowMs).run();
}

async function takeLock(env: Env, key: string, owner: string, nowMs: number, ttlMs: number): Promise<boolean> {
  await env.DB.prepare("INSERT OR IGNORE INTO cache_lock(key, owner, expires_at) VALUES(?,?,?)").bind(key, owner, nowMs + ttlMs).run();
  const res = await env.DB.prepare(
    "UPDATE cache_lock SET owner = ?, expires_at = ? WHERE key = ? AND (owner = ? OR expires_at <= ?)",
  ).bind(owner, nowMs + ttlMs, key, owner, nowMs).run();
  return res.meta.changes > 0;
}

async function unlock(env: Env, key: string, owner: string): Promise<void> {
  await env.DB.prepare("DELETE FROM cache_lock WHERE key = ? AND owner = ?").bind(key, owner).run();
}

/** Return cached JSON or compute once; losers wait for the winner's KV value. */
export async function cached<T>(env: Env, spec: CacheSpec, compute: () => Promise<T>): Promise<T> {
  const now = spec.nowMs ?? Date.now();
  const hit = await readCached(env, spec.key, now);
  if (hit !== null) {
    try { return JSON.parse(hit) as T; } catch { return hit as unknown as T; }
  }
  const owner = crypto.randomUUID();
  const ttlMs = spec.lockTtlMs ?? 120_000;
  if (!(await takeLock(env, spec.key, owner, now, ttlMs))) {
    const deadline = Date.now() + (spec.waitMs ?? 2500);
    while (Date.now() < deadline) {
      await sleep(80);
      const got = await readCached(env, spec.key, now);
      if (got !== null) {
        try { return JSON.parse(got) as T; } catch { return got as unknown as T; }
      }
      const lock = await env.DB.prepare("SELECT expires_at FROM cache_lock WHERE key = ?").bind(spec.key).first<{ expires_at: number }>();
      if (!lock || lock.expires_at <= Date.now()) break;
    }
    throw new CacheBusyError();
  }
  try {
    const value = await compute();
    const serialized = JSON.stringify(value);
    await writeCached(env, spec, serialized, now);
    await unlock(env, spec.key, owner);
    return JSON.parse(serialized) as T;
  } catch (err) {
    if (!spec.keepLockOnProviderFailure) await unlock(env, spec.key, owner);
    throw err;
  }
}

/** Purge cache metadata expired before `nowMs` (KV expires itself via TTL). */
export async function purgeExpiredCacheMeta(env: Env, nowMs: number): Promise<number> {
  const res = await env.DB.prepare("DELETE FROM cache_meta WHERE expires_at < ?").bind(nowMs).run();
  return res.meta.changes;
}
