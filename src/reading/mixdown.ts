// Joins a scene into one WAV on the reader's own device. Nothing here is uploaded.
export const MIX_RATE = 24000;
const GAP_SECONDS = 0.25;

export type SceneLine = { own?: Blob; castUrl: string };
export type SceneFile = { wav: Blob; ownLines: number; missedOwnLines: number };

export function toMono(channels: Float32Array[]): Float32Array {
  if (channels.length <= 1) return channels[0] ?? new Float32Array(0);
  const out = new Float32Array(channels[0].length);
  for (const channel of channels) for (let i = 0; i < out.length; i++) out[i] += channel[i] / channels.length;
  return out;
}

/** Phone microphones record quietly next to the cast voices: lift a quiet line, never by more than four times. */
export function liftQuiet(samples: Float32Array, target = 0.7): Float32Array {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  if (peak === 0 || peak >= target) return samples;
  const gain = Math.min(4, target / peak);
  return samples.map((s) => s * gain);
}

export function joinLines(lines: Float32Array[], gap = Math.round(GAP_SECONDS * MIX_RATE)): Float32Array {
  const length = lines.reduce((sum, l) => sum + l.length, 0) + gap * Math.max(0, lines.length - 1);
  const out = new Float32Array(length);
  let at = 0;
  for (const line of lines) { out.set(line, at); at += line.length + gap; }
  return out;
}

export function encodeWav(samples: Float32Array, sampleRate = MIX_RATE): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(out.buffer);
  const tag = (at: number, text: string) => { for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i); };
  tag(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); tag(8, "WAVE"); tag(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, "data"); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return out;
}

export async function sceneToWav(lines: SceneLine[]): Promise<SceneFile> {
  const context = new OfflineAudioContext(1, 1, MIX_RATE);
  const decode = async (bytes: ArrayBuffer) => {
    const audio = await context.decodeAudioData(bytes);
    return toMono(Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i)));
  };
  let ownLines = 0;
  let missedOwnLines = 0;
  const voices: Float32Array[] = [];
  for (const line of lines) {
    if (line.own) {
      try {
        voices.push(liftQuiet(await decode(await line.own.arrayBuffer())));
        ownLines++;
        continue;
      } catch { missedOwnLines++; }
    }
    const res = await fetch(line.castUrl);
    if (!res.ok) throw new Error("A line of the play did not load.");
    voices.push(await decode(await res.arrayBuffer()));
  }
  return { wav: new Blob([encodeWav(joinLines(voices))], { type: "audio/wav" }), ownLines, missedOwnLines };
}
