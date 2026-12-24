#!/usr/bin/env node
// One real own-page upload against a local in-process server with the real Sarvam key.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import esbuild from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const dryRun = !args.includes("--live");
const capIndex = args.indexOf("--cap-paise");
const capPaise = capIndex >= 0 ? Number(args[capIndex + 1]) : 800;
const fixture = path.join(root, "tests/fixtures/upload/hi_page.png");
if (!fs.existsSync(fixture)) { console.error("fixture page image missing"); process.exit(1); }
if (dryRun) {
  const worst = 0.50 + 0.14 + 5.00 + 5.00 + 1.60;
  console.log(`dry run: fixture=${path.relative(root, fixture)} language=hi-IN cap=₹${(capPaise / 100).toFixed(2)}`);
  console.log(`worst-case 20-line 2,500-char page: Vision ₹0.50 + cast ₹0.14 + TTS ₹5.00 + translate ₹5.00 + Saaras ₹1.60 = ₹${worst.toFixed(2)} (visitor cap ₹15.00)`);
  console.log("zero provider calls (pass --live to run one real upload)");
  process.exit(0);
}
let key = process.env.SARVAM_API_KEY || "";
if (!key) {
  const file = path.join(os.homedir(), ".sarvam-key");
  if (fs.existsSync(file)) key = fs.readFileSync(file, "utf8").trim();
}
if (!key) { console.log("blocked: no Sarvam key found"); process.exit(2); }

const bundlePath = path.join(root, ".cache/live-upload-entry.mjs");
fs.mkdirSync(path.dirname(bundlePath), { recursive: true });
await esbuild.build({
  stdin: {
    contents: 'export { handleRequest } from "./src/server/app"; export { SqliteD1, MemoryKV } from "./tests/helpers/database";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true, platform: "node", format: "esm", outfile: bundlePath,
  external: ["node:sqlite", "node:fs", "node:path"],
  logLevel: "silent",
});
const mod = await import(`${pathToFileUrl(bundlePath)}?t=${Date.now()}`);
function pathToFileUrl(p) { return "file://" + p; }
const db = new mod.SqliteD1();
const kv = new mod.MemoryKV();
const env = {
  DB: db, AUDIO_CACHE: kv,
  ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
  PUBLIC_ACCESS: "on", FAKE_SARVAM: "off", SARVAM_API_KEY: key,
  DAILY_CAP_PAISE: "100000", TOTAL_CAP_PAISE: "100000", VISITOR_CAP_PAISE: "100000",
  BUILD_VERSION: "live-upload-check", IP_HASH_SALT: "live-upload-check",
};

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
    else if (v !== undefined) headers.set(k, v);
  }
  const request = new Request(`http://127.0.0.1${req.url}`, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
  });
  const response = await mod.handleRequest(request, env, undefined, {});
  res.statusCode = response.status;
  const cookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  response.headers.forEach((value, name) => { if (name !== "set-cookie") res.setHeader(name, value); });
  if (cookies.length) res.setHeader("set-cookie", cookies);
  res.end(Buffer.from(await response.arrayBuffer()));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cookie = "";
async function api(pathname, init = {}) {
  const headers = new Headers(init.headers);
  if (cookie) headers.set("cookie", cookie);
  const res = await fetch(`${base}${pathname}`, { ...init, headers });
  const setCookie = res.headers.getSetCookie?.()[0] || res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  return res;
}

