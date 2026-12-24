import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NODE = process.execPath;

describe("demo recording", () => {
  it("produces a non-zero-length mp4 from the local app", () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-demo-test-")), "demo.mp4");
    const r = spawnSync(NODE, [path.join(ROOT, "scripts/record-demo.mjs"), "--out", out], { cwd: ROOT, encoding: "utf8", timeout: 110000 });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(fs.existsSync(out)).toBe(true);
    expect(fs.statSync(out).size).toBeGreaterThan(1000);
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  }, 120000);
});
