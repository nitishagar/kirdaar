import {
  ERR,
  LIMITS,
  isLanguageCode,
  respondError,
  respondJson,
  type PageArtifact,
} from "../shared/contracts";
import { SarvamFailure, type SarvamClient } from "../shared/sarvam";
import type { Env, ExecutionContext, Later } from "./types";
import { isPublicSite } from "./types";
import { applyGateHeaders, checkGate, robotsTxt } from "./gate";
import { sarvamFor } from "./sarvam/factory";
import {
  attachCookie,
  incrementPagesRead,
  loadOrCreateProfile,
  readProgress,
  saveProgress,
  type ProfileSession,
} from "./profile";
import { answerQuestion, dueQuestions, promptForStory } from "./recall";
import { judgeAnswer } from "./judge";
import {
  QuotaExceeded,
  commitQuota,
  quotaUsed,
  refundQuota,
  reservePaidCallForIp,
  reserveQuota,
  hashClientIp,
} from "./quota";
import { SpendError, beginAttempt, reserveBudget, releaseReservation, settleReservation, markProviderCalled } from "./ledger";
import { upperBoundPaise } from "./pricing";
import { estimateUtteranceMs, parseAudioDurationMs } from "../reading/follow";
import { parseWav } from "../shared/wav";
import { loadBundledArtifacts } from "./pages-data";
import { audioResponse, castJob, lineForSegment, pollParseJob, purgeRetention, startParseJob } from "./page";

export type HandlerOptions = { sarvam?: SarvamClient; now?: () => number };

function mapError(err: unknown): Response {
  if (err instanceof SpendError) return respondError(err.code, err.message, err.status);
  if (err instanceof QuotaExceeded) return respondError(ERR.QUOTA_REACHED, err.message, 429);
  if (err instanceof SarvamFailure) {
    const status = err.code === ERR.CREDIT_EMPTY ? 402 : err.code === ERR.RATE_LIMITED ? 429 : err.code === ERR.INVALID_INPUT ? 400 : 502;
    const message = err.code === ERR.CREDIT_EMPTY ? "Live voices need Sarvam credit right now; the bundled plays still work." : err.message;
    return respondError(err.code, message, status);
  }
  const typed = err as { code?: string; status?: number; message?: string };
  if (typed && typeof typed.status === "number" && typeof typed.code === "string") return respondError(typed.code, typed.message ?? "Request failed.", typed.status);
  return respondError(ERR.PROVIDER_ERROR, "Something went wrong.", 500);
}

function asInt(v: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : fallback;
}

