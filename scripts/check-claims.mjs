#!/usr/bin/env node
// Verify every README claim maps to a test that exists and passed in the latest JSON reports.
import fs from "node:fs";
import path from "node:path";

const rArg = process.argv.indexOf("--root");
const root = path.resolve(rArg >= 0 ? process.argv[rArg + 1] : path.resolve(import.meta.dirname, ".."));
const readmePath = path.join(root, "README.md");
const findings = [];
if (!fs.existsSync(readmePath)) {
  console.log("check:claims failed: README.md missing");
  process.exit(1);
}
const readme = fs.readFileSync(readmePath, "utf8");
if (/\b\d+\s+(?:passed|tests?)\b/i.test(readme)) {
  for (const line of readme.split("\n")) {
    if (/\b\d+\s+(?:passed|tests?)\b/i.test(line)) {
      // A claims table may quote a command; bare test counts are forbidden.
      if (!line.trim().startsWith("|") && !line.includes("`")) findings.push(`hardcoded test count in README: ${line.trim().slice(0, 80)}`);
    }
  }
}
const tableMatch = readme.match(/## Claims\s*\n([\s\S]*?)(?=\n## |\n# |$)/);
if (!tableMatch) {
  console.log("check:claims failed: README has no ## Claims section");
  process.exit(1);
}
const rows = tableMatch[1].split("\n").filter((l) => l.trim().startsWith("|") && !/^\|\s*-+/.test(l));
const headers = rows.shift()?.split("|").map((s) => s.trim()) ?? [];
if (!headers.includes("Claim") || !headers.includes("Test")) {
  console.log("check:claims failed: Claims table needs Claim and Test columns");
  process.exit(1);
}
const claimIdx = headers.indexOf("Claim");
const testIdx = headers.indexOf("Test");
const passedIds = new Set();
function loadVitest(file) {
  if (!fs.existsSync(file)) return false;
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const fileResult of json.testResults ?? []) {
    const rel = path.relative(root, fileResult.name || "").replaceAll("\\", "/");
    for (const a of fileResult.assertionResults ?? []) {
      if (a.status === "passed") {
        passedIds.add(`${rel}::${a.fullName || a.title}`);
        passedIds.add(`${rel}::${a.title}`);
      }
    }
  }
  return true;
}
function loadPlaywright(file) {
  if (!fs.existsSync(file)) return false;
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  const visit = (suite, fileBase, prefix) => {
    const file = suite.file || fileBase;
    const titlePart = suite.title && !/\.(spec|test)\.[cm]?[jt]sx?$/.test(suite.title) ? [suite.title] : [];
    const titles = [...prefix, ...titlePart];
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        if (test.results?.some((r) => r.status === "passed")) {
          const rel = path.relative(root, path.join(json.config?.rootDir || root, suite.file || file || "")).replaceAll("\\", "/");
          passedIds.add(`${rel}::${spec.title}`);
          if (titles.length) passedIds.add(`${rel}::${titles.join(" ")} ${spec.title}`);
          passedIds.add(`${rel}::${spec.title} [${test.projectName}]`);
        }
      }
    }
    for (const child of suite.suites ?? []) visit(child, file, titles);
  };
  for (const suite of json.suites ?? []) visit(suite, "", []);
  return true;
}
const haveUnit = loadVitest(path.join(root, ".reports/unit.json"));
const haveE2e = loadPlaywright(path.join(root, ".reports/e2e.json"));
if (rows.length === 0) findings.push("Claims table is empty");
for (const row of rows) {
  const cols = row.split("|").map((s) => s.trim());
  const claim = cols[claimIdx];
  const test = cols[testIdx]?.replace(/`/g, "");
  if (!test) { findings.push(`claim has no test id: ${claim}`); continue; }
  const [file, title] = test.split("::");
  if (!fs.existsSync(path.join(root, file))) { findings.push(`claim test file missing: ${file}`); continue; }
  if (title && (haveUnit || haveE2e)) {
    const exact = passedIds.has(`${file}::${title}`);
    if (!exact) findings.push(`claim test did not pass in reports: ${test}`);
  } else if (!haveUnit && !haveE2e) {
    findings.push(`no test reports present to verify claim: ${test}`);
  }
}
if (findings.length) {
  for (const f of findings) console.log(`CLAIM: ${f}`);
  console.log(`check:claims failed: ${findings.length} finding(s)`);
  process.exit(1);
}
console.log(`check:claims ok: ${rows.length} claim(s) map to passing tests`);
