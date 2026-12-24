import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NODE = process.execPath;

function makeSubmissionFixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-sub-"));
  const write = (rel: string, content: string) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content); };
  write("README.md", "# Kirdaar\n\nA throwaway prototype on 23 Dec informed this fresh build.\n\nVoices, listening and reading by Sarvam AI.\n\n## Claims\n\n| Claim | Test |\n|---|---|\n| gate | `a.test.ts::works` |\n");
  for (const f of ["CREDITS.md", "PRIVACY.md", "LICENSE", "docs/CONTRACTS.md", "docs/DEVICE_QA.md", "docs/VIDEO_SCRIPT.md", "docs/SUBMISSION.md", "docs/POSTS.md", "docs/FEEDBACK.md", ".github/FUNDING.yml"]) write(f, "ok\n");
  write("package.json", JSON.stringify({ scripts: Object.fromEntries(["build", "gate", "test:unit", "test:e2e", "test:live", "db:migrate", "deploy:gated", "smoke", "check:secrets", "check:history", "check:commits", "check:claims", "check:sources", "check:pages"].map((k) => [k, "true"])) }));
  write("a.test.ts", "it('works', () => {});\n");
  write("scripts/check-secrets.mjs", "console.log('no secrets found');\n");
  write("scripts/check-pages.mjs", "console.log('check:pages ok');\n");
  for (const id of ["idgah", "kabuliwala", "kalki"]) {
    const audio = `public/pages/${id}/audio/line.wav`;
    write(audio, "RIFF....WAVE");
    const segments = Array.from({ length: 10 }, (_, i) => ({ id: i, text: "x", audio: `/pages/${id}/audio/line.wav`, words: [{ i: 0, anchor: "saaras" }], meaning: "m" }));
    write(`public/pages/${id}/manifest.json`, JSON.stringify({
      version: 1, timingVersion: 2, provider: "sarvam", model: "bulbul:v4-flash", placeholderAudio: false,
      credits: { author: "A", authorDeathYear: 1930, sourceUrl: "https://example.test/wiki/x", licence: "Public domain", work: "W" },
      segments, recall: [{ id: "q", options: [{ text: "a", grade: 3 }, { text: "b", grade: 0 }, { text: "c", grade: 0 }] }],
    }));
  }
  return dir;
}

describe("submission check", () => {
  it("passes the local check on the actual repo", () => {
    const r = spawnSync(NODE, [path.join(ROOT, "scripts/check-submission.mjs"), "--local"], { cwd: ROOT, encoding: "utf8" });
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain("check:submission passed (local)");
  });
  it("passes on a complete local submission fixture", () => {
    const dir = makeSubmissionFixture();
    const r = spawnSync(NODE, [path.join(ROOT, "scripts/check-submission.mjs"), "--local", "--root", dir], { encoding: "utf8" });
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain("check:submission passed (local)");
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("fails on a placeholder/missing submission fixture", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-sub-"));
    fs.writeFileSync(path.join(dir, "README.md"), "# x\n");
    const r = spawnSync(NODE, [path.join(ROOT, "scripts/check-submission.mjs"), "--local", "--root", dir], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
