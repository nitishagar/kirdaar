# Kirdaar: you're in the book

**Read a story aloud and become one of its characters.** Kirdaar (किरदार, "character") turns a page of an Indian-language story into a small shadow-puppet play. Every character has their own voice. One character has none, because that one is you.

Built for the Sarvam Year-End Hackathon, track *Read More Books: build something that helps people read more and remember it.*

Live: https://kirdaar.applair.in (free, no account) · [2-minute demo video](https://youtu.be/TtdWz8RJUIM) (the readers' voices in it are synthetic)

![Three phone screens: the shelf of plays, the stage waiting for Hamid's line, and the replay with the reader's own recording](docs/screens.png)

## What happens

1. **The curtain opens.** The cast speaks, each word lights up as it is said, and the English meaning is one tap away.
2. **Your line comes.** The stage goes quiet and waits. Read the line aloud; when your words are heard, the play moves on by itself. Stuck? Hear it first, or tap to continue.
3. **You hear yourself in the play.** At the end the whole scene plays again with your recording in the cast.
4. **A character comes back tomorrow.** They ask you what happened. Get it right and they wait 3 days, then 7.

It works with three classics out of the box: Premchand's *Idgah* (Hindi), Tagore's *Kabuliwala* (Bengali) and Kalki's *Ponniyin Selvan* (Tamil). Or photograph a page of your own book in any of ten Indian languages, and it is read, cast and voiced in front of you. No book nearby? The upload screen has a sample Hindi page to try.

## Why this helps people read more and remember

Reading aloud makes a reader do the work rather than listen to it, and a part in the story gives a reason to. The question the next day, and again after 3 and 7 days, is spaced recall. We have not measured results with readers yet.

## How Sarvam is used

| Step | Sarvam model |
|---|---|
| Read the photographed page | Vision (Document AI) |
| Work out who says each quoted line | Sarvam 105B, through Token Factory |
| Give each character a voice | Bulbul v4-flash (v3 for some Bengali voices, so characters sound different) |
| Hear the reader, and time each word for highlighting | Saaras v4 |
| Tidy a spoken answer before it is judged | Dictate |
| English meaning for a photographed page | Mayura |
| Judge a remembered answer given in your own words | Sarvam Prism |

Voices, listening and reading by Sarvam AI. Code splits quotes from narration and the model only names the speaker, so it can never rewrite the author's words. Casting can still be wrong, so tapping a line changes who says it.

The three classics are voiced in advance, so watching them costs nothing. Sarvam is called when you read aloud, answer a question in your own words, or bring your own page. Each reader has a daily limit, and hard spending caps are checked before every paid call.

## Privacy

The line you read is sent to Sarvam to check the words, and we don't keep it. The recording for your replay stays in the browser tab unless you save it to your own device. Photos are not stored; the text and voices made from them expire after 7 days. Details: [PRIVACY.md](PRIVACY.md).

## What a reader's test changed

On 27 Dec we watched a reader try Idgah on an iPhone. They could not hear a line they had just read, "My turn" sent them back to the first scene after their last line, and they could not find how to save. The same evening we added Hear yourself, made "My turn" only go forward and end in Finish, and added Save my play, which joins the whole scene into one sound file on the reader's device.

## What was made when

A throwaway prototype on 23 Dec tried out the idea. The app was written again from 25 Dec; a few small setup files and helpers are still close to the prototype's. The puppet drawings, story scripts, screen designs and plan were prepared on 24 Dec. AI coding agents wrote most of the code.

## Run it

```bash
npm ci
npm run db:migrate
npm run build
node scripts/test-serve.mjs --port 8787 --public on
```

Open http://127.0.0.1:8787. The server uses a stand-in for Sarvam, so no key is needed. It runs on Cloudflare Workers with D1 and KV; the front end is React and Vite. Production needs `SARVAM_API_KEY` as a Worker secret and stays closed until `PUBLIC_ACCESS` is `on`.

