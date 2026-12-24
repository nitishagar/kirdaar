import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NODE = process.execPath;
const WINDOW_START = "2026-12-25T00:00:00+05:30";
const WINDOW_END = "2026-12-30T00:00:00+05:30";

function tmpRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-commits-"));
  git(dir, ["init", "-q"]);
  return dir;
}
function git(cwd: string, args: string[], date = "2026-12-25T10:00:00+05:30") {
  const r = spawnSync("git", args, {
    cwd, encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
}
function check(root: string, extra: string[] = []) {
  return spawnSync(NODE, [path.join(ROOT, "scripts/check-commits.mjs"), "--root", root, "--start", WINDOW_START, "--end", WINDOW_END, ...extra], { encoding: "utf8" });
}
function commitFile(dir: string, file: string, content: string, msg: string, date?: string) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), content);
  git(dir, ["add", "."]);
  git(dir, ["commit", "-q", "-m", msg], date);
}

describe("commit window checks", () => {
  it("passes a real commit inside the window on a required day", () => {
    const dir = tmpRepo();
    commitFile(dir, "src/a.ts", "export const a = 1;\n", "first");
    const r = check(dir, ["--require-days", "2026-12-25"]);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toMatch(/check:commits clean/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("fails a commit outside the window by one second", () => {
    const dir = tmpRepo();
    commitFile(dir, "src/a.ts", "x\n", "too early", "2026-12-24T23:59:59+05:30");
    const r = check(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/outside the commit window/);
    fs.rmSync(dir, { recursive: true, force: true });
    const late = tmpRepo();
    commitFile(late, "src/a.ts", "x\n", "too late", "2026-12-30T00:00:00+05:30");
    const r2 = check(late);
    expect(r2.status).toBe(1);
    expect(r2.stdout).toMatch(/outside the commit window/);
    fs.rmSync(late, { recursive: true, force: true });
  });
  it("fails empty commits and merge commits", () => {
    const dir = tmpRepo();
    commitFile(dir, "src/a.ts", "x\n", "first");
    git(dir, ["commit", "-q", "--allow-empty", "-m", "empty"]);
    const r = check(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/empty commit/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("fails a missing past build day", () => {
    const dir = tmpRepo();
    commitFile(dir, "src/a.ts", "x\n", "day25", "2026-12-25T10:00:00+05:30");
    const r = check(dir, ["--require-days", "2026-12-25,2026-12-26"]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/missing build day 2026-12-26/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
