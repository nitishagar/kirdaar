// Code splits narration from quoted speech; the model only names who speaks each quote.
import { collapseSpace } from "../shared/artifact";
import { SPEAKER_KINDS, type SpeakerKind } from "../shared/contracts";
import type { SarvamClient } from "../shared/sarvam";

export type CastSpan = { id: number; text: string; charStart: number; charEnd: number; kind: "quote" | "narration" };
export type CastLabel = { id: number; speaker: string; emotion: string };
export type CastSegment = CastSpan & { speaker: string; emotion: string };
export type CastResult = {
  segments: CastSegment[];
  speakers: string[];
  readerRole: string;
  mode: "play" | "narration";
  castNote: string;
  attempts: number;
  labels: CastLabel[];
  kinds: Record<string, SpeakerKind>;
};

const QUOTE_PAIRS: Record<string, string> = { "“": "”", '"': '"', "‘": "’", "'": "'" };

const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;

/** A single mark between two letters is an apostrophe (ক'রে, don't), not a quote mark. */
function isApostrophe(chars: string[], at: number): boolean {
  if (chars[at] !== "'" && chars[at] !== "’") return false;
  return WORD_CHAR.test(chars[at - 1] ?? "") && WORD_CHAR.test(chars[at + 1] ?? "");
}

/** Odia and Bengali end some words with a mark (ତା', তা'). A straight mark right after a letter never opens a quote. */
function endsWord(chars: string[], at: number): boolean {
  return chars[at] === "'" && WORD_CHAR.test(chars[at - 1] ?? "");
}

/** Page reading can lose a closing mark. A second “ right after a comma (she said, “…) means the first one was never closed. */
function startsNewSpeech(chars: string[], open: number, at: number): boolean {
  if (chars[at] !== chars[open] || QUOTE_PAIRS[chars[open]] === chars[open]) return false;
  let before = at - 1;
  while (before > open && /\s/.test(chars[before])) before--;
  return before > open && chars[before] === ",";
}

/** Split exact source into narration and quote spans with code-point offsets. */
export function splitQuoteSpans(text: string): CastSpan[] {
  const chars = Array.from(text);
  const raw: Array<{ start: number; end: number; quote: boolean }> = [];
  let cursor = 0;
  let i = 0;
  while (i < chars.length) {
    const opener = isApostrophe(chars, i) || endsWord(chars, i) ? undefined : QUOTE_PAIRS[chars[i]];
    if (opener) {
      let close = -1;
      for (let j = i + 1; j < chars.length; j++) {
        if (chars[j] === opener && !isApostrophe(chars, j)) { close = j; break; }
        if (startsNewSpeech(chars, i, j)) break;
      }
      if (close > i) {
        if (i > cursor) raw.push({ start: cursor, end: i, quote: false });
        raw.push({ start: i, end: close + 1, quote: true });
        i = close + 1;
        cursor = i;
        continue;
      }
    }
    i++;
  }
  if (cursor < chars.length) raw.push({ start: cursor, end: chars.length, quote: false });
  const trimmed: CastSpan[] = [];
  for (const piece of raw) {
    let start = piece.start;
    let end = piece.end;
    while (start < end && /\s/.test(chars[start])) start++;
    while (end > start && /\s/.test(chars[end - 1])) end--;
    if (end <= start) continue;
    trimmed.push({ id: trimmed.length, text: chars.slice(start, end).join(""), charStart: start, charEnd: end, kind: piece.quote ? "quote" : "narration" });
  }
  return trimmed;
}

function splitLongSpan(span: CastSpan, maxChars: number): CastSpan[] {
  const chars = Array.from(span.text);
  if (chars.length <= maxChars) return [span];
  const pieces: CastSpan[] = [];
  let at = 0;
  while (at < chars.length) {
    let end = Math.min(chars.length, at + maxChars);
    if (end < chars.length) {
      let cut = end;
      while (cut > at && !/\s/.test(chars[cut - 1])) cut--;
      if (cut > at) end = cut;
    }
    let s = at;
    let e = end;
    while (s < e && /\s/.test(chars[s])) s++;
    while (e > s && /\s/.test(chars[e - 1])) e--;
    if (e > s) pieces.push({ id: 0, text: chars.slice(s, e).join(""), charStart: span.charStart + s, charEnd: span.charStart + e, kind: span.kind });
    at = end;
  }
  return pieces;
}

