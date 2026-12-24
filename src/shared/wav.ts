export type WavInfo = { sampleRate: number; channels: number; bitsPerSample: number; blockAlign: number; dataOffset: number; dataLength: number; durationMs: number };
export type WavChunk = { wav: Uint8Array; startMs: number; endMs: number; durationMs: number };

function tag(bytes: Uint8Array, at: number, text: string): boolean {
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

export function parseWav(bytes: Uint8Array): WavInfo | null {
  if (bytes.length < 44 || !tag(bytes, 0, "RIFF") || !tag(bytes, 8, "WAVE")) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt ") {
      if (offset + 16 > bytes.length) return null;
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (id === "data") {
      const start = offset + 8;
      const length = Math.min(size, bytes.length - start);
      if (!sampleRate || !channels || !bitsPerSample) return null;
      const blockAlign = (channels * bitsPerSample) / 8;
      const frames = Math.floor(length / blockAlign);
      return {
        sampleRate, channels, bitsPerSample, blockAlign,
        dataOffset: start, dataLength: length,
        durationMs: Math.round((frames / sampleRate) * 1000),
      };
    }
    offset += 8 + size + (size % 2);
  }
  return null;
}

/** Split PCM WAV on frame boundaries into chunks no longer than maxMs. */
export function splitWav(bytes: Uint8Array, maxMs = 30000): WavChunk[] {
  const info = parseWav(bytes);
  if (!info) return [];
  const maxFrames = Math.max(1, Math.floor((info.sampleRate * maxMs) / 1000));
  const totalFrames = Math.floor(info.dataLength / info.blockAlign);
  const chunks: WavChunk[] = [];
  let frame = 0;
  while (frame < totalFrames) {
    const count = Math.min(maxFrames, totalFrames - frame);
    const dataBytes = count * info.blockAlign;
    const out = new Uint8Array(44 + dataBytes);
    const view = new DataView(out.buffer);
    const putTag = (at: number, text: string) => { for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i); };
    putTag(0, "RIFF"); view.setUint32(4, 36 + dataBytes, true); putTag(8, "WAVE"); putTag(12, "fmt ");
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, info.channels, true);
    view.setUint32(24, info.sampleRate, true); view.setUint32(28, info.sampleRate * info.blockAlign, true);
    view.setUint16(32, info.blockAlign, true); view.setUint16(34, info.bitsPerSample, true);
    putTag(36, "data"); view.setUint32(40, dataBytes, true);
    const start = info.dataOffset + frame * info.blockAlign;
    out.set(bytes.subarray(start, start + dataBytes), 44);
    const startMs = Math.round((frame / info.sampleRate) * 1000);
    const durationMs = Math.round((count / info.sampleRate) * 1000);
    chunks.push({ wav: out, startMs, endMs: startMs + durationMs, durationMs });
    frame += count;
  }
  return chunks;
}

export function shiftTimings<T extends { startMs: number; endMs: number }>(timings: T[], offsetMs: number): T[] {
  return timings.map((t) => ({ ...t, startMs: t.startMs + offsetMs, endMs: t.endMs + offsetMs }));
}
