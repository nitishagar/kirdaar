import { beforeEach, describe, expect, it } from "vitest";
import { makeEnv } from "../helpers/env";
import {
  IP_DAILY_LIMITS, QuotaExceeded, commitQuota, ipDayCounters, purgeOldQuotaData, quotaUsed,
  refundQuota, reserveNewProfileForIp, reservePaidCallForIp, reserveQuota,
} from "../../src/server/quota";
import { handleRequest } from "../../src/server/app";

let env: ReturnType<typeof makeEnv>;
const NOW = Date.UTC(2026, 11, 25, 6, 0, 0);
beforeEach(() => { env = makeEnv(); });

describe("profile quotas and holds", () => {
  it("60 read-aloud holds per day succeed, the 61st is refused; refund releases, commit keeps", async () => {
    const tokens: string[] = [];
    for (let i = 0; i < 60; i++) tokens.push(await reserveQuota(env, "p1", "readaloud", NOW));
    await expect(reserveQuota(env, "p1", "readaloud", NOW)).rejects.toBeInstanceOf(QuotaExceeded);
    expect((await quotaUsed(env, "p1", "readaloud", NOW)).used).toBe(60);
    expect(await refundQuota(env, tokens[0])).toBe(true);
    expect(await refundQuota(env, tokens[0])).toBe(false);
    expect((await quotaUsed(env, "p1", "readaloud", NOW)).used).toBe(59);
    expect(await commitQuota(env, tokens[1])).toBe(true);
    expect(await refundQuota(env, tokens[1])).toBe(false);
    expect((await quotaUsed(env, "p1", "readaloud", NOW)).used).toBe(59);
    await reserveQuota(env, "p1", "readaloud", NOW);
    expect((await quotaUsed(env, "p1", "readaloud", NOW)).used).toBe(60);
  });

  it("concurrent holds at cap-1 allow exactly one", async () => {
    const tokens: string[] = [];
    for (let i = 0; i < 59; i++) tokens.push(await reserveQuota(env, "p2", "readaloud", NOW));
    const results = await Promise.allSettled([reserveQuota(env, "p2", "readaloud", NOW), reserveQuota(env, "p2", "readaloud", NOW)]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(results.filter((r) => r.status === "rejected").length).toBe(1);
    expect((await quotaUsed(env, "p2", "readaloud", NOW)).used).toBe(60);
    void tokens;
  });

  it("upload quota is three per day per profile", async () => {
    for (let i = 0; i < 3; i++) await commitQuota(env, await reserveQuota(env, "p3", "upload", NOW));
    await expect(reserveQuota(env, "p3", "upload", NOW)).rejects.toBeInstanceOf(QuotaExceeded);
    const nextDay = NOW + 24 * 60 * 60 * 1000;
    const next = await reserveQuota(env, "p3", "upload", nextDay);
    expect(next).toBeTruthy();
  });
});

describe("salted ip_day caps", () => {
  it("caps 40 new profiles and 200 paid calls per salted IP per day", async () => {
    const ip = "hash-ip";
    for (let i = 0; i < IP_DAILY_LIMITS.newProfiles; i++) expect(await reserveNewProfileForIp(env, ip, NOW)).toBe(true);
    expect(await reserveNewProfileForIp(env, ip, NOW)).toBe(false);
    for (let i = 0; i < IP_DAILY_LIMITS.paidCalls; i++) expect(await reservePaidCallForIp(env, ip, NOW)).toBe(true);
    expect(await reservePaidCallForIp(env, ip, NOW)).toBe(false);
    expect(await ipDayCounters(env, ip, NOW)).toEqual({ profiles: 40, paidCalls: 200 });
  });

  it("ip_day rows expire and are purged after 2 days; profiles are created on state write, not on due lookup", async () => {
    await reserveNewProfileForIp(env, "ip2", NOW);
    const row = await env.db.prepare("SELECT expires_at FROM ip_day WHERE ip_hash = ?").bind("ip2").first<{ expires_at: number }>();
    expect(row!.expires_at - NOW).toBe(2 * 24 * 60 * 60 * 1000);
    expect(await env.db.prepare("SELECT ip_hash FROM ip_day WHERE ip_hash = ?").bind("ip2").first()).not.toBeNull();
    await purgeOldQuotaData(env, NOW + 2 * 24 * 60 * 60 * 1000 + 1);
    expect(await env.db.prepare("SELECT ip_hash FROM ip_day WHERE ip_hash = ?").bind("ip2").first()).toBeNull();
    const due = await handleRequest(new Request("https://kirdaar.applair.in/api/due"), env, undefined, { now: () => NOW });
    expect(((await due.json()) as { items: unknown[] }).items).toEqual([]);
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM profile").first<{ n: number }>())?.n).toBe(0);
  });

  it("the 41st new profile from one IP returns 429 through the API", async () => {
    const e = makeEnv();
    for (let i = 0; i < IP_DAILY_LIMITS.newProfiles; i++) {
      const res = await handleRequest(new Request("https://kirdaar.applair.in/api/profile", { headers: { "cf-connecting-ip": "203.0.113.5" } }), e, undefined, { now: () => NOW });
      expect(res.status).toBe(200);
    }
    const eleventh = await handleRequest(new Request("https://kirdaar.applair.in/api/profile", { headers: { "cf-connecting-ip": "203.0.113.5" } }), e, undefined, { now: () => NOW });
    expect(eleventh.status).toBe(429);
  });
});
