// Anonymous profile, resume token and progress. Only random ids and story state; no personal fields.
import type { Env, Later } from "./types";
import { QuotaExceeded, purgeOldQuotaData, reserveNewProfileForIp } from "./quota";

export const PROFILE_COOKIE = "kirdaar_id";
const PROFILE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type ProfileSession = {
  profileId: string;
  resumeToken: string;
  created: boolean;
  setCookie?: string;
};

function token(bytes = 24): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function readCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const piece of header.split(";")) {
    const at = piece.indexOf("=");
    if (at < 1) continue;
    const name = piece.slice(0, at).trim();
    const value = piece.slice(at + 1).trim();
    try { out[name] = decodeURIComponent(value); } catch { out[name] = value; }
  }
  return out;
}

function cookie(name: string, value: string, secure: boolean, maxAge = 31536000): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export function isHttps(request: Request, url: URL): boolean {
  return url.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
}

/** Purge profiles idle more than 30 days (lazy, called on profile lookup). */
export async function purgeExpiredProfiles(env: Env, nowMs: number): Promise<number> {
  const res = await env.DB.prepare("DELETE FROM profile WHERE expires_at < ?").bind(nowMs).run();
  return res.meta.changes;
}

function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local"
  );
}

export async function loadOrCreateProfile(
  env: Env,
  request: Request,
  url: URL,
  nowMs = Date.now(),
  options: { create?: boolean; ipSalt?: string; later?: Later } = {},
): Promise<ProfileSession | null> {
  const later: Later = options.later ?? (async (work) => { await work(); });
  await later(async () => { await purgeExpiredProfiles(env, nowMs); await purgeOldQuotaData(env, nowMs); });
  const secure = isHttps(request, url);
  const resume = url.searchParams.get("resume");
  if (resume) {
    const row = await env.DB.prepare(
      "SELECT id, resume_token FROM profile WHERE resume_token = ? AND expires_at >= ?",
    ).bind(resume, nowMs).first<{ id: string; resume_token: string }>();
    if (row) {
      await env.DB.prepare("UPDATE profile SET last_seen = ?, expires_at = ? WHERE id = ?")
        .bind(nowMs, nowMs + PROFILE_TTL_MS, row.id).run();
      return { profileId: row.id, resumeToken: row.resume_token, created: false, setCookie: cookie(PROFILE_COOKIE, row.id, secure) };
    }
  }
  const cookieId = readCookies(request.headers.get("cookie"))[PROFILE_COOKIE];
  if (cookieId) {
    const row = await env.DB.prepare(
      "SELECT id, resume_token FROM profile WHERE id = ? AND expires_at >= ?",
    ).bind(cookieId, nowMs).first<{ id: string; resume_token: string | null }>();
    if (row) {
      let resumeToken = row.resume_token;
      if (!resumeToken) {
        resumeToken = token();
        await env.DB.prepare("UPDATE profile SET resume_token = ? WHERE id = ?").bind(resumeToken, row.id).run();
      }
      await env.DB.prepare("UPDATE profile SET last_seen = ?, expires_at = ? WHERE id = ?")
        .bind(nowMs, nowMs + PROFILE_TTL_MS, row.id).run();
      return { profileId: row.id, resumeToken, created: false };
    }
  }
  if (options.create === false) return null;
  const ipHash = await hashIpWithSalt(clientIp(request), options.ipSalt ?? env.IP_HASH_SALT ?? "kirdaar");
  const allowed = await reserveNewProfileForIp(env, ipHash, nowMs);
  if (!allowed) throw new QuotaExceeded("Too many new readers from this network today. The plays still work.");
  const id = crypto.randomUUID();
  const resumeToken = token();
  await env.DB.prepare(
    "INSERT INTO profile(id, created_at, last_seen, resume_token, expires_at) VALUES(?,?,?,?,?)",
  ).bind(id, nowMs, nowMs, resumeToken, nowMs + PROFILE_TTL_MS).run();
  return { profileId: id, resumeToken, created: true, setCookie: cookie(PROFILE_COOKIE, id, secure) };
}

async function hashIpWithSalt(ip: string, salt: string): Promise<string> {
  const msg = new TextEncoder().encode(`${salt}|${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", msg);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function attachCookie(response: Response, session: ProfileSession | null): Response {
  if (!session?.setCookie) return response;
  const headers = new Headers(response.headers);
  headers.append("set-cookie", session.setCookie);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export type ProgressRow = {
  storyId: string;
  level: number;
  linesRead: number;
  wordsRead: number;
  pagesRead: number;
  completed: boolean;
  updatedAt: number;
};

export async function readProgress(env: Env, profileId: string): Promise<ProgressRow[]> {
  const rows = await env.DB.prepare(
    "SELECT story_id, level, lines_read, words_read, pages_read, completed, updated_at FROM progress WHERE profile_id = ?",
  ).bind(profileId).all<{ story_id: string; level: number; lines_read: number; words_read: number; pages_read: number; completed: number; updated_at: number }>();
  return rows.results.map((r) => ({
    storyId: r.story_id, level: r.level, linesRead: r.lines_read, wordsRead: r.words_read,
    pagesRead: r.pages_read, completed: !!r.completed, updatedAt: r.updated_at,
  }));
}

export async function saveProgress(
  env: Env,
  profileId: string,
  input: { storyId: string; level: number; linesRead: number; wordsRead: number; pagesRead?: number; completed: boolean },
  nowMs = Date.now(),
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO progress(profile_id, story_id, level, lines_read, words_read, pages_read, completed, updated_at) VALUES(?,?,?,?,?,?,?,?) " +
      "ON CONFLICT(profile_id, story_id) DO UPDATE SET level=excluded.level, lines_read=excluded.lines_read, words_read=excluded.words_read, pages_read=excluded.pages_read, completed=excluded.completed, updated_at=excluded.updated_at",
  ).bind(profileId, input.storyId, input.level, input.linesRead, input.wordsRead, input.pagesRead ?? 0, input.completed ? 1 : 0, nowMs).run();
}

export async function incrementPagesRead(env: Env, profileId: string, storyId: string, nowMs = Date.now()): Promise<number> {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO progress(profile_id, story_id, level, lines_read, words_read, pages_read, completed, updated_at) VALUES(?,?,0,0,0,0,0,?)",
  ).bind(profileId, storyId, nowMs).run();
  await env.DB.prepare(
    "UPDATE progress SET pages_read = 1, updated_at = ? WHERE profile_id = ? AND story_id = ? AND pages_read < 1",
  ).bind(nowMs, profileId, storyId).run();
  const row = await env.DB.prepare("SELECT pages_read FROM progress WHERE profile_id = ? AND story_id = ?")
    .bind(profileId, storyId).first<{ pages_read: number }>();
  return row?.pages_read ?? 1;
}
