#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
run("npm", ["run", "build"]);
const fixtureSource = path.join(root, "tests/fixtures/pages/idgah");
const fixtureTarget = path.join(root, "dist/client/fixture/idgah");
fs.mkdirSync(fixtureTarget, { recursive: true });
fs.cpSync(fixtureSource, fixtureTarget, { recursive: true });
const wrangler = path.join(root, "node_modules", ".bin", "wrangler");
for (const state of ["", ".wrangler/gate-state", ".wrangler/upload-state", ".wrangler/smoke-state", ".wrangler/cap-state"]) {
  fs.rmSync(path.join(root, state || ".wrangler/state"), { recursive: true, force: true });
  const args = ["d1", "migrations", "apply", "DB", "--local", "--config", "wrangler.jsonc", "-y"];
  if (state) args.push("--persist-to", state);
  run(wrangler, args);
}
console.log("e2e-setup: build + fixture + local migrations ready");
