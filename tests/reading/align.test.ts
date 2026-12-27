import { describe, expect, it } from "vitest";
import { compareText, phraseCoverage, wordsOf } from "../../src/shared/align";
import { evaluateAttempt, estimateUtteranceMs, parseAudioDurationMs, splitLateUtterance, linesForLevel, nextReadingLevel } from "../../src/reading/follow";

const LINE = "दुकानदार ने उसकी ओर देखा और कोई आदमी साथ न देखकर कहा";

describe("reading follow policy", () => {
  it("exact read advances and matches index 0", () => {
    const out = evaluateAttempt(LINE, LINE);
    expect(out.decision).toBe("advance");
    expect(out.matchedIndices).toContain(0);
    expect(out.matchedIndices.length).toBe(wordsOf(LINE).length);
  });
  it("one wrong word advances with help; partial gets hint; silence/wrong line/noise hold", () => {
    const oneWrong = "दुकानदार ने उसकी ओर देखा और कोई आदमी साथ न पढ़कर कहा";
    expect(evaluateAttempt(LINE, oneWrong).decision).toBe("advance");
    expect(evaluateAttempt(LINE, "दुकानदार ने उसकी ओर").decision).toBe("hint");
    expect(evaluateAttempt(LINE, "").decision).toBe("hold");
    expect(evaluateAttempt(LINE, "बिल्ली दूध पी रही है").decision).toBe("hold");
    expect(evaluateAttempt(LINE, "zzzz qqqq").decision).toBe("hold");
  });
  it("coverageOf measures a key point inside an answer", () => {
    expect(phraseCoverage("पाँच पैसे", "उसने कहा पाँच पैसे लगेंगे")).toBeGreaterThan(0.9);
    expect(phraseCoverage("पाँच पैसे", "दो आने")).toBeLessThan(0.5);
  });
  it("a fair read passes when Saaras spells it another way: joined words, vowel length, Malayalam letters", () => {
    // Printed line, then what Saaras really returned for a correct reading on 26 Dec.
    for (const [printed, heard] of [
      ["నేనే, తల్లీ. మామిడిపళ్ళు తెచ్చాను.", "నేనే తల్లి, మామిడి పళ్ళు తెచ్చాను."],
      ["ବୁଢ଼ା ମାଳୀ ଧୀରେ କହିଲା", "ବୁଢ଼ାମାଳି ଧୀରେ କହିଲା।"],
      ["ಮಾವಿನ ಹಣ್ಣು ತಂದಿದ್ದೇನೆ", "ಮಾವಿನಹಣ್ಣು ತಂದಿದ್ದೇನೆ."],
      ["ഞാനാണ്, മോളേ. മാമ്പഴം കൊണ്ടുവന്നിട്ടുണ്ട്.", "ഞാനാണ് മോളെ, മാമ്പഴം കൊണ്ടുവന്നിട്ടുണ്ട്."],
    ]) {
      expect(compareText(printed, heard).coverage, printed).toBeGreaterThanOrEqual(0.88);
      expect(evaluateAttempt(printed, heard).decision, printed).toBe("advance");
    }
    expect(compareText("അവൻ്റെ അമ്മ", "അവന്റെ അമ്മ").coverage).toBe(1);
    // Hindi कि and की are different words: close, never the same.
    expect(compareText("कि", "की").coverage).toBe(0.5);
    expect(evaluateAttempt("ಇಷ್ಟು ಸಿಹಿ ಹಣ್ಣು ಯಾರಿಗೆ?", "ಮೀರಾ ನಕ್ಕಳು").decision).toBe("hold");
  });
  it("Combining marks do not break word equality (grapheme-aware)", () => {
    const a = compareText("कहाँ", "कहाँ");
    expect(a.coverage).toBe(1);
  });
  it("duration limits: 30 s accepted, 31 s splits at boundary, absurd refused", () => {
    expect(estimateUtteranceMs(16000, "audio/wav")).toBe(500);
    expect(splitLateUtterance(30000)).toEqual({ chunks: 1, refused: false });
    expect(splitLateUtterance(31000)).toEqual({ chunks: 2, refused: false });
    expect(splitLateUtterance(95000)).toEqual({ chunks: 0, refused: true });
    const wav = new Uint8Array(44 + 32000);
    wav.set([82, 73, 70, 70], 0); wav.set([87, 65, 86, 69], 8);
    const dv = new DataView(wav.buffer); dv.setUint32(24, 32000, true); dv.setUint32(28, 32000, true);
    expect(parseAudioDurationMs(wav, "audio/wav")).toBe(1000);
    expect(parseAudioDurationMs(new Uint8Array(10), "audio/webm")).toBeNull();
  });
  it("reading levels filter lines and progress", () => {
    const segs = [{ speaker: "narrator" }, { speaker: "reader" }, { speaker: "other" }];
    expect(linesForLevel(segs, "reader", "one-role")).toEqual([false, true, false]);
    expect(linesForLevel(segs, "reader", "all-dialogue")).toEqual([false, true, true]);
    expect(linesForLevel(segs, "reader", "whole-page")).toEqual([true, true, true]);
    expect(nextReadingLevel("one-role")).toBe("all-dialogue");
    expect(nextReadingLevel("whole-page")).toBe("whole-page");
  });
});
