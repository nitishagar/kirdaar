#!/usr/bin/env node
// Open the site to everyone. Pages, art and bundled voices are served straight from the nearest edge; only the API runs the Worker.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
export function publicConfig(source) {
  const gated = '"run_worker_first": ["/*"]';
  if (!source.includes(gated) || !source.includes('"PUBLIC_ACCESS": "off"')) throw new Error("wrangler.jsonc no longer has the gated settings this script opens");
  return source.replace(gated, '"run_worker_first": ["/api/*", "/robots.txt"]').replace('"PUBLIC_ACCESS": "off"', '"PUBLIC_ACCESS": "on"');
}
if (process.argv[1] === import.meta.filename) {
  if (!process.argv.includes("--yes")) { console.log("This makes the site public. Run again with --yes."); process.exit(1); }
  const config = path.join(root, "wrangler.public.jsonc");
  const run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } }); if (r.status !== 0) throw new Error(`${cmd} ${args[0]} failed`); };
  fs.writeFileSync(config, publicConfig(fs.readFileSync(path.join(root, "wrangler.jsonc"), "utf8")));
  try {
    run("npm", ["run", "build"]);
    run("node", ["scripts/db-migrate.mjs", "--remote", "--yes"]);
    run("npm", ["exec", "--", "wrangler", "deploy", "--config", "wrangler.public.jsonc"]);
  } finally { fs.rmSync(config, { force: true }); }
}
