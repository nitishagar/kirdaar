import { beforeEach, describe, expect, it } from "vitest";
import { istDayKey } from "../../src/server/pricing";
import { handleRequest } from "../../src/server/app";
import { makeEnv } from "../helpers/env";
import { FakeSarvamClient, SarvamFailure } from "../../src/shared/sarvam";
import { HttpSarvamClient } from "../../src/server/sarvam/live";
import { ERR, LANGUAGES, LIMITS } from "../../src/shared/contracts";

let env: ReturnType<typeof makeEnv>;
beforeEach(() => { env = makeEnv(); });

async function call(url: string, init: RequestInit = {}, client?: FakeSarvamClient, e = env) {
  return handleRequest(new Request(`https://kirdaar.applair.in${url}`, init), e, undefined, client ? { sarvam: client } : {});
}
async function cookieFor(e = env): Promise<string> {
  const res = await call("/api/profile", {}, undefined, e);
  return (res.headers.get("set-cookie") || "").split(";")[0];
}
function wavOfMs(ms: number): Uint8Array {
  const rate = 8000;
  const frames = Math.round((rate * ms) / 1000);
  const dataBytes = frames * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const dv = new DataView(bytes.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  tag(0, "RIFF"); dv.setUint32(4, 36 + dataBytes, true); tag(8, "WAVE"); tag(12, "fmt ");
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  tag(36, "data"); dv.setUint32(40, dataBytes, true);
  return bytes;
}
function webmWithDuration(ms: number): Uint8Array {
  const bytes = new Uint8Array(320);
  bytes[0] = 0x1a; bytes[1] = 0x45;
  // EBML Duration element id 0x4489, size 8, float64 milliseconds
  bytes[20] = 0x44; bytes[21] = 0x89; bytes[22] = 0x88;
  new DataView(bytes.buffer).setFloat64(23, ms);
  return bytes;
}
function postStt(cookie: string, bytes: Uint8Array, lang = "hi-IN", mime = "audio/wav", client?: FakeSarvamClient, e = env, ip = "10.0.0.1") {
  return call(`/api/stt?language=${lang}`, { method: "POST", headers: { cookie, "content-type": mime, "cf-connecting-ip": ip }, body: bytes as unknown as BodyInit }, client, e);
}

describe("POST /api/stt validation and product rules", () => {
  it("rejects 31 s WAV, 31 s WebM, 1 MiB+1 and en-IN with 400 before any provider call", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    const cases: Array<[Uint8Array, string, string]> = [
      [wavOfMs(31000), "audio/wav", "hi-IN"],
      [webmWithDuration(31000), "audio/webm", "hi-IN"],
      [new Uint8Array(LIMITS.utteranceBytes + 1), "audio/webm", "hi-IN"],
      [wavOfMs(1000), "audio/wav", "en-IN"],
      [new Uint8Array(0), "audio/wav", "hi-IN"],
    ];
    for (const [bytes, mime, lang] of cases) {
      const res = await postStt(cookie, bytes, lang, mime, client);
      expect(res.status, `${mime} ${lang} ${bytes.length}`).toBe(400);
    }
    expect(client.calls.length).toBe(0);
  });

  it("accepts up to 30 s and returns transcript; quota 60/day stops the 61st with 429 and no provider call", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.transcriptText = "हामिद";
    for (let i = 0; i < 60; i++) {
      const res = await postStt(cookie, wavOfMs(1000), "hi-IN", "audio/wav", client, env, `10.0.1.${i % 10}`);
      expect(res.status).toBe(200);
      expect((await res.json()).transcript).toBe("हामिद");
    }
    const before = client.calls.length;
    const sixtyFirst = await postStt(cookie, wavOfMs(1000), "hi-IN", "audio/wav", client);
    expect(sixtyFirst.status).toBe(429);
    expect((await sixtyFirst.json()).error).toBe(ERR.QUOTA_REACHED);
    expect(client.calls.length).toBe(before);
  });

  it("a 402 refunds the quota hold; a cap refusal leaves quota unchanged and makes no call", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.failures.stt = new SarvamFailure(ERR.CREDIT_EMPTY, "no credit", 402);
    const res = await postStt(cookie, wavOfMs(1000), "hi-IN", "audio/wav", client);
    expect(res.status).toBe(402);
    const quota = await env.db.prepare("SELECT used FROM quota WHERE kind = 'readaloud'").first<{ used: number }>();
    expect(quota?.used ?? 0).toBe(0);
    const hold = await env.db.prepare("SELECT state FROM quota_hold ORDER BY rowid DESC LIMIT 1").first<{ state: string }>();
    expect(hold?.state).toBe("refunded");
    const zero = makeEnv({ DAILY_CAP_PAISE: "0", TOTAL_CAP_PAISE: "0", VISITOR_CAP_PAISE: "0" });
    const zeroCookie = await cookieFor(zero);
    const zeroClient = new FakeSarvamClient();
    const capped = await postStt(zeroCookie, wavOfMs(1000), "hi-IN", "audio/wav", zeroClient, zero);
    expect(capped.status).toBe(402);
    expect((await capped.json()).error).toBe(ERR.CAP_REACHED);
    expect(zeroClient.calls.length).toBe(0);
    const zeroQuota = await zero.db.prepare("SELECT used FROM quota WHERE kind = 'readaloud'").first<{ used: number }>();
    expect(zeroQuota?.used ?? 0).toBe(0);
  });

  it("concurrent requests at quota-1 allow exactly one success", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    for (let i = 0; i < 59; i++) {
      const res = await postStt(cookie, wavOfMs(1000), "hi-IN", "audio/wav", client, env, `10.0.2.${i % 10}`);
      expect(res.status).toBe(200);
    }
    const callsBefore = client.calls.length;
    const results = await Promise.allSettled([
      postStt(cookie, wavOfMs(1000), "hi-IN", "audio/wav", client, env, "10.0.2.20"),
      postStt(cookie, wavOfMs(1000), "hi-IN", "audio/wav", client, env, "10.0.2.21"),
    ]);
    const statuses = results.map((r) => (r.status === "fulfilled" ? r.value.status : -1));
    expect(statuses.filter((s) => s === 200).length).toBe(1);
    expect(statuses.filter((s) => s === 429).length).toBe(1);
    expect(client.calls.length - callsBefore).toBe(1);
  });

  it("accepts 30 s exactly; rejects 30.001 s and forged WAV headers before provider/quota", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    const at30 = await postStt(cookie, wavOfMs(30000), "hi-IN", "audio/wav", client);
    expect(at30.status).toBe(200);
    const calls = client.calls.length;
    expect((await postStt(cookie, wavOfMs(30001), "hi-IN", "audio/wav", client)).status).toBe(400);
    const forged = wavOfMs(1000);
    new DataView(forged.buffer).setUint32(28, 1_000_000_000, true);
    expect((await postStt(cookie, forged, "hi-IN", "audio/wav", client)).status).toBe(400);
    expect(client.calls.length).toBe(calls);
  });

  it("declared duration fallback rejects >30 s and invalid requests do not create profiles", async () => {
    const e = makeEnv();
    const client = new FakeSarvamClient();
    const res = await handleRequest(new Request("https://kirdaar.applair.in/api/stt?language=hi-IN&duration_ms=31000", {
      method: "POST", headers: { "content-type": "audio/webm", "cf-connecting-ip": "198.51.100.9" }, body: new Uint8Array(320) as unknown as BodyInit,
    }), e, undefined, { sarvam: client });
    expect(res.status).toBe(400);
    for (let i = 0; i < 10; i++) {
      const bad = await handleRequest(new Request("https://kirdaar.applair.in/api/stt?language=en-IN", {
        method: "POST", headers: { "content-type": "audio/webm", "cf-connecting-ip": "198.51.100.9" }, body: new Uint8Array(320) as unknown as BodyInit,
      }), e, undefined, { sarvam: client });
      expect(bad.status).toBe(400);
    }
    expect((await e.db.prepare("SELECT COUNT(*) AS n FROM profile").first<{ n: number }>())?.n).toBe(0);
    const ok = await handleRequest(new Request("https://kirdaar.applair.in/api/profile", { headers: { "cf-connecting-ip": "198.51.100.9" } }), e, undefined, { now: () => Date.now() });
    expect(ok.status).toBe(200);
    expect(client.calls.length).toBe(0);
  });

  it("invalid recall/readon requests do not create profiles; PUBLIC_ACCESS is only literal on", async () => {
    const e = makeEnv();
    const badPrompt = await handleRequest(new Request("https://kirdaar.applair.in/api/recall/prompt?storyId=nope"), e);
    expect(badPrompt.status).toBe(404);
    const badReadon = await handleRequest(new Request("https://kirdaar.applair.in/api/readon/open", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ storyId: "nope" }) }), e);
    expect(badReadon.status).toBe(404);
    expect((await e.db.prepare("SELECT COUNT(*) AS n FROM profile").first<{ n: number }>())?.n).toBe(0);
    for (const value of ["ON", "true", "1", ""]) {
      const env2 = makeEnv({ PUBLIC_ACCESS: value, SITE_USER: "kirdaar", SITE_PASSWORD: "pw" });
      const gate = await handleRequest(new Request("https://kirdaar.applair.in/api/health"), env2);
      expect(gate.status, value).toBe(401);
    }
  });

  it("reserves the 30 s upper bound (25 paise) and commits actual duration cost; no transcript idempotency copy", async () => {
    const e = makeEnv();
    const cookie = await cookieFor(e);
    const client = new FakeSarvamClient();
    const res = await postStt(cookie, wavOfMs(30000), "hi-IN", "audio/wav", client, e, "10.9.9.9");
    expect(res.status).toBe(200);
    const spent = await e.db.prepare("SELECT spent_paise FROM budget WHERE scope = 'visitor:' || ? || ':' || ?")
      .bind((await e.db.prepare("SELECT id FROM profile LIMIT 1").first<{ id: string }>())!.id, istDayKey(Date.now())).first<{ spent_paise: number }>();
    expect(spent?.spent_paise).toBe(25);
    const kvKeys = Array.from((e.kv as unknown as { data: Map<string, string> }).data.keys());
    expect(kvKeys.filter((k) => k.startsWith("idempotency:"))).toEqual([]);
  });

  it("a forged-short WebM still settles at the 25 paise reserved upper bound", async () => {
    const e = makeEnv();
    const cookie = await cookieFor(e);
    const client = new FakeSarvamClient();
    const res = await postStt(cookie, webmWithDuration(100), "hi-IN", "audio/webm", client, e, "10.9.9.10");
    expect(res.status).toBe(200);
    const id = (await e.db.prepare("SELECT id FROM profile LIMIT 1").first<{ id: string }>())!.id;
    const spent = await e.db.prepare("SELECT spent_paise FROM budget WHERE scope = 'visitor:' || ? || ':' || ?").bind(id, istDayKey(Date.now())).first<{ spent_paise: number }>();
    expect(spent?.spent_paise).toBe(25);
  });

  it("uses Dictate only when for=answer and returns the tidied text as the transcript", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.transcriptText = "raw words";
    client.dictateText = "tidied words";
    const raw = await postStt(cookie, wavOfMs(1000), "hi-IN", "audio/wav", client);
    expect(raw.status).toBe(200);
    expect((await raw.json()).transcript).toBe("raw words");
    expect(client.calls.map((c) => c.api)).toEqual(["stt"]);
    const tidied = await call(`/api/stt?language=hi-IN&for=answer`, {
      method: "POST", headers: { cookie, "content-type": "audio/wav", "cf-connecting-ip": "10.3.0.1" }, body: wavOfMs(1000) as unknown as BodyInit,
    }, client, env);
    expect(tidied.status).toBe(200);
    const body = await tidied.json();
    expect(body.transcript).toBe("tidied words");
    expect(body.quota).toEqual({ used: 2, cap: 60 });
    expect(client.calls.map((c) => c.api)).toEqual(["stt", "dictate"]);
    expect(client.calls[1].args.languageCode).toBe("hi-IN");
  });

  it("falls back to Saaras once in the same reservation when Dictate fails with 503", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.transcriptText = "raw fallback";
    client.dictateText = "unused";
    client.failures.dictate = new SarvamFailure(ERR.PROVIDER_ERROR, "down", 503);
    const res = await call(`/api/stt?language=hi-IN&for=answer`, {
      method: "POST", headers: { cookie, "content-type": "audio/wav", "cf-connecting-ip": "10.3.0.2" }, body: wavOfMs(6000) as unknown as BodyInit,
    }, client, env);
    expect(res.status).toBe(200);
    expect((await res.json()).transcript).toBe("raw fallback");
    expect(client.calls.map((c) => c.api)).toEqual(["dictate", "stt"]);
    const reservations = await env.db.prepare("SELECT COUNT(*) AS n FROM reservation").first<{ n: number }>();
    expect(reservations?.n).toBe(1);
    const quota = await env.db.prepare("SELECT used FROM quota WHERE kind = 'readaloud'").first<{ used: number }>();
    expect(quota?.used).toBe(1);
  });

  it("does not fall back on 402 and refunds the quota hold for a Dictate answer", async () => {
    const cookie = await cookieFor();
    const client = new FakeSarvamClient();
    client.failures.dictate = new SarvamFailure(ERR.CREDIT_EMPTY, "no credit", 402);
    const res = await call(`/api/stt?language=hi-IN&for=answer`, {
      method: "POST", headers: { cookie, "content-type": "audio/wav", "cf-connecting-ip": "10.3.0.3" }, body: wavOfMs(1000) as unknown as BodyInit,
    }, client, env);
    expect(res.status).toBe(402);
    expect(client.calls.map((c) => c.api)).toEqual(["dictate"]);
    const quota = await env.db.prepare("SELECT used FROM quota WHERE kind = 'readaloud'").first<{ used: number }>();
    expect(quota?.used ?? 0).toBe(0);
    const hold = await env.db.prepare("SELECT state FROM quota_hold ORDER BY rowid DESC LIMIT 1").first<{ state: string }>();
    expect(hold?.state).toBe("refunded");
  });

  it("reserves Dictate's 30 s upper bound and settles at 50 paise per minute rounded up", async () => {
    const e = makeEnv();
    const cookie = await cookieFor(e);
    const client = new FakeSarvamClient();
    client.dictateText = "tidied";
    const res = await call(`/api/stt?language=hi-IN&for=answer`, {
      method: "POST", headers: { cookie, "content-type": "audio/wav", "cf-connecting-ip": "10.9.9.11" }, body: wavOfMs(6000) as unknown as BodyInit,
    }, client, e);
    expect(res.status).toBe(200);
    const reservation = await e.db.prepare("SELECT est_paise, actual_paise, state FROM reservation ORDER BY rowid DESC LIMIT 1").first<{ est_paise: number; actual_paise: number; state: string }>();
    expect(reservation?.est_paise).toBe(25);
    expect(reservation?.actual_paise).toBe(5);
    expect(reservation?.state).toBe("committed");
    const id = (await e.db.prepare("SELECT id FROM profile LIMIT 1").first<{ id: string }>())!.id;
    const spent = await e.db.prepare("SELECT spent_paise FROM budget WHERE scope = 'visitor:' || ? || ':' || ?").bind(id, istDayKey(Date.now())).first<{ spent_paise: number }>();
    expect(spent?.spent_paise).toBe(5);
  });

  it("sends Dictate only the recording and the language, spelling Odia its way", async () => {
    const original = globalThis.fetch;
    const sent: [string, [string, unknown][]][] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent.push([url, [...(init.body as FormData).entries()].map(([k, v]) => [k, typeof v === "string" ? v : "audio"])]);
      return new Response(JSON.stringify({ text: "tidy", transcript: "um tidy", degraded: null }));
    }) as typeof fetch;
    try {
      const live = new HttpSarvamClient("test");
      for (const languageCode of ["od-IN", "hi-IN"]) {
        expect(await live.dictate({ audio: wavOfMs(100), mime: "audio/wav", languageCode })).toEqual({ text: "tidy" });
      }
    } finally { globalThis.fetch = original; }
    expect(sent).toEqual(["or-IN", "hi-IN"].map((code) => ["https://api.sarvam.ai/v2/dictate", [["file", "audio"], ["language_code", code]]]));
  });

  it("accepts every allowlisted story language", async () => {
    for (const lang of LANGUAGES) {
      const e = makeEnv();
      const cookie = await cookieFor(e);
      const client = new FakeSarvamClient();
      const res = await postStt(cookie, wavOfMs(1000), lang, "audio/wav", client, e);
      expect(res.status, lang).toBe(200);
      expect(client.calls[0].args.languageCode).toBe(lang);
    }
  });
});
