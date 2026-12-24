#!/usr/bin/env node
// Records the real local flow with Playwright, then converts/trims with ffmpeg.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";

const root = path.resolve(import.meta.dirname, "..");
const outIndex = process.argv.indexOf("--out");
const outFile = path.resolve(outIndex >= 0 ? process.argv[outIndex + 1] : "docs/demo.mp4");
const ffmpeg = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
if (ffmpeg.status !== 0) { console.error("record-demo: ffmpeg is required but was not found"); process.exit(1); }
if (!fs.existsSync(path.join(root, "dist/client/index.html"))) {
  const setup = spawnSync(process.execPath, [path.join(root, "scripts/e2e-setup.mjs")], { cwd: root, stdio: "inherit" });
  if (setup.status !== 0) process.exit(setup.status ?? 1);
}
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => { const port = srv.address().port; srv.close(() => resolve(port)); });
    srv.on("error", reject);
  });
}
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["scripts/test-serve.mjs", "--port", String(port), "--public", "on", "--caps", "high"], { cwd: root, stdio: "ignore", env: { ...process.env, CI: "1" } });
const end = Date.now() + 60000;
while (Date.now() < end) {
  try { const r = await fetch(`${base}/api/health`); if (r.ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 400));
}
const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-demo-"));
let browser;
let code = 0;
try {
  browser = await chromium.launch({ args: ["--disable-audio-output", "--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } } });
  const page = await context.newPage();
  await page.goto(`${base}/`);
  await page.getByTestId("app-title").waitFor();
  await page.waitForTimeout(800);
  await page.getByTestId("story-idgah").click();
  await page.getByTestId("reader").waitFor();
  const start = page.getByTestId("start-play");
  if (await start.isVisible().catch(() => false)) await start.click().catch(() => undefined);
  await page.waitForTimeout(1200);
  await page.getByTestId("my-turn").click();
  await page.getByTestId("your-turn").waitFor();
  await page.waitForTimeout(1000);
  await page.getByTestId("tap-continue").click();
  await page.waitForTimeout(400);
  // Move to the scene end so the performance screen appears in the recording.
  for (let i = 0; i < 80; i++) {
    if (await page.getByTestId("performance").count()) break;
    const turn = page.getByTestId("tap-continue");
    if (await turn.isVisible().catch(() => false)) { await turn.click(); await page.waitForTimeout(80); continue; }
    await page.evaluate(() => document.querySelector('[data-testid="player-audio"]')?.dispatchEvent(new Event("ended")));
    await page.waitForTimeout(60);
  }
  await page.getByTestId("performance").waitFor();
  await page.waitForTimeout(1200);
  await page.getByTestId("perf-readon").click();
  await page.getByTestId("readon-text").waitFor();
  await page.waitForTimeout(1200);
  await page.goto(`${base}/read/idgah`);
  await page.getByTestId("menu-button").click();
  await page.getByTestId("menu-recall").click();
  await page.getByTestId("recall-question").waitFor();
  await page.waitForTimeout(1500);
  await context.close();
  const raw = fs.readdirSync(videoDir).filter((f) => f.endsWith(".webm")).map((f) => path.join(videoDir, f))[0];
  if (!raw) throw new Error("no recording produced");
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const convert = spawnSync("ffmpeg", ["-y", "-i", raw, "-t", "20", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", outFile], { encoding: "utf8" });
  if (convert.status !== 0) throw new Error(`ffmpeg failed: ${convert.stderr.slice(-200)}`);
  const size = fs.statSync(outFile).size;
  if (size <= 0) throw new Error("output video is empty");
  console.log(`record-demo ok: ${path.relative(root, outFile)} (${size} bytes)`);
} catch (err) {
  console.error(`record-demo failed: ${err.message}`);
  code = 1;
} finally {
  await browser?.close().catch(() => undefined);
  server.kill("SIGTERM");
  fs.rmSync(videoDir, { recursive: true, force: true });
}
process.exit(code);
