// Public data contract for a playable story (v1). Field changes require a version bump.
export const ARTIFACT_VERSION = 1;
export const TIMING_VERSION = 2;

export const LIMITS = {
  imageBytes: 10 * 1024 * 1024,
  pageChars: 2500,
  pagesPerDay: 3,
  segmentChars: 450,
  translateChars: 1000,
  segments: 20,
  utteranceMs: 30000,
  utteranceBytes: 1024 * 1024,
  maxSubrequestsPerRoute: 5,
  visionPollMs: 5000,
  visionDeadlineMs: 90000,
  providerTimeoutMs: 25000,
} as const;

/** Languages a photographed page can be in. Sarvam's speech, voice, translation and page APIs all call Odia od-IN. */
export const LANGUAGE_NAMES = {
  "hi-IN": "Hindi", "bn-IN": "Bengali", "ta-IN": "Tamil", "gu-IN": "Gujarati", "kn-IN": "Kannada",
  "ml-IN": "Malayalam", "mr-IN": "Marathi", "od-IN": "Odia", "pa-IN": "Punjabi", "te-IN": "Telugu",
} as const;
export type LanguageCode = keyof typeof LANGUAGE_NAMES;
export const LANGUAGES = Object.keys(LANGUAGE_NAMES) as LanguageCode[];

export type Anchor = "saaras";
export type WordTiming = {
  i: number;
  segment: number;
  speaker: string;
  text: string;
  startMs: number;
  endMs: number;
  charStart: number;
  charEnd: number;
  anchor: Anchor;
};

export type StorySegment = {
  id: number;
  speaker: string;
  text: string;
  audio: string;
  durationMs: number;
  meaning: string;
  charStart?: number;
  charEnd?: number;
  isReader?: boolean;
  words: WordTiming[];
  timings?: WordTiming[] | null;
};

export type RecallChoice = { text: string; grade: number; text_en?: string };
export type RecallQuestion = {
  id: string;
  askedBy?: string;
  question: string;
  question_en?: string;
  keyPoints: string[];
  options: RecallChoice[];
  promptAudio?: string;
  nextAskAudio?: string;
  nextAskAudios?: Record<string, string>;
  storyLine?: { text: string; text_en: string };
};

export type SourceCredit = {
  author: string;
  authorDeathYear: number;
  work: string;
  sourceUrl: string;
  licence: string;
};

/** Who a speaker is, so an uploaded page gets a fitting puppet and voice. */
export const SPEAKER_KINDS = ["boy", "girl", "man", "woman", "old_man", "old_woman"] as const;
export type SpeakerKind = (typeof SPEAKER_KINDS)[number];

export type PageArtifact = {
  version: number;
  timingVersion: number;
  storyId: string;
  title: string;
  titleEn: string;
  language: string;
  langCode: string;
  tone: string;
  blurb: string;
  readerRole: string;
  mode: "play" | "narration";
  fixture?: boolean;
  provider?: string;
  model?: string;
  voices?: Record<string, string>;
  kinds?: Record<string, SpeakerKind>;
  placeholderAudio?: boolean;
  castNote?: string;
  credits: SourceCredit;
  sourceText?: string;
  segments: StorySegment[];
  recall: RecallQuestion[];
  readOn?: { sourceUrl: string; paragraphs: string[]; gaps?: unknown[]; credits: string } | null;
};

export const ERR = {
  CAP_REACHED: "CAP_REACHED",
  QUOTA_REACHED: "QUOTA_REACHED",
  CREDIT_EMPTY: "CREDIT_EMPTY",
  INVALID_INPUT: "INVALID_INPUT",
  NOT_FOUND: "NOT_FOUND",
  RATE_LIMITED: "RATE_LIMITED",
  PROVIDER_ERROR: "PROVIDER_ERROR",
  IN_PROGRESS: "IN_PROGRESS",
  FORBIDDEN: "FORBIDDEN",
} as const;

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === "string" && Object.hasOwn(LANGUAGE_NAMES, value);
}

export function respondJson(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export function respondError(code: string, message: string, status = 400, extra?: Record<string, unknown>): Response {
  return respondJson({ error: code, message, ...(extra ?? {}) }, status);
}
