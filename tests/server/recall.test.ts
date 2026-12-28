import { beforeEach, describe, expect, it } from "vitest";
import { handleRequest } from "../../src/server/app";
import { makeEnv } from "../helpers/env";
import { FakeSarvamClient, SarvamFailure } from "../../src/shared/sarvam";
import { ERR } from "../../src/shared/contracts";

let env: ReturnType<typeof makeEnv>;
beforeEach(() => { env = makeEnv(); });
async function call(url: string, init: RequestInit = {}) {
  return handleRequest(new Request(`https://kirdaar.applair.in${url}`, init), env);
}
async function profileCookie(): Promise<{ cookie: string; id: string }> {
  const res = await call("/api/profile");
  return { cookie: (res.headers.get("set-cookie") || "").split(";")[0], id: ((await res.json()) as { id: string }).id };
}

describe("recall answers in the reader's own words", () => {
  async function answerWith(client: FakeSarvamClient, answer: string) {
    const { cookie } = await profileCookie();
    const res = await handleRequest(new Request("https://kirdaar.applair.in/api/recall/answer", {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ storyId: "idgah", itemId: "idgah-q2", answer }),
    }), env, undefined, { sarvam: client });
    return { status: res.status, body: (await res.json()) as { grade: number; written: boolean } };
  }
  it("a right answer that shares no word with the key points is full marks, and a wrong one is not", async () => {
    const client = new FakeSarvamClient();
    const right = await answerWith(client, "जैसे सिपाही अपनी राइफल रखता है वैसे");
    expect(right.body).toMatchObject({ grade: 3, written: true });
    const sent = client.calls.find((c) => c.api === "decide")!.args.state as Record<string, string>;
    expect(sent.correct_answer).toBe("मानो बन्दूक है");
    expect(sent.child_answer).toBe("जैसे सिपाही अपनी राइफल रखता है वैसे");
    client.verdict = "part";
    expect((await answerWith(client, "कंधे पर")).body.grade).toBe(2);
    client.verdict = "wrong";
    expect((await answerWith(client, "चिमटा कंधे पर मशक जैसा")).body.grade).toBe(0);
  });
  it("falls back to word matching when Prism fails or the budget is used up, and spends nothing on taps or empty answers", async () => {
    const client = new FakeSarvamClient();
    client.failures.decide = new SarvamFailure(ERR.PROVIDER_ERROR, "down", 503);
    expect((await answerWith(client, "चिमटा कंधा बन्दूक")).body).toMatchObject({ grade: 3, written: true });
    env = makeEnv({ DAILY_CAP_PAISE: "0", TOTAL_CAP_PAISE: "0", VISITOR_CAP_PAISE: "0" });
    const quiet = new FakeSarvamClient();
    expect((await answerWith(quiet, "चिमटा कंधा बन्दूक")).status).toBe(200);
    expect((await answerWith(quiet, "  ")).body.grade).toBe(0);
    expect(quiet.calls).toHaveLength(0);
  });
});

describe("recall API", () => {
  it("first-visit due list is empty; preview writes nothing; a real answer writes the next 09:00 IST date; double submit writes once", async () => {
    const anon = await call("/api/due");
    expect(((await anon.json()) as { items: unknown[] }).items).toEqual([]);
    const { cookie } = await profileCookie();
    const prompt = await call("/api/recall/prompt?storyId=idgah", { headers: { cookie } });
    const items = ((await prompt.json()) as { items: Array<{ id: string; options: { grade: number }[] }> }).items;
    expect(items.length).toBeGreaterThanOrEqual(1);
    const item = items[0];
    expect(item.options.filter((o) => o.grade === 3).length).toBe(1);
    const preview = await call("/api/recall/answer", {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ storyId: "idgah", itemId: item.id, optionIndex: 0, preview: true }),
    });
    const pj = (await preview.json()) as { grade: number; written: boolean; preview: boolean };
    expect(pj.grade).toBe(3);
    expect(pj.preview).toBe(true);
    expect(pj.written).toBe(false);
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM recall").first<{ n: number }>())?.n).toBe(0);
    const real = await call("/api/recall/answer", {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ storyId: "idgah", itemId: item.id, optionIndex: 0, preview: false }),
    });
    const rj = (await real.json()) as { written: boolean; nextDueDate: string; intervalDays: number };
    expect(rj.written).toBe(true);
    expect(rj.intervalDays).toBe(1);
    expect(rj.nextDueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM recall").first<{ n: number }>())?.n).toBe(1);
    const due = await call("/api/due", { headers: { cookie } });
    expect(((await due.json()) as { items: unknown[] }).items).toEqual([]);
    await env.db.prepare("UPDATE recall SET due_at = 0").run();
    const dueNow = await call("/api/due", { headers: { cookie } });
    const dueItems = ((await dueNow.json()) as { items: Array<{ id: string; storyId: string }> }).items;
    expect(dueItems[0].id).toBe(item.id);
    expect(dueItems[0].storyId).toBe("idgah");
  });

  it("concurrent double submit saves once and the second gets 409", async () => {
    const { cookie } = await profileCookie();
    const prompt = await call("/api/recall/prompt?storyId=kabuliwala", { headers: { cookie } });
    const item = ((await prompt.json()) as { items: Array<{ id: string }> }).items[0];
    const req = () => call("/api/recall/answer", {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ storyId: "kabuliwala", itemId: item.id, optionIndex: 0, preview: false }),
    });
    const results = await Promise.all([req(), req()]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM recall").first<{ n: number }>())?.n).toBe(1);
  });

  it("sequential stale submit from a second tab is refused with 409", async () => {
    const { cookie } = await profileCookie();
    const prompt = await call("/api/recall/prompt?storyId=kalki", { headers: { cookie } });
    const item = ((await prompt.json()) as { items: Array<{ id: string; updatedAt: number | null }> }).items[0];
    const body = { storyId: "kalki", itemId: item.id, optionIndex: 0, preview: false, expectedUpdatedAt: item.updatedAt };
    const first = await call("/api/recall/answer", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
    expect(first.status).toBe(200);
    const second = await call("/api/recall/answer", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
    expect(second.status).toBe(409);
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM recall").first<{ n: number }>())?.n).toBe(1);
  });

  it("every bundled recall item has three distinct options with one right", async () => {
    for (const story of ["idgah", "kabuliwala", "kalki"]) {
      const { cookie } = await profileCookie();
      const res = await call(`/api/recall/prompt?storyId=${story}`, { headers: { cookie } });
      const items = ((await res.json()) as { items: Array<{ options: { text: string; grade: number }[] }> }).items;
      for (const item of items) {
        expect(new Set(item.options.map((o) => o.text)).size).toBe(3);
        expect(item.options.filter((o) => o.grade === 3).length).toBe(1);
      }
    }
  });
});
