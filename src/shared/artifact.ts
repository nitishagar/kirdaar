import { ARTIFACT_VERSION, TIMING_VERSION, type PageArtifact, type RecallQuestion, type StorySegment, type WordTiming } from "./contracts";
import { validateWordTimings } from "./timings";

export function collapseSpace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function foldQuotes(text: string): string {
  return text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
}

export function canonicalText(text: string): string {
  return foldQuotes(collapseSpace(text));
}

export type SentenceSpan = { id: number; text: string; charStart: number; charEnd: number };

/** Cut free text into ordered sentence spans without dropping any character of the source. */
export function sentenceSpans(text: string): SentenceSpan[] {
  const chars = Array.from(text);
  const spans: SentenceSpan[] = [];
  let begin = -1;
  let finish = -1;
  const close = () => {
    if (begin >= 0) spans.push({ id: spans.length, text: chars.slice(begin, finish + 1).join(""), charStart: begin, charEnd: finish + 1 });
    begin = -1;
    finish = -1;
  };
  const enders = new Set([".", "!", "?", "।", "॥", "…", ";"]);
  for (let pos = 0; pos < chars.length; pos++) {
    const ch = chars[pos];
    if (/\s/.test(ch)) {
      if (ch === "\n") close();
      continue;
    }
    if (begin < 0) begin = pos;
    finish = pos;
    if (enders.has(ch)) {
      while (pos + 1 < chars.length && /["'”’)\]]/.test(chars[pos + 1])) finish = ++pos;
      close();
    }
  }
  close();
  // A punctuation-only fragment belongs to the span before it.
  const out: SentenceSpan[] = [];
  for (const span of spans) {
    if (!/[\p{L}\p{N}]/u.test(span.text) && out.length) {
      const prev = out[out.length - 1];
      const glue = prev.charEnd === span.charStart ? "" : " ";
      prev.text += glue + span.text;
      prev.charEnd = span.charEnd;
    } else out.push({ ...span });
  }
  return out.map((s, i) => ({ ...s, id: i }));
}

export function validateChoiceQuestion(item: RecallQuestion): string[] {
  const errors: string[] = [];
  const choices = item.options ?? [];
  if (choices.length !== 3) errors.push(`recall ${item.id}: expected exactly three options, got ${choices.length}`);
  const seen = new Set<string>();
  let right = 0;
  for (const choice of choices) {
    const key = collapseSpace(choice.text);
    if (seen.has(key)) errors.push(`recall ${item.id}: duplicate option "${key}"`);
    seen.add(key);
    if (!Number.isInteger(choice.grade) || choice.grade < 0 || choice.grade > 3) errors.push(`recall ${item.id}: option grade out of range`);
    if (choice.grade === 3) right++;
  }
  if (right !== 1) errors.push(`recall ${item.id}: expected exactly one grade-3 option, got ${right}`);
  return errors;
}

export function wordSpanErrors(segment: StorySegment): string[] {
  const chars = Array.from(segment.text);
  const errors: string[] = [];
  let cursor = 0;
  for (const word of segment.words) {
    if (word.charStart < cursor) errors.push(`segment ${segment.id}: word "${word.text}" overlaps the previous word`);
    if (word.charStart < 0 || word.charEnd > chars.length || word.charEnd <= word.charStart) {
      errors.push(`segment ${segment.id}: word "${word.text}" has an invalid span`);
      continue;
    }
    if (chars.slice(word.charStart, word.charEnd).join("") !== word.text) errors.push(`segment ${segment.id}: span does not spell "${word.text}"`);
    cursor = word.charEnd;
  }
  return errors;
}

export function segmentSpanErrors(sourceText: string, segments: StorySegment[]): string[] {
  if (!segments.length) return ["artifact: no segments"];
  const chars = Array.from(sourceText);
  const owner: boolean[] = new Array(chars.length).fill(false);
  const errors: string[] = [];
  let cursor = 0;
  for (const segment of segments) {
    const { charStart: start, charEnd: end } = segment;
    if (start === undefined || end === undefined) { errors.push(`segment ${segment.id}: missing source span`); continue; }
    if (start < cursor) errors.push(`segment ${segment.id}: overlaps the previous segment`);
    if (start < 0 || end > chars.length || end <= start) { errors.push(`segment ${segment.id}: span out of range`); continue; }
    if (chars.slice(start, end).join("") !== segment.text) errors.push(`segment ${segment.id}: span text mismatch`);
    for (let k = start; k < end; k++) {
      if (owner[k]) errors.push(`segment ${segment.id}: shared character at ${k}`);
      owner[k] = true;
    }
    cursor = end;
  }
  for (let k = 0; k < chars.length; k++) {
    if (!owner[k] && !/\s/.test(chars[k])) { errors.push(`sourceText: uncovered character at ${k}`); break; }
  }
  return errors;
}

export function checkArtifact(input: unknown): { valid: boolean; issues: string[]; value?: PageArtifact } {
  const issues: string[] = [];
  if (typeof input !== "object" || input === null) return { valid: false, issues: ["artifact must be an object"] };
  const a = input as Partial<PageArtifact>;
  if (a.version !== ARTIFACT_VERSION) issues.push(`version must be ${ARTIFACT_VERSION}`);
  if (a.timingVersion !== TIMING_VERSION) issues.push(`timingVersion must be ${TIMING_VERSION}`);
  for (const field of ["storyId", "title", "language", "langCode", "readerRole"] as const) {
    if (!a[field] || typeof a[field] !== "string") issues.push(`missing ${field}`);
  }
  if (a.mode !== "play" && a.mode !== "narration") issues.push("mode must be play or narration");
  const c = a.credits;
  if (!c || !c.author || !c.work || !c.sourceUrl || !c.licence || !Number.isFinite(c.authorDeathYear)) issues.push("incomplete credits");
  if (a.provider !== undefined && typeof a.provider !== "string") issues.push("provider must be a string");
  if (a.placeholderAudio === true && !a.fixture) issues.push("placeholder audio on a shipped artifact");
  if (!Array.isArray(a.segments) || !a.segments.length) issues.push("missing segments");
  else {
    const speakers = new Set<string>();
    for (const seg of a.segments) {
      if (!seg.text || !seg.speaker) issues.push(`segment ${seg.id}: missing text or speaker`);
      speakers.add(seg.speaker);
      if (!seg.words?.length) {
        if (seg.timings !== null) issues.push(`segment ${seg.id}: no words and timings is not null`);
      } else {
        const tc = validateWordTimings(seg.words, seg.durationMs);
        if (!tc.ok) issues.push(...tc.problems);
        issues.push(...wordSpanErrors(seg));
      }
    }
    if (typeof a.sourceText === "string") issues.push(...segmentSpanErrors(a.sourceText, a.segments));
    else if (a.segments.some((s) => s.charStart === undefined || s.charEnd === undefined)) issues.push("sourceText missing while spans incomplete");
    if (a.mode === "narration" && speakers.size > 1) issues.push("narration artifact has multiple speakers");
  }
  if (!Array.isArray(a.recall) || !a.recall.length) issues.push("missing recall");
  else for (const q of a.recall) {
    if (!q.id || !q.question || !Array.isArray(q.keyPoints) || !q.keyPoints.length) issues.push("recall item incomplete");
    else issues.push(...validateChoiceQuestion(q));
  }
  return issues.length ? { valid: false, issues } : { valid: true, issues, value: a as PageArtifact };
}

export function clampWordsToDuration(words: WordTiming[], durationMs: number): WordTiming[] {
  const ordered = words.map((w, n) => ({ ...w, i: n })).sort((x, y) => x.startMs - y.startMs || x.i - y.i);
  return ordered.map((w, n) => ({
    ...w,
    i: n,
    startMs: Math.max(0, Math.min(durationMs - 1, Math.round(w.startMs))),
    endMs: Math.max(1, Math.min(durationMs, Math.round(w.endMs))),
  }));
}
