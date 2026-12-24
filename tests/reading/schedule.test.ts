import { describe, expect, it } from "vitest";
import { boundEase, istDateString, freshRecallProgress, dueAtNineIst, reviewAfter } from "../../src/reading/schedule";
import { gradeSpokenAnswer, gradePickedOption } from "../../src/reading/recall";
import type { RecallQuestion } from "../../src/shared/contracts";

const NOW = Date.UTC(2026, 11, 23, 4, 30, 0);
const ITEM: RecallQuestion = {
  id: "idgah-1", question: "चिमटा क्यों?", keyPoints: ["चिमटा", "खिलौना", "बंदूक", "ताकत"],
  options: [{ text: "चिमटा उसका खिलौना था", grade: 3 }, { text: "मिठाई", grade: 0 }, { text: "मजबूरी", grade: 1 }],
};

describe("schedule", () => {
  it("due at exactly 09:00 IST on target day, before/at/after boundary", () => {
    const due = dueAtNineIst(NOW, 1);
    expect(istDateString(due)).toBe("2026-12-24");
    const ist = new Date(due + 5.5 * 3600 * 1000);
    expect(ist.getUTCHours()).toBe(9);
    expect(ist.getUTCMinutes()).toBe(0);
    expect(dueAtNineIst(due - 1, 1)).toBe(due + 86400000);
    expect(dueAtNineIst(due, 1)).toBe(due + 86400000);
    expect(dueAtNineIst(due + 1, 1)).toBe(due + 86400000);
  });
  it("intervals 1,3,7 then previous*ease; grade 0 resets and lowers ease", () => {
    let s = freshRecallProgress();
    let r = reviewAfter(s, 3, NOW); expect(r.intervalDays).toBe(1); s = r.progress;
    r = reviewAfter(s, 3, NOW); expect(r.intervalDays).toBe(3); s = r.progress;
    r = reviewAfter(s, 3, NOW); expect(r.intervalDays).toBe(7); s = r.progress;
    r = reviewAfter(s, 3, NOW); expect(r.intervalDays).toBeGreaterThanOrEqual(7);
    const reset = reviewAfter({ intervalDays: 7, ease: 2.5, reps: 3, dueAt: null }, 0, NOW);
    expect(reset.intervalDays).toBe(1);
    expect(reset.ease).toBeCloseTo(2.3, 5);
    expect(reset.progress.reps).toBe(0);
    expect(boundEase(0.1)).toBe(1.3);
    expect(boundEase(9)).toBe(2.8);
  });
  it("preview computes without writing", () => {
    const r = reviewAfter(freshRecallProgress(), 2, NOW, true);
    expect(r.written).toBe(false);
    expect(r.preview).toBe(true);
  });
});

describe("recall grading", () => {
  it("grades key point coverage and options", () => {
    expect(gradeSpokenAnswer("चिमटा खिलौना बंदूक ताकत", ITEM).grade).toBe(3);
    expect(gradeSpokenAnswer("चिमटा खिलौना", ITEM).grade).toBe(2);
    expect(gradeSpokenAnswer("चिमटा", ITEM).grade).toBe(1);
    expect(gradeSpokenAnswer("मिठाई अच्छी", ITEM).grade).toBe(0);
    expect(gradePickedOption(ITEM, 0).grade).toBe(3);
    expect(gradePickedOption(ITEM, 1).grade).toBe(0);
    expect(gradePickedOption(ITEM, 99).grade).toBe(0);
  });
});
