#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const rArg = args.indexOf("--root");
const root = path.resolve(rArg >= 0 ? args[rArg + 1] : path.resolve(import.meta.dirname, ".."));
const local = args.includes("--local") || rArg >= 0;
const issues = [];
const ok = [];
const check = (name, cond, detail = "") => { if (cond) ok.push(name); else issues.push(`${name}${detail ? `: ${detail}` : ""}`); };

for (const f of ["README.md", "CREDITS.md", "PRIVACY.md", "LICENSE", "docs/CONTRACTS.md", "docs/DEVICE_QA.md", "docs/VIDEO_SCRIPT.md", "docs/SUBMISSION.md", "docs/POSTS.md", "docs/FEEDBACK.md", ".github/FUNDING.yml"]) {
  check(f, fs.existsSync(path.join(root, f)));
}
const readme = fs.existsSync(path.join(root, "README.md")) ? fs.readFileSync(path.join(root, "README.md"), "utf8") : "";
check("README discloses prototype", /prototype.*23 Dec|23 Dec.*prototype/i.test(readme));
check("README claims section", /## Claims\s*\n[\s\S]*\|/.test(readme));
check("README provider line", readme.includes("Voices, listening and reading by Sarvam AI"));
check("README no stale count", !/\b\d+\s+passed\b/i.test(readme));

const ids = ["idgah", "kabuliwala", "kalki"];
let shipped = 0;
for (const id of ids) {
  const p = path.join(root, "public/pages", id, "manifest.json");
  if (!fs.existsSync(p)) { check(`manifest ${id}`, false, "missing"); continue; }
  const m = JSON.parse(fs.readFileSync(p, "utf8"));
  shipped++;
  check(`manifest ${id} version`, m.version === 1 && m.timingVersion === 2);
  check(`manifest ${id} provider`, m.provider === "sarvam" && m.model === "bulbul:v4-flash");
  check(`manifest ${id} not placeholder`, m.placeholderAudio === false);
  check(`manifest ${id} credits`, !!(m.credits && m.credits.author && m.credits.sourceUrl && m.credits.licence && m.credits.authorDeathYear > 1900));
  check(`manifest ${id} segments`, Array.isArray(m.segments) && m.segments.length >= 10);
  check(`manifest ${id} recall`, Array.isArray(m.recall) && m.recall.length >= 1 && m.recall.every((r) => r.options?.length === 3 && r.options.filter((o) => o.grade === 3).length === 1));
  check(`manifest ${id} audio files`, m.segments.every((s) => fs.existsSync(path.join(root, "public", s.audio.replace(/^\//, "")))));
}
check("exactly three shipped plays", shipped === 3, `found ${shipped}`);

const pkgPath = path.join(root, "package.json");
const pkg = fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, "utf8")) : { scripts: {} };
for (const script of ["build", "gate", "test:unit", "test:e2e", "test:live", "db:migrate", "deploy:gated", "smoke", "check:secrets", "check:history", "check:commits", "check:claims", "check:sources", "check:pages"]) {
  check(`script ${script}`, !!pkg.scripts?.[script]);
}
const git = (...a) => spawnSync("git", ["-C", root, ...a], { encoding: "utf8" });
const trackedThoughts = git("ls-files", "thoughts");
check("thoughts/ not committed", trackedThoughts.status === 0 ? !(trackedThoughts.stdout || "").trim() : !fs.existsSync(path.join(root, "thoughts")));
const secrets = spawnSync(process.execPath, [path.join(root, "scripts/check-secrets.mjs"), "--root", root], { encoding: "utf8" });
check("secrets scan clean", secrets.status === 0 && secrets.stdout.includes("no secrets found"));
if (local) {
  const claims = spawnSync(process.execPath, [path.join(root, "scripts/check-claims.mjs"), "--root", root], { encoding: "utf8" });
  if (fs.existsSync(path.join(root, ".reports/unit.json")) && fs.existsSync(path.join(root, ".reports/e2e.json"))) check("claims map valid", claims.status === 0, claims.stdout.slice(0, 200));
  const pages = spawnSync(process.execPath, [path.join(root, "scripts/check-pages.mjs"), "--root", root], { encoding: "utf8" });
  check("check:pages clean", pages.status === 0, pages.stdout.slice(0, 200));
}
for (const name of ok) console.log(`ok   ${name}`);
for (const bad of issues) console.log(`FAIL ${bad}`);
if (issues.length) { console.log(`check:submission failed: ${issues.length} item(s)`); process.exit(1); }
console.log(`check:submission passed (${local ? "local" : "live"}): ${ok.length} checks`);
