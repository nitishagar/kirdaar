import { describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NODE = process.execPath;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => { const p = (srv.address() as net.AddressInfo).port; srv.close(() => resolve(p)); });
    srv.on("error", reject);
  });
}
async function waitForStatus(url: string, deadlineMs = 60000): Promise<void> {
  const end = Date.now() + deadlineMs;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.status === 401 || r.status === 200) return; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error("server did not start");
}

describe("smoke against a local gated server", () => {
  it("expects 401/200/noindex/health and never prints the password", async () => {
    if (!fs.existsSync(path.join(ROOT, "dist/client/index.html")) || !fs.existsSync(path.join(ROOT, ".wrangler/smoke-state"))) {
      const setup = spawnSync(NODE, [path.join(ROOT, "scripts/e2e-setup.mjs")], { cwd: ROOT, encoding: "utf8" });
      if (setup.status !== 0) throw new Error(`e2e-setup failed: ${setup.stderr}`);
    }
    const port = await freePort();
    const child = spawn(NODE, [path.join(ROOT, "scripts/test-serve.mjs"), "--port", String(port), "--public", "off", "--password", "testpass", "--state", ".wrangler/smoke-state"], { cwd: ROOT, stdio: "ignore", env: { ...process.env, CI: "1" } });
    try {
      const base = `http://127.0.0.1:${port}`;
      await waitForStatus(`${base}/api/health`);
      const passFile = path.join(os.tmpdir(), `kirdaar-pass-${port}.txt`);
      fs.writeFileSync(passFile, "testpass\n", { mode: 0o600 });
      const ok = spawnSync(NODE, [path.join(ROOT, "scripts/smoke.mjs"), "--url", base, "--password-file", passFile], { encoding: "utf8" });
      expect(ok.status, ok.stdout + ok.stderr).toBe(0);
      expect(ok.stdout).toContain("smoke: unauth 401");
      expect(ok.stdout).toContain("smoke: auth 200");
      expect(ok.stdout).toContain("smoke: noindex ok");
      expect(ok.stdout).toContain("smoke: health ok");
      expect(ok.stdout).not.toContain("testpass");
      const badFile = path.join(os.tmpdir(), `kirdaar-pass-bad-${port}.txt`);
      fs.writeFileSync(badFile, "wrongpass\n", { mode: 0o600 });
      const bad = spawnSync(NODE, [path.join(ROOT, "scripts/smoke.mjs"), "--url", base, "--password-file", badFile], { encoding: "utf8" });
      expect(bad.status).toBe(1);
      expect(bad.stdout).not.toContain("wrongpass");
      fs.rmSync(passFile, { force: true });
      fs.rmSync(badFile, { force: true });
    } finally {
      child.kill("SIGTERM");
    }
  }, 120000);
});
