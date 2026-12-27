// Stepwise own-page job: Vision parse -> cast -> per-line TTS/translate/timings.
import {
  ERR, LIMITS,
  type LanguageCode, type WordTiming, type SpeakerKind } from "../shared/contracts";
import { fromBase64, toBase64 } from "../shared/base64";
import { foldVowelLength, joinHeard, plainChillu } from "../shared/align";
import { collapseSpace } from "../shared/artifact";
import { parseWav, shiftTimings, splitWav } from "../shared/wav";
import type { SarvamClient, TimedWord } from "../shared/sarvam";
import { SarvamFailure } from "../shared/sarvam";
import type { Env } from "./types";
import { sweepExpiredReservations, withReservation } from "./ledger";
import { upperBoundPaise } from "./pricing";
import { cached, purgeExpiredCacheMeta } from "./cache";
import { commitQuota, purgeOldQuotaData, refundQuota, reservePaidCallForIp, reserveQuota } from "./quota";
import { castPage, type CastSegment } from "./cast";

const PAGE_TTL_SECONDS = 7 * 24 * 60 * 60;
const PAGE_TTL_MS = PAGE_TTL_SECONDS * 1000;
const POLL_SPACING_MS = LIMITS.visionPollMs;

export type CastPayload = {
  segments: CastSegment[];
  speakers: string[];
  voices: Record<string, string>; kinds?: Record<string, SpeakerKind>;
  readerRole: string;
  mode: "play" | "narration";
  castNote: string;
  attempts: number;
};

export type PagePayload = {
  profileId: string;
  language: LanguageCode;
  imageHash: string;
  visionJobId?: string;
  holdToken?: string | null;
  lastPollAt?: number;
  text?: string;
  cast?: CastPayload;
  error?: string;
  createdAt: number;
};

type JobRow = { id: string; kind: string; status: string; payload: string; expires_at: number; created_at: number };

function fail(code: string, message: string, status = 400): Error & { code: string; status: number } {
  return Object.assign(new Error(message), { code, status });
}

async function digestHex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Purge expired page jobs, cache metadata, quota holds and ip rows lazily on every page write/read. */
export async function purgeRetention(env: Env, nowMs: number): Promise<void> {
  await env.DB.prepare("DELETE FROM job WHERE expires_at < ?").bind(nowMs).run();
  await purgeExpiredCacheMeta(env, nowMs);
  await purgeOldQuotaData(env, nowMs);
  await sweepExpiredReservations(env, nowMs);
  await env.DB.prepare("DELETE FROM reservation WHERE state != 'pending' AND expires_at < ?").bind(nowMs).run();
}

const PAGE_NUMBER = /^[-–—\s]*\p{Nd}{1,4}[-–—\s]*$/u;

