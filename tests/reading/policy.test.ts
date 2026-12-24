import { describe, expect, it } from "vitest";
import { evaluateAttempt } from "../../src/reading/follow";
import { FOLLOW_POLICIES } from "../../src/reading/policy";

const LINE = "हामिद ने कलेजा मजबूत करके कहा-तीन पैसे लोगे?";

describe("follow policy outcomes", () => {
  it("exact match advances and matched indices include the first word (0)", () => {
    const out = evaluateAttempt(LINE, LINE);
    expect(out.decision).toBe("advance");
    expect(out.matchedIndices[0]).toBe(0);
    expect(out.matchedIndices.length).toBe(out.comparison.expectedWords.length);
    expect(out.helpOffered).toBe(false);
  });
  it("one wrong word advances with no hard word; partial gives hint", () => {
    expect(evaluateAttempt(LINE, "हामिद ने कलेजा मजबूत करके कहा-तीन पैसे लोगे").decision).toBe("advance");
    const partial = evaluateAttempt(LINE, "हामिद ने कलेजा");
    expect(partial.decision).toBe("hint");
    expect(partial.helpOffered).toBe(true);
    expect(partial.hardestWord).toBeTruthy();
  });
  it("silence, wrong line and noise hold", () => {
    expect(evaluateAttempt(LINE, "").decision).toBe("hold");
    expect(evaluateAttempt(LINE, "बिल्ली दूध पी रही है").decision).toBe("hold");
    expect(evaluateAttempt(LINE, "zzzz qqqq hhhh").decision).toBe("hold");
  });
  it("thresholds are ordered in one policy table", () => {
    for (const p of Object.values(FOLLOW_POLICIES)) {
      expect(p.hintFromCoverage).toBeLessThan(p.minCoverage);
      expect(p.minLongestRun).toBeGreaterThan(0);
      expect(p.minMatchedAksharas).toBeGreaterThanOrEqual(3);
    }
  });
});
