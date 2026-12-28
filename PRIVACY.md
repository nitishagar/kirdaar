# Privacy

Kirdaar has no accounts, no ads and no third-party analytics. The bundled plays work with no microphone and no upload.

## Answering a story question

If you type or speak an answer in your own words, the words are sent to Sarvam to check what they mean. A spoken answer is also tidied by Sarvam, which removes hesitations and taken-back words, and is not kept. Kirdaar does not keep the answer, only the next date and how well it went. Tapping one of the three choices sends nothing to Sarvam.

## Reading aloud

When you read aloud, that line is sent to Sarvam to check the words. We don't keep it. The recording for your performance stays in this tab.

The line is processed by Sarvam AI (Saaras) only to check the words. The recording lives in this tab's memory for the performance replay and disappears when the tab closes or you leave the story. If you tap Save my play or Share, your browser joins the scene into one sound file on your device; it is not sent to us, and where it goes next is your choice. The notice appears before the microphone starts.

## What we keep

- An anonymous first-party cookie with a random profile id, so progress and recall dates survive a reload.
- Reading progress: story id, level, lines read aloud, words read, pages read and completion, linked to a random profile id that expires after 30 idle days.
- Recall schedule: question id, due date, interval and ease.
- For a photographed page: its text, meanings, word timings and synthesized audio are cached in Cloudflare KV and D1 for up to 7 days and are purged lazily. The raw photo is not stored after the request completes. A copy of the page text, meanings and audio URLs for the page you uploaded stays in this tab&rsquo;s session memory until the tab closes.
- A salted hash of the client IP is counted per day to cap new profiles (40) and paid calls (200); those rows are purged after 2 days.

## What we never keep

- Raw microphone recordings beyond the current tab; no table column stores audio or a photo.
- No name, email, phone number or advertising identifier.
- No cross-site tracking, ads or analytics.

## Children

Children can use Kirdaar with a parent or teacher. Because there are no accounts and no personal details, we hold no information about a child.

## Who processes a live request

When you use a live feature, the text, image or audio goes to Sarvam AI to do that job (reading a page, finding speakers, translating, speaking and listening) and the result returns through our Cloudflare Worker. Bundled plays make no Sarvam requests. A server-side budget caps daily, total and per-visitor live spend.
