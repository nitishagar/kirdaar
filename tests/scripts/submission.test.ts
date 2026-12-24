import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NODE = process.execPath;

describe("submission check", () => {
  it("passes local check on the repo", () => {
    const r = spawnSync(NODE, [path.join(ROOT, "scripts/check-submission.mjs"), "--local"], { cwd: ROOT, encoding: "utf8" });
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain("check:submission passed (local)");
  });
  it("fails on a placeholder/missing submission fixture", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-sub-"));
    fs.writeFileSync(path.join(dir, "README.md"), "# x\n");
    const r = spawnSync(NODE, [path.join(ROOT, "scripts/check-submission.mjs"), "--local", "--root", dir], { cwd: ROOT, encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
