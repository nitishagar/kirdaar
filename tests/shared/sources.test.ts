import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const clean = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
const meta = JSON.parse(fs.readFileSync(path.join(root, "sources/meta.json"), "utf8"));

describe("bundled story sources", () => {
  for (const id of ["idgah", "kabuliwala", "kalki"]) {
    it(`${id}: every line is verbatim in stored source and links exact Wikisource page`, () => {
      const m = JSON.parse(fs.readFileSync(path.join(root, "public/pages", id, "manifest.json"), "utf8"));
      expect(m.credits.sourceUrl).toBe(meta[id].url);
      expect(m.credits.sourceUrl).toMatch(/^https:\/\/[^/]+\/wiki\/[^/]+/);
      expect(m.credits.sourceUrl).not.toMatch(/\/Main_Page|\/Index$/);
      expect(m.credits.licence).toMatch(/Public domain/);
      expect(m.credits.authorDeathYear).toBeGreaterThan(1900);
      const raw = fs.readFileSync(path.join(root, "sources", `${id}.txt`), "utf8").split("\n").filter((l) => l.trim() !== "[[CUT]]").join("\n");
      const source = clean(raw);
      const content = JSON.parse(fs.readFileSync(path.join(root, "content", `${id}.json`), "utf8"));
      let cursor = 0;
      for (const seg of m.segments) {
        const at = source.indexOf(clean(seg.text), cursor);
        expect(at, `${id}: ${seg.text.slice(0, 40)}`).toBeGreaterThanOrEqual(0);
        cursor = at + clean(seg.text).length;
        expect(seg.meaning, `${id} line ${seg.id} meaning must be reviewed meaning_en`).toBe(content.lines[seg.id].meaning_en);
      }
      expect(m.segments.length).toBe(content.lines.length);
    });
  }
  it("Idgah read-on is verbatim from the stored read-on source with exact URL", () => {
    const m = JSON.parse(fs.readFileSync(path.join(root, "public/pages/idgah/manifest.json"), "utf8"));
    const readon = JSON.parse(fs.readFileSync(path.join(root, "public/pages/idgah/readon.json"), "utf8"));
    expect(readon.sourceUrl).toBe(meta.idgah.url);
    const source = clean(fs.readFileSync(path.join(root, "sources/idgah-readon.txt"), "utf8"));
    let cursor = 0;
    for (const p of readon.paragraphs) {
      const at = source.indexOf(clean(p), cursor);
      expect(at, p.slice(0, 40)).toBeGreaterThanOrEqual(0);
      cursor = at + clean(p).length;
    }
    expect(m.readOn.sourceUrl).toBe(meta.idgah.url);
    expect(readon.paragraphs.length).toBeGreaterThanOrEqual(4);
  });
});
