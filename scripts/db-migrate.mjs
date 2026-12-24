#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const remote = process.argv.includes("--remote");
const bin = path.join(root, "node_modules", ".bin", "wrangler");
const args = ["d1", "migrations", "apply", "DB", remote ? "--remote" : "--local", "--config", "wrangler.jsonc"];
if (process.argv.includes("--yes")) args.push("-y");
const r = spawnSync(bin, args, { cwd: root, stdio: "inherit" });
process.exit(r.status ?? 1);
