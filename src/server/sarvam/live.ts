// Network client for Sarvam AI. Reads its key only at call time; never logs requests or the key.
import { ERR } from "../../shared/contracts";
import { SarvamFailure, type DecisionRequest, type SarvamClient, type TimedWord } from "../../shared/sarvam";
import { fromBase64 } from "../../shared/base64";

const API_ORIGIN = "https://api.sarvam.ai";
const CALL_TIMEOUT_MS = 25000;

async function inflateRawBlocks(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read the first markdown entry out of a stored/deflated ZIP. */
export async function zipMarkdown(bytes: Uint8Array): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const floor = Math.max(0, bytes.length - 65557);
  for (let at = bytes.length - 22; at >= floor; at--) {
    if (view.getUint32(at, true) === 0x06054b50) { eocd = at; break; }
  }
  if (eocd < 0) throw new SarvamFailure(ERR.PROVIDER_ERROR, "Vision result was not a readable archive.");
  const entries = view.getUint16(eocd + 10, true);
  let dir = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder("utf-8");
  for (let n = 0; n < entries; n++) {
    if (view.getUint32(dir, true) !== 0x02014b50) break;
    const method = view.getUint16(dir + 10, true);
    const packedSize = view.getUint32(dir + 20, true);
    const nameLength = view.getUint16(dir + 28, true);
    const extraLength = view.getUint16(dir + 30, true);
    const commentLength = view.getUint16(dir + 32, true);
    const localOffset = view.getUint32(dir + 42, true);
    const name = decoder.decode(bytes.subarray(dir + 46, dir + 46 + nameLength));
    dir += 46 + nameLength + extraLength + commentLength;
    if (!name.toLowerCase().endsWith(".md")) continue;
    const localName = view.getUint16(localOffset + 26, true);
    const localExtra = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localName + localExtra;
    const packed = bytes.subarray(start, start + packedSize);
    return method === 0 ? decoder.decode(packed) : decoder.decode(await inflateRawBlocks(packed));
  }
  return "";
}

function audioFilename(mime: string): string {
  const ext = mime.includes("wav") ? "wav" : mime.includes("ogg") ? "ogg" : "webm";
  return `speech.${ext}`;
}

function toWordTimings(raw: unknown): TimedWord[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const words: TimedWord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const text = typeof rec.text === "string" ? rec.text : typeof rec.word === "string" ? rec.word : "";
    const start = Number(rec.start ?? rec.start_ms ?? rec.startMs ?? NaN);
    const end = Number(rec.end ?? rec.end_ms ?? rec.endMs ?? NaN);
    if (text && Number.isFinite(start) && Number.isFinite(end)) {
      words.push({ text, startMs: start < 100 ? Math.round(start * 1000) : Math.round(start), endMs: end < 100 ? Math.round(end * 1000) : Math.round(end) });
    }
  }
  return words.length ? words : undefined;
}

