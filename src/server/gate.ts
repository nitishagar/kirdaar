// Fail-closed access switch. Off => Basic auth on every response + noindex + disallow-all robots.
import { ROBOTS_NOINDEX, isPublicSite, type Env } from "./types";

const CHALLENGE = 'Basic realm="Kirdaar", charset="UTF-8"';

function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let delta = x.length ^ y.length;
  const size = Math.max(x.length, y.length);
  for (let i = 0; i < size; i++) delta |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return delta === 0;
}

export function authConfigured(env: Env): boolean {
  return Boolean(env.SITE_USER && env.SITE_PASSWORD);
}

export function basicAuthMatches(header: string | null, env: Env): boolean {
  if (!header || !header.startsWith("Basic ")) return false;
  let pair: string;
  try {
    pair = atob(header.slice(6).trim());
  } catch {
    return false;
  }
  const colon = pair.indexOf(":");
  if (colon < 0) return false;
  return safeEqual(pair.slice(0, colon), env.SITE_USER ?? "") && safeEqual(pair.slice(colon + 1), env.SITE_PASSWORD ?? "");
}

export function rejectionResponse(reason: "unconfigured" | "unauthorized"): Response {
  if (reason === "unconfigured") {
    return new Response("Access is not configured.", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": ROBOTS_NOINDEX },
    });
  }
  return new Response("Authentication required.", {
    status: 401,
    headers: {
      "www-authenticate": CHALLENGE,
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": ROBOTS_NOINDEX,
    },
  });
}

export function robotsTxt(env: Env): string {
  if (isPublicSite(env)) return "User-agent: *\nAllow: /\n";
  return "User-agent: *\nDisallow: /\n";
}

/** Return a response when the request is blocked; null means continue to the handler. */
export function checkGate(request: Request, env: Env): Response | null {
  if (isPublicSite(env)) return null;
  if (!authConfigured(env)) return rejectionResponse("unconfigured");
  if (!basicAuthMatches(request.headers.get("authorization"), env)) return rejectionResponse("unauthorized");
  return null;
}

/** Add noindex/no-store headers to every response while the gate is off. */
export function applyGateHeaders(response: Response, env: Env): Response {
  if (isPublicSite(env)) return response;
  const headers = new Headers(response.headers);
  headers.set("x-robots-tag", ROBOTS_NOINDEX);
  headers.set("cache-control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
