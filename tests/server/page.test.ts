import { beforeEach, describe, expect, it } from "vitest";
import { handleRequest } from "../../src/server/app";
import { makeEnv } from "../helpers/env";
import { FakeSarvamClient, SarvamFailure } from "../../src/shared/sarvam";
import { ERR, LIMITS } from "../../src/shared/contracts";
import { LANGUAGES } from "../../src/shared/contracts";
import { assignVoices, chunkForTranslate, purgeRetention } from "../../src/server/page";
import { readKinds, splitQuoteSpans } from "../../src/server/cast";
import { HttpSarvamClient } from "../../src/server/sarvam/live";

let env: ReturnType<typeof makeEnv>;
let nowMs: number;
const NOW0 = Date.UTC(2026, 11, 25, 6, 0, 0);
beforeEach(() => { env = makeEnv(); nowMs = NOW0; });

async function call(url: string, init: RequestInit = {}, client?: FakeSarvamClient, e = env) {
  return handleRequest(new Request(`https://kirdaar.applair.in${url}`, init), e, undefined, { sarvam: client, now: () => nowMs });
}
async function cookieFor(e = env): Promise<string> {
  const res = await call("/api/profile", {}, undefined, e);
  return (res.headers.get("set-cookie") || "").split(";")[0];
}
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
function upload(cookie: string, bytes: Uint8Array, type = "image/png", language = "hi-IN", client?: FakeSarvamClient, e = env) {
  const form = new FormData();
  form.set("image", new File([bytes as unknown as BlobPart], "page.png", { type }));
  form.set("language", language);
  return call("/api/page/parse", { method: "POST", headers: { cookie }, body: form }, client, e);
}
async function completedJob(client: FakeSarvamClient, cookie: string, e = env, language = "hi-IN") {
  const started = await upload(cookie, PNG, "image/png", language, client, e);
  expect(started.status, await started.clone().text()).toBe(200);
  const { jobId } = (await started.json()) as { jobId: string };
  nowMs += 5000;
  const first = await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client, e);
  expect((await first.json()).status).toBe("running");
  nowMs += 5100;
  const done = await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client, e);
  const body = (await done.json()) as { status: string; text?: string };
  expect(done.status, JSON.stringify(body)).toBe(200);
  expect(body.status).toBe("completed");
  return { jobId, body };
}

async function useUpPages(): Promise<void> {
  await env.db.prepare("UPDATE quota SET used = ? WHERE kind = 'upload'").bind(LIMITS.pagesPerDay).run();
}

