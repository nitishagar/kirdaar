import { compareText, weakestWord, type Comparison } from "../shared/align";
import { FOLLOW_POLICIES, LIMITS, type PolicyProfile } from "./policy";

export type FollowDecision = "advance" | "hint" | "hold";
export type Attempt = {
  decision: FollowDecision;
  comparison: Comparison;
  matchedIndices: number[];
  hardestWord: string | null;
  helpOffered: boolean;
};

export const READER_LEVELS = ["one-role", "all-dialogue", "whole-page"] as const;
export type ReaderLevel = (typeof READER_LEVELS)[number];

export function nextReadingLevel(level: ReaderLevel): ReaderLevel {
  const at = READER_LEVELS.indexOf(level);
  return READER_LEVELS[Math.min(READER_LEVELS.length - 1, at + 1)];
}

export function linesForLevel(segments: { speaker: string }[], readerRole: string, level: ReaderLevel): boolean[] {
  switch (level) {
    case "one-role": return segments.map((s) => s.speaker === readerRole);
    case "all-dialogue": return segments.map((s) => s.speaker !== "narrator");
    default: return segments.map(() => true);
  }
}

export function evaluateAttempt(expected: string, heard: string, profile: PolicyProfile = "app"): Attempt {
  const policy = FOLLOW_POLICIES[profile];
  const comparison = compareText(expected, heard);
  const strong =
    comparison.coverage >= policy.minCoverage &&
    comparison.longestRunRatio >= policy.minLongestRun &&
    comparison.matchedAksharas >= policy.minMatchedAksharas;
  const decision: FollowDecision = strong ? "advance" : comparison.coverage >= policy.hintFromCoverage ? "hint" : "hold";
  return {
    decision,
    comparison,
    matchedIndices: comparison.matchedIndices,
    hardestWord: decision === "advance" ? null : weakestWord(comparison),
    helpOffered: decision !== "advance",
  };
}

/** Rough duration estimate when the container does not declare one. */
export function estimateUtteranceMs(bytes: number, mime: string): number {
  const bytesPerSecond = mime.includes("wav") ? 32000 : 8000;
  return Math.round((bytes / bytesPerSecond) * 1000);
}

/** Read duration from WAV header or WebM's Duration element when present. */
export function parseAudioDurationMs(bytes: Uint8Array, mime: string): number | null {
  if (bytes.length >= 44 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const bytesPerSec = view.getUint32(28, true);
    if (!bytesPerSec) return null;
    return Math.max(0, Math.round(((bytes.length - 44) / bytesPerSec) * 1000));
  }
  if (mime.includes("webm")) {
    for (let i = 0; i + 11 < bytes.length; i++) {
      if (bytes[i] === 0x44 && bytes[i + 1] === 0x89) {
        const length = bytes[i + 2] & 0x7f;
        if (length !== 4 && length !== 8) continue;
        const view = new DataView(bytes.buffer, bytes.byteOffset + i + 3, length);
        const raw = length === 4 ? view.getFloat32(0) : view.getFloat64(0);
        if (Number.isFinite(raw)) return Math.round(raw);
      }
    }
  }
  return null;
}

export function splitLateUtterance(ms: number): { chunks: number; refused: boolean } {
  if (ms <= LIMITS.utteranceMs) return { chunks: 1, refused: false };
  const chunks = Math.ceil(ms / LIMITS.utteranceMs);
  return chunks > 2 ? { chunks: 0, refused: true } : { chunks, refused: false };
}
