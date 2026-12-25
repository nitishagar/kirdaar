import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { figureForSpeaker, figuresForSpeakers } from "../../src/player/Puppets";

const root = path.resolve(import.meta.dirname, "../..");
const expected: Record<string, string> = {
  idgah: "hamid", kabuliwala: "mini", kalki: "vandiyathevan",
};

describe("speaker to puppet figure mapping", () => {
  for (const id of ["idgah", "kabuliwala", "kalki"]) {
    it(`${id}: every speaker maps to the right figure by exact name`, () => {
      const m = JSON.parse(fs.readFileSync(path.join(root, "public/pages", id, "manifest.json"), "utf8"));
      const speakers = Array.from(new Set(m.segments.map((s: { speaker: string }) => s.speaker))) as string[];
      const nonNarrator = speakers.filter((s) => s !== "narrator");
      expect(figureForSpeaker(m.readerRole)).toBe(expected[id]);
      for (const sp of speakers) {
        if (sp === "narrator") expect(figureForSpeaker(sp)).toBeNull();
        else expect(figureForSpeaker(sp), sp).toBeTruthy();
      }
      const figs = figuresForSpeakers(speakers, m.readerRole);
      expect(figs.length).toBeGreaterThanOrEqual(3);
      expect(new Set(figs.map((f) => f.figure)).size).toBe(figs.length);
      expect(figs.some((f) => f.figure === expected[id] && f.isReader)).toBe(true);
      expect(figs.map((f) => f.speaker).sort()).toEqual(nonNarrator.slice(0, 3).sort());
    });
  }
  it("Bengali mother maps to mother, not shopkeeper", () => {
    expect(figureForSpeaker("মা")).toBe("mother");
    expect(figureForSpeaker("মিনি")).toBe("mini");
    expect(figureForSpeaker("কাবুলিওয়ালা")).toBe("rahmat");
  });
  it("new names on a photographed page get a fitting puppet, and nobody loses theirs", () => {
    expect(figuresForSpeakers(["narrator", "बाजार दुकानदार", "हामिद"], "बाजार दुकानदार").map((f) => f.figure)).toEqual(["shopkeeper", "hamid"]);
    const three = figuresForSpeakers(["राम", "श्याम", "बूढ़ी दादी"], "राम");
    expect(three).toHaveLength(3);
    expect(new Set(three.map((f) => f.figure)).size).toBe(3);
    expect(three.find((f) => f.speaker === "बूढ़ी दादी")?.figure).toBe("amina");
    expect(figuresForSpeakers(["दुकानदार", "दूसरा दुकानदार"], "दुकानदार")).toHaveLength(2);
  });
  it("who a speaker is decides the puppet when the name is new", () => {
    const kinds = { "मीरा": "girl", "बूढ़ा माली": "old_man", "रानी": "woman" } as const;
    expect(figuresForSpeakers(["मीरा", "बूढ़ा माली", "रानी"], "मीरा", kinds).map((f) => f.figure)).toEqual(["mini", "azhwarkadiyan", "mother"]);
    expect(figuresForSpeakers(["दुकानदार की बेटी"], "दुकानदार की बेटी", { "दुकानदार की बेटी": "girl" })[0].figure).toBe("mini");
  });
});
