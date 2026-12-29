#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const valueOf = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
const root = path.resolve(valueOf("--root", path.resolve(import.meta.dirname, "..")));
const pagesDir = path.resolve(valueOf("--pages-dir", path.join(root, "public/pages")));
const sourcesDir = path.resolve(valueOf("--sources-dir", path.join(root, "sources")));
const includeFixture = !args.includes("--no-fixture");

const clean = (s) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
const storyLineClean = (s) => clean(s).replace(/[\u200b-\u200d\ufeff]/g, "").replace(/["'`]/g, "");
const readSource = (name) => {
  const file = path.join(sourcesDir, name);
  if (!fs.existsSync(file)) return null;
  return fs.readFileSync(file, "utf8").split("\n").filter((line) => line.trim() !== "[[CUT]]").join("\n");
};

const meta = JSON.parse(fs.readFileSync(path.join(sourcesDir, "meta.json"), "utf8"));
const findings = [];
const checked = [];
const manifestFiles = [];
function collect(dir, recurse) {
  if (!fs.existsSync(dir)) return;
  if (recurse) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) collect(path.join(dir, entry.name), false);
    }
  } else {
    const file = path.join(dir, "manifest.json");
    if (fs.existsSync(file)) manifestFiles.push(file);
  }
}
collect(pagesDir, true);
if (includeFixture) collect(path.join(root, "tests/fixtures/pages/idgah"), false);

for (const manifestFile of manifestFiles) {
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  const storyId = manifest.storyId;
  const storyMeta = meta[storyId];
  const label = `${path.relative(root, manifestFile)} (${storyId})`;
  if (!storyMeta) { findings.push(`${label}: no source metadata`); continue; }
  const url = manifest.credits?.sourceUrl;
  if (url !== storyMeta.url) findings.push(`${label}: source URL is not the exact stored page URL`);
  if (!/^https?:\/\/[^/]+\/wiki\/[^/]+/.test(url || "") || /\/(Main_Page|Index|Special:)/i.test(url || "")) {
    findings.push(`${label}: source URL looks like an index URL, not the exact page`);
  }
  const sourceName = storyMeta.sourceFile || `sources/${storyId}.txt`;
  const sceneSourceRaw = readSource(`${storyId}.txt`);
  if (sceneSourceRaw === null) { findings.push(`${label}: missing ${sourceName}`); continue; }
  const scene = clean(sceneSourceRaw);
  let cursor = 0;
  for (const seg of manifest.segments || []) {
    const needle = clean(seg.text);
    const at = scene.indexOf(needle, cursor);
    if (at < 0) findings.push(`${label}: line not verbatim in source: ${seg.text.slice(0, 48)}`);
    else cursor = at + needle.length;
  }
  const contentFile = path.join(root, "content", `${storyId}.json`);
  if (fs.existsSync(contentFile)) {
    const content = JSON.parse(fs.readFileSync(contentFile, "utf8"));
    for (const seg of manifest.segments || []) {
      const expected = content.lines[seg.id];
      if (!expected) { findings.push(`${label}: segment ${seg.id} has no content line`); continue; }
      if (seg.text !== expected.text) findings.push(`${label}: segment ${seg.id} text differs from reviewed content`);
      if (seg.meaning !== expected.meaning_en) findings.push(`${label}: segment ${seg.id} meaning is not the reviewed meaning_en`);
    }
    for (const q of manifest.recall || []) {
      const expected = content.recall.find((r) => r.id === q.id);
      if (!expected) findings.push(`${label}: recall ${q.id} not in content`);
      else {
        if (q.question !== expected.question) findings.push(`${label}: recall ${q.id} question differs from content`);
        const where = expected.where;
        if (!where?.quote || !where?.quote_en) findings.push(`${label}: recall ${q.id} has no reviewed story line in content`);
        else if (!q.storyLine || q.storyLine.text !== where.quote || q.storyLine.text_en !== where.quote_en) {
          findings.push(`${label}: recall ${q.id} storyLine differs from reviewed content`);
        }
      }
    }
  } else if (!manifest.fixture) {
    findings.push(`${label}: missing content/${storyId}.json for meaning check`);
  }
  const storyLineHaystack = storyLineClean(`${manifest.sourceText ?? ""}\n${(manifest.readOn?.paragraphs ?? []).join("\n")}`);
  for (const q of manifest.recall || []) {
    if (!q.storyLine?.text) { findings.push(`${label}: recall ${q.id} missing storyLine`); continue; }
    const parts = q.storyLine.text.split("…").map(storyLineClean).filter(Boolean);
    if (!parts.length) findings.push(`${label}: recall ${q.id} story line is empty`);
    for (const part of parts) {
      if (!storyLineHaystack.includes(part)) findings.push(`${label}: recall ${q.id} story line not verbatim in story source: ${part.slice(0, 48)}`);
    }
  }
  if (manifest.readOn) {
    if (manifest.readOn.sourceUrl !== storyMeta.url) findings.push(`${label}: read-on source URL is not the exact stored page URL`);
    const readonFile = storyId === "idgah" ? "idgah-readon.txt" : null;
    if (readonFile) {
      const readonRaw = readSource(readonFile);
      if (readonRaw === null) findings.push(`${label}: missing ${readonFile}`);
      else {
        const readon = clean(readonRaw);
        let rcur = 0;
        for (const paragraph of manifest.readOn.paragraphs || []) {
          const needle = clean(paragraph);
          const at = readon.indexOf(needle, rcur);
          if (at < 0) findings.push(`${label}: read-on paragraph not verbatim in source: ${paragraph.slice(0, 48)}`);
          else rcur = at + needle.length;
        }
      }
    } else if ((manifest.readOn.paragraphs || []).length) {
      findings.push(`${label}: read-on source file missing for ${storyId}`);
    }
  }
    checked.push(storyId);
}
if (findings.length) {
  for (const f of findings) console.log(`SOURCE: ${f}`);
  console.log(`check:sources failed: ${findings.length} finding(s)`);
  process.exit(1);
}
console.log(`check:sources ok: ${checked.length} manifest(s) verbatim against stored sources`);
