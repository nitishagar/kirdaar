import { describe, expect, it } from "vitest";
import { parseWav, shiftTimings, splitWav } from "../../src/shared/wav";

function makeWav(durationMs: number, rate = 8000, channels = 1, bits = 16): Uint8Array {
  const block = (channels * bits) / 8;
  const frames = Math.round((rate * durationMs) / 1000);
  const dataBytes = frames * block;
  const bytes = new Uint8Array(44 + dataBytes);
  const dv = new DataView(bytes.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  tag(0, "RIFF"); dv.setUint32(4, 36 + dataBytes, true); tag(8, "WAVE"); tag(12, "fmt ");
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, channels, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * block, true); dv.setUint16(32, block, true); dv.setUint16(34, bits, true);
  tag(36, "data"); dv.setUint32(40, dataBytes, true);
  for (let i = 0; i < dataBytes; i++) bytes[44 + i] = (i * 31) & 0xff;
  return bytes;
}

describe("wav chunking for Saaras timings", () => {
  for (const ms of [34300, 48000]) {
    it(`splits ${ms} ms into chunks <= 30 s and preserves audio bytes`, () => {
      const wav = makeWav(ms);
      const info = parseWav(wav)!;
      expect(info.durationMs).toBe(ms);
      const chunks = splitWav(wav, 30000);
      expect(chunks.length).toBe(Math.ceil(ms / 30000));
      for (const c of chunks) {
        const ci = parseWav(c.wav)!;
        expect(ci.durationMs).toBeLessThanOrEqual(30000);
      }
      const joined = new Uint8Array(chunks.reduce((n, c) => n + parseWav(c.wav)!.dataLength, 0));
      let at = 0;
      for (const c of chunks) {
        const ci = parseWav(c.wav)!;
        joined.set(c.wav.subarray(ci.dataOffset, ci.dataOffset + ci.dataLength), at);
        at += ci.dataLength;
      }
      expect(joined).toEqual(wav.subarray(info.dataOffset, info.dataOffset + info.dataLength));
      // Stitched timings land within 5 ms of the original chunk offsets.
      const stitched = chunks.flatMap((c) => shiftTimings([{ startMs: 0, endMs: 100 }], c.startMs));
      expect(stitched[0].startMs).toBe(0);
      expect(Math.abs(stitched[1].startMs - 30000)).toBeLessThanOrEqual(5);
    });
  }
});
