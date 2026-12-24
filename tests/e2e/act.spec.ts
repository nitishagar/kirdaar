import { test, expect } from "./fixtures";
import { PRIVACY_SENTENCE } from "../../src/player/copy";
import { installFakeMic, tap } from "./util";

async function readerLineText(page: import("@playwright/test").Page): Promise<string> {
  const res = await page.request.get("/fixture/idgah/manifest.json");
  const m = await res.json() as { segments: { text: string; isReader?: boolean; speaker: string }[]; readerRole: string };
  return m.segments.find((s) => s.isReader || s.speaker === m.readerRole)!.text;
}

test.describe("the reader's turn", () => {
  test("reader line is not voiced before the turn; Hear it first plays cast voice without counting; tap advances without counting", async ({ page }) => {
    let sttCalls = 0;
    page.on("request", (req) => { if (req.url().includes("/api/stt")) sttCalls++; });
    await page.goto("/read/fixture");
    await tap(page, "my-turn");
    await expect(page.getByTestId("your-turn")).toBeVisible();
    await expect(page.getByTestId("privacy-sentence")).toHaveText(PRIVACY_SENTENCE);
    const readerIndex = Number(await page.locator(".line.current").getAttribute("data-line"));
    const audioSrcBefore = await page.evaluate(() => (document.querySelector('[data-testid="player-audio"]') as HTMLAudioElement).src);
    expect(audioSrcBefore).toBe("");
    await expect(page.getByTestId("reader")).toHaveAttribute("data-playing", "false");

    await page.getByTestId("hear-first").click();
    await expect(page.getByTestId("reader")).toHaveAttribute("data-playing", "true");
    const src = await page.evaluate(() => (document.querySelector('[data-testid="player-audio"]') as HTMLAudioElement).src);
    expect(src).toContain(`line-${String(readerIndex).padStart(2, "0")}.wav`);
    // wait for the mocked clip to end; it must return to the cue without advancing or counting.
    await expect(page.getByTestId("reader")).toHaveAttribute("data-playing", "false", { timeout: 4000 });
    await expect(page.locator(".line.current")).toHaveAttribute("data-line", String(readerIndex));
    await expect(page.getByTestId("your-turn")).toBeVisible();
    expect(sttCalls).toBe(0);

    await tap(page, "tap-continue");
    await expect(page.locator(".line.current")).toHaveAttribute("data-line", String(readerIndex + 1));
    expect(sttCalls).toBe(0);
  });

  test("a good read shows heard words with every matched word highlighted, no Continue button, and advances within 2.5 s", async ({ page }) => {
    await installFakeMic(page);
    const line = await readerLineText(page);
    await page.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: line }) }));
    await page.goto("/read/fixture");
    await tap(page, "my-turn");
    const readerIndex = Number(await page.locator(".line.current").getAttribute("data-line"));
    await tap(page, "read-aloud");
    await tap(page, "read-aloud");
    await expect(page.getByTestId("heard-words")).toBeVisible();
    await expect(page.locator(".heard-word.matched").first()).toBeVisible();
    const words = line.trim().split(/\s+/).length;
    await expect(page.locator(".heard-word.matched")).toHaveCount(words);
    await expect(page.getByRole("button", { name: /continue/i })).toHaveCount(0);
    const nextLine = await page.evaluate(async (from: number) => {
      const started = Date.now();
      while (Date.now() - started < 4000) {
        const current = document.querySelector(".line.current");
        const value = Number(current?.getAttribute("data-line"));
        if (Number.isFinite(value) && value !== from) return value;
        await new Promise((r) => setTimeout(r, 20));
      }
      return -1;
    }, readerIndex);
    expect(nextLine).toBe(readerIndex + 1);
  });

  test("a narration page plays as cast audio and is not every line's turn", async ({ page }) => {
    await page.route("**/fixture/idgah/manifest.json", async (route) => {
      const response = await route.fetch();
      const m = await response.json() as { readerRole: string; mode: string; segments: Array<{ speaker: string; isReader?: boolean }> };
      m.mode = "narration"; m.readerRole = "narrator";
      for (const s of m.segments) s.isReader = false;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(m) });
    });
    await page.goto("/read/fixture");
    await expect(page.getByTestId("reader")).toBeVisible();
    await expect(page.getByTestId("your-turn")).toHaveCount(0);
  });

  test("a bad read holds with help and keeps the reader on the same line", async ({ page }) => {
    await installFakeMic(page);
    await page.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: "zzzz qqqq" }) }));
    await page.goto("/read/fixture");
    await tap(page, "my-turn");
    const readerIndex = await page.locator(".line.current").getAttribute("data-line");
    await tap(page, "read-aloud");
    await tap(page, "read-aloud");
    await expect(page.getByTestId("your-turn")).toContainText(/Try/);
    await expect(page.locator(".line.current")).toHaveAttribute("data-line", readerIndex ?? "");
    await expect(page.getByTestId("your-turn")).toBeVisible();
    await expect(page.getByTestId("heard-words")).toBeVisible();
    await expect(page.locator(".heard-word").first()).toBeVisible();
  });
});
