import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { StoryLines } from "../../src/player/Reader";
import type { StorySegment } from "../../src/shared/contracts";

const segNoTimings: StorySegment = {
  id: 0, speaker: "narrator", text: "लेकिन दूकानदार ने घुड़कियाँ नहीं दीं।", audio: "x.wav", durationMs: 1200,
  meaning: "But the shopkeeper did not scold him.", charStart: 0, charEnd: 1, words: [], timings: null,
};
const segNext: StorySegment = { ...segNoTimings, id: 1, text: "अगली पंक्ति।", meaning: "Next line.", words: [], timings: null };

describe("lines without Saaras timings", () => {
  it("shows the text once and lights the whole line", () => {
    const html = renderToStaticMarkup(createElement(StoryLines, {
      segments: [segNoTimings, segNext], current: 0, activeWord: 0, showMeaning: true,
      readerRole: "हामिद", awaitingTurn: false, onPick: () => undefined,
    }));
    const occurrences = html.split(segNoTimings.text).length - 1;
    expect(occurrences).toBe(1);
    expect(html).toMatch(/class="word whole active"[^>]*data-active="true"/);
    expect(html).toContain("But the shopkeeper did not scold him.");
  });

  it("cannot double-print when words exist as well", () => {
    const withWords: StorySegment = {
      ...segNoTimings,
      words: [{ i: 0, segment: 0, speaker: "narrator", text: "लेकिन", startMs: 0, endMs: 200, charStart: 0, charEnd: 6, anchor: "saaras" }],
      timings: [],
    };
    const html = renderToStaticMarkup(createElement(StoryLines, {
      segments: [withWords], current: 0, activeWord: 0, showMeaning: false,
      readerRole: "हामिद", awaitingTurn: false, onPick: () => undefined,
    }));
    // Text is split into spans; normalised textContent equals the source once.
    const text = html.replace(/<[^>]+>/g, "");
    expect(text.split("लेकिन").length - 1).toBe(1);
    expect(text).toContain("दूकानदार ने घुड़कियाँ नहीं दीं।");
  });
});
