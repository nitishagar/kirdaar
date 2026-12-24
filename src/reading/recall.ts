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

export function gradePickedOption(question: RecallQuestion, index: number): GradeResult {
  const choice = question.options[index];
  const total = question.keyPoints.length;
  if (!choice) return { grade: 0, matchedKeyPoints: 0, keyPoints: total, via: "option" };
  return { grade: Math.max(0, Math.min(3, Math.round(choice.grade))), matchedKeyPoints: choice.grade > 0 ? 1 : 0, keyPoints: total, via: "option" };
}
