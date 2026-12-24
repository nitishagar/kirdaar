import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NODE = process.execPath;

function fixture(readme: string, report: (dir: string) => unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-claims-"));
  fs.writeFileSync(path.join(dir, "README.md"), readme);
  fs.mkdirSync(path.join(dir, ".reports"));
  fs.writeFileSync(path.join(dir, ".reports/unit.json"), JSON.stringify(report(dir)));
  fs.writeFileSync(path.join(dir, "sample.test.ts"), "it('x', () => {});\n");
  return dir;
}
function run(root: string) {
  return spawnSync(NODE, [path.join(ROOT, "scripts/check-claims.mjs"), "--root", root], { encoding: "utf8" });
}
const readmeWith = (id: string) => `# X\n\n## Claims\n\n| Claim | Test |\n|---|---|\n| thing works | \`sample.test.ts::${id}\` |\n`;
const report = (status: string) => (dir: string) => ({ testResults: [{ name: path.join(dir, "sample.test.ts"), assertionResults: [{ title: "works", fullName: "works", status }] }] });

describe("claims check", () => {
  it("passes when the named test passed", () => {
    const dir = fixture(readmeWith("works"), report("passed"));
    const r = run(dir);
    expect(r.status, r.stdout).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("fails when the named test is absent", () => {
    const dir = fixture(readmeWith("missing"), report("passed"));
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/did not pass/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("fails when the named test failed", () => {
    const dir = fixture(readmeWith("works"), report("failed"));
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/did not pass/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
