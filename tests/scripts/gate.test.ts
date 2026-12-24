import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NODE = process.execPath;
const STEPS = ["typecheck", "lint", "unit", "e2e", "test:axe", "check:secrets", "check:commits", "check:history", "check:claims", "check:sources", "check:pages"];

function fixtureRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-gate-"));
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".reports"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "scripts/gate.mjs"), path.join(dir, "scripts/gate.mjs"));
  fs.writeFileSync(path.join(dir, "scripts/check-gate.mjs"), "console.log('check:gate ok'); if (process.env.FAIL_CHECK_GATE) process.exit(1);\n");
  fs.writeFileSync(path.join(dir, "scripts/stub.mjs"), `
import fs from "node:fs";
const label = process.argv[2];
console.log("stub", label);
if (process.env["FAIL_" + label.replace(/[^a-z]/gi, "_")]) { console.error("failed", label); process.exit(1); }
`);
  const scripts: Record<string, string> = {};
  for (const step of STEPS) scripts[step] = `node scripts/stub.mjs ${step}`;
  scripts["test:e2e"] = `node scripts/stub.mjs e2e`;
  scripts["test:unit"] = `node scripts/stub.mjs unit`;
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "fixture", private: true, type: "module", scripts }, null, 2));
  return dir;
}

function runGate(dir: string, failStep?: string) {
  const env: Record<string, string> = { ...process.env as Record<string, string> };
  if (failStep === "check_gate") env.FAIL_CHECK_GATE = "1";
  else if (failStep) env[`FAIL_${failStep.replace(/[^a-z]/gi, "_")}`] = "1";
  return spawnSync(NODE, [path.join(dir, "scripts/gate.mjs")], { cwd: dir, encoding: "utf8", env });
}

describe("gate script", () => {
  it("passes when every step passes", () => {
    const dir = fixtureRepo();
    const r = runGate(dir);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("gate passed");
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("passes --final through to check:commits", () => {
    const dir = fixtureRepo();
    const env: Record<string, string> = { ...process.env as Record<string, string> };
    const r = spawnSync(NODE, [path.join(dir, "scripts/gate.mjs"), "--final"], { cwd: dir, encoding: "utf8", env });
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain("check:commits: npm run check:commits -- --final");
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("fails at each named step", { timeout: 180000 }, () => {
    const dir = fixtureRepo();
    for (const step of ["check_gate", "typecheck", "lint", "unit", "e2e", "test_axe", "check_secrets", "check_commits", "check_history", "check_claims", "check_sources", "check_pages"]) {
      const r = runGate(dir, step);
      expect(r.status, `${step}: ${r.stdout}`).not.toBe(0);
      const label = step === "test_axe" ? "axe" : step === "unit" ? "unit" : step === "e2e" ? "e2e" : step.replace("_", "-").replace("-secrets", ":secrets").replace("-commits", ":commits").replace("-history", ":history").replace("-claims", ":claims").replace("-sources", ":sources").replace("-pages", ":pages");
      expect(r.stdout).toContain(`gate failed at ${label}`);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
