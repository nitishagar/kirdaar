#!/usr/bin/env node
// Build, migrate remote D1, deploy with PUBLIC_ACCESS=off. Run only by owner/autopilot.
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
function run(cmd, args, env = {}) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
run("npm", ["run", "build"]);
run("node", ["scripts/db-migrate.mjs", "--remote", "--yes"]);
run("npm", ["exec", "--", "wrangler", "deploy", "--var", "PUBLIC_ACCESS:off"], { WRANGLER_SEND_METRICS: "false" });
