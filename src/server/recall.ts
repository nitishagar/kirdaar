// Recall schedule backed by D1 rows with an updated_at optimistic guard.
import { ERR, type PageArtifact, type RecallQuestion } from "../shared/contracts";
import { validateChoiceQuestion } from "../shared/artifact";
import { istDateString, reviewAfter, type RecallProgress } from "../reading/schedule";
import { gradePickedOption, type GradeResult } from "../reading/recall";
import type { Env } from "./types";

export type RecallView = RecallQuestion & {
  storyId?: string;
  dueAt: number | null;
  nextDueDate: string | null;
  intervalDays: number;
  ease: number;
  reps: number;
  updatedAt: number | null;
};

type Row = {
  item_id: string;
  story_id: string;
  due_at: number;
  interval_days: number;
  ease: number;
  reps: number;
  updated_at: number;
};

function questionsFromArtifact(artifact: PageArtifact): RecallQuestion[] {
  return artifact.recall.filter((q) => validateChoiceQuestion(q).length === 0);
}

export async function dueQuestions(env: Env, profileId: string, nowMs: number, artifacts: PageArtifact[]): Promise<RecallView[]> {
  const out: RecallView[] = [];
  for (const artifact of artifacts) {
    for (const q of questionsFromArtifact(artifact)) {
      const row = await env.DB.prepare(
        "SELECT item_id, story_id, due_at, interval_days, ease, reps, updated_at FROM recall WHERE profile_id = ? AND item_id = ?",
      ).bind(profileId, q.id).first<Row>();
      if (row && row.due_at <= nowMs) {
        out.push({
          ...q,
          storyId: artifact.storyId,
          dueAt: row.due_at,
          nextDueDate: istDateString(row.due_at),
          intervalDays: row.interval_days,
          ease: row.ease,
          reps: row.reps,
          updatedAt: row.updated_at,
        });
      }
    }
  }
  return out;
}

export async function promptForStory(env: Env, profileId: string, artifact: PageArtifact): Promise<RecallView[]> {
  const rows = await env.DB.prepare(
    "SELECT item_id, story_id, due_at, interval_days, ease, reps, updated_at FROM recall WHERE profile_id = ? AND story_id = ?",
  ).bind(profileId, artifact.storyId).all<Row>();
  const byId = new Map(rows.results.map((r) => [r.item_id, r]));
  return questionsFromArtifact(artifact).map((q) => {
    const row = byId.get(q.id);
    return {
      ...q,
      dueAt: row?.due_at ?? null,
      nextDueDate: row ? istDateString(row.due_at) : null,
      intervalDays: row?.interval_days ?? 1,
      ease: row?.ease ?? 2.5,
      reps: row?.reps ?? 0,
      updatedAt: row?.updated_at ?? null,
    };
  });
}

export type AnswerInput = {
  storyId: string;
  itemId: string;
  optionIndex?: number;
  answer?: string;
  preview?: boolean;
  expectedUpdatedAt?: number | null;
};

export async function answerQuestion(
  env: Env,
  profileId: string,
  artifact: PageArtifact,
  input: AnswerInput,
  nowMs: number,
  judge: (question: RecallQuestion, answer: string) => Promise<GradeResult>,
): Promise<{
  grade: number;
  matchedKeyPoints: number;
  keyPoints: number;
  via: "option" | "answer";
  nextDueAt: number;
  nextDueDate: string;
  intervalDays: number;
  ease: number;
  preview: boolean;
  written: boolean;
}> {
  if (artifact.storyId !== input.storyId) throw Object.assign(new Error("Unknown story."), { code: ERR.NOT_FOUND, status: 404 });
  const question = questionsFromArtifact(artifact).find((q) => q.id === input.itemId);
  if (!question) throw Object.assign(new Error("Unknown recall question."), { code: ERR.NOT_FOUND, status: 404 });
  let graded: GradeResult;
  if (input.optionIndex !== undefined) {
    if (!Number.isInteger(input.optionIndex) || input.optionIndex < 0 || input.optionIndex >= question.options.length) {
      throw Object.assign(new Error("Unknown answer choice."), { code: ERR.INVALID_INPUT, status: 400 });
    }
    graded = gradePickedOption(question, input.optionIndex);
  } else {
    graded = await judge(question, String(input.answer ?? ""));
  }
  const existing = await env.DB.prepare(
    "SELECT due_at, interval_days, ease, reps, updated_at FROM recall WHERE profile_id = ? AND item_id = ?",
  ).bind(profileId, question.id).first<Row>();
  if (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== (existing?.updated_at ?? null)) {
    throw Object.assign(new Error("This answer was already saved."), { code: ERR.IN_PROGRESS, status: 409 });
  }
  const prior: RecallProgress = existing
    ? { intervalDays: existing.interval_days, ease: existing.ease, reps: existing.reps, dueAt: existing.due_at }
    : { intervalDays: 1, ease: 2.5, reps: 0, dueAt: null };
  const outcome = reviewAfter(prior, graded.grade, nowMs, !!input.preview);
  let written = false;
  if (!input.preview) {
    if (existing) {
      const guard = input.expectedUpdatedAt === undefined ? existing.updated_at : input.expectedUpdatedAt;
      const res = await env.DB.prepare(
        "UPDATE recall SET due_at = ?, interval_days = ?, ease = ?, reps = ?, updated_at = ? WHERE profile_id = ? AND item_id = ? AND updated_at = ?",
      ).bind(outcome.progress.dueAt, outcome.intervalDays, outcome.ease, outcome.progress.reps, nowMs, profileId, question.id, guard).run();
      written = res.meta.changes === 1;
      if (!written) throw Object.assign(new Error("This answer was already saved."), { code: ERR.IN_PROGRESS, status: 409 });
    } else {
      const res = await env.DB.prepare(
        "INSERT OR IGNORE INTO recall(profile_id, item_id, story_id, due_at, interval_days, ease, reps, updated_at) VALUES(?,?,?,?,?,?,?,?)",
      ).bind(profileId, question.id, input.storyId, outcome.progress.dueAt, outcome.intervalDays, outcome.ease, outcome.progress.reps, nowMs).run();
      written = res.meta.changes === 1;
      if (!written) throw Object.assign(new Error("This answer was already saved."), { code: ERR.IN_PROGRESS, status: 409 });
    }
  }
  return {
    grade: graded.grade,
    matchedKeyPoints: graded.matchedKeyPoints,
    keyPoints: graded.keyPoints,
    via: graded.via,
    nextDueAt: outcome.progress.dueAt as number,
    nextDueDate: istDateString(outcome.progress.dueAt as number),
    intervalDays: outcome.intervalDays,
    ease: outcome.ease,
    preview: !!input.preview,
    written,
  };
}
