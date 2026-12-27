// What a first-time reader could not do on 27 Dec: hear their own line, get past their last turn, keep the play.
import fs from "node:fs";
import { test, expect, type Page } from "./fixtures";
import { overflowAmount, storyManifest, tap } from "./util";
import { parseWav } from "../../src/shared/wav";

const OWN_MS = 700;

async function micWithRealSound(page: Page) {
  await page.addInitScript((ms: number) => {
    const rate = 8000, frames = (rate * ms) / 1000;
    const bytes = new Uint8Array(44 + frames), view = new DataView(bytes.buffer);
    const tag = (at: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
    tag(0, "RIFF"); view.setUint32(4, 36 + frames, true); tag(8, "WAVE"); tag(12, "fmt ");
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
    view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); tag(36, "data"); view.setUint32(40, frames, true);
    for (let i = 0; i < frames; i++) bytes[44 + i] = 128 + Math.round(Math.sin((2 * Math.PI * 330 * i) / rate) * 20);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
    class Recorder {
      static isTypeSupported() { return true; }
      state = "inactive"; mimeType = "audio/wav";
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.ondataavailable?.({ data: new Blob([bytes], { type: "audio/wav" }) }); this.onstop?.(); }
    }
    Object.defineProperty(window, "MediaRecorder", { configurable: true, writable: true, value: Recorder });
  }, OWN_MS);
}

/** Goes to the reader's first line and reads it; the check hears `transcript`. */
async function readFirstLine(page: Page, good: boolean) {
  const m = await storyManifest(page, "fixture");
  const mine = m.segments.map((s, i) => ({ ...s, i })).filter((s) => s.isReader || s.speaker === m.readerRole);
  await micWithRealSound(page);
  await page.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: good ? mine[0].text : "zzzz qqqq" }) }));
  await page.goto("/read/fixture");
  await tap(page, "my-turn");
  await expect(page.getByTestId("kept-lines")).toHaveCount(0);
  await tap(page, "read-aloud");
  await tap(page, "read-aloud");
  await expect(page.getByTestId("heard-words")).toBeVisible();
  return { mine, segments: m.segments };
}
const current = (page: Page) => page.locator(".line.current").getAttribute("data-line").then(Number);

test.describe("what the first-time reader asked for", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("after reading a line the reader can hear it, and the play then moves on", async ({ page }) => {
    const { mine } = await readFirstLine(page, true);
    await expect(page.getByTestId("kept-count")).toHaveText(`1 of ${mine.length} recorded`);
    await expect(page.getByTestId("hear-mine")).toHaveText("▶ Hear yourself");
    await page.evaluate(() => (document.querySelector('[data-testid="hear-mine"]') as HTMLElement).click());
    await expect(page.getByTestId("hear-mine")).toHaveText("■ Stop");
    expect(await page.getByTestId("mine-audio").evaluate((el) => (el as HTMLAudioElement).src)).toMatch(/^blob:/);
    expect(await current(page)).toBe(mine[0].id);
    await expect.poll(() => current(page)).toBeGreaterThan(mine[0].id);
    await expect(page.getByTestId("hear-mine")).toHaveText("▶ My last line");
  });

  test("a line that was not matched can still be heard, and going back to a recorded line offers it again", async ({ page }) => {
    const { mine } = await readFirstLine(page, false);
    await tap(page, "hear-mine");
    await expect(page.getByTestId("hear-mine")).toHaveText("▶ Hear yourself");
    expect(await current(page)).toBe(mine[0].id);
    await expect(page.getByTestId("your-turn")).toBeVisible();
    await tap(page, "tap-continue");
    await expect(page.getByTestId("hear-mine")).toHaveText("▶ My last line");
    await tap(page, "prev-line");
    await expect(page.getByTestId("hear-mine")).toHaveText("▶ Hear yourself");
  });

  test("My turn only moves forward, then becomes Finish and opens the performance", async ({ page }) => {
    const m = await storyManifest(page, "fixture");
    const mine = m.segments.filter((s) => s.isReader || s.speaker === m.readerRole).map((s) => s.id);
    await page.goto("/read/fixture");
    const visited: number[] = [];
    for (let i = 0; i < mine.length; i++) {
      await expect(page.getByTestId("my-turn")).toHaveText("My turn");
      await tap(page, "my-turn");
      visited.push(await current(page));
      await tap(page, "tap-continue");
    }
    expect(visited).toEqual(mine);
    await expect(page.getByTestId("my-turn")).toHaveText("Finish");
    await tap(page, "my-turn");
    await expect(page.getByTestId("performance")).toBeVisible();
  });

  test("Watch & save opens the performance part-way and Back returns to the same line", async ({ page }) => {
    const { mine } = await readFirstLine(page, false);
    await tap(page, "watch-mine");
    await expect(page.getByTestId("performance")).toHaveAttribute("data-has-recordings", "true");
    await expect(page.getByTestId("perf-back")).toHaveText("Back to the play");
    await tap(page, "perf-back");
    await expect(page.getByTestId("your-turn")).toBeVisible();
    expect(await current(page)).toBe(mine[0].id);
    await expect(page.getByTestId("kept-count")).toContainText("1 of");
    await tap(page, "tap-continue");
    await expect(page.getByTestId("reader")).toHaveAttribute("data-playing", "true");
  });

  test("Save my play makes one sound file of the whole scene with the recorded line in it, and uploads nothing", async ({ page }) => {
    const { mine, segments } = await readFirstLine(page, false);
    await tap(page, "watch-mine");
    const sent: string[] = [];
    page.on("request", (r) => { if (r.method() !== "GET") sent.push(r.url()); });
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByTestId("perf-save").click()]);
    expect(file.suggestedFilename()).toMatch(/^kirdaar-.+-my-play\.wav$/);
    const wav = parseWav(new Uint8Array(fs.readFileSync((await file.path())!)))!;
    let expected = (segments.length - 1) * 250;
    for (const s of segments as Array<{ id: number; audio?: string }>) {
      if (s.id === mine[0].id) { expected += OWN_MS; continue; }
      expected += parseWav(new Uint8Array(await (await page.request.get(s.audio!)).body()))!.durationMs;
    }
    expect(Math.abs(wav.durationMs - expected)).toBeLessThan(150);
    await expect(page.getByTestId("perf-save-note")).toContainText("with your voice in it");
    expect(sent).toEqual([]);
  });

  test("the new controls fit at 360 px with 44 px targets", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await readFirstLine(page, false);
    const heights = () => page.locator(".kept-lines .btn, .perf-actions .btn").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); }));
    expect(await overflowAmount(page)).toBeLessThanOrEqual(1);
    for (const h of await heights()) expect(h).toBeGreaterThanOrEqual(44);
    await tap(page, "watch-mine");
    await expect(page.getByTestId("perf-save")).toBeVisible();
    expect(await overflowAmount(page)).toBeLessThanOrEqual(1);
    for (const h of await heights()) expect(h).toBeGreaterThanOrEqual(44);
  });
});
