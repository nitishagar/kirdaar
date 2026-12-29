#!/usr/bin/env node
// Bundled page builder: dry-run by default; --live calls Sarvam and logs exact spend.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { parseWav, splitWav } from "../src/shared/wav.ts";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const live = args.includes("--live");
const storyArgIndex = args.indexOf("--story");
const onlyStory = storyArgIndex >= 0 ? args[storyArgIndex + 1] : null;
const budgetIndex = args.indexOf("--budget-inr");
const budgetInr = budgetIndex >= 0 ? Number(args[budgetIndex + 1]) : Number(process.env.BUILD_BUDGET_INR || 27);
const STORIES = ["idgah", "kabuliwala", "kalki"];
const contentDir = path.join(root, "content");
const pagesDir = path.join(root, "public/pages");
const cacheDir = path.join(root, ".cache/pages-build");
const voicesConfig = JSON.parse(fs.readFileSync(path.join(root, "scripts/voices.config.json"), "utf8"));
const SHORT_TITLES = { kalki: "பொன்னியின் செல்வன்" };
const HOOKS = {
  idgah: "A boy with three paise chooses a pair of tongs over toys.",
  kabuliwala: "A little girl and a travelling fruit-seller share a joke — and a hidden worry.",
  kalki: "A young messenger rows toward a princess while trouble gathers.",
};

function loadStory(id) {
  const story = JSON.parse(fs.readFileSync(path.join(contentDir, `${id}.json`), "utf8"));
  const cfg = voicesConfig.stories[id];
  if (!cfg) throw new Error(`no voice config for ${id}`);
  const speakers = Array.from(new Set(story.lines.map((l) => l.speaker)));
  for (const sp of speakers) if (!cfg.voices[sp]) throw new Error(`${id}: speaker ${sp} has no configured voice`);
  return { story, cfg, speakers };
}

function estimateFor(ids) {
  let ttsChars = 0, v3Chars = 0, sttChars = 0, sttLines = 0;
  const langs = new Set();
  for (const id of ids) {
    const { story, cfg } = loadStory(id);
    langs.add(story.langCode);
    let lineChars = 0;
    for (const line of story.lines) {
      lineChars += Array.from(line.text).length;
      const voice = cfg.voices[line.speaker];
      if (voice.model === "bulbul:v3") v3Chars += Array.from(line.text).length;
      else ttsChars += Array.from(line.text).length;
    }
    sttChars += lineChars;
    sttLines += story.lines.length;
    for (const q of story.recall) {
      const qChars = Array.from(q.question).length;
      if (cfg.voices[q.askedBy]?.model === "bulbul:v3") v3Chars += qChars; else ttsChars += qChars;
    }
  }
  for (const lang of langs) {
    const first = ids.map(loadStory).find((s) => s.story.langCode === lang);
    const narratorSp = first.story.lines.find((l) => l.speaker === "narrator")?.speaker ?? "narrator";
    const model = first.cfg.voices[narratorSp]?.model ?? "bulbul:v4-flash";
    for (const text of Object.values(voicesConfig.nextAsk[lang])) {
      if (model === "bulbul:v3") v3Chars += Array.from(text).length; else ttsChars += Array.from(text).length;
    }
  }
  const ttsInr = (ttsChars / 1000) * 2 + (v3Chars / 1000) * 3;
  const sttSeconds = sttChars / 13 + sttLines * 0.4;
  const sttInr = (sttSeconds / 60) * 0.49;
  return {
    lines: ids.map((id) => loadStory(id).story.lines.length).reduce((a, b) => a + b, 0),
    speakers: ids.map((id) => loadStory(id).speakers.length).reduce((a, b) => a + b, 0),
    chars: ttsChars + v3Chars,
    ttsInr, sttInr,
    totalInr: ttsInr + sttInr,
  };
}

const ids = onlyStory ? [onlyStory] : STORIES;
for (const id of ids) if (!STORIES.includes(id)) { console.error(`unknown story ${id}`); process.exit(1); }
const estimate = estimateFor(ids);
console.log(`dry run: stories=${ids.join(",")} lines=${estimate.lines} speakers=${estimate.speakers} chars=${estimate.chars}`);
console.log(`estimated live cost: TTS ₹${estimate.ttsInr.toFixed(2)} + Saaras timings ₹${estimate.sttInr.toFixed(2)} = ₹${estimate.totalInr.toFixed(2)} (meanings from reviewed content; Mayura only for own pages)`);
if (!live) {
  console.log("zero provider calls made (dry run; pass --live to build)");
  process.exit(0);
}
if (estimate.totalInr > budgetInr) {
  console.error(`refused: estimated ₹${estimate.totalInr.toFixed(2)} exceeds budget ₹${budgetInr}`);
  process.exit(1);
}

