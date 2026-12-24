#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const valueOf = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
const root = path.resolve(valueOf("--root", path.resolve(import.meta.dirname, "..")));
const pagesDir = path.resolve(valueOf("--pages-dir", path.join(root, "public/pages")));
const findings = [];
let shipped = 0;
function resolveAudio(url) {
  if (url.startsWith("/pages/")) return path.join(pagesDir, url.slice("/pages/".length));
  const rel = url.replace(/^\/pages\/[^/]+\//, "");
  return path.join(pagesDir, rel);
}

for (const entry of fs.readdirSync(pagesDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const manifestPath = path.join(pagesDir, entry.name, "manifest.json");
  if (!fs.existsSync(manifestPath)) continue;
  const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (m.fixture) continue;
  shipped++;
  const label = entry.name;
  if (m.provider !== "sarvam") findings.push(`${label}: provider must be sarvam`);
  if (m.model !== "bulbul:v4-flash") findings.push(`${label}: model must be bulbul:v4-flash`);
  if (m.placeholderAudio !== false) findings.push(`${label}: placeholderAudio must be false`);
  if (!m.voices || typeof m.voices !== "object") findings.push(`${label}: missing voices map`);
  else {
    const entries = Object.entries(m.voices);
    const seen = new Map();
    for (const [speaker, voice] of entries) {
      const v3Only = ["priya", "neha", "pooja", "rohan", "aditya", "ashutosh", "rahul"].includes(voice);
      if (v3Only) {
        if (!(label === "kabuliwala" && speaker === "মা" && voice === "priya")) findings.push(`${label}: v3 speaker allowed only for the Bengali mother`);
      } else if (typeof voice !== "string" || !voice) findings.push(`${label}: empty voice for ${speaker}`);
      if (seen.has(voice)) findings.push(`${label}: voice ${voice} reused by ${seen.get(voice)} and ${speaker}`);
      seen.set(voice, speaker);
    }
    const speakers = new Set(m.segments.map((s) => s.speaker));
    for (const sp of speakers) if (!(sp in m.voices)) findings.push(`${label}: speaker ${sp} has no voice`);
  }
  if (!Array.isArray(m.segments) || m.segments.length < 10) findings.push(`${label}: fewer than 10 generated lines`);
  for (const seg of m.segments || []) {
    if (!seg.audio) findings.push(`${label}: segment ${seg.id} has no audio`);
    else {
      const audioFile = resolveAudio(seg.audio);
      if (!fs.existsSync(audioFile) || fs.statSync(audioFile).size < 100) findings.push(`${label}: segment ${seg.id} audio file missing/empty: ${seg.audio}`);
    }
    if (!seg.words?.length) {
      if (seg.timings !== null) findings.push(`${label}: segment ${seg.id} has no anchored timings and timings is not null`);
    } else if (seg.words.some((w) => w.anchor !== "saaras")) findings.push(`${label}: segment ${seg.id} timing not anchored saaras`);
    if (!seg.meaning) findings.push(`${label}: segment ${seg.id} missing meaning`);
    if (seg.durationMs && seg.words?.length) {
      const last = seg.words[seg.words.length - 1];
      if (Math.abs(last.endMs - seg.durationMs) > 120) findings.push(`${label}: segment ${seg.id} last word does not end with audio`);
    }
  }
  for (const q of m.recall || []) {
    if (!q.options || q.options.length !== 3) findings.push(`${label}: recall ${q.id} needs 3 options`);
    else {
      const texts = new Set(q.options.map((o) => o.text));
      if (texts.size !== 3) findings.push(`${label}: recall ${q.id} options not distinct`);
      if (q.options.filter((o) => o.grade === 3).length !== 1) findings.push(`${label}: recall ${q.id} needs exactly one grade-3 option`);
    }
    for (const field of ["promptAudio", "nextAskAudio"]) {
      if (!q[field]) findings.push(`${label}: recall ${q.id} missing ${field}`);
      else {
        const file = resolveAudio(q[field]);
        if (!fs.existsSync(file) || fs.statSync(file).size < 100) findings.push(`${label}: recall ${q.id} ${field} file missing`);
      }
    }
    if (q.nextAskAudios) {
      for (const days of ["1", "3", "7"]) {
        const url = q.nextAskAudios[days];
        if (!url) findings.push(`${label}: recall ${q.id} missing nextAskAudios.${days}`);
        else {
          const file = resolveAudio(url);
          if (!fs.existsSync(file) || fs.statSync(file).size < 100) findings.push(`${label}: recall ${q.id} nextAskAudios.${days} file missing`);
        }
      }
    } else findings.push(`${label}: recall ${q.id} missing nextAskAudios`);
  }
  if (m.model === "bulbul:v4-flash" && m.segments.length && m.credits?.authorDeathYear > 2000) findings.push(`${label}: wrong death year`);
}
if (findings.length) {
  for (const f of findings) console.log(`PAGE: ${f}`);
  console.log(`check:pages failed: ${findings.length} finding(s)`);
  process.exit(1);
}
console.log(`check:pages ok: ${shipped} shipped page(s) checked`);
