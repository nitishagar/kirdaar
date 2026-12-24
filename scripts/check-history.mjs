#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";

const args = process.argv.slice(2);
const valueOf = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
const root = path.resolve(valueOf("--root", path.resolve(import.meta.dirname, "..")));
const git = (...a) => spawnSync("git", ["-C", root, ...a], { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
const head = git("rev-parse", "--verify", "HEAD");
if (head.status !== 0) { console.log("check:history: no commits yet"); process.exit(0); }
const diff = git("log", "-p", "--all", "--full-history", "--no-color", "--binary");
if (diff.status !== 0) { console.log("check:history failed: could not read history"); process.exit(1); }
const secretPatterns = [
  /cfat_[A-Za-z0-9_-]{20,}/,
  /oc_sk_[A-Za-z0-9_-]{16,}/,
  /gho_[A-Za-z0-9]{20,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /sk-[A-Za-z0-9]{32,}/,
];
let findings = 0;
for (const pattern of secretPatterns) {
  if (pattern.test(diff.stdout)) {
    console.log(`SECRET in git history matching ${pattern.source.slice(0, 18)}...`);
    findings++;
  }
}
if (/^diff --git a\/thoughts\/|^\+\+\+ b\/thoughts\//m.test(diff.stdout)) {
  console.log("thoughts/ appeared in git history");
  findings++;
}
if (findings) { console.log(`check:history failed: ${findings} finding(s)`); process.exit(1); }
console.log("check:history clean: no secrets and no thoughts/ in history");