let key = process.env.SARVAM_API_KEY || "";
if (!key) {
  const keyFile = path.join(os.homedir(), ".sarvam-key");
  if (fs.existsSync(keyFile)) key = fs.readFileSync(keyFile, "utf8").trim();
}
if (!key) { console.error("blocked: no Sarvam key found"); process.exit(2); }

fs.mkdirSync(cacheDir, { recursive: true });
fs.mkdirSync(pagesDir, { recursive: true });
let spendInr = 0;
const spendLines = [];
function charge(amount, what) {
  spendInr = Math.round((spendInr + amount) * 10000) / 10000;
  spendLines.push(`${what}: ₹${amount.toFixed(4)} (total ₹${spendInr.toFixed(2)})`);
  if (spendInr > budgetInr) { console.error(`budget exceeded: ₹${spendInr.toFixed(2)} > ₹${budgetInr}`); process.exit(3); }
}

function cachePath(kind, payload, extra = "") {
  const h = crypto.createHash("sha256").update(kind).update(JSON.stringify(payload)).update(extra).digest("hex").slice(0, 32);
  return path.join(cacheDir, `${kind}-${h}.json`);
}
function readCache(file) {
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
async function api(pathname, { method = "POST", json, form } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  const headers = { "api-subscription-key": key };
  let body;
  if (json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(json); }
  if (form) body = form;
  try {
    const res = await fetch(`https://api.sarvam.ai${pathname}`, { method, headers, body, signal: controller.signal });
    if (res.status === 402) {
      console.error("blocked: Sarvam credit is empty (HTTP 402)");
      process.exit(2);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`${pathname} HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function tts(text, langCode, voice, model) {
  const file = cachePath("tts", { text, langCode, voice, model });
  const cached = readCache(file);
  if (cached) return Buffer.from(cached.audioB64, "base64");
  const data = await api("/text-to-speech", { json: { text, language_code: langCode, speaker: voice, model, output_audio_codec: "wav" } });
  if (!data.audios?.length) throw new Error("TTS returned no audio");
  const parts = data.audios.map((b) => Buffer.from(b, "base64"));
  const audio = Buffer.concat(parts);
  const rate = model === "bulbul:v3" ? 3 : 2;
  charge((Array.from(text).length / 1000) * rate, `TTS ${voice} ${Array.from(text).length} chars`);
  fs.writeFileSync(file, JSON.stringify({ audioB64: audio.toString("base64") }));
  return audio;
}

function normalizeWord(w) {
  return Array.from(w.normalize("NFC").replace(/[\u200b\u200c\u200d]/g, "")).filter((c) => /[\p{L}\p{M}\p{N}]/u.test(c)).join("").toLowerCase();
}

function splitExpected(text) {
  const chars = Array.from(text);
  const tokens = [];
  const str = chars.join("");
  let cp = 0;
  const wordRe = /[\p{L}\p{M}\p{N}]+/gu;
  // walk code points to keep spans in code-point units
  let i = 0;
  while (i < chars.length) {
    if (!/[\p{L}\p{M}\p{N}]/u.test(chars[i])) { i++; continue; }
    const start = i;
    while (i < chars.length && /[\p{L}\p{M}\p{N}\u200c\u200d]/u.test(chars[i])) i++;
    const raw = chars.slice(start, i).join("");
    tokens.push({ raw, norm: normalizeWord(raw), charStart: start, charEnd: i });
  }
  void str; void wordRe; void cp;
  return tokens;
}

function charLcs(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  return dp[0][0];
}
function wordSim(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const x = Array.from(a), y = Array.from(b);
  const dice = (2 * charLcs(x, y)) / (x.length + y.length);
  return dice >= 0.7 && Math.abs(x.length - y.length) <= 2 ? 0.5 : 0;
}

function alignHeard(text, heardWords, durationMs, langCode) {
  const expected = splitExpected(text);
  if (!expected.length || !heardWords.length) return null;
  const heard = heardWords.map((w, idx) => ({ norm: normalizeWord(w.text || ""), startMs: w.startMs, endMs: w.endMs, idx })).filter((w) => w.norm);
  const n = expected.length, m = heard.length;
  const sim = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => wordSim(expected[i].norm, heard[j].norm)));
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], sim[i][j] > 0 ? dp[i + 1][j + 1] + sim[i][j] : 0);
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (sim[i][j] > 0 && Math.abs(dp[i][j] - (dp[i + 1][j + 1] + sim[i][j])) < 1e-9) { pairs.push([i, j, sim[i][j]]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  const totalChars = expected.reduce((s, t) => s + t.charEnd - t.charStart, 0);
  let matchedChars = 0;
  const words = [];
  for (const [ei, hi, weight] of pairs) {
    const e = expected[ei], h = heard[hi];
    matchedChars += weight * (e.charEnd - e.charStart);
    let startMs = Math.max(0, Math.round(h.startMs));
    let endMs = Math.max(startMs + 1, Math.round(h.endMs));
    if (endMs > durationMs) endMs = durationMs;
    words.push({ i: words.length, segment: 0, speaker: "", text: e.raw, startMs, endMs, charStart: e.charStart, charEnd: e.charEnd, anchor: "saaras" });
  }
  const coverage = matchedChars / totalChars;
  if (coverage < 0.7) return null;
  // monotonic and bounded
  for (let k = 1; k < words.length; k++) {
    if (words[k].startMs < words[k - 1].startMs) words[k].startMs = words[k - 1].startMs;
    if (words[k].endMs < words[k - 1].endMs) words[k].endMs = words[k - 1].endMs;
  }
  for (const w of words) { if (w.startMs > durationMs) w.startMs = Math.max(0, durationMs - 1); if (w.endMs > durationMs) w.endMs = durationMs; if (w.endMs <= w.startMs) w.endMs = Math.min(durationMs, w.startMs + 1); }
  // Hold the final word until the audio ends (criterion: last word ends at line end).
  if (words.length) words[words.length - 1].endMs = durationMs;
  void langCode;
  return words;
}

async function sttTimings(audio, langCode, text) {
  const file = cachePath("stt", { langCode, text }, crypto.createHash("sha256").update(audio).digest("hex"));
  const cached = readCache(file);
  if (cached) return cached;
  const chunks = splitWav(audio, 30000);
  if (!chunks.length) throw new Error("TTS audio is not a readable WAV");
  const allHeard = [];
  for (const chunk of chunks) {
    const form = new FormData();
    form.set("file", new Blob([chunk.wav], { type: "audio/wav" }), "line.wav");
    form.set("model", "saaras:v4");
    form.set("language_code", langCode);
    form.set("mode", "transcribe");
    form.set("timestamp_granularity", "word");
    const data = await api("/speech-to-text", { form });
    charge((chunk.durationMs / 1000 / 60) * 0.49, `Saaras ${chunk.durationMs} ms`);
    for (const w of data.words ?? []) {
      const start = Number(w.start ?? 0) * 1000 + chunk.startMs;
      const end = Number(w.end ?? 0) * 1000 + chunk.startMs;
      if (Number.isFinite(start) && Number.isFinite(end)) allHeard.push({ text: String(w.text ?? ""), startMs: start, endMs: end });
    }
  }
  const info = parseWav(audio);
  const durationMs = info?.durationMs ?? chunks[chunks.length - 1].endMs;
  const words = alignHeard(text, allHeard, durationMs, langCode);
  const result = { durationMs, words: words ?? null };
  fs.writeFileSync(file, JSON.stringify(result));
  return result;
}

function writeWav(dir, name, bytes) {
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  fs.writeFileSync(target, bytes);
}

function charLen(s) { return Array.from(s).length; }

const results = [];
for (const id of ids) {
  const { story, cfg, speakers } = loadStory(id);
  const storyDir = path.join(pagesDir, id);
  const audioDir = path.join(storyDir, "audio");
  fs.mkdirSync(audioDir, { recursive: true });
  const sourceText = story.lines.map((l) => l.text).join("\n");
  let cursor = 0;
  const segments = [];
  for (let i = 0; i < story.lines.length; i++) {
    const line = story.lines[i];
    const len = charLen(line.text);
    const voice = cfg.voices[line.speaker];
    const wavBytes = await tts(line.text, story.langCode, voice.voice, voice.model);
    const name = `line-${String(i).padStart(2, "0")}.wav`;
    writeWav(audioDir, name, wavBytes);
    const timing = await sttTimings(wavBytes, story.langCode, line.text);
    const words = timing.words ? timing.words.map((w) => ({ ...w, segment: i, speaker: line.speaker })) : [];
    segments.push({
      id: i, speaker: line.speaker, text: line.text,
      audio: `/pages/${id}/audio/${name}`,
      durationMs: timing.durationMs,
      meaning: line.meaning_en || "",
      charStart: cursor, charEnd: cursor + len,
      isReader: line.speaker === story.readerRole,
      words,
      timings: timing.words ? words : null,
    });
    cursor += len + 1;
  }
  const voicesMap = {};
  for (const sp of speakers) voicesMap[sp] = cfg.voices[sp].voice;
  // One shared set of three next-ask clips per language.
  const nextAskAudios = {};
  const narratorCfg = cfg.voices.narrator;
  for (const [days, text] of Object.entries(voicesConfig.nextAsk[story.langCode])) {
    const name = `next-${story.langCode}-${days}.wav`;
    const bytes = await tts(text, story.langCode, narratorCfg.voice, narratorCfg.model);
    writeWav(path.join(pagesDir, "_shared/audio"), name, bytes);
    nextAskAudios[days] = `/pages/_shared/audio/${name}`;
  }
  const recall = [];
  for (const q of story.recall) {
    const askerCfg = cfg.voices[q.askedBy] ?? narratorCfg;
    const bytes = await tts(q.question, story.langCode, askerCfg.voice, askerCfg.model);
    const file = `recall-${q.id}.wav`;
    writeWav(audioDir, file, bytes);
    recall.push({
      id: q.id, askedBy: q.askedBy, question: q.question, question_en: q.question_en,
      keyPoints: q.keyPoints,
      options: q.options.map((o) => ({ text: o.text, grade: o.grade, text_en: o.text_en })),
      promptAudio: `/pages/${id}/audio/${file}`,
      nextAskAudio: nextAskAudios["1"],
      nextAskAudios,
      storyLine: { text: q.where.quote, text_en: q.where.quote_en },
    });
  }
  const readOn = story.readOn ? {
    sourceUrl: story.source.url,
    paragraphs: story.readOn.paragraphs,
    gaps: story.readOn.gaps,
    credits: "Public domain in India; Wikisource CC BY-SA.",
  } : null;
  if (readOn) fs.writeFileSync(path.join(storyDir, "readon.json"), JSON.stringify(readOn, null, 2));
  const manifest = {
    version: 1, timingVersion: 2,
    storyId: story.storyId, title: SHORT_TITLES[id] || story.title, titleEn: story.titleEn,
    language: story.language, langCode: story.langCode, tone: "gold",
    blurb: HOOKS[id] || story.blurb || `${story.titleEn}`, 
    readerRole: story.readerRole, mode: "play",
    provider: "sarvam", model: "bulbul:v4-flash", voices: voicesMap,
    placeholderAudio: false,
    castNote: "Casting may be wrong — tap a line to change who says it.",
    credits: {
      author: story.source.author, authorDeathYear: story.source.authorDeathYear,
      work: story.source.work, sourceUrl: story.source.url,
      licence: "Public domain in India; Wikisource CC BY-SA.",
    },
    sourceText, segments, recall, readOn,
  };
  fs.writeFileSync(path.join(storyDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  results.push(manifest);
  const untimed = segments.filter((s) => !s.words.length).length;
  console.log(`${id}: ${segments.length} lines, ${Object.keys(voicesMap).length} voices, ${segments.filter((s) => s.timings).length} anchored timing lines${untimed ? `, ${untimed} line(s) line-level only` : ""}`);
}

// Merge index with any stories not rebuilt this run.
const existingIndexPath = path.join(pagesDir, "index.json");
let indexEntries = [];
if (onlyStory && fs.existsSync(existingIndexPath)) {
  try { indexEntries = JSON.parse(fs.readFileSync(existingIndexPath, "utf8")); } catch { indexEntries = []; }
}
for (const m of results) {
  const entry = { id: m.storyId, title: m.title, titleEn: m.titleEn, language: m.language, langCode: m.langCode, author: m.credits.author, blurb: m.blurb };
  const at = indexEntries.findIndex((e) => e.id === m.storyId);
  if (at >= 0) indexEntries[at] = entry; else indexEntries.push(entry);
}
indexEntries.sort((a, b) => STORIES.indexOf(a.id) - STORIES.indexOf(b.id));
fs.writeFileSync(existingIndexPath, JSON.stringify(indexEntries, null, 2));

fs.mkdirSync(path.join(root, "docs"), { recursive: true });
const logLine = `- ${new Date().toISOString()} build-pages ${ids.join(",")} spend ₹${spendInr.toFixed(2)} ≤ ₹${budgetInr}: ${spendLines.length} paid calls`;
fs.appendFileSync(path.join(root, "docs/LIVE_SPEND.md"), logLine + "\n");
console.log(`live build complete: spend ₹${spendInr.toFixed(2)} (budget ₹${budgetInr}); ${spendLines.length} paid calls; key never printed`);