let exitCode = 0;
try {
  const prof = await api("/api/profile");
  if (!prof.ok) throw new Error(`profile failed HTTP ${prof.status}`);
  const form = new FormData();
  form.set("image", new Blob([fs.readFileSync(fixture)], { type: "image/png" }), "page.png");
  form.set("language", "hi-IN");
  const parse = await api("/api/page/parse", { method: "POST", body: form });
  const parsed = await parse.json();
  if (parse.status === 402 || parsed.error === "CREDIT_EMPTY") {
    console.log("blocked: Sarvam credit is empty (HTTP 402)");
    exitCode = 2;
  } else if (!parse.ok) {
    throw new Error(`parse failed HTTP ${parse.status}: ${JSON.stringify(parsed)}`);
  } else {
    const jobId = parsed.jobId;
    let text = "";
    for (let i = 0; i < 18; i++) {
      if (i > 0) await sleep(5000);
      const poll = await api(`/api/page/parse/${encodeURIComponent(jobId)}`);
      const pj = await poll.json();
      if (poll.status === 402 || pj.error === "CREDIT_EMPTY") { console.log("blocked: Sarvam credit is empty (HTTP 402)"); exitCode = 2; break; }
      if (!poll.ok) throw new Error(`poll failed HTTP ${poll.status}: ${JSON.stringify(pj)}`);
      if (pj.status === "completed") { text = pj.text; break; }
      if (pj.status === "failed") throw new Error(`parse job failed: ${pj.message}`);
    }
    if (exitCode === 2) { /* blocked handled */ }
    else if (!text) throw new Error("parse job did not complete in 90 s");
    else {
      const parsedChars = Array.from(text).length;
      const preflightRemaining = (parsedChars / 1000) * 2 + (parsedChars / 1000) * 2 + (parsedChars / 13 / 60) * 0.49;
      const preflightTotal = 0.50 + 0.07 + preflightRemaining;
      if (preflightTotal > capPaise / 100) {
        console.error(`STOPPED before voicing: preflight estimate ₹${preflightTotal.toFixed(2)} exceeds cap ₹${(capPaise / 100).toFixed(2)} (Vision ₹0.50 already spent)`);
        exitCode = 1;
        throw new Error("cap stop");
      }
      const castRes = await api("/api/page/cast", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId }) });
      const cast = await castRes.json();
      if (!castRes.ok) throw new Error(`cast failed HTTP ${castRes.status}: ${JSON.stringify(cast)}`);
      const lines = [];
      const breakdown = [`Vision ₹0.50`, `cast ₹0.07`];
      let running = 0.50 + 0.07;
      for (let i = 0; i < cast.segments.length; i++) {
        const lineRes = await api("/api/page/line", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId, index: i }) });
        const line = await lineRes.json();
        if (!lineRes.ok) throw new Error(`line ${i} failed HTTP ${lineRes.status}: ${JSON.stringify(line)}`);
        const audioRes = await api(line.audio);
        if (!audioRes.ok) throw new Error(`audio ${i} HTTP ${audioRes.status}`);
        const bytes = (await audioRes.arrayBuffer()).byteLength;
        if (bytes < 1000) throw new Error(`audio ${i} too small`);
        const chars = Array.from(cast.segments[i].text).length;
        const lineTts = (chars / 1000) * 2;
        const lineTr = (chars / 1000) * 2;
        const lineStt = (line.durationMs / 1000 / 60) * 0.49;
        running += lineTts + lineTr + lineStt;
        breakdown.push(`line ${i + 1}: TTS ₹${lineTts.toFixed(2)} + translate ₹${lineTr.toFixed(2)} + Saaras ₹${lineStt.toFixed(2)} (${chars} chars, ${line.durationMs} ms)`);
        if (running > capPaise / 100) {
          console.error(`STOPPED after line ${i + 1}: spend ₹${running.toFixed(2)} exceeds cap ₹${(capPaise / 100).toFixed(2)}; remaining lines not requested`);
          exitCode = 1;
          throw new Error("cap stop");
        }
        lines.push({ ...line, text: cast.segments[i].text, bytes });
      }
      const urls = new Set(lines.map((l) => l.audio));
      if (urls.size !== lines.length) throw new Error("audio URLs are not distinct per line");
      if (lines.some((l) => !l.meaning)) throw new Error("a line is missing its English meaning");
      const totalChars = lines.reduce((n, l) => n + Array.from(l.text).length, 0);
      const totalMs = lines.reduce((n, l) => n + l.durationMs, 0);
      const vision = 0.50, castCost = 0.07;
      const tts = (totalChars / 1000) * 2;
      const translate = (totalChars / 1000) * 2;
      const timings = (totalMs / 1000 / 60) * 0.49;
      const spend = vision + castCost + tts + translate + timings;
      const timed = lines.filter((l) => l.timings).length;
      console.log(`live upload ok: ${lines.length} segment(s), ${text.length} chars, ${urls.size} distinct audio URLs, ${timed}/${lines.length} with Saaras timings`);
      for (const row of breakdown) console.log(`  ${row}`);
      console.log(`spend ₹${spend.toFixed(2)} = Vision ₹${vision.toFixed(2)} + cast ₹${castCost.toFixed(2)} + TTS ₹${tts.toFixed(2)} + translate ₹${translate.toFixed(2)} + Saaras ₹${timings.toFixed(2)} (cap ₹${(capPaise / 100).toFixed(2)}). This is the estimated provider-billed cost at documented rates, not the ledger reserve upper bound.`);
      if (spend > capPaise / 100) {
        console.error(`spend ₹${spend.toFixed(2)} exceeded cap ₹${(capPaise / 100).toFixed(2)}`);
        exitCode = 1;
      } else {
        const logLine = `- ${new Date().toISOString()} live-upload-check provider-estimate ₹${spend.toFixed(2)} ≤ ₹${(capPaise / 100).toFixed(2)}: ${lines.length} segments; ${breakdown.join("; ")}\n`;
        fs.appendFileSync(path.join(root, "docs/LIVE_SPEND.md"), logLine);
      }
    }
  }
} catch (err) {
  if (err.message !== "cap stop") console.error(`live upload check failed: ${err.message}`);
  exitCode = 1;
} finally {
  server.close();
}
process.exit(exitCode);
