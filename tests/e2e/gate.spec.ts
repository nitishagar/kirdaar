import { test, expect, request as playwrightRequest } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => { const p = (srv.address() as net.AddressInfo).port; srv.close(() => resolve(p)); });
    srv.on("error", reject);
  });
}
async function waitUp(url: string, timeoutMs = 60000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.status === 401 || r.status === 200) return; } catch { /* not ready */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("server did not start");
}

test.describe("access gate e2e", () => {
  let child: ChildProcess | null = null;
  let base = "";
  test.beforeAll(async () => {
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const root = path.resolve(import.meta.dirname, "../..");
    child = spawn(process.execPath, ["scripts/test-serve.mjs", "--port", String(port), "--public", "off", "--password", "testpass", "--state", ".wrangler/gate-state"], { cwd: root, stdio: "ignore", env: { ...process.env, CI: "1" } });
    await waitUp(`${base}/api/health`);
  });
  test.afterAll(async () => {
    child?.kill("SIGTERM");
    child = null;
    await new Promise((r) => setTimeout(r, 300));
  });
  test("off blocks pages and assets with 401/noindex; credentials allow with noindex and disallow-all robots", async ({ request }) => {
    const unauth = await request.get(`${base}/`, { failOnStatusCode: false });
    expect(unauth.status()).toBe(401);
    expect(unauth.headers()["www-authenticate"]).toContain("Basic");
    expect(unauth.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    const asset = await request.get(`${base}/pages/idgah/manifest.json`, { failOnStatusCode: false });
    expect(asset.status()).toBe(401);
    expect(asset.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    const ctx = await playwrightRequest.newContext({ httpCredentials: { username: "kirdaar", password: "testpass" } });
    const health = await ctx.get(`${base}/api/health`);
    expect(health.status()).toBe(200);
    expect(health.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    const robots = await ctx.get(`${base}/robots.txt`);
    expect(await robots.text()).toContain("Disallow: /");
    expect(robots.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    await ctx.dispose();
  });
  test("on serves pages and robots without noindex", async ({ request }) => {
    const onBase = process.env.KIRDAAR_URL || `http://127.0.0.1:${process.env.KIRDAAR_PORT || "8787"}`;
    const home = await request.get(`${onBase}/`);
    expect(home.status()).toBe(200);
    expect(home.headers()["x-robots-tag"]).toBeUndefined();
    const robots = await request.get(`${onBase}/robots.txt`);
    expect(await robots.text()).toContain("Allow: /");
  });
});