export class HttpSarvamClient implements SarvamClient {
  private readonly key: string;
  private readonly timeoutMs: number;
  constructor(key: string, timeoutMs = CALL_TIMEOUT_MS) {
    this.key = key;
    this.timeoutMs = timeoutMs;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const headers = new Headers(init.headers);
    headers.set("api-subscription-key", this.key);
    try {
      const response = await fetch(`${API_ORIGIN}${path}`, { ...init, headers, signal: controller.signal });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        let code = "";
        try { code = String((JSON.parse(text).error ?? {}).code ?? ""); } catch { /* non-JSON error */ }
        if (response.status === 402 || code === "insufficient_quota_error") throw new SarvamFailure(ERR.CREDIT_EMPTY, "Sarvam credit is empty right now.", 402);
        if (response.status === 429) throw new SarvamFailure(ERR.RATE_LIMITED, "Sarvam rate limit reached.", 429);
        if (response.status >= 400 && response.status < 500) throw new SarvamFailure(ERR.INVALID_INPUT, `Sarvam refused the request (${response.status}).`, response.status);
        throw new SarvamFailure(ERR.PROVIDER_ERROR, `Sarvam service error (${response.status}).`, response.status);
      }
      return response;
    } catch (err) {
      if (err instanceof SarvamFailure) throw err;
      const aborted = (err as Error)?.name === "AbortError";
      throw new SarvamFailure(ERR.PROVIDER_ERROR, aborted ? "Sarvam call timed out." : "Could not reach Sarvam.", 504);
    } finally {
      clearTimeout(timer);
    }
  }

  async visionSubmit(req: { bytes: Uint8Array; mime: string; language: string }): Promise<{ jobId: string }> {
    const form = new FormData();
    const ext = req.mime.includes("png") ? "png" : req.mime.includes("webp") ? "webp" : "jpg";
    form.set("file", new Blob([req.bytes as BlobPart], { type: req.mime }), `page.${ext}`);
    form.set("language", req.language);
    form.set("output_format", "md");
    const response = await this.request("/doc-ai/v1/job/parse", { method: "POST", body: form });
    const body = (await response.json()) as { job_id?: string };
    if (!body.job_id) throw new SarvamFailure(ERR.PROVIDER_ERROR, "Vision returned no job id.");
    return { jobId: body.job_id };
  }

  async visionStatus(jobId: string): Promise<{ status: "running" | "completed" | "failed" }> {
    const response = await this.request(`/doc-ai/v1/job/${encodeURIComponent(jobId)}/status`, { method: "GET" });
    const body = (await response.json()) as { status?: string };
    const s = String(body.status ?? "").toLowerCase();
    if (s === "completed" || s === "partially_completed") return { status: "completed" };
    if (s === "failed" || s === "rejected") return { status: "failed" };
    return { status: "running" };
  }

  async visionResult(jobId: string): Promise<{ text: string; pages: number }> {
    const linkRes = await this.request(`/doc-ai/v1/job/${encodeURIComponent(jobId)}/download-url`, { method: "GET" });
    const link = (await linkRes.json()) as { download_url?: string; url?: string };
    const target = link.download_url || link.url;
    if (!target) throw new SarvamFailure(ERR.PROVIDER_ERROR, "Vision returned no download URL.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const zipRes = await fetch(target, { signal: controller.signal });
      if (!zipRes.ok) throw new SarvamFailure(ERR.PROVIDER_ERROR, "Could not download the Vision result.", 502);
      const text = await zipMarkdown(new Uint8Array(await zipRes.arrayBuffer()));
      return { text, pages: 1 };
    } finally {
      clearTimeout(timer);
    }
  }

  async tts(req: { text: string; languageCode: string; speaker: string; model?: string; pace?: number }): Promise<{ audio: Uint8Array; mime: string }> {
    const payload: Record<string, unknown> = {
      text: req.text,
      language_code: req.languageCode,
      speaker: req.speaker,
      model: req.model ?? "bulbul:v4-flash",
      output_audio_codec: "wav",
    };
    if (req.pace !== undefined) payload.pace = req.pace;
    const response = await this.request("/text-to-speech", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await response.json()) as { audios?: string[] };
    if (!body.audios?.length) throw new SarvamFailure(ERR.PROVIDER_ERROR, "TTS returned no audio.");
    const parts = body.audios.map((chunk) => fromBase64(chunk));
    const audio = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const part of parts) { audio.set(part, offset); offset += part.length; }
    return { audio, mime: "audio/wav" };
  }

  async stt(req: { audio: Uint8Array; mime: string; languageCode: string; timestamps?: boolean }): Promise<{ transcript: string; words?: TimedWord[] }> {
    const form = new FormData();
    form.set("file", new Blob([req.audio as BlobPart], { type: req.mime }), audioFilename(req.mime));
    form.set("model", "saaras:v4");
    form.set("language_code", req.languageCode);
    form.set("mode", "transcribe");
    if (req.timestamps) form.set("timestamp_granularity", "word");
    const response = await this.request("/speech-to-text", { method: "POST", body: form });
    const body = (await response.json()) as Record<string, unknown>;
    const transcript = String(body.transcript ?? "");
    const words = toWordTimings(body.words ?? body.timestamps ?? (body.result as Record<string, unknown> | undefined)?.words);
    return { transcript, ...(words ? { words } : {}) };
  }

  async dictate(req: { audio: Uint8Array; mime: string; languageCode: string }): Promise<{ text: string }> {
    const form = new FormData();
    form.set("file", new Blob([req.audio as BlobPart], { type: req.mime }), audioFilename(req.mime));
    form.set("language_code", req.languageCode === "od-IN" ? "or-IN" : req.languageCode); // Dictate alone spells Odia or-IN
    const response = await this.request("/v2/dictate", { method: "POST", body: form });
    const body = (await response.json()) as { text?: unknown };
    return { text: String(body.text ?? "") };
  }

  async translate(req: { text: string; source: string; target: string }): Promise<{ text: string }> {
    const response = await this.request("/translate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input: req.text, source_language_code: req.source, target_language_code: req.target }),
    });
    const body = (await response.json()) as { translated_text?: string };
    return { text: String(body.translated_text ?? "") };
  }

  async chat(req: { messages: { role: "system" | "user" | "assistant"; content: string }[]; maxTokens?: number; responseFormat?: "json" }): Promise<string> {
    const payload: Record<string, unknown> = {
      model: "sarvam-105b-conversations",
      messages: req.messages,
      max_tokens: req.maxTokens ?? 800,
      temperature: 0.2,
    };
    if (req.responseFormat === "json") payload.response_format = { type: "json_object" };
    const response = await this.request("/v2/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    return String(body.choices?.[0]?.message?.content ?? "");
  }

  /** Sarvam Prism: pick one described option and say how likely it is. It writes no text. */
  async decide(req: DecisionRequest): Promise<{ choice: string; probability: number }> {
    const response = await this.request("/v2/systemone", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "sarvam-prism",
        state: req.state,
        questions: { verdict: { type: "choice", instructions: req.instructions, criteria: req.choices } },
      }),
    });
    const body = (await response.json()) as { answers?: { verdict?: { choice?: string; probabilities?: Record<string, number> } } };
    const choice = body.answers?.verdict?.choice;
    if (!choice) throw new SarvamFailure(ERR.PROVIDER_ERROR, "Prism returned no decision.");
    return { choice, probability: Number(body.answers?.verdict?.probabilities?.[choice] ?? 0) };
  }
}
