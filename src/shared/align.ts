// Word-aware reading comparison over Unicode grapheme clusters; deterministic and dependency-free.
export type WordPair = { expectedIndex: number; heardIndex: number; weight: number; word: string };
export type Comparison = {
  coverage: number;
  longestRunRatio: number;
  matchedAksharas: number;
  totalAksharas: number;
  pairs: WordPair[];
  matchedIndices: number[];
  heardWords: string[];
  expectedWords: string[];
};

const WORD_PATTERN = /[\p{L}\p{M}\p{N}]+/gu;
const segmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

export function splitGraphemes(text: string): string[] {
  const normalized = text.normalize("NFC");
  if (segmenter) return Array.from(segmenter.segment(normalized), (s) => s.segment);
  return Array.from(normalized);
}

const CHILLU: Record<string, string> = { "ൺ": "ണ്", "ൻ": "ന്", "ർ": "ര്", "ൽ": "ല്", "ൾ": "ള്" };

/** Malayalam final consonants have two encodings that look and sound alike (അവൻ്റെ, അവന്റെ). */
export function plainChillu(text: string): string {
  return text.replace(/[ൺൻർൽൾ]/g, (c) => CHILLU[c]).replace(/\u0d4d{2,}/g, "\u0d4d");
}

/** Short and long i, u, e and o signs sit at the same place in every Indic block; Saaras and the page often differ only there. */
export function foldVowelLength(text: string): string {
  return Array.from(text, (c) => {
    const code = c.codePointAt(0)!;
    const place = code & 0x7f;
    const long = code >= 0x0900 && code <= 0x0d7f && (place === 0x40 || place === 0x42 || place === 0x47 || place === 0x4b);
    return long ? String.fromCodePoint(code - 1) : c;
  }).join("");
}

export function stripMarks(text: string): string {
  return splitGraphemes(plainChillu(text)).filter((g) => /[\p{L}\p{M}\p{N}]/u.test(g)).join("");
}

export function wordsOf(text: string): string[] {
  return (text.match(WORD_PATTERN) ?? []).map((word) => word.normalize("NFC"));
}

export function aksharaWeight(word: string): number {
  return splitGraphemes(stripMarks(word)).length;
}

function lcsTable(a: string[], b: string[]): number {
  const row = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j++) {
      const previous = row[j];
      row[j] = x === b[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]);
      diagonal = previous;
    }
  }
  return row[b.length];
}

/** 1 exact, 0.5 for a near-miss (small edit, high overlap), 0 unrelated. */
export function resemblance(expected: string, heard: string): number {
  const a = splitGraphemes(stripMarks(expected));
  const b = splitGraphemes(stripMarks(heard));
  if (!a.length || !b.length) return 0;
  const left = a.join("");
  const right = b.join("");
  if (left === right) return 1;
  if (foldVowelLength(left) === foldVowelLength(right)) return 0.5;
  const shared = lcsTable(a, b);
  const dice = (2 * shared) / (a.length + b.length);
  return dice >= 0.7 && Math.abs(a.length - b.length) <= 2 ? 0.5 : 0;
}

const soundOf = (word: string): string => foldVowelLength(stripMarks(word));

/** Many Indian languages write a compound joined or apart (మామిడిపళ్ళు, మామిడి పళ్ళు). Heard parts that spell one printed word become that word. */
export function joinHeard<T>(expected: string[], heard: T[], textOf: (item: T) => string, join: (run: T[]) => T): T[] {
  const printed = new Set(expected.map(soundOf));
  const out: T[] = [];
  for (let i = 0; i < heard.length; ) {
    let taken = 1;
    if (!printed.has(soundOf(textOf(heard[i])))) {
      for (const size of [3, 2]) {
        const run = heard.slice(i, i + size);
        if (run.length === size && printed.has(soundOf(run.map(textOf).join("")))) { taken = size; break; }
      }
    }
    out.push(taken === 1 ? heard[i] : join(heard.slice(i, i + taken)));
    i += taken;
  }
  return out;
}

/** The other way round: one heard word that spells two or three printed neighbours becomes those words. */
function splitHeard(expected: string[], heard: string[]): string[] {
  const printed = new Set(expected.map(soundOf));
  return heard.flatMap((word) => {
    const plain = soundOf(word);
    if (printed.has(plain)) return [word];
    for (const size of [2, 3]) {
      for (let i = 0; i + size <= expected.length; i++) {
        const run = expected.slice(i, i + size);
        if (soundOf(run.join("")) === plain) return run;
      }
    }
    return [word];
  });
}

export function compareText(expected: string, heard: string): Comparison {
  const expectedWords = wordsOf(expected);
  const heardWords = splitHeard(expectedWords, joinHeard(expectedWords, wordsOf(heard), (w) => w, (run) => run.join("")));
  const totalAksharas = expectedWords.reduce((sum, word) => sum + aksharaWeight(word), 0);
  if (!expectedWords.length || !heardWords.length) {
    return { coverage: 0, longestRunRatio: 0, matchedAksharas: 0, totalAksharas, pairs: [], matchedIndices: [], heardWords, expectedWords };
  }
  const rows = expectedWords.length;
  const cols = heardWords.length;
  const weight = expectedWords.map((word) => heardWords.map((other) => resemblance(word, other)));
  // Weighted LCS over word pairs.
  const best = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], weight[i][j] > 0 ? best[i + 1][j + 1] + weight[i][j] : 0);
    }
  }
  const pairs: WordPair[] = [];
  for (let i = 0, j = 0; i < rows && j < cols; ) {
    if (weight[i][j] > 0 && Math.abs(best[i][j] - (best[i + 1][j + 1] + weight[i][j])) < 1e-9) {
      pairs.push({ expectedIndex: i, heardIndex: j, weight: weight[i][j], word: expectedWords[i] });
      i++; j++;
    } else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  }
  let matchedAksharas = 0;
  for (const p of pairs) matchedAksharas += p.weight * aksharaWeight(p.word);
  let run = 0;
  let longest = 0;
  let previous = -2;
  for (const p of pairs) {
    run = p.expectedIndex === previous + 1 ? run + p.weight * aksharaWeight(p.word) : p.weight * aksharaWeight(p.word);
    longest = Math.max(longest, run);
    previous = p.expectedIndex;
  }
  return {
    coverage: matchedAksharas / totalAksharas,
    longestRunRatio: longest / totalAksharas,
    matchedAksharas,
    totalAksharas,
    pairs,
    matchedIndices: pairs.map((p) => p.expectedIndex),
    heardWords,
    expectedWords,
  };
}

export function phraseCoverage(phrase: string, answer: string): number {
  const total = wordsOf(phrase).reduce((n, w) => n + aksharaWeight(w), 0);
  return total ? compareText(phrase, answer).matchedAksharas / total : 0;
}

export function weakestWord(result: Comparison): string | null {
  let worst: { word: string; score: number } | null = null;
  for (const word of result.expectedWords) {
    let best = 0;
    for (const heard of result.heardWords) best = Math.max(best, resemblance(word, heard));
    if (best < 1 && (!worst || best < worst.score)) worst = { word, score: best };
  }
  return worst?.word ?? null;
}
