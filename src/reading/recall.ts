import { phraseCoverage, stripMarks } from "../shared/align";
import type { RecallQuestion } from "../shared/contracts";

export type GradeResult = { grade: number; matchedKeyPoints: number; keyPoints: number; via: "option" | "answer" };

export function gradeSpokenAnswer(answer: string, question: RecallQuestion): GradeResult {
  const clean = stripMarks(answer ?? "");
  const total = question.keyPoints.length;
  if (!clean) return { grade: 0, matchedKeyPoints: 0, keyPoints: total, via: "answer" };
  let matched = 0;
  for (const point of question.keyPoints) {
    const normalized = stripMarks(point);
    if (normalized && (clean.includes(normalized) || phraseCoverage(point, answer) >= 0.5)) matched++;
  }
  const grade = matched === total ? 3 : matched >= Math.ceil(total / 2) ? 2 : matched >= 1 ? 1 : 0;
  return { grade, matchedKeyPoints: matched, keyPoints: total, via: "answer" };
}

export function answerOrder(questionId: string, count: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  let seed = 5381;
  for (let i = 0; i < questionId.length; i++) seed = ((seed << 5) + seed + questionId.charCodeAt(i)) >>> 0;
  for (let i = count - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function gradePickedOption(question: RecallQuestion, index: number): GradeResult {
  const choice = question.options[index];
  const total = question.keyPoints.length;
  if (!choice) return { grade: 0, matchedKeyPoints: 0, keyPoints: total, via: "option" };
  return { grade: Math.max(0, Math.min(3, Math.round(choice.grade))), matchedKeyPoints: choice.grade > 0 ? 1 : 0, keyPoints: total, via: "option" };
}
