#!/usr/bin/env node
/* global FileReader */
// Records the demo video from the running app: real screens, and the sounds the app really played.
// node scripts/record-demo.mjs --base http://127.0.0.1:8799 --reader me.wav --page page.png --out docs/demo.mp4 [--reader-is-synthetic]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";

const root = path.resolve(import.meta.dirname, "..");
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : fallback; };
const base = arg("base", "http://127.0.0.1:8799");
const reader = arg("reader");
const pageImage = arg("page");
const out = path.resolve(arg("out", path.join(root, "docs/demo.mp4")));
const synthetic = process.argv.includes("--reader-is-synthetic");
if (!reader || !pageImage) { console.error("record-demo: --reader <wav> and --page <image> are required"); process.exit(1); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-demo-"));
fs.mkdirSync(path.join(work, "f"));
const sh = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 26 }); if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr.slice(-600)}`); return r.stdout; };
const readerMs = Number(sh("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", reader])) * 1000;

const browser = await chromium.launch({ args: ["--disable-audio-output", "--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${path.resolve(reader)}`] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ["microphone"] });
const page = await context.newPage();
page.setDefaultTimeout(60_000);
// Every start and stop of a sound, with the clock time, so the soundtrack can be rebuilt exactly.
const sounds = [];
const blobs = new Map();
await context.exposeFunction("__sound", (e) => { sounds.push(e); });
await context.exposeFunction("__blob", (url, b64) => { blobs.set(url, Buffer.from(b64, "base64")); });
await context.addInitScript(() => {
  const note = (kind) => (ev) => { const a = ev.target; if (a instanceof HTMLMediaElement) window.__sound({ kind, at: Date.now(), src: a.currentSrc || a.src, pos: a.currentTime }); };
  for (const [name, kind] of [["playing", "on"], ["pause", "off"], ["ended", "off"], ["emptied", "off"], ["waiting", "off"]]) document.addEventListener(name, note(kind), true);
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (blob) => {
    const url = make(blob);
    const r = new FileReader();
    r.onload = () => window.__blob(url, String(r.result).split(",")[1]);
    r.readAsDataURL(blob);
    return url;
  };
});
const cdp = await context.newCDPSession(page);
const frames = [];
cdp.on("Page.screencastFrame", (f) => {
  const file = path.join(work, "f", `${String(frames.length).padStart(6, "0")}.jpg`);
  fs.writeFileSync(file, Buffer.from(f.data, "base64"));
  frames.push({ file, at: f.metadata.timestamp * 1000 });
  void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined);
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 780, maxHeight: 1688 });

const clips = [];
const clip = async (title, text, run) => { const from = Date.now(); await run(); clips.push({ title, text, from, to: Date.now() }); console.log(`clip ${clips.length}: ${title} ${((Date.now() - from) / 1000).toFixed(1)} s`); };
const wait = (ms) => page.waitForTimeout(ms);
const id = (x) => page.getByTestId(x);
const readAloud = async () => {
  await page.getByRole("button", { name: /read aloud/i }).click();
  await wait(Math.max(1500, readerMs + 500));
  const stop = page.getByRole("button", { name: /stop/i });
  if (await stop.count()) await stop.first().click().catch(() => undefined);
};
const note = synthetic ? "The reader's voice in this demo is synthetic." : "";
try {
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  await clip("Every character has a voice.\nExcept one.", "Premchand's Idgah, as a shadow-puppet play.\nTap a line for its meaning.", async () => {
    await wait(2500);
    await id("story-idgah").click();
    await id("reader").waitFor();
    const start = id("start-play");
    if (await start.isVisible().catch(() => false)) await start.click();
    await id("your-turn").waitFor();
  });
  await clip("That one is you.", `The stage waits. Read your line aloud,\nand the play moves on when it hears you.\n${note}`, async () => {
    await wait(1500);
    await readAloud();
    await id("your-turn").waitFor({ state: "detached" });
    await wait(4000);
  });
  while (!(await id("performance").count())) {
    const turn = id("tap-continue");
    if (await turn.isVisible().catch(() => false)) await turn.click().catch(() => undefined);
    await wait(150);
  }
  await clip("Now watch your performance.", `The same scene again,\nwith your own voice in the cast.\n${note}`, async () => {
    await page.waitForFunction(() => document.querySelector('[data-testid="performance"]')?.dataset.recordedVoice === "true");
    await page.waitForFunction(() => document.querySelector('[data-testid="performance"]')?.dataset.recordedVoice === "false");
    await wait(2500);
  });
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="performance"]')?.dataset.currentIndex) >= Number(document.querySelector('[data-testid="performance"]')?.dataset.lastIndex), null, { timeout: 120_000 });
  await clip("Take a bow.", "Sarvam checks the words you read.\nThe recording for this replay stays in this tab.", async () => { await id("applause").waitFor(); await wait(2500); });
  await page.goto(`${base}/upload`, { waitUntil: "networkidle" });
  await clip("Or bring your own book.", "Photograph a page. Sarvam Vision reads it,\n105B works out who is speaking,\nBulbul gives each one a voice.", async () => {
    await wait(1200);
    await id("upload-file").setInputFiles(pageImage);
    await id("upload-open-stage").waitFor({ timeout: 120_000 });
    await wait(1500);
    await page.mouse.wheel(0, 500);
    await wait(2500);
    await id("upload-open-stage").click();
    await id("reader").waitFor();
    await wait(4000);
  });
  await page.goto(`${base}/read/idgah?recall=1`, { waitUntil: "networkidle" });
  await clip("Tomorrow, a character asks.", "What happened in the story?\nAsked again after 1, 3 and 7 days,\nso you remember it.", async () => {
    if (!(await id("recall-modal").count())) { await id("menu-button").click(); await id("menu-recall").click(); }
    await id("recall-question").waitFor();
    const voice = page.getByRole("button", { name: /play voice/i });
    if (await voice.count()) await voice.first().click().catch(() => undefined);
    await wait(5000);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "public/pages/idgah/manifest.json"), "utf8"));
    const right = manifest.recall[0].options.find((o) => o.grade === 3);
    await page.getByText(right.text, { exact: false }).first().click();
    await wait(1000);
    await id("recall-submit").click();
    await wait(5000);
  });
} finally {
  await wait(500).catch(() => undefined);
  await cdp.send("Page.stopScreencast").catch(() => undefined);
}

