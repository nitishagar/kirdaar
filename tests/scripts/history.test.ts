import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NODE = process.execPath;

function git(cwd: string, args: string[]) {
  const r = spawnSync("git", args, {
    cwd, encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" },
  });
  if (r.status !== 0) throw new Error(r.stderr);
}
function run(root: string) {
  return spawnSync(NODE, [path.join(ROOT, "scripts/check-history.mjs"), "--root", root], { encoding: "utf8" });
}

describe("history scan", () => {
  it("passes clean history and fails a planted thoughts/ path or secret", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-history-"));
    git(dir, ["init", "-q"]);
    fs.writeFileSync(path.join(dir, "a.txt"), "hello\n");
    git(dir, ["add", "."]);
    git(dir, ["commit", "-q", "-m", "clean"]);
    expect(run(dir).status).toBe(0);
    fs.mkdirSync(path.join(dir, "thoughts"));
    fs.writeFileSync(path.join(dir, "thoughts/x.md"), "notes\n");
    git(dir, ["add", "."]);
    git(dir, ["commit", "-q", "-m", "thoughts"]);
    const bad = run(dir);
    expect(bad.status).toBe(1);
    expect(bad.stdout).toMatch(/thoughts\/ appeared/);
    fs.rmSync(dir, { recursive: true, force: true });

    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-history2-"));
    git(dir2, ["init", "-q"]);
    fs.writeFileSync(path.join(dir2, "a.txt"), "token = cfat_" + "A".repeat(28) + "\n");
    git(dir2, ["add", "."]);
    git(dir2, ["commit", "-q", "-m", "leak"]);
    const leak = run(dir2);
    expect(leak.status).toBe(1);
    expect(leak.stdout).toMatch(/SECRET/);
    fs.rmSync(dir2, { recursive: true, force: true });
  });
  it("check:secrets is clean on the tree and catches a planted leak by name", () => {
    const clean = spawnSync(NODE, [path.join(ROOT, "scripts/check-secrets.mjs")], { encoding: "utf8" });
    expect(clean.status, clean.stdout).toBe(0);
    expect(clean.stdout).toContain("no secrets found");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-secret-"));
    fs.writeFileSync(path.join(dir, "leak.txt"), `token = cfat_${"A".repeat(28)}\n`);
    const bad = spawnSync(NODE, [path.join(ROOT, "scripts/check-secrets.mjs"), "--root", dir], { encoding: "utf8" });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain("leak.txt");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
