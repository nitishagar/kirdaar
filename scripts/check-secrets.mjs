#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const valueOf = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
const root = path.resolve(valueOf("--root", path.resolve(import.meta.dirname, "..")));
const patterns = [
  /cfat_[A-Za-z0-9_-]{20,}/g,
  /oc_sk_[A-Za-z0-9_-]{16,}/g,
  /gho_[A-Za-z0-9]{20,}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  /sk-[A-Za-z0-9]{32,}/g,
  /(?:SARVAM_API_KEY|CF_API_TOKEN)\s*[:=]\s*["']?([A-Za-z0-9_-]{16,})/g,
];
const skipDirs = new Set([".git", "node_modules", ".wrangler", "thoughts", "playwright-report", "test-results", "coverage", ".reports", ".cache"]);
const skipExt = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".woff2", ".ttf", ".wav", ".mp3", ".mp4", ".svg"]);
const skipNames = new Set([".dev.vars", ".env"]);

function* files(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) { if (!skipDirs.has(entry.name)) yield* files(path.join(dir, entry.name)); }
    else if (entry.isFile() && !skipNames.has(entry.name) && !skipExt.has(path.extname(entry.name).toLowerCase())) yield path.join(dir, entry.name);
  }
}

let findings = 0;
for (const file of files(root)) {
  if (fs.statSync(file).size > 3 * 1024 * 1024) continue;
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch { continue; }
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) {
      console.log(`SECRET in ${path.relative(root, file)}`);
      findings++;
    }
  }
}
if (findings) {
  console.log(`check:secrets failed: ${findings} file(s) look like secrets`);
  process.exit(1);
}
console.log("no secrets found");
