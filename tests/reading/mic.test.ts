import { afterEach, describe, expect, it, vi } from "vitest";
import { recordUtterance } from "../../src/reading/mic";

describe("recorder 15 s cap", () => {
  afterEach(() => { vi.useRealTimers(); delete (globalThis as any).window; delete (globalThis as any).MediaRecorder; delete (globalThis as any).navigator; });
  it("auto-stops after the requested 15000 ms limit and resolves the blob", async () => {
    vi.useFakeTimers();
    const stopTrack = vi.fn();
    const stream = { getTracks: () => [{ stop: stopTrack }] };
    (globalThis as any).window = { setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis) };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
    let stopCalls = 0;
    class FakeRecorder {
      static isTypeSupported() { return true; }
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start() { this.state = "recording"; }
      stop() { stopCalls++; this.state = "inactive"; this.ondataavailable?.({ data: new Blob(["abc"], { type: "audio/webm" }) }); this.onstop?.(); }
    }
    (globalThis as any).MediaRecorder = FakeRecorder;
    const rec = await recordUtterance(15000);
    expect(stopCalls).toBe(0);
    await vi.advanceTimersByTimeAsync(14999);
    expect(stopCalls).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(stopCalls).toBe(1);
    const result = await rec.finish();
    expect(result.audio.size).toBeGreaterThan(0);
    expect(stopTrack).toHaveBeenCalled();
  });
});
