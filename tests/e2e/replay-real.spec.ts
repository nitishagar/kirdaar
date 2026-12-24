import { test, expect } from "@playwright/test";

function makeWav(ms: number): Buffer {
  const rate = 8000;
  const frames = Math.round((rate * ms) / 1000);
  const buf = Buffer.alloc(44 + frames);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + frames, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate, 28); buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34);
  buf.write("data", 36); buf.writeUInt32LE(frames, 40);
  for (let i = 0; i < frames; i++) buf[44 + i] = 128 + Math.round(Math.sin((2 * Math.PI * 330 * i) / rate) * 20);
  return buf;
}
const WAV_B64 = makeWav(500).toString("base64");

test.skip(({ browserName }) => browserName !== "chromium", "real-time audio replay runs on Chromium");
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ["--disable-audio-output", "--autoplay-policy=no-user-gesture-required"] } });

const STORIES = ["idgah", "kabuliwala", "kalki"] as const;
for (const id of STORIES) {
  test(`${id}: real-time scene -> read one line -> replay advances, plays recorded blob, reaches last line, then applause`, async ({ page, request }) => {
    test.setTimeout(200000);
    const manifest = await (await request.get(`/pages/${id}/manifest.json`)).json() as {
      readerRole: string;
      segments: Array<{ id: number; text: string; isReader?: boolean; speaker: string }>;
    };
    const readerSegment = manifest.segments.find((s) => s.isReader || s.speaker === manifest.readerRole)!;
    const lastIndex = manifest.segments.length - 1;
    const writes: Array<{ url: string; body: string }> = [];
    page.on("request", (req) => {
      if (req.method() === "POST" && !req.url().includes("/api/stt")) writes.push({ url: req.url(), body: req.postData() || "" });
    });

    await page.addInitScript((wavB64: string) => {
      const bytes = Uint8Array.from(atob(wavB64), (c) => c.charCodeAt(0));
      const stream = { getTracks: () => [{ stop() {} }] };
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => stream } });
      class RealWavRecorder {
        static isTypeSupported() { return true; }
        state = "inactive";
        mimeType = "audio/wav";
        ondataavailable: ((ev: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        onerror: (() => void) | null = null;
        start() { this.state = "recording"; }
        stop() {
          this.state = "inactive";
          this.ondataavailable?.({ data: new Blob([bytes], { type: "audio/wav" }) });
          this.onstop?.();
        }
      }
      Object.defineProperty(window, "MediaRecorder", { configurable: true, writable: true, value: RealWavRecorder });
    }, WAV_B64);

    await page.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: readerSegment.text }) }));
    await page.goto("/");
    if (id === "idgah") await page.getByTestId("story-idgah").click();
    else await page.getByTestId(`story-card-${id}`).click();
    await expect(page).toHaveURL(new RegExp(`/read/${id}$`));
    await expect(page.getByTestId("reader")).toBeVisible();
    const start = page.getByTestId("start-play");
    if (await start.isVisible().catch(() => false)) {
      await start.click({ timeout: 3000 }).catch(() => page.evaluate(() => (document.querySelector('[data-testid="start-play"]') as HTMLElement | null)?.click()));
    }
    await page.getByTestId("my-turn").click();
    await expect(page.getByTestId("your-turn")).toBeVisible();
    await page.getByTestId("read-aloud").click();
    await page.getByTestId("read-aloud").click();
    await expect(page.getByTestId("heard-words")).toBeVisible({ timeout: 10000 });
    const stored = await page.evaluate(async () => {
      const dbs = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [];
      return JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + JSON.stringify(dbs);
    });
    expect(stored).not.toContain("RIFF");
    expect(stored).not.toContain(WAV_B64.slice(0, 24));
    for (const w of writes) expect(w.body).not.toContain("RIFF");

    // Finish the rest of the scene quickly (this is not the replay).
    for (let i = 0; i < 80; i++) {
      if (await page.getByTestId("performance").count()) break;
      const turn = page.getByTestId("tap-continue");
      if (await turn.isVisible().catch(() => false)) { await turn.click(); await page.waitForTimeout(40); continue; }
      await page.evaluate(() => {
        const audio = document.querySelector('[data-testid="player-audio"]') as HTMLAudioElement | null;
        audio?.dispatchEvent(new Event("ended"));
      });
      await page.waitForTimeout(60);
    }
    const perf = page.getByTestId("performance");
    await expect(perf).toBeVisible({ timeout: 10000 });
    await expect(perf).toHaveAttribute("data-playing", "true", { timeout: 5000 });
    await expect.poll(async () => page.getByTestId("perf-audio").evaluate((el) => (el as HTMLAudioElement).currentTime), { timeout: 8000, intervals: [150, 300, 500] }).toBeGreaterThan(0.05);
    await expect(perf).toHaveAttribute("data-recorded-voice", "true", { timeout: 130000 });
    const isBlob = await page.getByTestId("perf-audio").evaluate((el) => (el as HTMLAudioElement).src.startsWith("blob:"));
    expect(isBlob).toBe(true);
    await expect(perf).toHaveAttribute("data-ended", "true", { timeout: 150000 });
    await expect(perf).toHaveAttribute("data-current-index", String(lastIndex));
    await expect(page.getByTestId("applause")).toBeVisible();
  });
}
