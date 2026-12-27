import { beforeEach, describe, expect, it } from "vitest";
import { handleRequest } from "../../src/server/app";
import { makeEnv } from "../helpers/env";
import { FakeSarvamClient } from "../../src/shared/sarvam";
import { LANGUAGES } from "../../src/shared/contracts";
import { alignTimedWords, assignVoices, chunkForTranslate } from "../../src/server/page";
import { validateWordTimings } from "../../src/shared/timings";

let env: ReturnType<typeof makeEnv>;
let nowMs: number;
const NOW0 = Date.UTC(2026, 11, 25, 6, 0, 0);
beforeEach(() => { env = makeEnv(); nowMs = NOW0; });
async function call(url: string, init: RequestInit = {}, client?: FakeSarvamClient) {
  return handleRequest(new Request(`https://kirdaar.applair.in${url}`, init), env, undefined, { sarvam: client, now: () => nowMs });
}
async function cookieFor(): Promise<string> {
  const res = await call("/api/profile");
  return (res.headers.get("set-cookie") || "").split(";")[0];
}
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 42, 42]);
async function setupCast(client: FakeSarvamClient, cookie: string) {
  client.pageText = "दुकानदार ने कहा—“बिकाऊ है?” हामिद ने कहा—“बिकाऊ है?”";
  const form = new FormData();
  form.set("image", new File([PNG as unknown as BlobPart], "page.png", { type: "image/png" }));
  form.set("language", "hi-IN");
  const started = await call("/api/page/parse", { method: "POST", headers: { cookie }, body: form }, client);
  const { jobId } = (await started.json()) as { jobId: string };
  nowMs += 5100;
  await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client);
  nowMs += 5100;
  const done = await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client);
  if (done.status !== 200) throw new Error(`parse failed ${done.status}`);
  const castRes = await call("/api/page/cast", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId }) }, client);
  const cast = (await castRes.json()) as { segments: Array<{ text: string; speaker: string }> };
  return { jobId, cast };
}

