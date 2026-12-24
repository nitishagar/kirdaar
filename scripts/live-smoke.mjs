#!/usr/bin/env node
// One tiny paid call to check credit. Never prints the key.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let key = process.env.SARVAM_API_KEY || "";
if (!key) {
  const file = path.join(os.homedir(), ".sarvam-key");
  if (fs.existsSync(file)) key = fs.readFileSync(file, "utf8").trim();
}
if (!key) { console.log("test:live blocked: no Sarvam key found"); process.exit(0); }
if (process.env.LIVE !== "1" && !process.env.LIVE_FORCE) {
  console.log("test:live dry run: key present, set LIVE=1 to make one tiny call");
  process.exit(0);
}
try {
  const response = await fetch("https://api.sarvam.ai/v2/chat/completions", {
    method: "POST",
    headers: { "api-subscription-key": key, "content-type": "application/json" },
    body: JSON.stringify({ model: "sarvam-105b-conversations", messages: [{ role: "user", content: "Reply with OK" }], max_tokens: 8 }),
  });
  if (response.status === 402) { console.log("test:live blocked: Sarvam credit is empty (HTTP 402)"); process.exit(0); }
  if (!response.ok) { console.log(`test:live failed: HTTP ${response.status}`); process.exit(1); }
  console.log("test:live ok: one tiny chat call succeeded (~₹0.001)");
} catch (err) {
  console.log(`test:live failed: ${err.message}`);
  process.exit(1);
}
