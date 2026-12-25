import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "../..");
const script = path.join(ROOT, "scripts/deploy-public.mjs");

describe("opening the site", () => {
  it("splits the gated Worker into nearby pages and a private API beside the database", async () => {
    type Config = Record<string, unknown> & { vars?: Record<string, string>; assets?: Record<string, unknown> };
    const { publicConfigs } = (await import(script)) as { publicConfigs: (s: string) => { api: Config; front: Config } };
    const source = fs.readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
    const gated = JSON.parse(source) as Config;
    const { api, front } = publicConfigs(source);
    // The API has no public address, keeps the data and spend caps, and only its access switch changes.
    expect(api).toMatchObject({ name: "kirdaar-api", workers_dev: false, preview_urls: false, placement: gated.placement, d1_databases: gated.d1_databases, kv_namespaces: gated.kv_namespaces });
    expect(api.vars).toEqual({ ...gated.vars, PUBLIC_ACCESS: "on" });
    expect(api.routes).toBeUndefined();
    expect(api.assets).toBeUndefined();
    // The front keeps the address and files; it must not be placed, or every script crosses the world.
    expect(front).toMatchObject({ name: "kirdaar", routes: gated.routes, services: [{ binding: "API", service: "kirdaar-api" }] });
    expect(front.assets).toEqual({ ...gated.assets, run_worker_first: ["/api/*", "/robots.txt"] });
    for (const key of ["placement", "d1_databases", "kv_namespaces", "vars"]) expect(front[key]).toBeUndefined();
    expect(() => publicConfigs("{}")).toThrow();
    expect(spawnSync(process.execPath, [script], { encoding: "utf8" }).status).toBe(1);
  });

  it("passes API calls on unchanged", async () => {
    const { default: front } = await import("../../src/server/front");
    const request = new Request("https://kirdaar.test/api/health", { headers: { "cf-connecting-ip": "192.0.2.7" } });
    const seen: Request[] = [];
    const reply = new Response("ok");
    expect(await front.fetch(request, { API: { fetch: async (r) => { seen.push(r); return reply; } } })).toBe(reply);
    expect(seen).toEqual([request]);
  });
});