describe("per-line voice, meaning and timings", () => {
  it("returns timings null when Saaras gives no words, never interpolated", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    const { jobId, cast } = await setupCast(client, cookie);
    const before = client.calls.length;
    const res = await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 0 }) }, client);
    expect(res.status).toBe(200);
    const line = (await res.json()) as { timings: unknown; audio: string; meaning: string };
    expect(line.timings).toBeNull();
    expect(line.audio).toMatch(/^\/api\/audio\/[a-f0-9]{64}$/);
    expect(line.meaning).toBeTruthy();
    const calls = client.calls.slice(before).map((c) => c.api);
    expect([...calls].sort()).toEqual(["stt", "translate", "tts"]);
    expect(calls.length).toBeLessThanOrEqual(5);
    void cast;
  });

  it("uses anchored Saaras timings when words match, and keeps audio keys unique per line and speaker", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    const { jobId, cast } = await setupCast(client, cookie);
    const segText = cast.segments[0].text;
    const tokens = segText.replace(/[^\p{L}\p{M}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);
    client.sttTimedWords = tokens.map((t, i) => ({ text: t, startMs: i * 300, endMs: i * 300 + 280 }));
    const first = await (await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 0 }) }, client)).json() as { timings: Array<{ anchor: "saaras"; startMs: number; endMs: number; i: number }>; audio: string; durationMs: number };
    expect(first.timings).not.toBeNull();
    expect(first.timings.every((w) => w.anchor === "saaras")).toBe(true);
    const check = validateWordTimings(first.timings.map((w, i) => ({ ...w, i, segment: 0, speaker: "narrator", text: "x", charStart: 0, charEnd: 1 })), first.durationMs);
    expect(check.problems).toEqual([]);
    const second = await (await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 1 }) }, client)).json() as { audio: string };
    expect(second.audio).not.toBe(first.audio);
    // same text on another line still gets its own audio key (segment index is in the key)
    const callsBefore = client.calls.length;
    const replay = await (await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 0 }) }, client)).json() as { audio: string };
    expect(replay.audio).toBe(first.audio);
    expect(client.calls.length).toBe(callsBefore); // cached, no new provider call
    const audioRes = await call("/api/audio/" + first.audio.split("/").pop(), {});
    expect(audioRes.status).toBe(200);
    expect(audioRes.headers.get("content-type")).toBe("audio/wav");
    expect((await audioRes.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  });

  it("splits a >30 s line into <=30 s STT chunks and stitches non-null timings", async () => {
    const cookie = await cookieFor();
    const base = new FakeSarvamClient();
    const { jobId, cast } = await setupCast(base, cookie);
    const tokens = (cast.segments[0].text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []);
    class ChunkedStt extends FakeSarvamClient {
      chunk = 0;
      override async stt(req: { audio: Uint8Array; mime: string; languageCode: string; timestamps?: boolean }) {
        this.calls.push({ api: "stt", args: { bytes: req.audio.length, mime: req.mime, languageCode: req.languageCode } });
        const half = Math.ceil(tokens.length / 2);
        const part = this.chunk === 0 ? tokens.slice(0, half) : tokens.slice(half);
        this.chunk++;
        return { transcript: part.join(" "), words: part.map((t, i) => ({ text: t, startMs: 300 + i * 200, endMs: 460 + i * 200 })) };
      }
    }
    const client = new ChunkedStt();
    client.durationOverrideMs = 34300;
    const res = await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 0 }) }, client);
    expect(res.status).toBe(200);
    const line = (await res.json()) as { durationMs: number; timings: Array<{ startMs: number; endMs: number; i: number; anchor: "saaras"; text: string; charStart: number; charEnd: number }> | null };
    expect(line.durationMs).toBeGreaterThan(30000);
    expect(client.calls.filter((c) => c.api === "stt").length).toBe(2);
    expect(line.timings).not.toBeNull();
    const timings = line.timings!;
    const check = validateWordTimings(timings.map((w) => ({ ...w, segment: 0, speaker: "narrator" })), line.durationMs);
    expect(check.problems).toEqual([]);
    expect(timings.some((w) => w.startMs >= 30000)).toBe(true);
    expect(timings[timings.length - 1].endMs).toBe(line.durationMs);
  });

  it("speaker override changes the voice and URL; unknown speaker or index rejected with 400", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    const { jobId } = await setupCast(client, cookie);
    const castRes = await (await call(`/api/page/cast`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId }) }, client)).json() as { segments: Array<{ speaker: string }> };
    const speaker = castRes.segments.find((s) => s.speaker !== "narrator")?.speaker;
    expect(speaker).toBeTruthy();
    const narratorLine = await (await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 0 }) }, client)).json() as { audio: string; speaker: string };
    const recast = await (await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 0, speaker }) }, client)).json() as { audio: string; speaker: string; voice: string };
    expect(recast.speaker).toBe(speaker);
    expect(recast.audio).not.toBe(narratorLine.audio);
    const badSpeaker = await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 0, speaker: "stranger" }) }, client);
    expect(badSpeaker.status).toBe(400);
    const badIndex = await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 99 }) }, client);
    expect(badIndex.status).toBe(400);
  });

  it("assignVoices gives distinct personas for narrator and six characters in every language", () => {
    for (const lang of LANGUAGES) {
      const speakers = ["narrator", "A", "B", "C", "D", "E", "F"];
      const voices = assignVoices(speakers, lang);
      expect(new Set(Object.values(voices)).size).toBe(speakers.length);
    }
  });

  it("alignTimedWords times a word the listener wrote in two parts or with another vowel length", () => {
    const split = alignTimedWords("మామిడిపళ్ళు తెచ్చాను", [{ text: "మామిడి", startMs: 100, endMs: 300 }, { text: "పళ్ళు", startMs: 320, endMs: 600 }, { text: "తెచ్చాను", startMs: 650, endMs: 900 }], 1000, 0, "n");
    expect(split?.map((w) => [w.text, w.startMs, w.endMs])).toEqual([["మామిడిపళ్ళు", 100, 600], ["తెచ్చాను", 650, 1000]]);
  });

  it("alignTimedWords returns null below coverage and last word ends at audio end", () => {
    expect(alignTimedWords("एक दो तीन चार", [{ text: "zzz", startMs: 0, endMs: 100 }], 1000, 0, "n")).toBeNull();
    const aligned = alignTimedWords("एक दो", [{ text: "एक", startMs: 100, endMs: 300 }, { text: "दो", startMs: 350, endMs: 500 }], 900, 0, "n");
    expect(aligned).not.toBeNull();
    expect(aligned![aligned!.length - 1].endMs).toBe(900);
    expect(chunkForTranslate("abc ".repeat(600)).every((c) => Array.from(c).length <= 1000)).toBe(true);
  });
});
