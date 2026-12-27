import { describe, expect, it } from "vitest";
import { encodeWav, joinLines, liftQuiet, MIX_RATE, toMono } from "../../src/reading/mixdown";
import { parseWav } from "../../src/shared/wav";

describe("saving a play as one sound file", () => {
  it("joins lines in order with a gap between them and writes a WAV that parses back to the same length", () => {
    const joined = joinLines([new Float32Array(240).fill(0.5), new Float32Array(480).fill(-0.5)], 100);
    expect(joined.length).toBe(820);
    expect([joined[0], joined[239], joined[240], joined[339], joined[340], joined[819]]).toEqual([0.5, 0.5, 0, 0, -0.5, -0.5]);
    const info = parseWav(encodeWav(joinLines([new Float32Array(MIX_RATE), new Float32Array(MIX_RATE)], 0)))!;
    expect(info).toMatchObject({ sampleRate: MIX_RATE, channels: 1, bitsPerSample: 16, durationMs: 2000 });
  });

  it("lifts a quiet reader by at most four times, leaves a loud one alone and never clips", () => {
    expect(Math.max(...liftQuiet(new Float32Array([0.35, -0.1])))).toBeCloseTo(0.7, 5);
    expect(liftQuiet(new Float32Array([0.01]))[0]).toBeCloseTo(0.04, 5);
    const loud = new Float32Array([0.9]);
    expect(liftQuiet(loud)).toBe(loud);
    expect(liftQuiet(new Float32Array([0, 0]))).toEqual(new Float32Array([0, 0]));
    const view = new DataView(encodeWav(new Float32Array([2, -2])).buffer);
    expect([view.getInt16(44, true), view.getInt16(46, true)]).toEqual([32767, -32767]);
  });

  it("mixes stereo down to one channel", () => {
    expect(Array.from(toMono([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
  });
});
