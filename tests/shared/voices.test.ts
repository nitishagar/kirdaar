import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { validateChoiceQuestion } from "../../src/shared/artifact";

const root = path.resolve(import.meta.dirname, "../..");
const ids = ["idgah", "kabuliwala", "kalki"];
const manifests = ids.map((id) => ({ id, m: JSON.parse(fs.readFileSync(path.join(root, "public/pages", id, "manifest.json"), "utf8")) }));

describe("shipped manifests and voices", () => {
  for (const { id, m } of manifests) {
    it(`${id}: Bulbul v4-flash voices, distinct per speaker, no placeholder audio`, () => {
      expect(m.version).toBe(1);
      expect(m.timingVersion).toBe(2);
      expect(m.provider).toBe("sarvam");
      expect(m.model).toBe("bulbul:v4-flash");
      expect(m.placeholderAudio).toBe(false);
      expect(m.voices).toBeTruthy();
      const voiceValues = Object.values(m.voices) as string[];
      expect(new Set(voiceValues).size).toBe(voiceValues.length);
      const speakers = Array.from(new Set(m.segments.map((s: { speaker: string }) => s.speaker)));
      for (const sp of speakers) expect(m.voices[sp as string], `${id} ${sp}`).toBeTruthy();
      expect(speakers.length).toBeGreaterThanOrEqual(3);
      expect(m.segments.length).toBeGreaterThanOrEqual(15);
      // v4-flash is the default; only the Bengali mother may use v3.
      const v3 = voiceValues.filter((v) => /^(priya|ritu|neha|pooja|rohan|aditya|ashutosh|rahul)$/.test(v));
      if (v3.length) expect(id).toBe("kabuliwala");
      for (const seg of m.segments) {
        expect(seg.audio).toMatch(new RegExp(`^/pages/${id}/audio/`));
        const file = path.join(root, "public", seg.audio.replace(/^\//, ""));
        expect(fs.existsSync(file), file).toBe(true);
        expect(fs.statSync(file).size).toBeGreaterThan(1000);
        expect(seg.meaning).toBeTruthy();
        if (seg.words.length === 0) expect(seg.timings).toBeNull();
        else expect(seg.words.every((w: { anchor: string }) => w.anchor === "saaras")).toBe(true);
      }
    });
    it(`${id}: recall options are three distinct with exactly one right and all prompt/next-ask audio exists`, () => {
      expect(m.recall.length).toBeGreaterThanOrEqual(1);
      for (const q of m.recall) {
        expect(validateChoiceQuestion(q)).toEqual([]);
        expect(q.promptAudio).toMatch(new RegExp(`^/pages/${id}/audio/recall-`));
        for (const url of [q.promptAudio, q.nextAskAudio, ...Object.values(q.nextAskAudios ?? {})]) {
          const file = path.join(root, "public", url.replace(/^\//, ""));
          expect(fs.existsSync(file), file).toBe(true);
          expect(fs.statSync(file).size).toBeGreaterThan(1000);
        }
        expect(Object.keys(q.nextAskAudios ?? {}).sort()).toEqual(["1", "3", "7"]);
      }
    });
  }
});
