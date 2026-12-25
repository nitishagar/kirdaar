import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");

// The full recording needs a running app with a Sarvam key and is made by hand; this guards its inputs.
describe("record-demo", () => {
  it("refuses to record without a reader's voice and a page photo", () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/record-demo.mjs")], { cwd: ROOT, encoding: "utf8", timeout: 30000 });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("--reader <wav> and --page <image> are required");
  });
});