describe("own-page parse validation, quota and Vision steps", () => {
  it("tells a reader how many pages are left without creating a profile, and three uploads use them up", async () => {
    const left = async (cookie = "") => (await call("/api/page/left", { headers: { cookie } })).json();
    expect(await left()).toEqual({ left: 3, perDay: 3 });
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM profile").first<{ n: number }>())?.n).toBe(0);
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    for (const expected of [2, 1, 0]) {
      expect((await upload(cookie, PNG, "image/png", "hi-IN", client)).status).toBe(200);
      expect(await left(cookie)).toEqual({ left: expected, perDay: 3 });
    }
    expect((await upload(cookie, PNG, "image/png", "hi-IN", client)).status).toBe(429);
    nowMs += 24 * 60 * 60 * 1000;
    expect(await left(cookie)).toEqual({ left: 3, perDay: 3 });
  });

  it("rejects bad type, empty, >10 MiB and bad language before any provider call or quota use", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    const cases: Array<[Uint8Array, string, string]> = [
      [new Uint8Array(0), "image/png", "hi-IN"],
      [new Uint8Array(LIMITS.imageBytes + 1), "image/png", "hi-IN"],
      [new Uint8Array([1, 2, 3, 4]), "text/plain", "hi-IN"],
      [new Uint8Array([1, 2, 3, 4]), "image/png", "en-IN"],
    ];
    for (const [bytes, type, language] of cases) {
      const res = await upload(cookie, bytes, type, language, client);
      expect(res.status).toBe(400);
    }
    const missing = new FormData();
    const res = await call("/api/page/parse", { method: "POST", headers: { cookie }, body: missing }, client);
    expect(res.status).toBe(400);
    expect(client.calls.length).toBe(0);
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM quota_hold").first<{ n: number }>())?.n).toBe(0);
  });

  it("accepts exactly 10 MiB image and 2,500-char page; rejects 2,501 with 400 and refunds quota", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.pageText = "क".repeat(2500);
    const ok = await upload(cookie, new Uint8Array(LIMITS.imageBytes), "image/png", "hi-IN", client);
    expect(ok.status).toBe(200);
    const { jobId } = (await ok.json()) as { jobId: string };
    nowMs += 5000;
    await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client);
    nowMs += 5100;
    const done = await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client);
    expect(done.status).toBe(200);
    expect(((await done.json()) as { chars: number }).chars).toBe(2500);

    const env2 = makeEnv();
    nowMs = NOW0;
    const cookie2 = await cookieFor(env2);
    const client2 = new FakeSarvamClient();
    client2.pageText = "क".repeat(2501);
    const started = await upload(cookie2, PNG, "image/png", "hi-IN", client2, env2);
    const { jobId: job2 } = (await started.json()) as { jobId: string };
    nowMs += 5000;
    await call(`/api/page/parse/${job2}`, { headers: { cookie: cookie2 } }, client2, env2);
    nowMs += 5100;
    const overflow = await call(`/api/page/parse/${job2}`, { headers: { cookie: cookie2 } }, client2, env2);
    expect(overflow.status).toBe(400);
    expect(((await overflow.json()) as { error: string }).error).toBe(ERR.INVALID_INPUT);
    const used = await env2.db.prepare("SELECT used FROM quota WHERE kind = 'upload'").first<{ used: number }>();
    expect(used?.used ?? 0).toBe(0);
    const retry = await upload(cookie2, PNG, "image/png", "hi-IN", client2, env2);
    expect(retry.status).toBe(200);
  });

  it("polls no faster than 5 s, fetches result once, commits quota and makes <=5 fake calls per route", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.pageText = "दुकानदार ने कहा। हामिद चुप रहा।";
    const started = await upload(cookie, PNG, "image/png", "hi-IN", client);
    const { jobId } = (await started.json()) as { jobId: string };
    expect(client.calls.length).toBe(1); // visionSubmit
    nowMs += 5000;
    const r1 = await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client);
    expect((await r1.json()).status).toBe("running");
    expect(client.calls.map((c) => c.api).join(",")).toBe("visionSubmit,visionStatus");
    nowMs += 1000;
    const r2 = await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client);
    expect((await r2.json()).status).toBe("running");
    expect(client.calls.length).toBe(2); // no status call within 5 s
    nowMs += 4100;
    const r3 = await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client);
    const body = (await r3.json()) as { status: string; text: string };
    expect(body.status).toBe("completed");
    expect(body.text).toBe("दुकानदार ने कहा। हामिद चुप रहा।");
    expect(client.calls.map((c) => c.api)).toEqual(["visionSubmit", "visionStatus", "visionStatus", "visionResult"]);
    const hold = await env.db.prepare("SELECT state FROM quota_hold ORDER BY rowid DESC LIMIT 1").first<{ state: string }>();
    expect(hold?.state).toBe("committed");
    await useUpPages();
    const second = await upload(cookie, new Uint8Array([137, 80, 78, 71, 9, 9, 9]), "image/png", "hi-IN", client);
    expect(second.status).toBe(429);
    expect((await second.json()).error).toBe(ERR.QUOTA_REACHED);
    expect(client.calls.length).toBe(4);
  });

  it("a same-day quota refusal does not increase spent budget and a concurrent cast makes one call", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    const { jobId } = await completedJob(client, cookie);
    void jobId;
    await useUpPages();
    const spentBefore = (await env.db.prepare("SELECT SUM(spent_paise) AS s FROM budget").first<{ s: number }>())?.s ?? 0;
    const refused = await upload(cookie, new Uint8Array([137, 80, 78, 71, 7, 7, 7]), "image/png", "hi-IN", client);
    expect(refused.status).toBe(429);
    const spentAfter = (await env.db.prepare("SELECT SUM(spent_paise) AS s FROM budget").first<{ s: number }>())?.s ?? 0;
    expect(spentAfter).toBe(spentBefore);
    class SlowChat extends FakeSarvamClient {
      override async chat(input: { messages: { role: string; content: string }[]; maxTokens?: number; responseFormat?: "json" }): Promise<string> {
        await new Promise((r) => setTimeout(r, 80));
        return super.chat(input);
      }
    }
    const env2 = makeEnv();
    const cookie2 = await cookieFor(env2);
    const slow = new SlowChat();
    slow.pageText = "दुकानदार ने कहा—“क्या है?” हामिद ने कहा—“तीन पैसे।”";
    const { jobId: job2 } = await completedJob(slow, cookie2, env2);
    const beforeChat = slow.calls.filter((c) => c.api === "chat").length;
    const castCall = () => call("/api/page/cast", { method: "POST", headers: { cookie: cookie2, "content-type": "application/json" }, body: JSON.stringify({ jobId: job2 }) }, slow, env2);
    const results = await Promise.all([castCall(), castCall()]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(slow.calls.filter((c) => c.api === "chat").length - beforeChat).toBe(1);
  });

  it("refunds the quota hold on provider 402 and on cap refusal with no provider call", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.failures.visionSubmit = new SarvamFailure(ERR.CREDIT_EMPTY, "no credits", 402);
    const blocked = await upload(cookie, PNG, "image/png", "hi-IN", client);
    expect(blocked.status).toBe(402);
    expect((await blocked.json()).error).toBe(ERR.CREDIT_EMPTY);
    expect((await env.db.prepare("SELECT used FROM quota WHERE kind = 'upload'").first<{ used: number }>())?.used ?? 0).toBe(0);
    const zero = makeEnv({ DAILY_CAP_PAISE: "0", TOTAL_CAP_PAISE: "0", VISITOR_CAP_PAISE: "0" });
    const cookie2 = await cookieFor(zero);
    const client2 = new FakeSarvamClient();
    const capped = await upload(cookie2, PNG, "image/png", "hi-IN", client2, zero);
    expect(capped.status).toBe(402);
    expect((await capped.json()).error).toBe(ERR.CAP_REACHED);
    expect(client2.calls.length).toBe(0);
  });

  it("stores text in a 7-day job row, no image bytes or audio columns, and purges after expiry", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    const { jobId } = await completedJob(client, cookie);
    const row = await env.db.prepare("SELECT payload, expires_at, created_at FROM job WHERE id = ?").bind(jobId).first<{ payload: string; expires_at: number; created_at: number }>();
    expect(row!.expires_at - row!.created_at).toBe(7 * 24 * 60 * 60 * 1000);
    expect(row!.payload).not.toMatch(/imageB64|rawPhoto|photoBytes/);
    const cols = (await env.db.prepare("PRAGMA table_info(job)").all<{ name: string }>()).results.map((c) => c.name);
    expect(cols.join(",")).not.toMatch(/blob|image|photo/i);
    nowMs += 8 * 24 * 60 * 60 * 1000;
    await purgeRetention(env, nowMs);
    expect(await env.db.prepare("SELECT id FROM job WHERE id = ?").bind(jobId).first()).toBeNull();
  });
});

