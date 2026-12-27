import { test, expect } from "./fixtures";
import { installFakeMic, firstReaderText, tap } from "./util";

async function finishScene(page: import("@playwright/test").Page) {
  for (let i = 0; i < 80; i++) {
    if (await page.getByTestId("performance").count()) break;
    const turn = page.getByTestId("tap-continue");
    if (await turn.isVisible().catch(() => false)) { await tap(page, "tap-continue"); await page.waitForTimeout(30); continue; }
    await page.evaluate(() => document.querySelector('[data-testid="player-audio"]')?.dispatchEvent(new Event("ended")));
    await page.waitForTimeout(40);
  }
  await expect(page.getByTestId("performance")).toBeVisible({ timeout: 5000 });
}

test.describe("speech check outcomes through the performance", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("good read counts once, replays the recorded blob, and Watch it again keeps the count and resets the replay", async ({ page }) => {
    await installFakeMic(page);
    const line = await firstReaderText(page, "fixture");
    await page.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: line }) }));
    await page.goto("/read/fixture");
    await tap(page, "my-turn");
    await tap(page, "read-aloud");
    await tap(page, "read-aloud");
    await expect(page.getByTestId("heard-words")).toBeVisible();
    await finishScene(page);
    const perf = page.getByTestId("performance");
    await expect(perf).toHaveAttribute("data-has-recordings", "true", { timeout: 4000 });
    await expect(perf).toHaveAttribute("data-lines-read-aloud", "1");
    await expect(perf).toHaveAttribute("data-ended", "true", { timeout: 20000 });
    await expect(page.getByTestId("applause")).toBeVisible();
    await expect(page.getByTestId("applause-count")).toContainText("1 line read aloud");
    await page.evaluate(() => (document.querySelector('[data-testid="perf-replay"]') as HTMLElement | null)?.click());
    await expect(perf).toHaveAttribute("data-current-index", "0", { timeout: 2000 });
    await expect(perf).toHaveAttribute("data-ended", "false");
    await expect(perf).toHaveAttribute("data-lines-read-aloud", "1");
  });

  test("wrong read keeps the line, shows heard words and help, and keeps the latest recording for the performance", async ({ page }) => {
    await installFakeMic(page);
    await page.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: "zzzz qqqq" }) }));
    await page.goto("/read/fixture");
    await tap(page, "my-turn");
    await tap(page, "read-aloud");
    await tap(page, "read-aloud");
    await expect(page.getByTestId("your-turn")).toContainText(/Try/);
    await expect(page.getByTestId("heard-words")).toBeVisible();
    await finishScene(page);
    const perf = page.getByTestId("performance");
    await expect(perf).toHaveAttribute("data-has-recordings", "true", { timeout: 4000 });
    await expect(perf).toHaveAttribute("data-lines-read-aloud", "0");
  });

  test("provider error and quota limit show friendly copy without provider names/codes, and keep the recording", async ({ page }) => {
    await installFakeMic(page);
    let mode: "error" | "limit" = "error";
    await page.route("**/api/stt**", (route) => {
      if (mode === "error") return route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "PROVIDER_ERROR", message: "Sarvam provider error (400)" }) });
      return route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "QUOTA_REACHED", message: "Daily readaloud limit reached" }) });
    });
    await page.goto("/read/fixture");
    await tap(page, "my-turn");
    await tap(page, "read-aloud");
    await tap(page, "read-aloud");
    await expect(page.getByTestId("your-turn")).toContainText("We couldn't hear that");
    const text1 = await page.getByTestId("your-turn").locator(".turn-head").textContent();
    expect(text1).not.toMatch(/Sarvam|400|502|PROVIDER/i);
    mode = "limit";
    await tap(page, "read-aloud");
    await tap(page, "read-aloud");
    await expect(page.getByTestId("your-turn")).toContainText("read-aloud limit");
    const text2 = await page.getByTestId("your-turn").locator(".turn-head").textContent();
    expect(text2).not.toMatch(/QUOTA_REACHED|429/);
    await finishScene(page);
    const perf = page.getByTestId("performance");
    await expect(perf).toHaveAttribute("data-has-recordings", "true", { timeout: 4000 });
    await expect(perf).toHaveAttribute("data-lines-read-aloud", "0");
  });
});
