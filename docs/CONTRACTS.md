# Contracts

## PageArtifact v1 (`src/shared/contracts.ts`)

`version: 1`, `timingVersion: 2`. A playable story has `storyId`, `title`, `titleEn`, `language`, `langCode`, `tone`, `blurb`, `readerRole`, `mode: "play" | "narration"`, credits (`author`, `authorDeathYear`, `work`, `sourceUrl`, `licence`), `sourceText`, `segments`, `recall`, optional `readOn`. Shipped manifests also carry `provider: "sarvam"`, `model: "bulbul:v4-flash"`, `voices` (speaker → persona), `placeholderAudio: false`, and `castNote`.

A segment has `id`, `speaker`, `text`, `audio`, `durationMs`, `meaning`, optional `charStart`/`charEnd` (code-point spans into `sourceText`), optional `isReader`, `words: WordTiming[]`, and `timings: WordTiming[] | null`. `WordTiming` has `i`, `segment`, `speaker`, `text`, `startMs`, `endMs`, `charStart`, `charEnd`, and `anchor: "saaras"`; interpolated timings are not a valid anchor. When Saaras yields no usable coverage, `words` is empty and `timings` is `null` so the player highlights the whole line.

Recall items have `id`, `question`, `keyPoints`, three distinct `options` with exactly one grade-3 option, and `promptAudio` / `nextAskAudio` / `nextAskAudios` (`1`, `3`, `7`).

Fields are additive only within v1; changing the shape or meaning requires a version bump.

## Error codes

`CAP_REACHED` (402), `QUOTA_REACHED` (429), `CREDIT_EMPTY` (402), `INVALID_INPUT` (400), `NOT_FOUND` (404), `RATE_LIMITED` (429), `PROVIDER_ERROR` (5xx), `IN_PROGRESS` (409), `FORBIDDEN` (403).

## SarvamClient (`src/shared/sarvam.ts`)

`visionSubmit`, `visionStatus`, `visionResult`, `tts`, `stt` (optional word timestamps), `translate`, `chat` (optional JSON response format). `FakeSarvamClient` is deterministic and makes no network calls; `HttpSarvamClient` is used only through the factory and aborts a call after 25 s.

## API surface

- `GET /api/health` → `{ ok, version, public }` only.
- `GET /api/profile`, `POST /api/progress`, `POST /api/readon/open`.
- `GET /api/due`, `GET /api/recall/prompt?storyId=`, `POST /api/recall/answer` (preview writes nothing; optimistic `updatedAt` guard).
- `POST /api/stt?language=` one of `LANGUAGE_NAMES` (hi, bn, ta, gu, kn, ml, mr, od, pa, te, each `-IN`) — ≤30 s, ≤1 MiB, reject empty/bad language before provider; quota hold refunded on failure.
- `POST /api/page/parse` (multipart image + language) → `{ jobId }`; `GET /api/page/parse/:jobId` → `{ status, text?, chars? }` (polls respect ≥5 s spacing, 90 s deadline, 7-day job TTL).
- `GET /api/page/left` → `{ left, perDay }` (creates no profile).
- `POST /api/page/cast` `{ jobId }` → `{ mode, readerRole, castNote, voices, speakers, sourceText, segments }` (code splits quotes/narration; one 105B label call; one retry as its own reservation; honest narration fallback).
- `POST /api/page/line` `{ jobId, index, speaker? }` → `{ audio, audioUrl, durationMs, meaning, timings, words }` (cache keys include page hash, index, voice, language; lines ≤5 provider calls).
- `GET /api/audio/:key` — 7-day cached WAV.
- Removed: `GET /api/budget` (404).

## Spend, quota and retention

Caps: `DAILY_CAP_PAISE=15000`, `TOTAL_CAP_PAISE=50000`, `VISITOR_CAP_PAISE=1500`. Reservations are generation-guarded; only definite 4xx/402 refund; timeouts/5xx keep spend; reservation rows carry no result payload (idempotency result in KV ≤1 h). Quota holds: upload 3/day/profile, read-aloud 60/day/profile; holds refund by token on failure and commit on success. `ip_day` keys are salted IP hashes capping 10 new profiles and 30 paid calls per day, purged after 2 days. Profiles expire after 30 idle days. Cache/job metadata carry 7-day `expires_at` and are purged lazily.

## Own-page failure and concurrency

Client polls every ≥5 s with a 90 s deadline; lines are requested sequentially and line 1 plays as soon as it returns; failures map to product copy and `Back to the plays`; abandoned jobs expire after 7 days; speaker changes are allowed only among the job's cast; no partial audio is served under another line's key.

Placement: the D1 database lives in Hong Kong, so `wrangler.jsonc` runs the API beside it (`aws:ap-east-1`). Without this, one spoken-line check took about 8 s; with it, 2-2.5 s measured from India on 25 Dec. A placed Worker also sends every page and script through that region (0.6 s each and occasional stalls, measured 25 Dec), so the public deploy is two Workers: `kirdaar` serves files near the reader and passes `/api` to `kirdaar-api`, which is placed and has no address of its own. See `scripts/deploy-public.mjs`.