function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export async function handleRequest(
  request: Request,
  env: Env,
  ctx?: ExecutionContext,
  options: HandlerOptions = {},
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const now = options.now ?? Date.now;
  const blocked = checkGate(request, env);
  if (blocked) return blocked;
  const finish = (res: Response) => applyGateHeaders(res, env);

  if (path === "/robots.txt") {
    const headers: Record<string, string> = { "content-type": "text/plain; charset=utf-8" };
    if (!isPublicSite(env)) { headers["cache-control"] = "no-store"; headers["x-robots-tag"] = "noindex, nofollow"; }
    return finish(new Response(robotsTxt(env), { status: 200, headers }));
  }

  if (path === "/api/health" && request.method === "GET") {
    return finish(respondJson({ ok: true, version: env.BUILD_VERSION || "dev", public: isPublicSite(env) }));
  }

  const provideClient = options.sarvam ?? sarvamFor(env);
  // Housekeeping runs after the reply, so a reader never waits for it. Every read also checks expiry itself.
  const later: Later = async (work) => {
    if (!ctx) { await work(); return; }
    ctx.waitUntil(work().catch((err: unknown) => console.warn(`housekeeping failed: ${err instanceof Error ? err.message : "unknown"}`)));
  };

  try {
    if (path === "/api/profile" && request.method === "GET") {
      const profile = await loadOrCreateProfile(env, request, url, now(), { later });
      if (!profile) return finish(respondJson({ profile: null }));
      const progress = await readProgress(env, profile.profileId);
      const res = respondJson({ id: profile.profileId, resumeToken: profile.resumeToken, resumeUrl: `/?resume=${encodeURIComponent(profile.resumeToken)}`, progress });
      return finish(attachCookie(res, profile));
    }

    if (path === "/api/progress" && request.method === "POST") {
      let body: Record<string, unknown>;
      try { body = (await request.json()) as Record<string, unknown>; } catch { return finish(respondError(ERR.INVALID_INPUT, "Invalid JSON.", 400)); }
      const storyId = typeof body.storyId === "string" ? body.storyId.slice(0, 80) : "";
      if (!storyId) return finish(respondError(ERR.INVALID_INPUT, "storyId is required.", 400));
      const profile = await loadOrCreateProfile(env, request, url, now(), { later });
      if (!profile) return finish(respondError(ERR.INVALID_INPUT, "Profile is required.", 400));
      await later(() => purgeRetention(env, now()));
      const before = (await readProgress(env, profile.profileId)).find((p) => p.storyId === storyId);
      await saveProgress(env, profile.profileId, {
        storyId,
        level: asInt(body.level, 0, 2),
        linesRead: asInt(body.linesRead, 0, 100000),
        wordsRead: asInt(body.wordsRead, 0, 1000000),
        pagesRead: asInt(body.pagesRead ?? before?.pagesRead ?? 0, 0, 1000),
        completed: !!body.completed,
      }, now());
      return finish(attachCookie(respondJson({ ok: true }), profile));
    }

    if (path === "/api/readon/open" && request.method === "POST") {
      let body: Record<string, unknown>;
      try { body = (await request.json()) as Record<string, unknown>; } catch { return finish(respondError(ERR.INVALID_INPUT, "Invalid JSON.", 400)); }
      const storyId = typeof body.storyId === "string" ? body.storyId : "";
      if (!storyId) return finish(respondError(ERR.INVALID_INPUT, "storyId is required.", 400));
      const readonArtifact = loadBundledArtifacts().find((a) => a.storyId === storyId && a.readOn);
      if (!readonArtifact) return finish(respondError(ERR.NOT_FOUND, "No read-on text for that story.", 404));
      const profile = await loadOrCreateProfile(env, request, url, now(), { later });
      if (!profile) return finish(respondError(ERR.INVALID_INPUT, "Profile is required.", 400));
      await later(() => purgeRetention(env, now()));
      const pagesRead = await incrementPagesRead(env, profile.profileId, storyId, now());
      return finish(attachCookie(respondJson({ pagesRead }), profile));
    }

    if (path === "/api/due" && request.method === "GET") {
      const profile = await loadOrCreateProfile(env, request, url, now(), { create: false, later });
      if (!profile) return finish(respondJson({ items: [] }));
      const items = await dueQuestions(env, profile.profileId, now(), loadBundledArtifacts());
      return finish(respondJson({ items }));
    }

    if (path === "/api/recall/prompt" && request.method === "GET") {
      const storyId = url.searchParams.get("storyId") || "";
      const artifact = loadBundledArtifacts().find((a) => a.storyId === storyId);
      if (!artifact) return finish(respondError(ERR.NOT_FOUND, "Unknown story.", 404));
      const profile = await loadOrCreateProfile(env, request, url, now(), { later });
      if (!profile) return finish(respondError(ERR.INVALID_INPUT, "Profile is required.", 400));
      await later(() => purgeRetention(env, now()));
      const items = await promptForStory(env, profile.profileId, artifact);
      return finish(attachCookie(respondJson({ items }), profile));
    }

    if (path === "/api/recall/answer" && request.method === "POST") {
      let body: Record<string, unknown>;
      try { body = (await request.json()) as Record<string, unknown>; } catch { return finish(respondError(ERR.INVALID_INPUT, "Invalid JSON.", 400)); }
      const storyId = typeof body.storyId === "string" ? body.storyId : "";
      const itemId = typeof body.itemId === "string" ? body.itemId : "";
      const artifact = loadBundledArtifacts().find((a) => a.storyId === storyId);
      if (!storyId || !itemId || !artifact) return finish(respondError(ERR.INVALID_INPUT, "storyId and itemId are required.", 400));
      const profile = await loadOrCreateProfile(env, request, url, now(), { later });
      if (!profile) return finish(respondError(ERR.INVALID_INPUT, "Profile is required.", 400));
      await later(() => purgeRetention(env, now()));
      const result = await answerQuestion(env, profile.profileId, artifact, {
        storyId,
        itemId,
        optionIndex: body.optionIndex === undefined ? undefined : Number(body.optionIndex),
        answer: typeof body.answer === "string" ? body.answer.slice(0, 2000) : undefined,
        preview: !!body.preview,
        expectedUpdatedAt: body.expectedUpdatedAt === undefined ? undefined : body.expectedUpdatedAt === null ? null : Number(body.expectedUpdatedAt),
      }, now(), async (question, answer) => {
        const ipHash = await hashClientIp(clientIp(request), env.IP_HASH_SALT ?? "kirdaar");
        return judgeAnswer(env, provideClient, { profileId: profile.profileId, ipHash }, question, answer, now());
      });
      return finish(attachCookie(respondJson(result), profile));
    }

    if (path === "/api/stt" && request.method === "POST") {
      const mime = (request.headers.get("content-type") || "audio/webm").split(";")[0].trim();
      const bytes = new Uint8Array(await request.arrayBuffer());
      const language = url.searchParams.get("language") || request.headers.get("x-language") || "";
      const declared = Number(request.headers.get("x-duration-ms") || url.searchParams.get("duration_ms") || "");
      const refuse = (message: string) => {
        console.warn(`stt refused: bytes=${bytes.length} type=${mime} declaredMs=${Number.isFinite(declared) ? declared : "none"}`);
        return finish(respondError(ERR.INVALID_INPUT, message, 400));
      };
      if (!isLanguageCode(language)) return refuse("That story language is not supported.");
      if (bytes.length < 256) return refuse("We couldn't hear that. Try again, or tap to continue.");
      if (bytes.length > LIMITS.utteranceBytes) return refuse("The recording is too long. Try again, or tap to continue.");
      let measured: number | null = null;
      if (mime.includes("wav")) {
        const wav = parseWav(bytes);
        if (!wav) return refuse("We couldn't hear that. Try again, or tap to continue.");
        if (wav.sampleRate < 4000 || wav.sampleRate > 96000 || wav.channels < 1 || wav.channels > 2 || ![8, 16, 24, 32].includes(wav.bitsPerSample)) {
          return refuse("We couldn't hear that. Try again, or tap to continue.");
        }
        const expectedBlock = (wav.channels * wav.bitsPerSample) / 8;
        const headerRate = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(28, true);
        if (wav.blockAlign !== expectedBlock || headerRate !== wav.sampleRate * expectedBlock) {
          return refuse("We couldn't hear that. Try again, or tap to continue.");
        }
        measured = wav.durationMs;
      } else {
        measured = parseAudioDurationMs(bytes, mime);
      }
      const durationMs = measured ?? (Number.isFinite(declared) && declared > 0 ? declared : null);
      const estimated = durationMs ?? estimateUtteranceMs(bytes.length, mime);
      if (estimated > LIMITS.utteranceMs || (measured !== null && measured > LIMITS.utteranceMs)) {
        return refuse("Keep each recording to 30 seconds or less.");
      }
      const profile = await loadOrCreateProfile(env, request, url, now(), { later });
      if (!profile) return finish(respondError(ERR.INVALID_INPUT, "Profile is required.", 400));
      await later(() => purgeRetention(env, now()));
      const saltedIp = await hashClientIp(clientIp(request), env.IP_HASH_SALT ?? "kirdaar");
      if (!(await reservePaidCallForIp(env, saltedIp, now()))) {
        return finish(attachCookie(respondError(ERR.CAP_REACHED, "The voice budget is used up right now; tap to continue instead.", 402), profile));
      }
      const isAnswer = url.searchParams.get("for") === "answer";
      const op = isAnswer ? "dictate" : "stt";
      const estimate = upperBoundPaise(op, { seconds: 30 });
      const trustedMeasured = mime.includes("wav") && measured !== null;
      const actualFor = (ratePaise: number) => (trustedMeasured ? Math.max(1, Math.ceil((measured! / 1000 / 60) * ratePaise)) : estimate);
      let actualEstimate = actualFor(isAnswer ? 50 : 49);
      const lease = await reserveBudget(env, { op, estimatePaise: estimate, visitorId: profile.profileId, nowMs: now() });
      if (lease.replay && lease.cached) return finish(attachCookie(respondJson(lease.cached), profile));
      await markProviderCalled(env, lease, now());
      let hold: string | null = null;
      try {
        hold = await reserveQuota(env, profile.profileId, "readaloud", now());
        let transcript: string;
        if (isAnswer) {
          try {
            transcript = (await provideClient.dictate({ audio: bytes, mime, languageCode: language })).text ?? "";
          } catch (dictateErr) {
            const status = typeof (dictateErr as { status?: unknown })?.status === "number" ? (dictateErr as { status: number }).status : 0;
            const retryable = dictateErr instanceof SarvamFailure && (dictateErr.status === 408 || dictateErr.status === 429 || dictateErr.status >= 500)
              || (status === 408 || status === 429 || status >= 500);
            if (!retryable) throw dictateErr;
            await beginAttempt(env, lease, now());
            const result = await provideClient.stt({ audio: bytes, mime, languageCode: language });
            transcript = result.transcript ?? "";
            actualEstimate = actualFor(49);
          }
        } else {
          transcript = (await provideClient.stt({ audio: bytes, mime, languageCode: language })).transcript ?? "";
        }
        await commitQuota(env, hold);
        hold = null;
        const payload = { transcript };
        await settleReservation(env, lease, actualEstimate, payload, now());
        const used = await quotaUsed(env, profile.profileId, "readaloud", now());
        return finish(attachCookie(respondJson({ ...payload, quota: used }), profile));
      } catch (err) {
        if (hold) await refundQuota(env, hold);
        const rejection = (err instanceof SarvamFailure && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429)
          || (typeof err === "object" && err !== null && (err as { code?: string }).code === ERR.QUOTA_REACHED);
        if (rejection) await releaseReservation(env, lease, now());
        throw err;
      }
    }

    if (path === "/api/page/parse" && request.method === "POST") {
      const contentType = request.headers.get("content-type") || "";
      if (!contentType.includes("multipart/form-data")) return finish(respondError(ERR.INVALID_INPUT, "Send the page as a photo.", 400));
      let form: FormData;
      try { form = await request.formData(); } catch { return finish(respondError(ERR.INVALID_INPUT, "Could not read the photo.", 400)); }
      const file = form.get("image");
      if (!(file instanceof File)) return finish(respondError(ERR.INVALID_INPUT, "A page photo is required.", 400));
      if (file.size === 0) return finish(respondError(ERR.INVALID_INPUT, "The photo is empty.", 400));
      if (file.size > LIMITS.imageBytes) return finish(respondError(ERR.INVALID_INPUT, "The photo is larger than 10 MiB.", 400));
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return finish(respondError(ERR.INVALID_INPUT, "Send a PNG, JPEG or WebP photo.", 400));
      const language = String(form.get("language") || "");
      if (!isLanguageCode(language)) return finish(respondError(ERR.INVALID_INPUT, "Choose one of the listed languages.", 400));
      const bytes = new Uint8Array(await file.arrayBuffer());
      const profile = await loadOrCreateProfile(env, request, url, now(), { later });
      if (!profile) return finish(respondError(ERR.INVALID_INPUT, "Profile is required.", 400));
      await later(() => purgeRetention(env, now()));
      const ipHash = await hashClientIp(clientIp(request), env.IP_HASH_SALT ?? "kirdaar");
      const result = await startParseJob(env, provideClient, profile.profileId, { bytes, mime: file.type, language, ipHash }, now());
      return finish(attachCookie(respondJson(result), profile));
    }

    if (path === "/api/page/left" && request.method === "GET") {
      // Asked before the reader takes a photo; looking must not create a profile.
      const profile = await loadOrCreateProfile(env, request, url, now(), { create: false, later });
      const used = profile ? (await quotaUsed(env, profile.profileId, "upload", now())).used : 0;
      return finish(respondJson({ left: Math.max(0, LIMITS.pagesPerDay - used), perDay: LIMITS.pagesPerDay }));
    }

    if (path.startsWith("/api/page/parse/") && request.method === "GET") {
      const profile = await loadOrCreateProfile(env, request, url, now(), { create: false, later });
      if (!profile) return finish(respondError(ERR.NOT_FOUND, "That page job was not found.", 404));
      await later(() => purgeRetention(env, now()));
      const jobId = decodeURIComponent(path.slice("/api/page/parse/".length));
      const result = await pollParseJob(env, provideClient, profile.profileId, jobId, now());
      return finish(respondJson(result));
    }

    if (path === "/api/page/cast" && request.method === "POST") {
      const profile = await loadOrCreateProfile(env, request, url, now(), { create: false, later });
      if (!profile) return finish(respondError(ERR.NOT_FOUND, "That page job was not found.", 404));
      await later(() => purgeRetention(env, now()));
      let body: Record<string, unknown>;
      try { body = (await request.json()) as Record<string, unknown>; } catch { return finish(respondError(ERR.INVALID_INPUT, "Invalid JSON.", 400)); }
      const jobId = typeof body.jobId === "string" ? body.jobId : "";
      if (!jobId) return finish(respondError(ERR.INVALID_INPUT, "jobId is required.", 400));
      const ipHash = await hashClientIp(clientIp(request), env.IP_HASH_SALT ?? "kirdaar");
      const result = await castJob(env, provideClient, profile.profileId, jobId, ipHash, now());
      return finish(respondJson(result));
    }

    if (path === "/api/page/line" && request.method === "POST") {
      const profile = await loadOrCreateProfile(env, request, url, now(), { create: false, later });
      if (!profile) return finish(respondError(ERR.NOT_FOUND, "That page job was not found.", 404));
      await later(() => purgeRetention(env, now()));
      let body: Record<string, unknown>;
      try { body = (await request.json()) as Record<string, unknown>; } catch { return finish(respondError(ERR.INVALID_INPUT, "Invalid JSON.", 400)); }
      const jobId = typeof body.jobId === "string" ? body.jobId : "";
      const index = Number(body.index);
      if (!jobId || !Number.isInteger(index)) return finish(respondError(ERR.INVALID_INPUT, "jobId and index are required.", 400));
      const ipHash = await hashClientIp(clientIp(request), env.IP_HASH_SALT ?? "kirdaar");
      const speaker = typeof body.speaker === "string" ? body.speaker : undefined;
      const result = await lineForSegment(env, provideClient, profile.profileId, jobId, index, speaker, ipHash, now());
      return finish(respondJson(result));
    }

    if (path.startsWith("/api/audio/") && request.method === "GET") {
      const key = decodeURIComponent(path.slice("/api/audio/".length));
      return finish(await audioResponse(env, key));
    }

    if (path.startsWith("/api/")) return finish(respondError(ERR.NOT_FOUND, "Not found.", 404));

    if (request.method !== "GET" && request.method !== "HEAD") return finish(respondError(ERR.NOT_FOUND, "Not found.", 404));
    const asset = await env.ASSETS.fetch(request);
    return finish(asset);
  } catch (err) {
    return finish(mapError(err));
  }
}

export { loadBundledArtifacts };
export type { PageArtifact, ProfileSession };
