#!/usr/bin/env node
// Verify a gated site: 401 without auth, 200 with auth, noindex, health ok. Never prints the password.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const valueOf = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
const base = String(valueOf("--url", args[0] && !args[0].startsWith("--") ? args[0] : "https://kirdaar.applair.in")).replace(/\/$/, "");
const passwordFile = valueOf("--password-file", path.join(os.homedir(), ".kirdaar-site-pass"));
const user = valueOf("--user", "kirdaar");
const asset = valueOf("--asset", "/pages/idgah/manifest.json");
if (!fs.existsSync(passwordFile)) {
  console.log(`smoke failed: password file not found at ${passwordFile}`);
  process.exit(1);
}
const password = fs.readFileSync(passwordFile, "utf8").trim();
if (!password) { console.log("smoke failed: password file is empty"); process.exit(1); }
const auth = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
const issues = [];
const note = (line) => console.log(line);

try {
  const unauthHealth = await fetch(`${base}/api/health`);
  if (unauthHealth.status !== 401) issues.push(`expected 401 without auth on /api/health, got ${unauthHealth.status}`);
  else note("smoke: unauth 401");
  const challenge = unauthHealth.headers.get("www-authenticate") || "";
  if (!challenge.includes("Basic")) issues.push("401 response lacks Basic challenge");
  if (unauthHealth.headers.get("x-robots-tag") !== "noindex, nofollow") issues.push("401 response lacks noindex");
  const unauthHome = await fetch(`${base}/`);
  if (unauthHome.status !== 401) issues.push(`expected 401 on / without auth, got ${unauthHome.status}`);

  const health = await fetch(`${base}/api/health`, { headers: { authorization: auth } });
  if (health.status !== 200) issues.push(`expected 200 with auth on /api/health, got ${health.status}`);
  else {
    const body = await health.json();
    if (!body.ok) issues.push("health did not report ok");
    else note("smoke: health ok");
  }
  if (health.headers.get("x-robots-tag") !== "noindex, nofollow") issues.push("authed health lacks noindex");
  else note("smoke: noindex ok");
  const home = await fetch(`${base}/`, { headers: { authorization: auth } });
  if (home.status !== 200) issues.push(`expected 200 with auth on /, got ${home.status}`);
  else note("smoke: auth 200");
  const manifest = await fetch(`${base}${asset}`, { headers: { authorization: auth } });
  if (manifest.status !== 200) issues.push(`expected 200 with auth on ${asset}, got ${manifest.status}`);
  else note("smoke: manifest 200");
  if (manifest.headers.get("x-robots-tag") !== "noindex, nofollow") issues.push(`${asset} lacks noindex`);
} catch (err) {
  issues.push(`request failed: ${err.message}`);
}
if (issues.length) {
  for (const issue of issues) console.log(`FAIL ${issue}`);
  process.exit(1);
}
console.log(`smoke passed for ${base}`);
