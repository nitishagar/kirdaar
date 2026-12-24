import { test, expect } from "./fixtures";
import { ensurePlaying, tap } from "./util";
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

test.describe("bundled plays under zero caps", () => {
  let child: ChildProcess | null = null;
  let base = "";
  test.beforeAll(async () => {
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const root = path.resolve(import.meta.dirname, "../..");
    child = spawn(process.execPath, ["scripts/test-serve.mjs", "--port", String(port), "--public", "on", "--caps", "zero", "--state", ".wrangler/cap-state"], { cwd: root, stdio: "ignore", env: { ...process.env, CI: "1" } });
    const end = Date.now() + 60000;
    while (Date.now() < end) {
      try { const r = await fetch(`${base}/api/health`); if (r.ok) return; } catch { /* starting */ }
      await new Promise((r) => setTimeout(r, 300));
    }
  });
  test.afterAll(async () => {
    child?.kill("SIGTERM");
    child = null;
    await new Promise((r) => setTimeout(r, 300));
  });
  test("live STT returns CAP_REACHED and the bundled play still plays with zero Sarvam calls", async ({ page }) => {
    const external: string[] = [];
    page.on("request", (req) => { if (/api\.sarvam\.ai/i.test(req.url())) external.push(req.url()); });
    // A valid tiny WAV for the STT cap check.
    const wavB64 = await page.evaluate(() => {
      const rate = 8000, frames = 800;
      const bytes = new Uint8Array(44 + frames * 2);
      const dv = new DataView(bytes.buffer);
      const tag = (at: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
      tag(0, "RIFF"); dv.setUint32(4, 36 + frames * 2, true); tag(8, "WAVE"); tag(12, "fmt ");
      dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
      dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
      tag(36, "data"); dv.setUint32(40, frames * 2, true);
      let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s);
    });
    await page.goto(`${base}/`);
    const res = await page.evaluate(async (b64) => {
      const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const r = await fetch("/api/stt?language=hi-IN", { method: "POST", headers: { "content-type": "audio/wav" }, body: bytes });
      return { status: r.status, body: await r.json() };
    }, wavB64);
    expect(res.status).toBe(402);
    expect(res.body.error).toBe("CAP_REACHED");
    await tap(page, "story-idgah");
    await expect(page.getByTestId("reader")).toBeVisible();
    await ensurePlaying(page);
    await expect(page.locator("[data-word][data-active='true']").first()).toBeVisible({ timeout: 5000 });
    expect(external).toEqual([]);
  });
});
