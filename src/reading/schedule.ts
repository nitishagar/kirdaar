export type RecallProgress = { intervalDays: number; ease: number; reps: number; dueAt: number | null };
export type ReviewOutcome = { progress: RecallProgress; intervalDays: number; ease: number; grade: number; preview: boolean; written: boolean };

const IST_OFFSET = 330 * 60 * 1000;
const ONE_DAY = 24 * 60 * 60 * 1000;
const LADDER = [1, 3, 7] as const;

export function freshRecallProgress(): RecallProgress {
  return { intervalDays: 1, ease: 2.5, reps: 0, dueAt: null };
}

export function boundEase(ease: number): number {
  return Math.min(2.8, Math.max(1.3, Math.round(ease * 1000) / 1000));
}

/** 09:00 IST on the IST calendar day `daysAhead` from "now". */
export function dueAtNineIst(nowMs: number, daysAhead: number): number {
  const ist = new Date(nowMs + IST_OFFSET);
  const midnightIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET;
  return midnightIst + daysAhead * ONE_DAY + 9 * 60 * 60 * 1000;
}

export function reviewAfter(progress: RecallProgress, grade: number, nowMs: number, preview = false): ReviewOutcome {
  const g = Math.max(0, Math.min(3, Math.round(grade)));
  let ease = progress.ease;
  let intervalDays: number;
  let reps: number;
  if (g === 0) {
    intervalDays = 1;
    ease = boundEase(ease - 0.2);
    reps = 0;
  } else {
    ease = boundEase(ease + 0.1 - (3 - g) * 0.08);
    reps = progress.reps + 1;
    intervalDays = progress.reps < LADDER.length ? LADDER[progress.reps] : Math.max(1, Math.round(progress.intervalDays * ease));
  }
  return {
    progress: { intervalDays, ease, reps, dueAt: dueAtNineIst(nowMs, intervalDays) },
    intervalDays,
    ease,
    grade: g,
    preview,
    written: !preview,
  };
}

export function istDateString(ms: number): string {
  const ist = new Date(ms + IST_OFFSET);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`;
}
