#!/usr/bin/env node
// Generates test-only fixture manifests (never shipped) and temporary draft manifests during Phase 1.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "tests/fixtures/pages/idgah");
fs.mkdirSync(path.join(outDir, "audio"), { recursive: true });

function wav(ms, freq = 220) {
  const rate = 8000;
  const frames = Math.max(1, Math.round((rate * ms) / 1000));
  const buf = Buffer.alloc(44 + frames);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + frames, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate, 28); buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34);
  buf.write("data", 36); buf.writeUInt32LE(frames, 40);
  for (let i = 0; i < frames; i++) buf[44 + i] = 128 + Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 16);
  return buf;
}

function wordsFor(text, id, speaker, durationMs) {
  const spans = [];
  for (const m of text.matchAll(/\S+/gu)) {
    const start = Array.from(text.slice(0, m.index)).length;
    spans.push({ text: m[0], start, end: start + Array.from(m[0]).length });
  }
  return spans.map((w, i) => ({
    i, segment: id, speaker, text: w.text,
    startMs: Math.round((durationMs * i) / Math.max(1, spans.length)),
    endMs: i === spans.length - 1 ? durationMs : Math.round((durationMs * (i + 1)) / Math.max(1, spans.length)),
    charStart: w.start, charEnd: w.end, anchor: "saaras",
  }));
}

export function buildFixtureFromContent(contentPath, targetDir, visiting) {
  const story = JSON.parse(fs.readFileSync(contentPath, "utf8"));
  fs.mkdirSync(path.join(targetDir, "audio"), { recursive: true });
  const sourceText = story.lines.map((l) => l.text).join("\n");
  let cursor = 0;
  const segments = story.lines.map((line, id) => {
    const chars = Array.from(line.text);
    const dur = Math.max(600, chars.length * 55);
    fs.writeFileSync(path.join(targetDir, "audio", `line-${String(id).padStart(2, "0")}.wav`), wav(dur, 200 + (id % 5) * 30));
    const seg = {
      id, speaker: line.speaker, text: line.text,
      audio: `/pages/${story.storyId}/audio/line-${String(id).padStart(2, "0")}.wav`,
      durationMs: dur, meaning: line.meaning_en,
      charStart: cursor, charEnd: cursor + chars.length,
      isReader: line.speaker === story.readerRole,
      words: wordsFor(line.text, id, line.speaker, dur),
      timings: wordsFor(line.text, id, line.speaker, dur),
    };
    cursor += chars.length + 1;
    return seg;
  });
  const voices = {};
  for (const sp of new Set(story.lines.map((l) => l.speaker))) voices[sp] = `fixture-${sp}`;
  const manifest = {
    version: 1, timingVersion: 2, storyId: story.storyId, title: story.title, titleEn: story.titleEn,
    language: story.language, langCode: story.langCode, tone: "gold", blurb: "A fixture story for tests.",
    readerRole: story.readerRole, mode: "play", fixture: true, placeholderAudio: true, provider: "test",
    model: "fixture", voices, sourceText,
    credits: {
      author: story.source.author, authorDeathYear: story.source.authorDeathYear,
      work: story.source.work, sourceUrl: story.source.url,
      licence: "Public domain in India; Wikisource CC BY-SA.",
    },
    segments,
    recall: story.recall.map((q, i) => ({
      id: q.id, askedBy: q.askedBy, question: q.question, question_en: q.question_en,
      keyPoints: q.keyPoints, options: q.options.map((o) => ({ text: o.text, grade: o.grade, text_en: o.text_en })),
      promptAudio: `/pages/${story.storyId}/audio/recall-${i}.wav`,
      nextAskAudio: `/pages/${story.storyId}/audio/next-${i}.wav`,
      storyLine: { text: q.where.quote, text_en: q.where.quote_en },
    })),
    readOn: story.readOn ? { sourceUrl: story.source.url, paragraphs: story.readOn.paragraphs, gaps: story.readOn.gaps, credits: "Public domain; Wikisource" } : null,
  };
  for (let i = 0; i < story.recall.length; i++) {
    fs.writeFileSync(path.join(targetDir, "audio", `recall-${i}.wav`), wav(500, 300));
    fs.writeFileSync(path.join(targetDir, "audio", `next-${i}.wav`), wav(500, 350));
  }
  if (visiting) {
    for (const seg of manifest.segments) seg.audio = seg.audio.replace(`/pages/${story.storyId}`, `/fixture/${story.storyId}`);
    for (const q of manifest.recall) {
      q.promptAudio = q.promptAudio.replace(`/pages/${story.storyId}`, `/fixture/${story.storyId}`);
      q.nextAskAudio = q.nextAskAudio.replace(`/pages/${story.storyId}`, `/fixture/${story.storyId}`);
    }
  }
  fs.writeFileSync(path.join(targetDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  if (manifest.readOn) {
    fs.writeFileSync(path.join(targetDir, "readon.json"), JSON.stringify(manifest.readOn, null, 2));
  }
  return manifest;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const contentDir = path.resolve(root, "thoughts/shared/content");
  buildFixtureFromContent(path.join(contentDir, "idgah.json"), outDir, true);
  // Temporary draft pages for server-side import; Phase 3 replaces them with live Bulbul builds.
  fs.mkdirSync(path.join(root, "public/pages"), { recursive: true });
  const index = [];
  for (const id of ["idgah", "kabuliwala", "kalki"]) {
    const dir = path.join(root, "public/pages", id);
    const m = buildFixtureFromContent(path.join(contentDir, `${id}.json`), dir, false);
    m.audioFolder = undefined;
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(m, null, 2));
    index.push({ id, title: m.title, titleEn: m.titleEn, language: m.language, langCode: m.langCode, author: m.credits.author, blurb: m.blurb, titleUrl: `/read/${id}` });
  }
  fs.writeFileSync(path.join(root, "public/pages/index.json"), JSON.stringify(index, null, 2));
  console.log("fixture pages built");
}
