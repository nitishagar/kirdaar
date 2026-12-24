# Kirdaar — You're in the book

A photographed page or a public-domain story becomes a voiced play, and the reader becomes a character in it.

A throwaway prototype built on 23 Dec informed this fresh build; no prototype application code is reused.

Voices, listening and reading by Sarvam AI (Bulbul, Saaras, Vision, 105B, Mayura).

## Setup

```bash
npm ci
npm run db:migrate
npm run build
npm run gate
```

Local development: `npm run dev` (Vite) and `node scripts/test-serve.mjs --port 8787 --public on`.

Deploying is for the owner/autopilot only: `npm run deploy:gated` then `npm run smoke -- https://kirdaar.applair.in`.

## Claims

| Claim | Test |
|---|---|
| Access gate fails closed and returns 503 when unconfigured | `tests/server/gate.test.ts::fail-closed access gate off + missing secret: 503, no change-me fallback` |
| Gate off blocks every response with 401 and noindex when configured | `tests/server/gate.test.ts::fail-closed access gate off + configured: 401 without auth, 200 with auth, noindex on every response` |
| Spend cap racing reservations allow at most one winner | `tests/server/ledger.test.ts::spend ledger 20 racing reservations at cap-1 allow exactly 1 and never exceed cap` |
| Refunds happen only on definite 4xx/402 and never on a renewed generation | `tests/server/ledger.test.ts::spend ledger renewed generation cannot refund and extension bumps generation` |
| Secret scan finds a planted key by filename | `tests/scripts/history.test.ts::history scan check:secrets is clean on the tree and catches a planted leak by name` |
| History scan blocks planted thoughts/ paths and secrets | `tests/scripts/history.test.ts::history scan passes clean history and fails a planted thoughts/ path or secret` |
| Commit window rejects out-of-window, empty and missing-day commits | `tests/scripts/commits.test.ts::commit window checks fails a missing past build day` |
| Smoke checks 401/200/noindex/health without printing the password | `tests/scripts/smoke.test.ts::smoke against a local gated server expects 401/200/noindex/health and never prints the password` |
| Gate fails at each named check | `tests/scripts/gate.test.ts::gate script fails at each named step` |
| Artifact v1 validates source spans, timings and recall choices | `tests/shared/contracts.test.ts::artifact contract v1 valid artifact passes; spans cover source without overlap` |
| Reading policy advances on a good read and holds on noise or silence | `tests/reading/align.test.ts::reading follow policy one wrong word advances with help; partial gets hint; silence/wrong line/noise hold` |
| Recall schedule uses 09:00 IST and 1/3/7 day intervals | `tests/reading/schedule.test.ts::schedule due at exactly 09:00 IST on target day, before/at/after boundary` |
