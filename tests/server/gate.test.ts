import { describe, expect, it } from "vitest";
import { checkGate, applyGateHeaders, robotsTxt, basicAuthMatches } from "../../src/server/gate";
import { ROBOTS_NOINDEX } from "../../src/server/types";
import { makeEnv } from "../helpers/env";

const auth = (user: string, pass: string) => `Basic ${btoa(`${user}:${pass}`)}`;

describe("fail-closed access gate", () => {
  it("off + configured: 401 without auth, 200 with auth, noindex on every response", async () => {
    const env = makeEnv({ PUBLIC_ACCESS: "off", SITE_USER: "kirdaar", SITE_PASSWORD: "s3cret" });
    const blocked = checkGate(new Request("https://kirdaar.applair.in/"), env);
    expect(blocked?.status).toBe(401);
    expect(blocked?.headers.get("www-authenticate")).toContain("Basic");
    expect(blocked?.headers.get("x-robots-tag")).toBe(ROBOTS_NOINDEX);
    expect(checkGate(new Request("https://kirdaar.applair.in/assets/x.js", { headers: { authorization: auth("kirdaar", "wrong") } }), env)?.status).toBe(401);
    const ok = checkGate(new Request("https://kirdaar.applair.in/", { headers: { authorization: auth("kirdaar", "s3cret") } }), env);
    expect(ok).toBeNull();
    const headers = applyGateHeaders(new Response("hi"), env).headers;
    expect(headers.get("x-robots-tag")).toBe(ROBOTS_NOINDEX);
    expect(headers.get("cache-control")).toBe("no-store");
    expect(robotsTxt(env)).toContain("Disallow: /");
  });
  it("off + missing secret: 503, no change-me fallback", () => {
    for (const vars of [
      { SITE_USER: undefined, SITE_PASSWORD: undefined },
      { SITE_USER: "kirdaar", SITE_PASSWORD: undefined },
      { SITE_USER: undefined, SITE_PASSWORD: "x" },
      { SITE_USER: "", SITE_PASSWORD: "" },
    ]) {
      const env = makeEnv({ PUBLIC_ACCESS: "off", ...vars });
      const res = checkGate(new Request("https://x/"), env);
      expect(res?.status).toBe(503);
      expect(res?.headers.get("x-robots-tag")).toBe(ROBOTS_NOINDEX);
      expect(basicAuthMatches(auth("kirdaar", "change-me"), env)).toBe(false);
    }
  });
  it("on: no auth required and no noindex, robots allow", () => {
    const env = makeEnv({ PUBLIC_ACCESS: "on", SITE_USER: undefined, SITE_PASSWORD: undefined });
    expect(checkGate(new Request("https://x/"), env)).toBeNull();
    const res = applyGateHeaders(new Response("ok"), env);
    expect(res.headers.get("x-robots-tag")).toBeNull();
    expect(robotsTxt(env)).toContain("Allow: /");
  });
  it("only PUBLIC_ACCESS=on is public", () => {
    for (const v of ["true", "1", "yes", "", undefined]) {
      const env = makeEnv({ PUBLIC_ACCESS: v, SITE_USER: "kirdaar", SITE_PASSWORD: "pw" });
      expect(checkGate(new Request("https://x/"), env)?.status).toBe(401);
    }
  });
});
