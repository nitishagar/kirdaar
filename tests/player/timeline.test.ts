import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { activeWordAt, timelineIndex, validateWordTimings } from "../../src/shared/timings";
import type { PageArtifact } from "../../src/shared/contracts";

const root = path.resolve(import.meta.dirname, "../..");
const manifests: PageArtifact[] = ["idgah", "kabuliwala", "kalki"].map((id) =>
  JSON.parse(fs.readFileSync(path.join(root, "public/pages", id, "manifest.json"), "utf8")) as PageArtifact,
);

describe("anchored word timeline", () => {
  for (const m of manifests) {
    it(`${m.storyId}: timings are monotonic, anchored saaras or explicitly null, last word ends at line end`, () => {
      for (const seg of m.segments) {
        if (!seg.words.length) {
          expect(seg.timings).toBeNull();
          continue;
        }
        expect(seg.words.every((w) => w.anchor === "saaras")).toBe(true);
        expect(validateWordTimings(seg.words, seg.durationMs).problems).toEqual([]);
        const first = seg.words[0];
        expect(activeWordAt(seg.words, first.startMs - 1, seg.durationMs)).toBe(-1);
        expect(activeWordAt(seg.words, seg.durationMs, seg.durationMs)).toBe(-1);
        const last = seg.words[seg.words.length - 1];
        expect(Math.abs(last.endMs - seg.durationMs)).toBeLessThanOrEqual(120);
        let prev = -1;
        for (let ms = 0; ms <= seg.durationMs; ms += Math.max(1, Math.floor(seg.durationMs / 40))) {
          const idx = timelineIndex(seg.words, ms, seg.durationMs);
          expect(idx).toBeGreaterThanOrEqual(prev);
          prev = idx;
        }
      }
    });
  }
  it("most lines are word-anchored; none is interpolated", () => {
    const anchored = manifests.flatMap((m) => m.segments).filter((s) => s.words.length).length;
    expect(anchored).toBeGreaterThan(40);
  });
});
