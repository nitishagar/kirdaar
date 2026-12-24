#!/usr/bin/env node
// One command: check defaults -> typecheck -> lint -> unit -> e2e -> axe -> checks.
import { spawnSync } from "node:child_process";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const finalMode = process.argv.includes("--final");
fs.mkdirSync(path.join(root, ".reports"), { recursive: true });

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
    server.on("error", reject);
  });
}

function run(label, cmd, args, extraEnv = {}) {
  console.log(`\n== ${label}: ${cmd} ${args.join(" ")}`);
  const env = { ...process.env, ...extraEnv };
  delete env.SARVAM_API_KEY;
  delete env.LIVE;
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", env });
  if (r.status !== 0) {
    console.log(`gate failed at ${label} (exit ${r.status ?? 1})`);
    process.exit(r.status ?? 1);
  }
}

const port = await freePort();
console.log(`gate: free port ${port}; provider key is not required`);

run("check-gate", process.execPath, ["scripts/check-gate.mjs"], { KIRDAAR_TEST_FAKE: "1" });
run("typecheck", "npm", ["run", "typecheck"]);
run("lint", "npm", ["run", "lint"]);
run("unit", "npm", ["run", "test:unit"], { TEAMCITY_VERSION: "" });
run("e2e", "npm", ["run", "test:e2e"], { KIRDAAR_PORT: String(port) });
const axePort = await freePort();
run("axe", "npm", ["run", "test:axe"], { KIRDAAR_PORT: String(axePort) });
run("check:secrets", "npm", ["run", "check:secrets"]);
run("check:commits", "npm", ["run", "check:commits", "--", ...(finalMode ? ["--final"] : [])]);
run("check:history", "npm", ["run", "check:history"]);
run("check:claims", "npm", ["run", "check:claims"]);
run("check:sources", "npm", ["run", "check:sources"]);
run("check:pages", "npm", ["run", "check:pages"]);
console.log("\ngate passed");