function fallbackChunkSpans(text: string, maxSegments: number, maxChars: number): CastSpan[] {
  const chars = Array.from(text);
  const target = Math.max(1, Math.min(maxChars, Math.ceil(chars.length / maxSegments) + 8));
  const spans: CastSpan[] = [];
  let at = 0;
  while (at < chars.length) {
    let end = Math.min(chars.length, at + target);
    if (end < chars.length) {
      let cut = end;
      while (cut > at && !/\s/.test(chars[cut - 1])) cut--;
      if (cut > at + target / 2) end = cut;
    }
    let s = at, e = end;
    while (s < e && /\s/.test(chars[s])) s++;
    while (e > s && /\s/.test(chars[e - 1])) e--;
    if (e > s) spans.push({ id: 0, text: chars.slice(s, e).join(""), charStart: s, charEnd: e, kind: "narration" });
    at = end;
  }
  return spans;
}

/** Cover the source with at most maxSegments spans, each at most maxChars code points. */
export function buildCastSpans(text: string, maxSegments = 20, maxChars = 450): CastSpan[] {
  let spans = splitQuoteSpans(text).flatMap((s) => splitLongSpan(s, maxChars));
  if (spans.length > maxSegments) spans = fallbackChunkSpans(text, maxSegments, maxChars);
  if (!spans.length) spans = fallbackChunkSpans(text, maxSegments, maxChars);
  const chars = Array.from(text);
  let cursor = 0;
  let covers = true;
  for (const span of spans) {
    if (span.charStart < cursor || span.charEnd > chars.length || span.charEnd <= span.charStart) { covers = false; break; }
    if (chars.slice(span.charStart, span.charEnd).join("") !== span.text) { covers = false; break; }
    for (let k = cursor; k < span.charStart; k++) if (!/\s/.test(chars[k])) { covers = false; break; }
    if (!covers) break;
    cursor = span.charEnd;
  }
  for (let k = cursor; k < chars.length && covers; k++) if (!/\s/.test(chars[k])) covers = false;
  if (!covers) spans = fallbackChunkSpans(text, maxSegments, maxChars);
  return spans.map((s, id) => ({ ...s, id }));
}

export function validLabels(labels: unknown, spanIds: number[], requiredQuoteIds: number[] = spanIds): labels is CastLabel[] {
  if (!Array.isArray(labels)) return false;
  const allowed = new Set(spanIds);
  const required = new Set(requiredQuoteIds);
  const seen = new Set<number>();
  for (const item of labels) {
    if (!item || typeof item !== "object") return false;
    const rec = item as Record<string, unknown>;
    if (!Number.isInteger(rec.id) || !allowed.has(rec.id as number) || seen.has(rec.id as number)) return false;
    seen.add(rec.id as number);
    if (typeof rec.speaker !== "string" || !rec.speaker.trim() || rec.speaker.length > 60) return false;
    if (typeof rec.emotion !== "string" || !rec.emotion.trim() || rec.emotion.length > 40) return false;
  }
  for (const id of required) if (!seen.has(id)) return false;
  return true;
}

