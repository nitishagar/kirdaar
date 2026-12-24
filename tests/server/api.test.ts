import { describe, expect, it } from "vitest";
import { handleRequest } from "../../src/server/app";
import { makeEnv } from "../helpers/env";

describe("profile and progress API", () => {
  it("profile cookie is HttpOnly, resume token restores it, progress persists per story", async () => {
    const env = makeEnv();
    const call = (url: string, init: RequestInit = {}) => handleRequest(new Request(`https://kirdaar.applair.in${url}`, init), env);
    const first = await call("/api/profile");
    const cookie = first.headers.get("set-cookie") || "";
    expect(cookie).toContain("kirdaar_id=");
    expect(cookie).toContain("HttpOnly");
    const body = (await first.json()) as { id: string; resumeToken: string; resumeUrl: string };
    expect(body.resumeUrl).toContain(body.resumeToken);
    const again = await call("/api/profile", { headers: { cookie: cookie.split(";")[0] } });
    expect(((await again.json()) as { id: string }).id).toBe(body.id);
    const resumed = await call(`/api/profile?resume=${encodeURIComponent(body.resumeToken)}`);
    expect(((await resumed.json()) as { id: string }).id).toBe(body.id);
    expect(resumed.headers.get("set-cookie") || "").toContain(`kirdaar_id=${body.id}`);
    const save = await call("/api/progress", { method: "POST", headers: { cookie: cookie.split(";")[0], "content-type": "application/json" }, body: JSON.stringify({ storyId: "idgah", level: 1, linesRead: 3, wordsRead: 25, completed: false }) });
    expect(save.status).toBe(200);
    const read = await call("/api/profile", { headers: { cookie: cookie.split(";")[0] } });
    const pj = (await read.json()) as { progress: Array<{ storyId: string; linesRead: number; wordsRead: number; level: number }> };
    expect(pj.progress.find((p) => p.storyId === "idgah")).toMatchObject({ linesRead: 3, wordsRead: 25, level: 1 });
    expect((await call("/api/profile", { headers: { cookie: "kirdaar_id=%E0%A4%AB" } })).status).toBe(200);
  });
  it("read-on opens count once per story part and reject unknown stories", async () => {
    const env = makeEnv();
    const call = (url: string, init: RequestInit = {}) => handleRequest(new Request(`https://kirdaar.applair.in${url}`, init), env);
    const firstProf = await call("/api/profile");
    const cookie = (firstProf.headers.get("set-cookie") || "").split(";")[0];
    const open = () => call("/api/readon/open", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ storyId: "idgah" }) });
    const first = await open();
    expect(((await first.json()) as { pagesRead: number }).pagesRead).toBe(1);
    const again = await open();
    expect(((await again.json()) as { pagesRead: number }).pagesRead).toBe(1);
    const unknown = await call("/api/readon/open", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ storyId: "nope" }) });
    expect(unknown.status).toBe(404);
  });
});
