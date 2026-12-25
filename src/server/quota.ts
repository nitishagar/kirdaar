// Daily per-profile quotas with hold/commit/refund tokens and salted IP-day caps.
import { ERR, LIMITS } from "../shared/contracts";
import type { Env } from "./types";
import { istDayKey } from "./pricing";

export type QuotaKind = "upload" | "readaloud";
export const QUOTA_LIMIT: Record<QuotaKind, number> = { upload: LIMITS.pagesPerDay, readaloud: 60 };
export const IP_DAILY_LIMITS = { newProfiles: 40, paidCalls: 200 } as const;
const IP_ROW_TTL_MS = 2 * 24 * 60 * 60 * 1000;

export class QuotaExceeded extends Error {
  code = ERR.QUOTA_REACHED;
  status = 429;
  constructor(message: string) {
    super(message);
    this.name = "QuotaExceeded";
  }
}

export async function purgeOldQuotaData(env: Env, nowMs: number): Promise<void> {
  const stale = await env.DB.prepare("SELECT token, profile_id, kind, day FROM quota_hold WHERE state = 'pending' AND expires_at < ?")
    .bind(nowMs).all<{ token: string; profile_id: string; kind: string; day: string }>();
  for (const hold of stale.results) {
    const res = await env.DB.prepare("UPDATE quota_hold SET state = 'refunded' WHERE token = ? AND state = 'pending'").bind(hold.token).run();
    if (res.meta.changes === 1) {
      await env.DB.prepare("UPDATE quota SET used = MAX(0, used - 1) WHERE profile_id = ? AND kind = ? AND day = ?")
        .bind(hold.profile_id, hold.kind, hold.day).run();
    }
  }
  const oldDay = new Date(nowMs - 3 * 24 * 60 * 60 * 1000 + 330 * 60 * 1000).toISOString().slice(0, 10);
  await env.DB.prepare("DELETE FROM quota WHERE day < ?").bind(oldDay).run();
  await env.DB.prepare("DELETE FROM quota_hold WHERE state != 'pending' AND expires_at < ?").bind(nowMs).run();
  await env.DB.prepare("DELETE FROM ip_day WHERE expires_at < ?").bind(nowMs).run();
}

/** Reserve one quota slot; returns a hold token that must be committed or refunded. */
export async function reserveQuota(env: Env, profileId: string, kind: QuotaKind, nowMs = Date.now()): Promise<string> {
  const day = istDayKey(nowMs);
  const cap = QUOTA_LIMIT[kind];
  await env.DB.prepare("INSERT OR IGNORE INTO quota(profile_id, kind, day, used, cap) VALUES(?,?,?,0,?)")
    .bind(profileId, kind, day, cap).run();
  const res = await env.DB.prepare(
    "UPDATE quota SET used = used + 1 WHERE profile_id = ? AND kind = ? AND day = ? AND used < ?",
  ).bind(profileId, kind, day, cap).run();
  if (res.meta.changes !== 1) throw new QuotaExceeded(kind === "readaloud" ? "You've reached today's read-aloud limit. Tap to continue, or come back tomorrow." : "You have used all your pages for today. The bundled plays are still here.");
  const token = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO quota_hold(token, profile_id, kind, day, state, created_at, expires_at) VALUES(?,?,?,?,?,?,?)",
  ).bind(token, profileId, kind, day, "pending", nowMs, nowMs + 10 * 60 * 1000).run();
  return token;
}

export async function commitQuota(env: Env, token: string): Promise<boolean> {
  const res = await env.DB.prepare("UPDATE quota_hold SET state = 'committed' WHERE token = ? AND state = 'pending'").bind(token).run();
  return res.meta.changes === 1;
}

/** Refund a hold exactly once; a committed or already-refunded token stays untouched. */
export async function refundQuota(env: Env, token: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT profile_id, kind, day FROM quota_hold WHERE token = ? AND state = 'pending'")
    .bind(token).first<{ profile_id: string; kind: string; day: string }>();
  if (!row) return false;
  const res = await env.DB.prepare("UPDATE quota_hold SET state = 'refunded' WHERE token = ? AND state = 'pending'").bind(token).run();
  if (res.meta.changes !== 1) return false;
  await env.DB.prepare(
    "UPDATE quota SET used = MAX(0, used - 1) WHERE profile_id = ? AND kind = ? AND day = ?",
  ).bind(row.profile_id, row.kind, row.day).run();
  return true;
}

export async function quotaUsed(env: Env, profileId: string, kind: QuotaKind, nowMs = Date.now()): Promise<{ used: number; cap: number }> {
  const day = istDayKey(nowMs);
  const row = await env.DB.prepare("SELECT used, cap FROM quota WHERE profile_id = ? AND kind = ? AND day = ?")
    .bind(profileId, kind, day).first<{ used: number; cap: number }>();
  return { used: row?.used ?? 0, cap: row?.cap ?? QUOTA_LIMIT[kind] };
}

export async function hashClientIp(ip: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type IpCounters = { profiles: number; paidCalls: number };

async function bumpIpDay(env: Env, ipHash: string, day: string, nowMs: number, field: "profiles" | "paid_calls", limit: number): Promise<boolean> {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO ip_day(ip_hash, day, profiles, paid_calls, expires_at) VALUES(?,?,0,0,?)",
  ).bind(ipHash, day, nowMs + IP_ROW_TTL_MS).run();
  const column = field === "profiles" ? "profiles" : "paid_calls";
  const res = await env.DB.prepare(
    `UPDATE ip_day SET ${column} = ${column} + 1 WHERE ip_hash = ? AND day = ? AND ${column} < ?`,
  ).bind(ipHash, day, limit).run();
  return res.meta.changes === 1;
}

/** Count a new profile against the salted IP-day cap before creating it. */
export async function reserveNewProfileForIp(env: Env, ipHash: string, nowMs = Date.now()): Promise<boolean> {
  return bumpIpDay(env, ipHash, istDayKey(nowMs), nowMs, "profiles", IP_DAILY_LIMITS.newProfiles);
}

/** Count a paid call against the salted IP-day cap; returns false when over cap. */
export async function reservePaidCallForIp(env: Env, ipHash: string, nowMs = Date.now()): Promise<boolean> {
  const ok = await bumpIpDay(env, ipHash, istDayKey(nowMs), nowMs, "paid_calls", IP_DAILY_LIMITS.paidCalls);
  if (ok) await env.DB.prepare("DELETE FROM ip_day WHERE expires_at < ?").bind(nowMs).run();
  return ok;
}

export async function ipDayCounters(env: Env, ipHash: string, nowMs = Date.now()): Promise<IpCounters> {
  const row = await env.DB.prepare("SELECT profiles, paid_calls FROM ip_day WHERE ip_hash = ? AND day = ?")
    .bind(ipHash, istDayKey(nowMs)).first<{ profiles: number; paid_calls: number }>();
  return { profiles: row?.profiles ?? 0, paidCalls: row?.paid_calls ?? 0 };
}
