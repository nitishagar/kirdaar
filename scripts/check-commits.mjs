#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";

const args = process.argv.slice(2);
const valueOf = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
const root = path.resolve(valueOf("--root", path.resolve(import.meta.dirname, "..")));
const windowStart = Date.parse(valueOf("--start", "2026-12-25T00:00:00+05:30"));
const windowEnd = Date.parse(valueOf("--end", "2026-12-30T00:00:00+05:30"));
const finalMode = args.includes("--final");
const requireDaysArg = valueOf("--require-days", "");
const BUILD_DAYS = ["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"];
const IST_OFFSET = 5.5 * 60 * 60 * 1000;
const istDay = (sec) => new Date(sec * 1000 + IST_OFFSET).toISOString().slice(0, 10);
const todayIst = () => istDay(Math.floor(Date.now() / 1000));
const git = (...a) => spawnSync("git", ["-C", root, ...a], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });

const count = git("rev-list", "--count", "--all");
if (count.status !== 0 || !Number((count.stdout || "0").trim())) {
  console.log("check:commits failed: no commits");
  process.exit(1);
}
let requiredDays = [];
if (finalMode) requiredDays = BUILD_DAYS;
else if (requireDaysArg) requiredDays = requireDaysArg.split(",").map((s) => s.trim()).filter(Boolean);
else if (valueOf("--start", "") === "" && valueOf("--end", "") === "") {
  requiredDays = BUILD_DAYS.filter((d) => d < todayIst());
}
const log = git("log", "--all", "--format=%H%x09%at%x09%ct%x09%P%x09%s");
const problems = [];
const codeDays = new Set();
let commits = 0;
for (const line of (log.stdout || "").trim().split("\n")) {
  if (!line.trim()) continue;
  const [hash, atRaw, ctRaw, parentsRaw, subject] = line.split("\t");
  commits++;
  const at = Number(atRaw), ct = Number(ctRaw);
  const short = hash.slice(0, 7);
  if (!Number.isFinite(at) || !Number.isFinite(ct)) { problems.push(`${short}: bad timestamps`); continue; }
  if (Math.abs(at - ct) > 300) problems.push(`${short}: author/committer time differs by more than 5 minutes`);
  if (at < windowStart / 1000 || at >= windowEnd / 1000 || ct < windowStart / 1000 || ct >= windowEnd / 1000) {
    problems.push(`${short}: outside the commit window (${new Date(at * 1000).toISOString()})`);
  }
  const parents = (parentsRaw || "").trim().split(/\s+/).filter(Boolean);
  if (parents.length > 1) { problems.push(`${short}: merge commit (${subject})`); continue; }
  const changed = git("diff-tree", "--root", "--no-commit-id", "--name-only", "-r", hash);
  const files = (changed.stdout || "").trim().split("\n").filter(Boolean);
  if (!files.length) { problems.push(`${short}: empty commit (${subject})`); continue; }
  if (files.some((f) => !f.startsWith("docs/") && !f.startsWith("thoughts/"))) codeDays.add(istDay(at));
}
for (const day of requiredDays) {
  if (!codeDays.has(day)) problems.push(`missing build day ${day}: no non-empty code commit`);
}
if (problems.length) {
  for (const p of problems) console.log("COMMIT:", p);
  console.log(`check:commits failed: ${problems.length} finding(s)`);
  process.exit(1);
}
console.log(`check:commits clean: ${commits} non-empty commit(s) inside the window`);