// Soundtrack: one entry per stretch a sound was really playing.
const files = new Map();
const fileFor = async (src) => {
  if (files.has(src)) return files.get(src);
  const file = path.join(work, `s${files.size}${src.startsWith("blob:") ? ".webm" : ".wav"}`);
  const body = src.startsWith("blob:") ? blobs.get(src) : await (await context.request.get(src)).body();
  if (!body) return null;
  fs.writeFileSync(file, body);
  files.set(src, file);
  return file;
};
const stretches = [];
let open = null;
for (const e of sounds) {
  if (open && (e.kind === "on" || e.src === open.src)) { stretches.push({ ...open, to: e.at }); open = null; }
  if (e.kind === "on") open = { src: e.src, at: e.at, pos: e.pos };
}
if (open) stretches.push({ ...open, to: Date.now() });

// Caption cards are drawn by the browser with the app's own fonts.
const card = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await card.goto(`${base}/`, { waitUntil: "networkidle" });
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").trim().replace(/\n/g, "<br>");
const drawCard = async (file, title, text, centered) => {
  await card.evaluate(([t, x, c]) => {
    document.body.innerHTML = `<div style="position:fixed;inset:0;background:#f5ead6;display:flex;flex-direction:column;justify-content:center;${c ? "align-items:center;text-align:center" : "padding-left:860px"}"><h1 style="font:700 76px/1.15 Fraunces,serif;color:#7a1f2b;margin:0 0 32px">${t}</h1><p style="font:400 36px/1.5 'Noto Serif',Fraunces,serif;color:#3a2418;margin:0">${x}</p></div>`;
  }, [esc(title), esc(text), centered]);
  await card.waitForTimeout(150);
  await card.screenshot({ path: file });
};
const parts = [];
for (const [i, c] of clips.entries()) {
  const own = frames.filter((f) => f.at >= c.from && f.at <= c.to);
  const before = frames.filter((f) => f.at < c.from).at(-1);
  if (before) own.unshift({ ...before, at: c.from });
  const list = path.join(work, `l${i}.txt`);
  fs.writeFileSync(list, own.map((f, k) => `file '${f.file}'\nduration ${(((own[k + 1]?.at ?? c.to) - f.at) / 1000).toFixed(3)}`).join("\n") + `\nfile '${own.at(-1).file}'\n`);
  const png = path.join(work, `c${i}.png`);
  await drawCard(png, c.title, c.text, false);
  const seconds = (c.to - c.from) / 1000;
  const inputs = ["-loop", "1", "-i", png, "-f", "concat", "-safe", "0", "-i", list];
  const filters = ["[1:v]fps=30,scale=-2:1000[p];[0:v][p]overlay=300:40:shortest=0,format=yuv420p[v]"];
  const mixed = [];
  for (const s of stretches) {
    const from = Math.max(s.at, c.from), to = Math.min(s.to, c.to);
    if (to - from < 60) continue;
    const file = await fileFor(s.src);
    if (!file) continue;
    const n = 2 + mixed.length;
    inputs.push("-i", file);
    const skip = s.pos + (from - s.at) / 1000;
    filters.push(`[${n}:a]atrim=start=${skip.toFixed(3)}:duration=${((to - from) / 1000).toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(from - c.from)}:all=1[a${n}]`);
    mixed.push(`[a${n}]`);
  }
  if (c.title === "That one is you.") {
    inputs.push("-i", path.resolve(reader));
    const n = 2 + mixed.length;
    filters.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=1600:all=1[a${n}]`);
    mixed.push(`[a${n}]`);
  }
  inputs.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
  mixed.push(`[${2 + mixed.length}:a]`);
  filters.push(`${mixed.join("")}amix=inputs=${mixed.length}:duration=longest:normalize=0[a]`);
  const part = path.join(work, `p${i}.mp4`);
  sh("ffmpeg", ["-y", ...inputs, "-filter_complex", filters.join(";"), "-map", "[v]", "-map", "[a]", "-t", seconds.toFixed(3), "-r", "30", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", part]);
  parts.push(part);
}
const endPng = path.join(work, "end.png");
await drawCard(endPng, "You're in the book.", "kirdaar.applair.in\nHindi · Bengali · Tamil\nVoices, listening and reading by Sarvam AI", true);
const endPart = path.join(work, "end.mp4");
sh("ffmpeg", ["-y", "-loop", "1", "-i", endPng, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "5", "-r", "30", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "19", "-c:a", "aac", "-b:a", "160k", endPart]);
parts.push(endPart);
await browser.close();
const all = path.join(work, "all.txt");
fs.writeFileSync(all, parts.map((p) => `file '${p}'`).join("\n"));
fs.mkdirSync(path.dirname(out), { recursive: true });
sh("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", all, "-c", "copy", "-movflags", "+faststart", out]);
const total = Number(sh("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]));
console.log(`record-demo ok: ${out} ${total.toFixed(1)} s, ${fs.statSync(out).size} bytes, ${frames.length} frames, ${stretches.length} sounds`);
fs.rmSync(work, { recursive: true, force: true });
