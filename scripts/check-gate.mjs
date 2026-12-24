#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const wrangler = JSON.parse(fs.readFileSync(path.join(root, "wrangler.jsonc"), "utf8"));
const problems = [];
if (wrangler.vars?.PUBLIC_ACCESS !== "off") problems.push("wrangler.jsonc must ship PUBLIC_ACCESS off");
if (wrangler.vars?.SITE_USER !== "kirdaar") problems.push("wrangler.jsonc must ship SITE_USER kirdaar");
if (wrangler.vars?.SITE_PASSWORD) problems.push("wrangler.jsonc must not carry a default password");
const gateSource = fs.readFileSync(path.join(root, "src/server/gate.ts"), "utf8");
if (/change-me/i.test(gateSource)) problems.push("gate.ts must not contain a default password");
if (!process.env.FAKE_SARVAM && !process.env.KIRDAAR_TEST_FAKE) {
  // Gate itself never requires provider credit: e2e/unit use the fake client.
  if (process.env.SARVAM_API_KEY) console.log("check:gate note: ignoring SARVAM_API_KEY during gate");
}
if (problems.length) {
  for (const p of problems) console.log(`GATE: ${p}`);
  console.log("check:gate failed");
  process.exit(1);
}
console.log("check:gate ok: fail-closed defaults, no provider key required");