/** A book's running header ("३८ खम्ब-थोइबी"), page number and footnotes are printed on the page but are not the story. */
export function dropPageFurniture(raw: string): string {
  const blocks = raw.split(/\r?\n[ \t]*\r?\n/).map((b) => b.trim()).filter(Boolean);
  const isHeader = (block: string) => PAGE_NUMBER.test(block)
    || (Array.from(block).length <= 60 && !/[\r\n।॥.!?'"‘’“”:,]/u.test(block) && /^\p{Nd}{1,4}\s|\s\p{Nd}{1,4}$/u.test(block));
  if (blocks.length > 1 && isHeader(blocks[0].replace(/\s+/g, " "))) blocks.shift();
  const note = blocks.findIndex((b) => /^\[\^[^\]]+\]:/.test(b));
  if (note > 0) blocks.length = note;
  if (blocks.length > 1 && PAGE_NUMBER.test(blocks[blocks.length - 1])) blocks.pop();
  return blocks.join("\n\n");
}

/** Drop duplicated fragments at soft line breaks from Vision output. */
export function cleanVisionText(raw: string): string {
  const rawLines = dropPageFurniture(raw).split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  // A title printed above the story is not a spoken line; joined to the first sentence it changes its meaning.
  let start = 0;
  while (start < rawLines.length - 1 && /^#{1,6}\s/.test(rawLines[start]) && Array.from(rawLines[start]).length <= 80) start++;
  const lines = rawLines.slice(start).map((l) => l.replace(/^#{1,6}\s*/, "")).filter(Boolean);
  const uniqueLines: string[] = [];
  for (const line of lines) {
    if (uniqueLines[uniqueLines.length - 1] === line) continue;
    uniqueLines.push(line);
  }
  const sentences = uniqueLines.join(" ").split(/(?<=[.!?।॥])\s+/).map((s) => s.trim()).filter(Boolean);
  const kept: string[] = [];
  for (const sentence of sentences) {
    if (kept[kept.length - 1] === sentence) continue;
    kept.push(sentence);
  }
  return collapseSpace(kept.join(" "));
}

const LIVE_VOICES: Record<LanguageCode, string[]> = {
  "hi-IN": [
    "tanya_hi_narration", "chhavi_hi_kids", "shubh_hi_customer", "kunal_hi_kids",
    "ritu_hi_customer_warm", "ratan_hi_documentary", "aarti_hi_customer",
    "roopa_hi_narration", "shreya_hi_conversational", "mani_hi_conversational",
  ],
  "bn-IN": ["arnab_bn_conversation", "roopa_bn_conversational", "bimal_bn_suspense", "priya", "neha", "pooja", "rohan", "aditya"],
  "ta-IN": [
    "aravind_ta_ads", "arun_ta_customer", "meenakshi_ta_narration", "aravind_ta_suspense",
    "gokul_ta_narration", "vijay_ta_narration", "thenmozhi_ta_customer", "nila_ta_customer",
  ],
  "gu-IN": [
    "bhavik_gu_conversation", "pooja_gu_customer", "pooja_gu_conversational", "rahul", "ishita",
    "shubh", "ritu", "priya", "aditya", "rohan",
  ],
  "kn-IN": [
    "chaitra_kn_narration", "chetan_kn_conversation", "suchitra_kn_narration", "prajwal_kn_narration", "hamsa_kn_narration",
    "yashas_kn_sales", "sahana_kn_customer", "manjunath_kn_ivr", "spoorthi_kn_customer",
  ],
  "ml-IN": [
    "anagha_ml_companion", "midhun_ml_companion", "nimisha_ml_companion", "sreejith_ml_customer", "priya",
    "rahul", "ishita", "shubh", "pooja", "rohan",
  ],
  "mr-IN": [
    "mrunal_mr_narration", "soham_mr_narration", "rupali_mr_stories", "mukul_mr_stories", "neha_mr_narration",
    "nilesh_mr_conversation", "ritu_mr_insurance", "ishita_mr_conversational",
  ],
  "od-IN": [
    "debasish_or_narration", "ipsita_or_customer", "manas_or_customer", "barsha_or_stories", "soumya_or_stories",
    "snigdha_or_customer", "prasanta_or_documentary", "rashmita_or_companion", "niranjan_or_companion", "jyotirmayee_or_edtech",
  ],
  "pa-IN": [
    "harpreet_pa_narration", "anand_pa_customer", "pooja", "jaspal_pa_banking", "ishita",
    "anand_pa_conversation", "ritu", "aditya", "priya", "rahul",
  ],
  "te-IN": [
    "kavitha_te_narration", "tarun_te_narration", "bindu_te_customer", "srinath_te_customer", "sravani_te_companion",
    "venkat_te_narration", "lavanya_te_narration", "charan_te_companion", "pooja_te_conversation", "mounika_te_narration",
  ],
};
const LIVE_V3_VOICES = new Set(["priya", "neha", "pooja", "rohan", "aditya", "ashutosh", "rahul", "ritu", "shubh", "ishita"]);

// Chosen by measured pitch (one short line each, 25 and 26 Dec), not by the persona's name.
const VOICES_BY_KIND: Record<LanguageCode, Record<SpeakerKind, string[]>> = {
  "hi-IN": {
    boy: ["chhavi_hi_kids", "kunal_hi_kids"], girl: ["chhavi_hi_kids", "aarti_hi_customer"],
    man: ["shubh_hi_customer", "ratan_hi_documentary", "mani_hi_conversational"], woman: ["roopa_hi_narration", "shreya_hi_conversational", "aarti_hi_customer"],
    old_man: ["mani_hi_conversational", "shubh_hi_customer"], old_woman: ["ritu_hi_customer_warm", "shreya_hi_conversational"],
  },
  "bn-IN": {
    boy: ["roopa_bn_conversational", "rohan"], girl: ["roopa_bn_conversational", "pooja"],
    man: ["rohan", "bimal_bn_suspense", "aditya"], woman: ["pooja", "priya", "roopa_bn_conversational"],
    old_man: ["aditya", "bimal_bn_suspense"], old_woman: ["priya", "pooja"],
  },
  "ta-IN": {
    boy: ["thenmozhi_ta_customer", "gokul_ta_narration"], girl: ["thenmozhi_ta_customer", "nila_ta_customer"],
    man: ["arun_ta_customer", "gokul_ta_narration", "vijay_ta_narration"], woman: ["meenakshi_ta_narration", "nila_ta_customer", "thenmozhi_ta_customer"],
    old_man: ["aravind_ta_suspense", "vijay_ta_narration"], old_woman: ["nila_ta_customer", "meenakshi_ta_narration"],
  },
  "gu-IN": {
    boy: ["pooja_gu_conversational", "ritu"], girl: ["ritu", "pooja_gu_conversational"],
    man: ["rahul", "rohan", "shubh"], woman: ["pooja_gu_customer", "ishita", "priya"],
    old_man: ["aditya", "shubh"], old_woman: ["priya", "neha"],
  },
  "kn-IN": {
    boy: ["hamsa_kn_narration", "sahana_kn_customer"], girl: ["sahana_kn_customer", "hamsa_kn_narration"],
    man: ["chetan_kn_conversation", "yashas_kn_sales", "prajwal_kn_narration"], woman: ["suchitra_kn_narration", "spoorthi_kn_customer", "sahana_kn_customer"],
    old_man: ["manjunath_kn_ivr", "prajwal_kn_narration"], old_woman: ["spoorthi_kn_customer", "suchitra_kn_narration"],
  },
  "ml-IN": {
    boy: ["priya", "ritu"], girl: ["ritu", "priya"],
    man: ["midhun_ml_companion", "rahul", "rohan"], woman: ["nimisha_ml_companion", "ishita", "pooja"],
    old_man: ["shubh", "aditya"], old_woman: ["pooja", "ishita"],
  },
  "mr-IN": {
    boy: ["rupali_mr_stories", "ritu_mr_insurance"], girl: ["ritu_mr_insurance", "rupali_mr_stories"],
    man: ["soham_mr_narration", "nilesh_mr_conversation", "mukul_mr_stories"], woman: ["neha_mr_narration", "ishita_mr_conversational", "rupali_mr_stories"],
    old_man: ["mukul_mr_stories", "nilesh_mr_conversation"], old_woman: ["ishita_mr_conversational", "neha_mr_narration"],
  },
  "od-IN": {
    boy: ["jyotirmayee_or_edtech", "subhashree_or_customer"], girl: ["subhashree_or_customer", "barsha_or_stories"],
    man: ["manas_or_customer", "niranjan_or_companion", "soumya_or_stories"], woman: ["ipsita_or_customer", "snigdha_or_customer", "rashmita_or_companion"],
    old_man: ["ashis_or_customer", "prasanta_or_documentary"], old_woman: ["snigdha_or_customer", "rashmita_or_companion"],
  },
  "pa-IN": {
    boy: ["ritu", "ishita"], girl: ["ishita", "ritu"],
    man: ["anand_pa_customer", "jaspal_pa_banking", "rahul"], woman: ["pooja", "priya", "ishita"],
    old_man: ["aditya", "shubh"], old_woman: ["priya", "neha"],
  },
  "te-IN": {
    boy: ["sravani_te_companion", "mounika_te_narration"], girl: ["mounika_te_narration", "sravani_te_companion"],
    man: ["tarun_te_narration", "venkat_te_narration", "srinath_te_customer"], woman: ["bindu_te_customer", "kavitha_te_conversation", "lavanya_te_narration"],
    old_man: ["charan_te_companion", "srinath_te_customer"], old_woman: ["lavanya_te_narration", "pooja_te_conversation"],
  },
};

/** One voice each: a fitting one when we know who the speaker is, otherwise the next free one. */
export function assignVoices(speakers: string[], language: LanguageCode, kinds: Record<string, SpeakerKind> = {}): Record<string, string> {
  const pool = LIVE_VOICES[language];
  const voices: Record<string, string> = {};
  const used = new Set([pool[0]]);
  const people = speakers.filter((s) => s !== "narrator");
  if (speakers.includes("narrator")) voices.narrator = pool[0];
  const give = (speaker: string, voice: string) => { voices[speaker] = voice; used.add(voice); };
  for (const speaker of people) {
    const fitting = kinds[speaker] && VOICES_BY_KIND[language][kinds[speaker]].find((v) => !used.has(v));
    if (fitting) give(speaker, fitting);
  }
  people.forEach((speaker, i) => {
    if (!voices[speaker]) give(speaker, pool.find((v) => !used.has(v)) ?? pool[(i + 1) % pool.length]);
  });
  return voices;
}

/** Split text into chunks of at most maxChars code points for Mayura (<=1,000). */
export function chunkForTranslate(text: string, maxChars = 1000): string[] {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return [text];
  const chunks: string[] = [];
  let at = 0;
  while (at < chars.length) {
    let end = Math.min(chars.length, at + maxChars);
    if (end < chars.length) {
      let cut = end;
      while (cut > at && !/\s/.test(chars[cut - 1])) cut--;
      if (cut > at + Math.floor(maxChars / 2)) end = cut;
    }
    const piece = chars.slice(at, end).join("").trim();
    if (piece) chunks.push(piece);
    at = end;
  }
  return chunks;
}

function normalizeToken(token: string): string {
  return Array.from(plainChillu(token.normalize("NFC")).replace(/[\u200b\u200c\u200d]/g, "")).filter((c) => /[\p{L}\p{M}\p{N}]/u.test(c)).join("").toLowerCase();
}

function expectedTokens(text: string): Array<{ raw: string; norm: string; charStart: number; charEnd: number }> {
  const chars = Array.from(text);
  const out: Array<{ raw: string; norm: string; charStart: number; charEnd: number }> = [];
  let i = 0;
  while (i < chars.length) {
    if (!/[\p{L}\p{M}\p{N}]/u.test(chars[i])) { i++; continue; }
    const start = i;
    while (i < chars.length && /[\p{L}\p{M}\p{N}\u200c\u200d]/u.test(chars[i])) i++;
    const raw = chars.slice(start, i).join("");
    out.push({ raw, norm: normalizeToken(raw), charStart: start, charEnd: i });
  }
  return out;
}

/** Align Saaras timed words to expected tokens; returns anchored timings or null below coverage. */
export function alignTimedWords(
  text: string,
  heard: TimedWord[],
  durationMs: number,
  segmentId: number,
  speaker: string,
): WordTiming[] | null {
  const expected = expectedTokens(text);
  const heardNorm = joinHeard(expected.map((t) => t.norm), heard
    .map((w) => ({ norm: normalizeToken(w.text), startMs: w.startMs, endMs: w.endMs }))
    .filter((w) => w.norm && Number.isFinite(w.startMs) && Number.isFinite(w.endMs)),
  (w) => w.norm, (run) => ({ norm: run.map((w) => w.norm).join(""), startMs: run[0].startMs, endMs: run[run.length - 1].endMs }));
  if (!expected.length || !heardNorm.length) return null;
  const sim = (a: string, b: string): number => {
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (foldVowelLength(a) === foldVowelLength(b)) return 0.5;
    const x = Array.from(a), y = Array.from(b);
    const dp = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const dice = (2 * dp[0][0]) / (x.length + y.length);
    return dice >= 0.7 && Math.abs(x.length - y.length) <= 2 ? 0.5 : 0;
  };
  const n = expected.length;
  const m = heardNorm.length;
  const sims = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => sim(expected[i].norm, heardNorm[j].norm)));
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], sims[i][j] > 0 ? dp[i + 1][j + 1] + sims[i][j] : 0);
    }
  }
  const pairs: Array<[number, number, number]> = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (sims[i][j] > 0 && Math.abs(dp[i][j] - (dp[i + 1][j + 1] + sims[i][j])) < 1e-9) { pairs.push([i, j, sims[i][j]]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  const totalChars = expected.reduce((sum, t) => sum + t.charEnd - t.charStart, 0);
  let matchedChars = 0;
  const words: WordTiming[] = [];
  for (const [ei, hi, weight] of pairs) {
    const exp = expected[ei];
    const h = heardNorm[hi];
    matchedChars += weight * (exp.charEnd - exp.charStart);
    let startMs = Math.max(0, Math.round(h.startMs));
    let endMs = Math.max(startMs + 1, Math.round(h.endMs));
    if (startMs > durationMs) startMs = Math.max(0, durationMs - 1);
    if (endMs > durationMs) endMs = durationMs;
    if (endMs <= startMs) endMs = Math.min(durationMs, startMs + 1);
    if (words.length) startMs = Math.max(startMs, words[words.length - 1].startMs);
    words.push({
      i: words.length, segment: segmentId, speaker, text: exp.raw,
      startMs, endMs, charStart: exp.charStart, charEnd: exp.charEnd, anchor: "saaras",
    });
  }
  const coverage = totalChars ? matchedChars / totalChars : 0;
  if (coverage < 0.7 || !words.length) return null;
  for (let k = 1; k < words.length; k++) {
    if (words[k].startMs < words[k - 1].startMs) words[k].startMs = words[k - 1].startMs;
    if (words[k].endMs < words[k - 1].endMs) words[k].endMs = words[k - 1].endMs;
  }
  const last = words[words.length - 1];
  last.endMs = durationMs;
  if (last.startMs >= durationMs) last.startMs = Math.max(0, durationMs - 1);
  return words.map((w, i) => ({ ...w, i }));
}

async function saveJob(env: Env, id: string, status: string, payload: PagePayload, nowMs: number): Promise<void> {
  const expiresAt = payload.createdAt + PAGE_TTL_MS;
  await env.DB.prepare("UPDATE job SET status = ?, payload = ?, expires_at = ? WHERE id = ?")
    .bind(status, JSON.stringify(payload), expiresAt, id).run();
  void nowMs;
}

async function loadJob(env: Env, jobId: string, profileId: string, nowMs: number): Promise<{ row: JobRow; payload: PagePayload }> {
  const row = await env.DB.prepare("SELECT id, kind, status, payload, expires_at, created_at FROM job WHERE id = ? AND kind = 'parse'")
    .bind(jobId).first<JobRow>();
  if (!row || row.expires_at <= nowMs) throw fail(ERR.NOT_FOUND, "That page job was not found.", 404);
  const payload = JSON.parse(row.payload) as PagePayload;
  if (payload.profileId !== profileId) throw fail(ERR.NOT_FOUND, "That page job was not found.", 404);
  return { row, payload };
}

export async function startParseJob(
  env: Env,
  client: SarvamClient,
  profileId: string,
  input: { bytes: Uint8Array; mime: string; language: LanguageCode; ipHash: string },
  nowMs: number,
): Promise<{ jobId: string }> {
  if (!(await reservePaidCallForIp(env, input.ipHash, nowMs))) throw fail(ERR.CAP_REACHED, "The page budget is used up right now.", 402);
  const imageHash = await digestHex(input.bytes);
  return withReservation(env, {
    op: "vision",
    estimatePaise: upperBoundPaise("vision", { pages: 1 }),
    visitorId: profileId,
    nowMs,
  }, async () => {
    const hold = await reserveQuota(env, profileId, "upload", nowMs);
    try {
      const submitted = await client.visionSubmit({ bytes: input.bytes, mime: input.mime, language: input.language });
      const jobId = crypto.randomUUID();
      const payload: PagePayload = {
        profileId, language: input.language, imageHash, visionJobId: submitted.jobId,
        holdToken: hold, createdAt: nowMs,
      };
      await env.DB.prepare("INSERT INTO job(id, kind, status, payload, expires_at, created_at) VALUES(?,?,?,?,?,?)")
        .bind(jobId, "parse", "running", JSON.stringify(payload), nowMs + PAGE_TTL_MS, nowMs).run();
      return { jobId };
    } catch (err) {
      await refundQuota(env, hold);
      throw err;
    }
  });
}

export async function pollParseJob(
  env: Env,
  client: SarvamClient,
  profileId: string,
  jobId: string,
  nowMs: number,
): Promise<{ status: "running" | "completed" | "failed"; text?: string; chars?: number; message?: string }> {
  const { row, payload } = await loadJob(env, jobId, profileId, nowMs);
  if (row.status === "completed") {
    return { status: "completed", text: payload.text ?? "", chars: Array.from(payload.text ?? "").length };
  }
  if (row.status === "failed") return { status: "failed", message: payload.error ?? "Could not read that page." };
  if (nowMs > payload.createdAt + LIMITS.visionDeadlineMs) {
    await failJob(env, jobId, payload, row.created_at, nowMs, "Reading the page took too long.");
    return { status: "failed", message: "Reading the page took too long." };
  }
  if (payload.lastPollAt && nowMs - payload.lastPollAt < POLL_SPACING_MS) return { status: "running" };
  payload.lastPollAt = nowMs;
  await saveJob(env, jobId, "running", payload, nowMs);
  const statusResult = await client.visionStatus(payload.visionJobId!);
  if (statusResult.status === "running") return { status: "running" };
  if (statusResult.status === "failed") {
    await failJob(env, jobId, payload, row.created_at, nowMs, "Could not read that page.");
    return { status: "failed", message: "Could not read that page." };
  }
  let text: string;
  try {
    const result = await client.visionResult(payload.visionJobId!);
    text = cleanVisionText(result.text ?? "");
  } catch (err) {
    if (!(err instanceof SarvamFailure)) throw err;
    await failJob(env, jobId, payload, row.created_at, nowMs, "Could not read that page.");
    throw err;
  }
  if (!text) {
    await failJob(env, jobId, payload, row.created_at, nowMs, "The page had no readable text.");
    throw fail(ERR.INVALID_INPUT, "The page had no readable text.", 400);
  }
  if (Array.from(text).length > LIMITS.pageChars) {
    await failJob(env, jobId, payload, row.created_at, nowMs, `The page has more than ${LIMITS.pageChars} characters.`);
    throw fail(ERR.INVALID_INPUT, `The page has more than ${LIMITS.pageChars} characters.`, 400);
  }
  payload.text = text;
  const hold = payload.holdToken;
  payload.holdToken = null;
  await saveJob(env, jobId, "completed", payload, nowMs);
  if (hold) await commitQuota(env, hold);
  return { status: "completed", text, chars: Array.from(text).length };
}

async function failJob(env: Env, jobId: string, payload: PagePayload, createdAt: number, nowMs: number, message: string): Promise<void> {
  const hold = payload.holdToken;
  payload.holdToken = null;
  payload.error = message;
  await env.DB.prepare("UPDATE job SET status = ?, payload = ?, expires_at = ? WHERE id = ?")
    .bind("failed", JSON.stringify(payload), createdAt + PAGE_TTL_MS, jobId).run();
  if (hold) await refundQuota(env, hold);
  void nowMs;
}

export async function castJob(
  env: Env,
  client: SarvamClient,
  profileId: string,
  jobId: string,
  ipHash: string,
  nowMs: number,
): Promise<{ jobId: string; mode: "play" | "narration"; readerRole: string; castNote: string; voices: Record<string, string>; kinds: Record<string, SpeakerKind>; speakers: string[]; sourceText: string; segments: Array<CastSegment & { isReader: boolean }> }> {
  const { row, payload } = await loadJob(env, jobId, profileId, nowMs);
  if (row.status !== "completed" || !payload.text) throw fail(ERR.INVALID_INPUT, "Read the page before casting it.", 400);
  if (!payload.cast) {
    const castResult = await cached(env, { key: `live:cast:${jobId}`, kind: "cast", ttlSeconds: PAGE_TTL_SECONDS, nowMs, waitMs: 10000 }, async () => {
      if (!(await reservePaidCallForIp(env, ipHash, nowMs))) throw fail(ERR.CAP_REACHED, "The page budget is used up right now.", 402);
      const callChat = async (messages: { role: "system" | "user" | "assistant"; content: string }[]) =>
        withReservation(env, { op: "cast", estimatePaise: upperBoundPaise("cast"), visitorId: profileId, nowMs }, async () =>
          client.chat({ messages, maxTokens: 1400, responseFormat: "json" }),
        );
      const result = await castPage(client, payload.text!, payload.language, callChat);
      const voices = assignVoices(result.speakers, payload.language, result.kinds);
      return { segments: result.segments, speakers: result.speakers, voices, kinds: result.kinds, readerRole: result.readerRole, mode: result.mode, castNote: result.castNote, attempts: result.attempts };
    });
    payload.cast = castResult;
    await saveJob(env, jobId, "completed", payload, nowMs);
  }
  const cast = payload.cast;
  return {
    jobId, mode: cast.mode, readerRole: cast.readerRole, castNote: cast.castNote, voices: cast.voices, kinds: cast.kinds ?? {}, speakers: cast.speakers,
    sourceText: payload.text,
    segments: cast.segments.map((s) => ({ ...s, isReader: cast.mode === "play" && s.speaker === cast.readerRole })),
  };
}

async function translateChunked(
  env: Env,
  client: SarvamClient,
  profileId: string,
  text: string,
  language: LanguageCode,
  nowMs: number,
): Promise<string> {
  const chunks = chunkForTranslate(text, LIMITS.translateChars);
  const out: string[] = [];
  for (const chunk of chunks) {
    const key = `live:translate:${await digestHex(`${language}:${chunk}`)}`;
    const value = await cached(env, { key, kind: "translate", ttlSeconds: PAGE_TTL_SECONDS, nowMs }, () =>
      withReservation(env, { op: "translate", estimatePaise: upperBoundPaise("translate", { chars: Array.from(chunk).length }), visitorId: profileId, nowMs }, async () => {
        const res = await client.translate({ text: chunk, source: language, target: "en-IN" });
        return { text: res.text ?? "" };
      }),
    );
    if (value.text) out.push(value.text);
  }
  return out.join(" ").trim();
}

async function timingsForLine(
  env: Env,
  client: SarvamClient,
  profileId: string,
  audio: Uint8Array,
  text: string,
  language: LanguageCode,
  segmentId: number,
  speaker: string,
  cacheKey: string,
  nowMs: number,
): Promise<{ durationMs: number; timings: WordTiming[] | null }> {
  const info = parseWav(audio);
  const durationMs = info?.durationMs ?? 1000;
  const result = await cached(env, { key: `live:timings:${cacheKey}`, kind: "timings", ttlSeconds: PAGE_TTL_SECONDS, nowMs }, async () => {
    const chunks = splitWav(audio, LIMITS.utteranceMs);
    const parts = chunks.length ? chunks : [{ wav: audio, startMs: 0, endMs: durationMs, durationMs }];
    const heard: TimedWord[] = [];
    for (const chunk of parts) {
      const res = await withReservation(env, {
        op: "stt",
        estimatePaise: upperBoundPaise("stt", { seconds: Math.max(0.5, chunk.durationMs / 1000) }),
        visitorId: profileId,
        nowMs,
      }, async () => client.stt({ audio: chunk.wav, mime: "audio/wav", languageCode: language, timestamps: true }));
      if (res.words?.length) heard.push(...shiftTimings(res.words, chunk.startMs));
    }
    return { timings: heard.length ? alignTimedWords(text, heard, durationMs, segmentId, speaker) : null };
  });
  return { durationMs, timings: result.timings };
}

export type LineResult = {
  index: number;
  speaker: string;
  voice: string;
  audio: string;
  audioUrl: string;
  durationMs: number;
  meaning: string;
  timings: WordTiming[] | null;
  words: WordTiming[];
};

export async function lineForSegment(
  env: Env,
  client: SarvamClient,
  profileId: string,
  jobId: string,
  index: number,
  speakerOverride: string | undefined,
  ipHash: string,
  nowMs: number,
): Promise<LineResult> {
  const { payload } = await loadJob(env, jobId, profileId, nowMs);
  if (!payload.cast || !payload.text) throw fail(ERR.INVALID_INPUT, "Cast the page before voicing its lines.", 400);
  const cast = payload.cast;
  if (!Number.isInteger(index) || index < 0 || index >= cast.segments.length) throw fail(ERR.INVALID_INPUT, "Unknown line.", 400);
  const segment = cast.segments[index];
  const speaker = speakerOverride?.trim() || segment.speaker;
  if (speaker !== "narrator" && !cast.speakers.includes(speaker)) throw fail(ERR.INVALID_INPUT, "Unknown speaker for this page.", 400);
  const language = payload.language;
  const voice = cast.voices[speaker] ?? cast.voices.narrator ?? LIVE_VOICES[language][0];
  const model = LIVE_V3_VOICES.has(voice) ? "bulbul:v3" : "bulbul:v4-flash";
  const text = segment.text;
  if (Array.from(text).length > LIMITS.segmentChars) throw fail(ERR.INVALID_INPUT, "Line is too long.", 400);
  const textHash = await digestHex(text);
  const lineKey = await digestHex(`${payload.imageHash}:${language}:${index}:${speaker}:${voice}:${model}:${textHash}`);
  const alreadyCached = Boolean(env.AUDIO_CACHE && (await env.AUDIO_CACHE.get(`audio:${lineKey}`)));
  if (!alreadyCached && !(await reservePaidCallForIp(env, ipHash, nowMs))) throw fail(ERR.CAP_REACHED, "The page budget is used up right now.", 402);
  const ttsRate = model === "bulbul:v3" ? 300 : 200;
  const ttsEst = Math.max(1, Math.ceil((Array.from(text).length / 1000) * ttsRate));
  const voiced = async () => {
    const tts = await cached(env, { key: `live:tts:${lineKey}`, kind: "tts", ttlSeconds: PAGE_TTL_SECONDS, nowMs, metadataOnly: true }, () =>
      withReservation(env, { op: "tts", estimatePaise: ttsEst, visitorId: profileId, nowMs }, async () => {
        const res = await client.tts({ text, languageCode: language, speaker: voice, model });
        return { audioB64: toBase64(res.audio), mime: res.mime || "audio/wav" };
      }),
    );
    const audio = fromBase64(tts.audioB64);
    if (env.AUDIO_CACHE) await env.AUDIO_CACHE.put(`audio:${lineKey}`, tts.audioB64, { expirationTtl: PAGE_TTL_SECONDS });
    return timingsForLine(env, client, profileId, audio, text, language, index, speaker, lineKey, nowMs);
  };
  // The meaning does not depend on the voice, so both run together. If one fails, wait for the other to settle its spending first.
  const [timed, translated] = await Promise.allSettled([voiced(), translateChunked(env, client, profileId, text, language, nowMs)]);
  if (timed.status === "rejected") throw timed.reason;
  if (translated.status === "rejected") throw translated.reason;
  const timing = timed.value;
  const meaning = translated.value;
  const url = `/api/audio/${lineKey}`;
  return {
    index, speaker, voice, audio: url, audioUrl: url,
    durationMs: timing.durationMs, meaning,
    timings: timing.timings, words: timing.timings ?? [],
  };
}

export async function audioResponse(env: Env, key: string): Promise<Response> {
  if (!/^[a-f0-9]{16,64}$/.test(key)) return new Response("Not found.", { status: 404 });
  const b64 = env.AUDIO_CACHE ? await env.AUDIO_CACHE.get(`audio:${key}`) : null;
  if (!b64) return new Response("Audio expired.", { status: 404 });
  const bytes = fromBase64(b64);
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: { "content-type": "audio/wav", "cache-control": "public, max-age=604800, immutable" },
  });
}
