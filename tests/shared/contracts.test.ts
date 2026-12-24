import { describe, expect, it } from "vitest";
import { ARTIFACT_VERSION, TIMING_VERSION, type PageArtifact, type StorySegment, type WordTiming } from "../../src/shared/contracts";
import { checkArtifact, validateChoiceQuestion, sentenceSpans, canonicalText } from "../../src/shared/artifact";
import { validateWordTimings, activeWordAt, timelineIndex } from "../../src/shared/timings";

const TEXT = "पहला वाक्य। दूसरा वाक्य?";
function wordsFor(text: string, seg: number, dur: number): WordTiming[] {
  const out: WordTiming[] = [];
  let i = 0;
  const re = /\S+/gu;
  let m: RegExpExecArray | null;
  const all: { text: string; start: number; end: number }[] = [];
  while ((m = re.exec(text))) {
    const before = Array.from(text.slice(0, m.index)).length;
    all.push({ text: m[0], start: before, end: before + Array.from(m[0]).length });
  }
  for (const w of all) {
    out.push({ i, segment: seg, speaker: "n", text: w.text, startMs: i * 100, endMs: (i + 1) * 100, charStart: w.start, charEnd: w.end, anchor: "saaras" });
    i++;
  }
  if (out.length) out[out.length - 1].endMs = dur;
  return out;
}
function artefact(): PageArtifact {
  const seg1: StorySegment = { id: 0, speaker: "narrator", text: "पहला वाक्य।", audio: "a.wav", durationMs: 500, meaning: "First.", charStart: 0, charEnd: 11, words: wordsFor("पहला वाक्य।", 0, 500) };
  const seg2: StorySegment = { id: 1, speaker: "reader", text: "दूसरा वाक्य?", audio: "b.wav", durationMs: 500, meaning: "Second.", charStart: 12, charEnd: 24, isReader: true, words: wordsFor("दूसरा वाक्य?", 1, 500) };
  return {
    version: ARTIFACT_VERSION, timingVersion: TIMING_VERSION, storyId: "idgah", title: "ईदगाह", titleEn: "Idgah", language: "Hindi", langCode: "hi-IN", tone: "gold", blurb: "b", readerRole: "reader", mode: "play", credits: { author: "Premchand", authorDeathYear: 1936, work: "Idgah", sourceUrl: "https://example.test/src", licence: "Public domain" }, sourceText: TEXT, segments: [seg1, seg2], recall: [{ id: "q1", question: "?", keyPoints: ["a"], options: [{ text: "a", grade: 3 }, { text: "b", grade: 0 }, { text: "c", grade: 0 }] }],
  };
}

describe("artifact contract v1", () => {
  it("valid artifact passes; spans cover source without overlap", () => {
    const r = checkArtifact(artefact());
    expect(r.valid, r.issues.join("; ")).toBe(true);
  });
  it("rejects bad version, overlapping spans and unknown extra coverage", () => {
    const a = artefact();
    a.version = 2;
    expect(checkArtifact(a).valid).toBe(false);
    const b = artefact();
    b.segments[1].charStart = 10;
    expect(checkArtifact(b).issues.join()).toMatch(/overlap|span/i);
    const c = artefact();
    (c.segments[0] as StorySegment).charEnd = 5;
    expect(checkArtifact(c).valid).toBe(false);
  });
  it("allows a segment with timings null (no anchored words)", () => {
    const a = artefact();
    a.segments[0].words = [];
    a.segments[0].timings = null;
    expect(checkArtifact(a).valid).toBe(true);
  });
  it("recall options must be three distinct with exactly one right", () => {
    const good = { id: "q", question: "?", keyPoints: ["k"], options: [{ text: "a", grade: 3 }, { text: "b", grade: 0 }, { text: "c", grade: 0 }] };
    expect(validateChoiceQuestion(good)).toEqual([]);
    expect(validateChoiceQuestion({ ...good, options: [{ text: "a", grade: 3 }, { text: "a", grade: 0 }, { text: "c", grade: 0 }] }).join()).toMatch(/duplicate/);
    expect(validateChoiceQuestion({ ...good, options: [{ text: "a", grade: 0 }, { text: "b", grade: 0 }, { text: "c", grade: 0 }] }).join()).toMatch(/one grade-3/);
  });
  it("sentenceSpans preserves the source in order", () => {
    const spans = sentenceSpans(TEXT);
    expect(spans.map((s) => s.text).join(" ")).toBe(TEXT);
    expect(spans.length).toBe(2);
    expect(canonicalText(spans.map((s) => s.text).join("\n"))).toBe(canonicalText(TEXT));
  });
});

describe("timings", () => {
  it("accepts monotonic saaras timings and finds active word at boundaries", () => {
    const w = wordsFor("एक दो तीन", 0, 600);
    expect(w.every((x) => x.anchor === "saaras")).toBe(true);
    expect(validateWordTimings(w, 600).ok).toBe(true);
    expect(activeWordAt(w, 0, 600)).toBe(0);
    expect(activeWordAt(w, 150, 600)).toBe(1);
    expect(activeWordAt(w, 600, 600)).toBe(-1);
    expect(timelineIndex(w, 599, 600)).toBe(2);
  });
  it("rejects non-anchored or backwards timings", () => {
    const w = wordsFor("एक दो", 0, 400);
    const bad = w.map((x, i) => ({ ...x, anchor: (i === 0 ? "interpolated" : "saaras") as "saaras" }));
    expect(validateWordTimings(bad, 400).ok).toBe(false);
    const rev = [...w].reverse();
    expect(validateWordTimings(rev, 400).ok).toBe(false);
  });
});
