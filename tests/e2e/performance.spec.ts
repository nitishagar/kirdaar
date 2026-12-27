import { test, expect } from "./fixtures";
import { ensurePlaying } from "./util";

test.describe("Watch your performance", () => {
  test("finishing the scene shows performance mode with applause, lead light and its buttons; Watch it again restarts", async ({ page }) => {
    await page.goto("/read/fixture");
    await ensurePlaying(page);
    for (let i = 0; i < 80; i++) {
      if (await page.getByTestId("performance").count()) break;
      const turn = page.getByTestId("tap-continue");
      if (await turn.count() && await turn.isVisible()) {
        await turn.click();
        continue;
      }
      await page.evaluate(() => {
        const audio = document.querySelector('[data-testid="player-audio"]') as HTMLAudioElement | null;
        if (audio) audio.currentTime = 1.98;
      });
      await page.waitForTimeout(90);
    }
    await expect(page.getByTestId("performance")).toBeVisible({ timeout: 5000 });
    await expect(page.locator(".puppet.lead-light")).toHaveCount(1);
    await expect(page.locator(".puppet.speaking")).toHaveCount(1, { timeout: 5000 });
    await expect(page.getByTestId("perf-replay")).toBeVisible();
    await expect(page.getByTestId("perf-readon")).toBeVisible();
    // Applause comes at the end, not at the start.
    await expect(page.getByTestId("performance")).toHaveAttribute("data-ended", "false");
    await expect(page.getByTestId("applause")).toHaveCount(0);
    await expect(page.getByTestId("performance")).toHaveAttribute("data-ended", "true", { timeout: 25000 });
    await expect(page.getByTestId("applause")).toBeVisible();
    // The whole card sits inside the stage and above the buttons, not cut off by the stage edge.
    const card = (await page.getByTestId("applause").boundingBox())!;
    const stage = (await page.locator(".performance-stage").boundingBox())!;
    const lines = (await page.locator(".performance-lines").boundingBox())!;
    const button = (await page.getByTestId("perf-replay").boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(Math.min(stage.y + stage.height, lines.y + lines.height) + 1);
    expect(card.y + card.height).toBeLessThanOrEqual(button.y);
    // No recording bytes in browser storage.
    const storage = await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage));
    expect(storage).not.toMatch(/fake-voice-bytes|recording|audio\/webm/i);
    await page.evaluate(() => (document.querySelector('[data-testid="perf-replay"]') as HTMLElement | null)?.click());
    await expect(page.getByTestId("performance")).toHaveAttribute("data-current-index", "0", { timeout: 2000 });
    await expect(page.getByTestId("performance")).toHaveAttribute("data-ended", "false");
    await expect(page.getByTestId("performance")).toHaveAttribute("data-playing", "true", { timeout: 4000 });
  });
});