describe("cast job: quote labels, retry, fallback and chunk limits", () => {
  it("splits 2,500 chars into <=20 spans each <=450 and translates in <=1,000-char chunks (3 for 2,500)", async () => {
    const chunks = chunkForTranslate("क".repeat(2500));
    expect(chunks.length).toBe(3);
    expect(chunks.every((c) => Array.from(c).length <= 1000)).toBe(true);
    expect(chunks.join("")).toBe("क".repeat(2500));
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.pageText = "दुकानदार ने कहा—“यह कितना है?” हामिद ने कहा—“तीन पैसे।” " + "कथा ".repeat(400);
    const { jobId } = await completedJob(client, cookie);
    const castRes = await call("/api/page/cast", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId }) }, client);
    expect(castRes.status).toBe(200);
    const cast = (await castRes.json()) as { segments: Array<{ text: string; charStart: number; charEnd: number }>; mode: string; voices: Record<string, string>; castNote: string; sourceText: string };
    expect(cast.segments.length).toBeLessThanOrEqual(20);
    for (const seg of cast.segments) expect(Array.from(seg.text).length).toBeLessThanOrEqual(450);
    const chars = Array.from(client.pageText);
    for (const seg of cast.segments) expect(chars.slice(seg.charStart, seg.charEnd).join("")).toBe(seg.text);
    expect(cast.sourceText).toBe(client.pageText.replace(/\s+/g, " ").trim());
    expect(cast.voices.narrator).toBeTruthy();
    expect(new Set(Object.values(cast.voices)).size).toBe(Object.values(cast.voices).length);
    expect(cast.castNote).toMatch(/Casting may be wrong/);
    // second cast is served from the stored job (no extra provider call)
    const calls = client.calls.length;
    await call("/api/page/cast", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId }) }, client);
    expect(client.calls.length).toBe(calls);
  });

  it("gives each speaker a fitting voice, never the narrator's, and ignores unclear answers", () => {
    const speakers = ["narrator", "मीरा", "माली", "राजू"];
    const kinds = readKinds([{ speaker: "मीरा", kind: "Girl" }, { speaker: "माली", kind: "old man" }, { speaker: "राजू", kind: "robot" }, { speaker: "stranger", kind: "man" }, null], speakers);
    expect(kinds).toEqual({ "मीरा": "girl", "माली": "old_man" });
    expect(readKinds("nonsense", speakers)).toEqual({});
    const voices = assignVoices(speakers, "hi-IN", kinds);
    expect(voices["मीरा"]).toBe("chhavi_hi_kids");
    expect(voices["माली"]).toBe("mani_hi_conversational");
    expect(new Set(Object.values(voices)).size).toBe(4);
    for (const language of LANGUAGES) {
      for (const kind of ["boy", "girl", "man", "woman", "old_man", "old_woman"] as const) {
        const pair = assignVoices(["narrator", "a", "b"], language, { a: kind, b: kind });
        expect(new Set(Object.values(pair)).size, `${language} ${kind}`).toBe(3);
      }
    }
  });

  it("treats a mark between two letters as an apostrophe, not a quote", () => {
    expect(splitQuoteSpans("সে কাজ ক'রে ব'সে রইল।").map((x) => x.kind)).toEqual(["narration"]);
    expect(splitQuoteSpans("ତା' ମାଆ ତା' କପାଳ ପୋଛିଦେଲେ।").map((x) => x.kind)).toEqual(["narration"]);
    expect(splitQuoteSpans("He said, ‘I don’t know.’ Then he left.").map((x) => [x.kind, x.text])).toEqual([
      ["narration", "He said,"], ["quote", "‘I don’t know.’"], ["narration", "Then he left."],
    ]);
  });

  it("a lost closing mark does not glue two speakers into one quote", () => {
    // What Sarvam Vision returned for a printed Kannada page on 26 Dec: the ?” after ಯಾರು is missing.
    expect(splitQuoteSpans("ಕೇಳಿದಳು, “ಹೊರಗೆ ಯಾರು ಮುದುಕ ತೋಟಗಾರ ಹೇಳಿದ, “ನಾನೇ, ಮಗಳೇ.” ಮೀರಾ ನಕ್ಕಳು.").map((x) => [x.kind, x.text])).toEqual([
      ["narration", "ಕೇಳಿದಳು, “ಹೊರಗೆ ಯಾರು ಮುದುಕ ತೋಟಗಾರ ಹೇಳಿದ,"], ["quote", "“ನಾನೇ, ಮಗಳೇ.”"], ["narration", "ಮೀರಾ ನಕ್ಕಳು."],
    ]);
  });

  it("accepts the real 105B shape (labels for every span, narration included) and ASCII single quotes", async () => {
    class AllSpansClient extends FakeSarvamClient {
      override async chat(input: { messages: { role: string; content: string }[]; maxTokens?: number; responseFormat?: "json" }): Promise<string> {
        this.calls.push({ api: "chat", args: {} });
        const last = input.messages[input.messages.length - 1]?.content || "";
        const parsed = JSON.parse(last) as { spans: { id: number; kind: string }[] };
        return JSON.stringify({ labels: parsed.spans.map((sp, n) => ({ id: sp.id, speaker: sp.kind === "quote" ? (n % 2 ? "second" : "reader") : "narrator", emotion: "calm" })) });
      }
    }
    const cookie = await cookieFor();
    const client = new AllSpansClient();
    client.pageText = "दुकानदार ने कहा—'यह कितना है?' हामिद ने कहा—'तीन पैसे।'";
    const { jobId } = await completedJob(client, cookie);
    const res = await call("/api/page/cast", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId }) }, client);
    const cast = (await res.json()) as { mode: string; readerRole: string; segments: Array<{ speaker: string; kind: string }> };
    expect(cast.mode).toBe("play");
    expect(cast.readerRole).not.toBe("narrator");
    expect(cast.segments.filter((s) => s.kind === "narration").every((s) => s.speaker === "narrator")).toBe(true);
    expect(client.calls.filter((c) => c.api === "chat").length).toBe(1);
  });

  it("cleanVisionText leaves out the title above a story and strips other heading markers", async () => {
    const { cleanVisionText } = await import("../../src/server/page");
    expect(cleanVisionText("## பொன்னியின் செல்வன்\n\n# बाजार\nपहली पंक्ति।")).toBe("पहली पंक्ति।");
    expect(cleanVisionText("पहली पंक्ति।\n## दूसरा भाग\nफिर।")).toBe("पहली पंक्ति। दूसरा भाग फिर।");
    expect(cleanVisionText("# बाजार")).toBe("बाजार");
  });

  it("cleanVisionText leaves out a running header, page number and footnotes, and keeps a story that starts with a number", async () => {
    const { cleanVisionText } = await import("../../src/server/page");
    expect(cleanVisionText("३८                    खम्ब-थोइबी\n\nयह वाक्य हठात\nनिकल गया।")).toBe("यह वाक्य हठात निकल गया।");
    expect(cleanVisionText("खम्ब थोइबी ३९\n\nपहली पंक्ति।\n\n[^1]: * एक प्रकार का पद\n† खेलने का घर ।")).toBe("पहली पंक्ति।");
    expect(cleanVisionText("১২\n\nপ্রথম লাইন।\n\n- ১২ -")).toBe("প্রথম লাইন।");
    expect(cleanVisionText("३ दोस्त थे।\n\nवे खेलते थे।")).toBe("३ दोस्त थे। वे खेलते थे।");
    expect(cleanVisionText("१५ अगस्त को हम सब\nमेले में गए।\n\nफिर लौटे।")).toBe("१५ अगस्त को हम सब मेले में गए। फिर लौटे।");
    expect(cleanVisionText("३८ खम्ब-थोइबी")).toBe("३८ खम्ब-थोइबी");
  });

  it("invalid labels retry once as a separate reservation; two invalid responses fall back to honest narration", async () => {
    class FlakyCast extends FakeSarvamClient {
      attempts = 0;
      override async chat(input: { messages: { role: string; content: string }[]; maxTokens?: number; responseFormat?: "json" }): Promise<string> {
        this.calls.push({ api: "chat", args: { messages: input.messages as unknown as Record<string, unknown>[] } });
        this.attempts++;
        if (this.attempts === 1) return "not json";
        return super.chat(input);
      }
    }
    const cookie = await cookieFor();
    const flaky = new FlakyCast();
    flaky.pageText = "दुकानदार ने कहा—“बिकाऊ है?” हामिद ने कहा—“हाँ।”";
    const { jobId } = await completedJob(flaky, cookie);
    const beforeRes = (await env.db.prepare("SELECT COUNT(*) AS n FROM reservation").first<{ n: number }>())?.n ?? 0;
    const ok = await call("/api/page/cast", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId }) }, flaky);
    const cast = (await ok.json()) as { mode: string; segments: Array<{ speaker: string }> };
    expect(flaky.attempts).toBe(2);
    expect(cast.mode).toBe("play");
    const afterRes = (await env.db.prepare("SELECT COUNT(*) AS n FROM reservation").first<{ n: number }>())?.n ?? 0;
    expect(afterRes - beforeRes).toBe(2);

    class BadCast extends FakeSarvamClient {
      override async chat(_input: { messages: { role: string; content: string }[]; maxTokens?: number; responseFormat?: "json" }): Promise<string> {
        this.calls.push({ api: "chat", args: {} });
        return "{}";
      }
    }
    const env2 = makeEnv();
    const cookie2 = await cookieFor(env2);
    const bad = new BadCast();
    bad.pageText = "उसने कहा—“चलो।” और वह चला गया।";
    const { jobId: job2 } = await completedJob(bad, cookie2, env2);
    const fallbackRes = await call("/api/page/cast", { method: "POST", headers: { cookie: cookie2, "content-type": "application/json" }, body: JSON.stringify({ jobId: job2 }) }, bad, env2);
    const fallback = (await fallbackRes.json()) as { mode: string; castNote: string; segments: Array<{ speaker: string }> };
    expect(fallback.mode).toBe("narration");
    expect(fallback.castNote).toMatch(/Read as narration/);
    expect(fallback.segments.every((s) => s.speaker === "narrator")).toBe(true);
    expect(bad.calls.filter((c) => c.api === "chat").length).toBe(2);
  });

  it("each route makes at most 5 fake provider subrequests", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.pageText = "दुकानदार ने कहा—“यह क्या है?” हामिद ने कहा—“चिमटा।”";
    const started = await upload(cookie, PNG, "image/png", "hi-IN", client);
    expect(client.calls.length).toBeLessThanOrEqual(5);
    const { jobId } = (await started.json()) as { jobId: string };
    let before = client.calls.length;
    nowMs += 5100;
    await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client);
    expect(client.calls.length - before).toBeLessThanOrEqual(5);
    nowMs += 5100;
    before = client.calls.length;
    const done = await call(`/api/page/parse/${jobId}`, { headers: { cookie } }, client);
    expect(done.status).toBe(200);
    expect(client.calls.length - before).toBeLessThanOrEqual(5);
    before = client.calls.length;
    await call("/api/page/cast", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId }) }, client);
    expect(client.calls.length - before).toBeLessThanOrEqual(5);
    before = client.calls.length;
    await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId, index: 0 }) }, client);
    expect(client.calls.length - before).toBeLessThanOrEqual(5);
  });
});

describe("provider call timeout", () => {
  it("aborts a hung provider call and reports a clear timeout", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = ((...args: unknown[]) => {
      const init = args[1] as RequestInit | undefined;
      return new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    }) as typeof fetch;
    try {
      const client = new HttpSarvamClient("test-key", 30);
      await expect(client.visionSubmit({ bytes: new Uint8Array([1]), mime: "image/png", language: "hi-IN" })).rejects.toThrow(/timed out/i);
    } finally {
      globalThis.fetch = original;
    }
  });
});
