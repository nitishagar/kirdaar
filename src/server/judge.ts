// Judge a free recall answer by what it means. Word matching stays as the fallback.
import type { RecallQuestion } from "../shared/contracts";
import type { SarvamClient } from "../shared/sarvam";
import { gradeSpokenAnswer, type GradeResult } from "../reading/recall";
import { withReservation } from "./ledger";
import { upperBoundPaise } from "./pricing";
import { reservePaidCallForIp } from "./quota";
import type { Env } from "./types";

const VERDICT_GRADE: Record<string, number> = { right: 3, part: 2, wrong: 0 };
const MAX_ANSWER_CHARS = 500;

export function judgeRequest(question: RecallQuestion, answer: string) {
  const right = question.options.find((o) => o.grade === 3);
  return {
    state: {
      story_question: question.question,
      story_question_in_english: question.question_en ?? "",
      correct_answer: right?.text ?? "",
      correct_answer_in_english: right?.text_en ?? "",
      child_answer: Array.from(answer).slice(0, MAX_ANSWER_CHARS).join(""),
    },
    instructions: "A child answered a question about a story from memory, in their own words and possibly in another script or dialect. How much of the correct answer does child_answer give?",
    choices: {
      right: "It means the same as the correct answer. Other words, spelling, order or extra detail do not matter.",
      part: "It gives a true piece of the correct answer but leaves an important piece out.",
      wrong: "It says something else, contradicts the correct answer, only repeats the question, or says the child does not know.",
    },
  };
}

export async function judgeAnswer(
  env: Env,
  client: SarvamClient,
  who: { profileId: string; ipHash: string },
  question: RecallQuestion,
  answer: string,
  nowMs: number,
): Promise<GradeResult> {
  const byWords = gradeSpokenAnswer(answer, question);
  if (!answer.trim()) return byWords;
  try {
    if (!(await reservePaidCallForIp(env, who.ipHash, nowMs))) return byWords;
    const verdict = await withReservation(
      env,
      { op: "decide", estimatePaise: upperBoundPaise("decide"), visitorId: who.profileId, nowMs },
      () => client.decide(judgeRequest(question, answer)),
    );
    const grade = VERDICT_GRADE[verdict.choice];
    return grade === undefined ? byWords : { ...byWords, grade };
  } catch (err) {
    // No budget, no credit or no reply: the reader still gets an answer. The answer itself is never logged.
    console.warn(`recall judge unavailable: ${(err as { code?: string }).code ?? "error"}`);
    return byWords;
  }
}