The full gate runs types, lint, unit tests, browser tests (Chromium and WebKit), accessibility, sources, claims, secrets and commits. It needs Playwright's browsers once:

```bash
npx playwright install chromium webkit
npm run gate
```

## Known limits

- The three ready-made plays are in Hindi, Bengali and Tamil. Your own page can also be in Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi or Telugu. Those seven were tested with real Sarvam calls on printed test pages; native speakers have not judged the voices yet.
- Three photographed pages per reader per day.
- A page without quoted speech is read out as narration, with no part for the reader.
- Some lines light up as a whole because word timings were not reliable enough.
- Browser tests run in Chromium and WebKit on a computer. Physical phones: see [docs/DEVICE_QA.md](docs/DEVICE_QA.md).

## Claims

Every promise above and below names the test that checks it; `npm run check:claims` fails if a test is missing or red.

| Claim | Test |
|---|---|
| Access gate fails closed and returns 503 when unconfigured | `tests/server/gate.test.ts::fail-closed access gate off + missing secret: 503, no change-me fallback` |
| Gate off blocks every response with 401 and noindex when configured | `tests/server/gate.test.ts::fail-closed access gate off + configured: 401 without auth, 200 with auth, noindex on every response` |
| Spend cap racing reservations allow at most one winner | `tests/server/ledger.test.ts::spend ledger 20 racing reservations at cap-1 allow exactly 1 and never exceed cap` |
| Refunds happen only on definite 4xx/402 and never on a renewed generation | `tests/server/ledger.test.ts::spend ledger renewed generation cannot refund and extension bumps generation` |
| Upper-bound prices cover documented maximum inputs | `tests/server/pricing.test.ts::upper-bound pricing STT bound covers ₹0.49/min at 30 s and one minute` |
| Caps default to ₹60/day, ₹500 total, ₹15/visitor | `tests/server/pricing.test.ts::upper-bound pricing caps default to ₹60/day, ₹500 total, ₹15/visitor and are env-overridable` |
| Secret scan finds a planted key by filename | `tests/scripts/history.test.ts::history scan check:secrets is clean on the tree and catches a planted leak by name` |
| History scan blocks planted thoughts/ paths and secrets | `tests/scripts/history.test.ts::history scan passes clean history and fails a planted thoughts/ path or secret` |
| Commit window rejects out-of-window, empty and missing-day commits | `tests/scripts/commits.test.ts::commit window checks fails a missing past build day` |
| Smoke checks 401/200/noindex/health without printing the password | `tests/scripts/smoke.test.ts::smoke against a local gated server expects 401/200/noindex/health and never prints the password` |
| Gate fails at each named check | `tests/scripts/gate.test.ts::gate script fails at each named step` |
| Artifact v1 validates source spans, timings and recall choices | `tests/shared/contracts.test.ts::artifact contract v1 valid artifact passes; spans cover source without overlap` |
| A correct reading passes when Saaras spells it another way (joined words, vowel length, Malayalam letters) | `tests/reading/align.test.ts::reading follow policy a fair read passes when Saaras spells it another way: joined words, vowel length, Malayalam letters` |
| Every own-page language has distinct voices for a narrator and six characters | `tests/server/line.test.ts::per-line voice, meaning and timings assignVoices gives distinct personas for narrator and six characters in every language` |
| Reading policy advances on a good read and holds on noise or silence | `tests/reading/align.test.ts::reading follow policy one wrong word advances with help; partial gets hint; silence/wrong line/noise hold` |
| Matched indices include the first word | `tests/reading/policy.test.ts::follow policy outcomes exact match advances and matched indices include the first word (0)` |
| STT rejects over-limit and bad-language input before the provider | `tests/server/stt.test.ts::POST /api/stt validation and product rules rejects 31 s WAV, 31 s WebM, 1 MiB+1 and en-IN with 400 before any provider call` |
| STT 402 refunds the quota hold and cap refusal makes no call | `tests/server/stt.test.ts::POST /api/stt validation and product rules a 402 refunds the quota hold; a cap refusal leaves quota unchanged and makes no call` |
| Quota caps hold 60 read-aloud/day and 3 uploads/day with concurrency safety | `tests/server/quota.test.ts::profile quotas and holds concurrent holds at cap-1 allow exactly one` |
| Salted IP-day caps 40 new profiles and 200 paid calls and purges after 2 days | `tests/server/quota.test.ts::salted ip_day caps caps 40 new profiles and 200 paid calls per salted IP per day` |
| A right answer in the reader's own words gets full marks | `tests/server/recall.test.ts::recall answers in the reader's own words a right answer that shares no word with the key points is full marks, and a wrong one is not` |
| Recall schedule uses 09:00 IST and 1/3/7 day intervals | `tests/reading/schedule.test.ts::schedule due at exactly 09:00 IST on target day, before/at/after boundary` |
| Recall preview writes nothing and a real answer writes the next date | `tests/server/recall.test.ts::recall API first-visit due list is empty; preview writes nothing; a real answer writes the next 09:00 IST date; double submit writes once` |
| Bundled voices are Bulbul v4-flash, distinct per speaker, no placeholder | `tests/shared/voices.test.ts::shipped manifests and voices idgah: Bulbul v4-flash voices, distinct per speaker, no placeholder audio` |
| Every bundled line is verbatim from the stored source with exact URL | `tests/shared/sources.test.ts::bundled story sources idgah: every line is verbatim in stored source and links exact Wikisource page` |
| Idgah read-on is verbatim from the stored source | `tests/shared/sources.test.ts::bundled story sources Idgah read-on is verbatim from the stored read-on source with exact URL` |
| A 34.3 s WAV splits into ≤30 s chunks with preserved audio | `tests/shared/wav-split.test.ts::wav chunking for Saaras timings splits 34300 ms into chunks <= 30 s and preserves audio bytes` |
| Anchored timings are valid or explicitly null, never interpolated | `tests/player/timeline.test.ts::anchored word timeline idgah: timings are monotonic, anchored saaras or explicitly null, last word ends at line end` |
| Reader line is silent before the turn; help plays cast voice without counting | `tests/e2e/act.spec.ts::the reader's turn reader line is not voiced before the turn; Hear it first plays cast voice without counting; tap advances without counting` |
| A good read shows matched words, no Continue, and advances within 2.5 s | `tests/e2e/act.spec.ts::the reader's turn a good read shows heard words with every matched word highlighted, no Continue button, and advances within 2.5 s` |
| Performance shows applause, lead light and its buttons; no recording in storage | `tests/e2e/performance.spec.ts::Watch your performance finishing the scene shows performance mode with applause, lead light and its buttons; Watch it again restarts` |
| After reading a line the reader can hear it, and the play then moves on | `tests/e2e/stranger.spec.ts::what the first-time reader asked for after reading a line the reader can hear it, and the play then moves on` |
| My turn only moves forward, then becomes Finish and opens the performance | `tests/e2e/stranger.spec.ts::what the first-time reader asked for My turn only moves forward, then becomes Finish and opens the performance` |
| Save my play makes one sound file of the whole scene with the recorded line in it, and uploads nothing | `tests/e2e/stranger.spec.ts::what the first-time reader asked for Save my play makes one sound file of the whole scene with the recorded line in it, and uploads nothing` |
| Puppets fill 45–55% of stage height and reduced motion removes animation | `tests/e2e/stage.spec.ts::stage at 390 puppets fill 45-55% of the stage, one lit figure, You badge, meaning default hides in one tap, three controls` |
| Bundled plays work with zero Sarvam calls | `tests/e2e/three-pages.spec.ts::idgah: bundled play runs with zero Sarvam calls, word highlight, meaning and recall` |
| First visit has no due card; due profile sees it and answers to a next date | `tests/e2e/recall.spec.ts::recall and due card first visit has no due card; a due item greets on landing and answering shows the next date` |
| Read-on opens from the scene with real counts | `tests/e2e/readon.spec.ts::read-on opens from the scene end with verbatim text, counts once per part, and rejects unbundled parts` |
| Own page parse/poll/cast/line validate and refund quota on failure | `tests/server/page.test.ts::own-page parse validation, quota and Vision steps refunds the quota hold on provider 402 and on cap refusal with no provider call` |
| Cast splits quotes, retries once on its own reservation, falls back honestly | `tests/server/page.test.ts::cast job: quote labels, retry, fallback and chunk limits invalid labels retry once as a separate reservation; two invalid responses fall back to honest narration` |
| Line keys include segment index, speaker and language; lines are cached | `tests/server/line.test.ts::per-line voice, meaning and timings uses anchored Saaras timings when words match, and keeps audio keys unique per line and speaker` |
| Upload is stepwise, first line plays early, URLs distinct, recast works, the page count goes down | `tests/e2e/upload.spec.ts::own page upload stepwise progress, first line plays before last line is requested, distinct URLs, tap to recast, then the page count goes down` |
| Privacy schema has expiry and no audio/photo column; KV/D1 7-day TTL and purge | `tests/server/privacy.test.ts::privacy and retention KV audio and D1 metadata use a 7-day TTL; no raw photo bytes in the job; purge removes expired rows` |
| Approved privacy sentence on read-aloud panel and menu; no "never leave" | `tests/e2e/copy.spec.ts::copy discipline approved privacy sentence appears on the read-aloud panel and menu; 'never leave' is absent` |
| Reading-flow copy has no builder talk or product names; How it works lists them all | `tests/player/copy.test.ts::reading-flow copy discipline has no banned builder phrases and no product names in the reading flow` |
| Layout: no overflow at 360, disjoint hero art, 44 px targets, fonts loaded | `tests/e2e/layout.spec.ts::layout and targets landing has no horizontal overflow at 360, hero art is disjoint from title and CTA, tap targets are at least 44 px` |
| Axe finds zero violations on key screens at 390 and 1280 | `tests/a11y/axe.spec.ts::landing has 0 violations` |
| Every speaker in all three stories maps to the right puppet figure by exact name | `tests/player/puppets.test.ts::speaker to puppet figure mapping idgah: every speaker maps to the right figure by exact name` |
| Review meanings come from the reviewed content for all bundled lines; gate compares | `tests/shared/sources.test.ts::bundled story sources idgah: every line is verbatim in stored source and links exact Wikisource page` |
| Lines without Saaras timings show text once and light the whole line | `tests/player/lines.test.ts::lines without Saaras timings shows the text once and lights the whole line` |
| A stalled play() is retried by the watchdog, then offers Tap to play | `tests/e2e/start.spec.ts::audio start watchdog a play() call that never starts is retried by the watchdog` |
| Real-time performance replay advances, plays the recorded blob, reaches the last line, then applause (all three stories) | `tests/e2e/replay-real.spec.ts::idgah: real-time scene -> read one line -> replay advances, plays recorded blob, reaches last line, then applause` |
| Claims check fails on a missing or failing test | `tests/scripts/claims.test.ts::claims check fails when the named test is absent` |
| Local submission check passes on the repo | `tests/scripts/submission.test.ts::submission check passes the local check on the actual repo` |
| Speech check outcomes (good, wrong, provider error, quota limit) flow through to the performance and keep the latest recording | `tests/e2e/speech.spec.ts::speech check outcomes through the performance good read counts once, replays the recorded blob, and Watch it again keeps the count and resets the replay` |
| A failed read keeps the recording and shows heard words/help without counting | `tests/e2e/speech.spec.ts::speech check outcomes through the performance wrong read keeps the line, shows heard words and help, and keeps the latest recording for the performance` |
| Provider errors and quota limits show friendly copy with no provider names/codes | `tests/e2e/speech.spec.ts::speech check outcomes through the performance provider error and quota limit show friendly copy without provider names/codes, and keep the recording` |
| Puppet drawings (getBBox) fill the stage scale, feet align, labels sit under feet, You badge above the reader's head | `tests/e2e/stage.spec.ts::stage at 390 puppets fill 45-55% of the stage, one lit figure, You badge, meaning default hides in one tap, three controls` |
| Longest line of every story fits at 390x844 with nothing overlapping | `tests/e2e/layout.spec.ts::layout and targets the longest line of every story fits at 390x844 with nothing overlapping` |
| Recorder auto-stops at the 15 s UI cap | `tests/reading/mic.test.ts::recorder 15 s cap auto-stops after the requested 15000 ms limit and resolves the blob` |
| Real 105B labels for every span are accepted; narration stays narrator | `tests/server/page.test.ts::cast job: quote labels, retry, fallback and chunk limits accepts the real 105B shape (labels for every span, narration included) and ASCII single quotes` |
| Narration mode plays as cast audio, not every line's reader turn | `tests/e2e/act.spec.ts::the reader's turn a narration page plays as cast audio and is not every line's turn` |
| STT reserves the 30 s upper bound, commits actual duration, keeps no transcript copy | `tests/server/stt.test.ts::POST /api/stt validation and product rules reserves the 30 s upper bound (25 paise) and commits actual duration cost; no transcript idempotency copy` |
| Ledger credits actual below estimate and only explicit idempotency keys write KV | `tests/server/ledger.test.ts::spend ledger settling below the estimate credits the difference and only explicit idem keys write KV` |
| Voice answer shows its transcript and the recall modal shows the privacy notice | `tests/e2e/recall.spec.ts::recall and due card voice answer shows its transcript and the privacy notice before the mic` |
| The story line behind an answer appears after a right or wrong answer, never before | `tests/e2e/recall.spec.ts::recall and due card story line is hidden before answering, then shown for a right and a wrong answer` |
| A spoken answer is tidied by Dictate and falls back once to Saaras on a 5xx | `tests/server/stt.test.ts::POST /api/stt validation and product rules falls back to Saaras once in the same reservation when Dictate fails with 503` |
| Menus trap focus and close with Escape | `tests/e2e/layout.spec.ts::layout and targets menus trap focus and close with Escape` |
| Health exposes only ok/version/public and /api/budget is gone | `tests/server/hygiene.test.ts::surface hygiene health exposes only ok/version/public; /api/budget is gone` |
| Recall answer order moves the right choice around across all nine questions | `tests/reading/order.test.ts::recall answer order no place holds the right answer more than four times out of nine` |
| The first screen says you're in the book above the hero and keeps Enter the play on screen at 360x640 | `tests/e2e/layout.spec.ts::layout and targets first screen puts the promise above the hero and keeps Enter the play on screen at 360x640` |
| Check my answer looks active only when ready and badge colours follow the grade | `tests/e2e/recall.spec.ts::recall and due card Check my answer looks active only when an answer is ready, and the badge colour follows the grade` |
| A line whose audio fails to load says why and clears when it plays | `tests/e2e/connection.spec.ts::a line whose audio fails to load says why next to Tap to play and clears when it plays` |
| Own pages hide A question from yesterday in the menu | `tests/e2e/upload.spec.ts::own page upload a page of the reader's own hides 'A question from yesterday' in the menu` |
| The sample page parses once as Hindi even when another language was chosen | `tests/e2e/upload.spec.ts::own page upload sample page button parses our Hindi page once even when another language was chosen` |
| A sample page that cannot be fetched shows the normal error | `tests/e2e/upload.spec.ts::own page upload a sample page that cannot be fetched shows the normal error` |
| Open the stage sits in the progress card on screen at 390x844 when the page is ready | `tests/e2e/upload.spec.ts::own page upload when the page is ready Open the stage sits in the progress card on screen at 390x844` |
| How it works shows one plain row per tool in order | `tests/player/copy.test.ts::reading-flow copy discipline how-it-works shows one plain row per tool in order` |
