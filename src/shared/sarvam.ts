import { ERR, LIMITS } from "./contracts";

export type ProviderFailure = typeof ERR.CREDIT_EMPTY | typeof ERR.RATE_LIMITED | typeof ERR.PROVIDER_ERROR | typeof ERR.INVALID_INPUT;

export class SarvamFailure extends Error {
  code: ProviderFailure;
  status: number;
  constructor(code: ProviderFailure, message: string, status = 502) {
    super(message);
    this.name = "SarvamFailure";
    this.code = code;
    this.status = status;
  }
}

export type TimedWord = { text: string; startMs: number; endMs: number };

export type DecisionRequest = { state: Record<string, string>; instructions: string; choices: Record<string, string> };

export interface SarvamClient {
  visionSubmit(req: { bytes: Uint8Array; mime: string; language: string }): Promise<{ jobId: string }>;
  visionStatus(jobId: string): Promise<{ status: "running" | "completed" | "failed" }>;
  visionResult(jobId: string): Promise<{ text: string; pages: number }>;
  tts(req: { text: string; languageCode: string; speaker: string; model?: string; pace?: number }): Promise<{ audio: Uint8Array; mime: string }>;
  stt(req: { audio: Uint8Array; mime: string; languageCode: string; timestamps?: boolean }): Promise<{ transcript: string; words?: TimedWord[] }>;
  dictate(req: { audio: Uint8Array; mime: string; languageCode: string }): Promise<{ text: string }>;
  translate(req: { text: string; source: string; target: string }): Promise<{ text: string }>;
  chat(req: { messages: { role: "system" | "user" | "assistant"; content: string }[]; maxTokens?: number; responseFormat?: "json" }): Promise<string>;
  decide(req: DecisionRequest): Promise<{ choice: string; probability: number }>;
}

export type RecordedCall = { api: string; args: Record<string, unknown> };

function synthWav(ms: number, tone = 240): Uint8Array {
  const rate = 8000;
  const frames = Math.max(1, Math.round((rate * ms) / 1000));
  const out = new Uint8Array(44 + frames);
  const view = new DataView(out.buffer);
  const tag = (at: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i)); };
  tag(0, "RIFF"); view.setUint32(4, 36 + frames, true); tag(8, "WAVE"); tag(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  tag(36, "data"); view.setUint32(40, frames, true);
  for (let n = 0; n < frames; n++) out[44 + n] = 128 + Math.round(18 * Math.sin((2 * Math.PI * tone * n) / rate));
  return out;
}

export class FakeSarvamClient implements SarvamClient {
  calls: RecordedCall[] = [];
  failures: Partial<Record<"visionSubmit" | "visionStatus" | "visionResult" | "tts" | "stt" | "dictate" | "translate" | "chat" | "decide", SarvamFailure>> = {};
  pageText = "दुकानदार ने कहा—“यह कितना है?” हामिद ने कहा—“तीन पैसे।”";
  transcriptText = "";
  dictateText = "";
  verdict = "right";
  translationText = "This is a test page.";
  sttTimedWords: TimedWord[] | null = null;
  private jobPolls = new Map<string, number>();
  durationOverrideMs: number | null = null;

  private log(api: string, args: Record<string, unknown>) {
    this.calls.push({ api, args });
    const failure = this.failures[api as keyof typeof this.failures];
    if (failure) throw failure;
  }

  async visionSubmit(req: { bytes: Uint8Array; mime: string; language: string }) {
    this.log("visionSubmit", { bytes: req.bytes.length, mime: req.mime, language: req.language });
    const jobId = `fake-job-${this.calls.length}`;
    this.jobPolls.set(jobId, 0);
    return { jobId };
  }
  async visionStatus(jobId: string) {
    this.log("visionStatus", { jobId });
    const poll = (this.jobPolls.get(jobId) ?? 1) + 1;
    this.jobPolls.set(jobId, poll);
    return { status: (poll >= 2 ? "completed" : "running") as "running" | "completed" | "failed" };
  }
  async visionResult(jobId: string) {
    this.log("visionResult", { jobId });
    return { text: this.pageText, pages: 1 };
  }
  async tts(req: { text: string; languageCode: string; speaker: string; model?: string; pace?: number }) {
    this.log("tts", { text: req.text, languageCode: req.languageCode, speaker: req.speaker, model: req.model, pace: req.pace });
    const ms = this.durationOverrideMs ?? Math.max(160, Math.min(1800, req.text.length * 24));
    return { audio: synthWav(ms, 200 + (req.speaker.length % 7) * 25), mime: "audio/wav" };
  }
  async stt(req: { audio: Uint8Array; mime: string; languageCode: string; timestamps?: boolean }) {
    this.log("stt", { bytes: req.audio.length, mime: req.mime, languageCode: req.languageCode, timestamps: req.timestamps });
    return { transcript: this.transcriptText, ...(req.timestamps ? { words: this.sttTimedWords ?? [] } : {}) };
  }
  async dictate(req: { audio: Uint8Array; mime: string; languageCode: string }) {
    this.log("dictate", { bytes: req.audio.length, mime: req.mime, languageCode: req.languageCode });
    return { text: this.dictateText };
  }
  async translate(req: { text: string; source: string; target: string }) {
    this.log("translate", { text: req.text, source: req.source, target: req.target });
    return { text: this.translationText };
  }
  async chat(req: { messages: { role: string; content: string }[]; maxTokens?: number; responseFormat?: "json" }) {
    this.log("chat", { messages: req.messages, maxTokens: req.maxTokens, responseFormat: req.responseFormat });
    const last = req.messages.at(-1)?.content ?? "";
    try {
      const payload = JSON.parse(last) as { quotes?: { id: number }[]; spans?: { id: number; kind: string }[] };
      if (Array.isArray(payload.quotes)) {
        return JSON.stringify({ labels: payload.quotes.map((q, n) => ({ id: q.id, speaker: n % 2 ? "second" : "reader", emotion: "calm" })) });
      }
      if (Array.isArray(payload.spans)) {
        const quotes = payload.spans.filter((sp) => sp.kind === "quote");
        return JSON.stringify({ labels: quotes.map((q, n) => ({ id: q.id, speaker: n % 2 ? "second" : "reader", emotion: "calm" })) });
      }
    } catch { /* plain chat is fine */ }
    return "{}";
  }
  async decide(req: DecisionRequest) {
    this.log("decide", { state: req.state, choices: Object.keys(req.choices) });
    return { choice: this.verdict, probability: 0.9 };
  }
}

export { synthWav };
export const WAV_HEADER_MIN = 44;
export const MAX_STT_SECONDS = LIMITS.utteranceMs / 1000;
