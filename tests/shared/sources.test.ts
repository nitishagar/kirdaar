import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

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

  it("storyLine check rejects a changed word and a mismatch with the reviewed content", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kirdaar-storyline-"));
    const write = (rel: string, value: unknown) => {
      const target = path.join(dir, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, typeof value === "string" ? value : JSON.stringify(value, null, 2));
    };
    const sourceText = "Once upon a time there was a boy.\nHe hit the ball.";
    const quote = "Once upon a time there was a boy.";
    const content = {
      lines: [
        { text: "Once upon a time there was a boy.", meaning_en: "A boy lived." },
        { text: "He hit the ball.", meaning_en: "He struck it." },
      ],
      recall: [{ id: "q1", question: "Who was there?", where: { quote, quote_en: "Once there was a boy." } }],
    };
    const manifest = {
      storyId: "story",
      fixture: true,
      credits: { sourceUrl: "https://example.org/wiki/Story" },
      sourceText,
      segments: [
        { id: 0, text: content.lines[0].text, meaning: content.lines[0].meaning_en },
        { id: 1, text: content.lines[1].text, meaning: content.lines[1].meaning_en },
      ],
      recall: [{ id: "q1", question: "Who was there?", storyLine: { text: quote, text_en: "Once there was a boy." } }],
    };
    write("sources/meta.json", { story: { url: "https://example.org/wiki/Story" } });
    write("sources/story.txt", sourceText);
    write("content/story.json", content);
    write("public/pages/story/manifest.json", manifest);
    const run = () => spawnSync(process.execPath, [path.join(root, "scripts/check-sources.mjs"), "--root", dir, "--no-fixture"], { encoding: "utf8" });
    const ok = run();
    expect(ok.status, ok.stdout).toBe(0);

    manifest.recall[0].storyLine.text = "Once upon a time there was a cat.";
    write("public/pages/story/manifest.json", manifest);
    const mismatched = run();
    expect(mismatched.status).toBe(1);
    expect(mismatched.stdout).toMatch(/storyLine differs from reviewed content/);

    content.recall[0].where.quote = "Once upon a time there was a girl.";
    manifest.recall[0].storyLine.text = content.recall[0].where.quote;
    write("content/story.json", content);
    write("public/pages/story/manifest.json", manifest);
    const changed = run();
    expect(changed.status).toBe(1);
    expect(changed.stdout).toMatch(/story line not verbatim in story source/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