export function buildCastRequest(language: string, spans: CastSpan[]) {
  return [
    {
      role: "system" as const,
      content:
        "You are casting a story page as a voice play. Narration is already labelled narrator. " +
        "Return ONLY JSON {\"cast\":[{\"speaker\":string,\"kind\":string}],\"labels\":[{\"id\":number,\"speaker\":string,\"emotion\":string}]}. " +
        "First list in cast every person who speaks a quote, once each. The page may call one person by several names or descriptions; choose one short name in the page's own script and use only that. " +
        "kind is one of boy, girl, man, woman, old_man, old_woman, judged from the whole page. " +
        "Then labels covers every quote span id exactly once, using only names from cast. " +
        "Decide who speaks from the narration just before and after the quote. A name called out inside a quote is usually the listener, not the speaker. " +
        "Consecutive quotes are dialogue turns and usually alternate. " +
        "Emotion is one word (calm, warm, surprised, angry, shy, sad, playful, stern). Never rewrite or translate the text.",
    },
    {
      role: "user" as const,
      content: JSON.stringify({
        language,
        spans: spans.map((s) => ({ id: s.id, kind: s.kind, text: s.text })),
      }),
    },
  ];
}

/** Read who each speaker is. This only helps choose a puppet and voice, so anything unclear is left out, never an error. */
export function readKinds(cast: unknown, speakers: string[]): Record<string, SpeakerKind> {
  const kinds: Record<string, SpeakerKind> = {};
  if (!Array.isArray(cast)) return kinds;
  for (const item of cast) {
    if (!item || typeof item !== "object") continue;
    const { speaker, kind } = item as Record<string, unknown>;
    if (typeof speaker !== "string" || typeof kind !== "string") continue;
    const name = speaker.trim();
    const known = SPEAKER_KINDS.find((k) => k === kind.trim().toLowerCase().replace(/[\s-]+/g, "_"));
    if (known && name !== "narrator" && speakers.includes(name)) kinds[name] = known;
  }
  return kinds;
}

/** Assemble cast segments from spans and validated quote labels; narration stays narrator. */
export function assembleCast(spans: CastSpan[], labels: CastLabel[], _language: string): CastResult {
  const byId = new Map(labels.map((l) => [l.id, l]));
  const segments: CastSegment[] = spans.map((span) => {
    if (span.kind === "narration") return { ...span, speaker: "narrator", emotion: "calm" };
    const label = byId.get(span.id);
    return { ...span, speaker: (label?.speaker ?? "narrator").trim(), emotion: (label?.emotion ?? "calm").trim() };
  });
  const speakers: string[] = [];
  for (const seg of segments) if (!speakers.includes(seg.speaker)) speakers.push(seg.speaker);
  const named = speakers.filter((s) => s !== "narrator");
  const mode: "play" | "narration" = named.length ? "play" : "narration";
  const readerRole = mode === "play" ? named[0] : "narrator";
  return {
    segments, speakers, readerRole, mode,
    castNote: mode === "play"
      ? "Casting may be wrong — tap a line to change who says it."
      : "Read as narration — no speakers were clear on this page.",
    attempts: 0, labels, kinds: {},
  };
}

export type CastPageRunner = (req: { language: string; text: string; callChat: (messages: { role: "system" | "user" | "assistant"; content: string }[]) => Promise<string> }) => Promise<CastResult>;

/** One model call for quote labels, one retry on invalid output, then honest all-narrator fallback. */
export async function castPage(
  client: SarvamClient,
  text: string,
  language: string,
  callChat: (messages: { role: "system" | "user" | "assistant"; content: string }[]) => Promise<string>,
): Promise<CastResult> {
  const spans = buildCastSpans(text);
  const allIds = spans.map((s) => s.id);
  const quoteIds = spans.filter((s) => s.kind === "quote").map((s) => s.id);
  if (!quoteIds.length) {
    const result = assembleCast(spans, [], language);
    result.attempts = 0;
    return result;
  }
  let attempts = 0;
  let labels: CastLabel[] = [];
  let castList: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    attempts++;
    const raw = await callChat(buildCastRequest(language, spans));
    try {
      const parsed = JSON.parse(raw) as { labels?: unknown; cast?: unknown };
      if (validLabels(parsed.labels, allIds, quoteIds)) {
        labels = parsed.labels;
        castList = parsed.cast;
        break;
      }
    } catch {
      // invalid JSON counts as an invalid attempt
    }
  }
  const result = assembleCast(spans, labels, language);
  result.attempts = attempts;
  result.kinds = readKinds(castList, result.speakers);
  return result;
}

export { collapseSpace };
