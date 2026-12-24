import type { WordTiming } from "./contracts";

export type TimingCheck = { ok: boolean; problems: string[]; anchors: number };
const OVERLAP_ALLOWANCE_MS = 120;

export function validateWordTimings(words: WordTiming[], durationMs: number): TimingCheck {
  const problems: string[] = [];
  if (!words.length) return { ok: false, problems: ["timings: empty"], anchors: 0 };
  let anchors = 0;
  let lastEnd = 0;
  let lastStart = 0;
  words.forEach((word, position) => {
    if (word.i !== position) problems.push(`timings: index ${word.i} out of order at position ${position}`);
    if (word.anchor !== "saaras") problems.push(`timings: ${word.text} is not anchored to audio`);
    else anchors++;
    if (!Number.isFinite(word.startMs) || !Number.isFinite(word.endMs)) problems.push(`timings: non-finite time at ${word.text}`);
    else {
      if (word.startMs < 0) problems.push(`timings: negative start at ${word.text}`);
      if (word.endMs < word.startMs) problems.push(`timings: end before start at ${word.text}`);
      if (position > 0 && word.startMs + OVERLAP_ALLOWANCE_MS < lastStart) problems.push(`timings: start moved backwards at ${word.text}`);
      if (position > 0 && word.startMs + OVERLAP_ALLOWANCE_MS < lastEnd) problems.push(`timings: overlap beyond tolerance at ${word.text}`);
      if (word.endMs > durationMs + OVERLAP_ALLOWANCE_MS) problems.push(`timings: past audio end at ${word.text}`);
      lastStart = word.startMs;
      lastEnd = word.endMs;
    }
  });
  return { ok: problems.length === 0, problems, anchors };
}

/** Index of the word spoken at `ms`, or -1 before the first and at/after the line end. */
export function activeWordAt(words: WordTiming[], ms: number, lineEndMs?: number): number {
  if (!words.length) return -1;
  const end = lineEndMs ?? words[words.length - 1].endMs;
  if (ms < words[0].startMs || ms >= end) return -1;
  for (let n = words.length - 1; n >= 0; n--) {
    if (ms >= words[n].startMs && (n === words.length - 1 || ms < words[n + 1].startMs)) return n;
  }
  return -1;
}

/** Highlight index clamped so the last word holds until line end. */
export function timelineIndex(words: WordTiming[], ms: number, lineEndMs: number): number {
  if (!words.length || ms < words[0].startMs) return -1;
  if (ms >= lineEndMs) return words.length - 1;
  let found = -1;
  for (let n = 0; n < words.length; n++) {
    const stop = n + 1 < words.length ? words[n + 1].startMs : lineEndMs;
    if (ms >= words[n].startMs && ms < stop) found = n;
  }
  return found;
}

export function wordsEndAtLineEnd(words: WordTiming[], audioMs: number, tolerance = 120): boolean {
  if (!words.length) return false;
  return Math.abs(words[words.length - 1].endMs - audioMs) <= tolerance;
}
