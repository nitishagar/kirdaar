import { describe, expect, it } from "vitest";
import { capsFrom, istDayKey, reservationScopes, upperBoundPaise } from "../../src/server/pricing";

describe("upper-bound pricing", () => {
  it("Vision bound covers Document AI at ₹0.50/page", () => {
    expect(upperBoundPaise("vision", { pages: 1 })).toBe(50);
    expect(upperBoundPaise("vision", { pages: 3 })).toBe(150);
  });
  it("TTS and translate bounds cover ₹2/1,000 chars at max input", () => {
    expect(upperBoundPaise("tts", { chars: 2500 })).toBe(500);
    expect(upperBoundPaise("translate", { chars: 2500 })).toBe(500);
    expect(upperBoundPaise("tts", { chars: 2500 })).toBeGreaterThanOrEqual(Math.ceil((2500 / 1000) * 200));
    expect(upperBoundPaise("translate", { chars: 1000 })).toBeGreaterThanOrEqual(200);
    expect(upperBoundPaise("tts", { chars: 1 })).toBeGreaterThanOrEqual(1);
  });
  it("STT bound covers ₹0.49/min at 30 s and one minute", () => {
    expect(upperBoundPaise("stt", { seconds: 30 })).toBe(25);
    expect(upperBoundPaise("stt", { seconds: 60 })).toBe(49);
    expect(upperBoundPaise("stt", { seconds: 30 })).toBeGreaterThanOrEqual(Math.ceil((0.5) * 49));
  });
  it("Dictate bound covers 50 paise/min rounded up", () => {
    expect(upperBoundPaise("dictate", { seconds: 30 })).toBe(25);
    expect(upperBoundPaise("dictate", { seconds: 60 })).toBe(50);
    expect(upperBoundPaise("dictate", { seconds: 1 })).toBe(1);
  });
  it("cast/chat bound covers 105B worst documented input+output", () => {
    const documentedPaise = ((3000 / 1_000_000) * 10 + (1400 / 1_000_000) * 25) * 100;
    expect(upperBoundPaise("cast")).toBeGreaterThanOrEqual(documentedPaise);
    expect(upperBoundPaise("chat")).toBeGreaterThanOrEqual(documentedPaise);
  });
  it("caps default to ₹60/day, ₹500 total, ₹15/visitor and are env-overridable", () => {
    expect(capsFrom({})).toEqual({ daily: 6000, total: 50000, visitor: 1500 });
    expect(capsFrom({ DAILY_CAP_PAISE: "100", TOTAL_CAP_PAISE: "200", VISITOR_CAP_PAISE: "50" })).toEqual({ daily: 100, total: 200, visitor: 50 });
  });
  it("reserves global-day, global-total, then visitor-day in order; IST day boundary", () => {
    const env = {};
    const now = Date.UTC(2026, 11, 24, 18, 30, 0); // 25 Dec 00:00 IST
    expect(istDayKey(now - 1)).toBe("2026-12-24");
    expect(istDayKey(now)).toBe("2026-12-25");
    const scopes = reservationScopes(env, "p1", now);
    expect(scopes.map((s) => s.name)).toEqual(["day:2026-12-25", "all-time", "visitor:p1:2026-12-25"]);
    expect(scopes.map((s) => s.capPaise)).toEqual([6000, 50000, 1500]);
  });
});
