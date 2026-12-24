#!/usr/bin/env node
// Local wrangler dev server for tests. Uses built assets and local D1/KV state.
import { spawn } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const valueOf = (flag, fallback) => { const i = args.indexOf(`--${flag}`); return i >= 0 ? args[i + 1] : fallback; };
const port = valueOf("port", "8787");
const isPublic = valueOf("public", "on") === "on";
const password = valueOf("password", "testpass");
const state = valueOf("state", "");
const caps = valueOf("caps", "zero");
if (!["zero", "high"].includes(caps)) throw new Error(`--caps must be zero or high, got ${caps}`);
const capVars = caps === "high"
  ? ["DAILY_CAP_PAISE:100000", "TOTAL_CAP_PAISE:100000", "VISITOR_CAP_PAISE:100000"]
  : ["DAILY_CAP_PAISE:0", "TOTAL_CAP_PAISE:0", "VISITOR_CAP_PAISE:0"];
const vars = [
  `PUBLIC_ACCESS:${isPublic ? "on" : "off"}`,
  "SITE_USER:kirdaar",
  `SITE_PASSWORD:${password}`,
  "FAKE_SARVAM:on",
  ...capVars,
  "BUILD_VERSION:e2e",
  "IP_HASH_SALT:test-salt",
];
const command = ["dev", "--port", port, "--local", "--config", "wrangler.jsonc"];
if (state) command.push("--persist-to", state);
for (const v of vars) command.push("--var", v);
const bin = path.join(root, "node_modules", ".bin", "wrangler");
const child = spawn(bin, command, {
  cwd: root,
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
});
const stop = (sig) => { if (!child.killed) child.kill(sig || "SIGTERM"); };
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("SIGINT", () => stop("SIGINT"));
child.on("exit", (code) => process.exit(code ?? 0));
