#!/usr/bin/env node
// Open the site to everyone, as two Workers from this one repo:
//   kirdaar      pages, art and bundled voices from the edge nearest the reader; passes /api on
//   kirdaar-api  the API, placed beside the database; it has no address of its own
// One placed Worker would send every page and script through the database's region too.
// kirdaar-api needs its key once: npx wrangler secret put SARVAM_API_KEY --name kirdaar-api
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
export function publicConfigs(source) {
  const base = JSON.parse(source);
  if (JSON.stringify(base.assets?.run_worker_first) !== '["/*"]' || base.vars?.PUBLIC_ACCESS !== "off") throw new Error("wrangler.jsonc no longer has the gated settings this script opens");
  const { assets, placement, d1_databases, kv_namespaces, vars, routes, ...shared } = base;
  return {
    api: { ...shared, name: "kirdaar-api", workers_dev: false, preview_urls: false, placement, d1_databases, kv_namespaces, vars: { ...vars, PUBLIC_ACCESS: "on" } },
    front: { ...shared, main: "src/server/front.ts", assets: { ...assets, run_worker_first: ["/api/*", "/robots.txt"] }, services: [{ binding: "API", service: "kirdaar-api" }], routes },
  };
}
if (process.argv[1] === import.meta.filename) {
  if (!process.argv.includes("--yes")) { console.log("This makes the site public. Run again with --yes."); process.exit(1); }
  const run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } }); if (r.status !== 0) throw new Error(`${cmd} ${args[0]} failed`); };
  const configs = publicConfigs(fs.readFileSync(path.join(root, "wrangler.jsonc"), "utf8"));
  const deploy = (name) => {
    const file = `wrangler.public-${name}.jsonc`;
    fs.writeFileSync(path.join(root, file), JSON.stringify(configs[name], null, 2));
    try { run("npm", ["exec", "--", "wrangler", "deploy", "--config", file]); } finally { fs.rmSync(path.join(root, file), { force: true }); }
  };
  run("npm", ["run", "build"]);
  run("node", ["scripts/db-migrate.mjs", "--remote", "--yes"]);
  deploy("api");
  if (!process.argv.includes("--api-only")) deploy("front");
}
