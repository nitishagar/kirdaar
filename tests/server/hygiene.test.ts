import { describe, expect, it } from "vitest";
import { handleRequest } from "../../src/server/app";
import { makeEnv } from "../helpers/env";

describe("surface hygiene", () => {
  it("health exposes only ok/version/public; /api/budget is gone", async () => {
    const env = makeEnv();
    const health = await handleRequest(new Request("https://kirdaar.applair.in/api/health"), env);
    expect(health.status).toBe(200);
    expect(Object.keys(await health.json()).sort()).toEqual(["ok", "public", "version"]);
    const budget = await handleRequest(new Request("https://kirdaar.applair.in/api/budget"), env);
    expect(budget.status).toBe(404);
  });
  it("no source table or file stores raw audio or photo bytes as a column", async () => {
    const env = makeEnv();
    const tables = (await env.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{ name: string }>()).results.map((r) => r.name);
    for (const table of tables) {
      const cols = (await env.db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()).results.map((c) => c.name);
      expect(cols.join(","), table).not.toMatch(/\b(blob|audio|photo|image)\b/i);
    }
  });
});
