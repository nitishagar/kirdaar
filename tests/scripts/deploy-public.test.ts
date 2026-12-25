import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "../..");
const script = path.join(ROOT, "scripts/deploy-public.mjs");

describe("opening the site", () => {
  it("changes only the access switch and what the Worker handles, and needs --yes", async () => {
    const { publicConfig } = (await import(script)) as { publicConfig: (s: string) => string };
    const source = fs.readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
    const opened = publicConfig(source).split("\n");
    const changed = source.split("\n").flatMap((line, i) => (line === opened[i] ? [] : [opened[i].trim()]));
    expect(changed).toEqual(['"run_worker_first": ["/api/*", "/robots.txt"]', '"PUBLIC_ACCESS": "on",']);
    expect(() => publicConfig("{}")).toThrow();
    expect(spawnSync(process.execPath, [script], { encoding: "utf8" }).status).toBe(1);
  });
});
