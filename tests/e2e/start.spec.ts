import { test, expect } from "./fixtures";
import { ensurePlaying } from "./util";

test.describe("audio start watchdog", () => {
  test("a play() call that never starts is retried by the watchdog", async ({ page }) => {
    await page.addInitScript(() => {
      const proto = HTMLMediaElement.prototype as HTMLMediaElement & { __origPlay?: () => Promise<void>; __calls?: number };
      const original = proto.play;
      proto.__origPlay = original;
      proto.__calls = 0;
      Object.defineProperty(proto, "play", {
        configurable: true,
        writable: true,
        value(this: HTMLMediaElement) {
          const p = this as HTMLMediaElement & { __calls?: number; __origPlay?: () => Promise<void> };
          p.__calls = (p.__calls ?? 0) + 1;
          if (p.__calls === 1) return Promise.resolve();
          return p.__origPlay!.call(this);
        },
      });
    });
    await page.goto("/read/fixture");
    await expect(page.getByTestId("reader")).toBeVisible();
    await ensurePlaying(page);
  });

  test("if play stays blocked the overlay offers Tap to play, and tapping it starts", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __blockPlay?: boolean; __playCalls?: number };
      w.__blockPlay = true;
      w.__playCalls = 0;
      const proto = HTMLMediaElement.prototype as HTMLMediaElement & { __origPlay?: () => Promise<void> };
      proto.__origPlay = proto.play;
      Object.defineProperty(proto, "play", {
        configurable: true,
        writable: true,
        value(this: HTMLMediaElement) {
          const win = window as unknown as { __blockPlay?: boolean; __playCalls?: number };
          const p = this as HTMLMediaElement & { __origPlay?: () => Promise<void> };
          win.__playCalls = (win.__playCalls ?? 0) + 1;
          if (win.__blockPlay) return Promise.resolve();
          return p.__origPlay!.call(this);
        },
      });
    });
    await page.goto("/read/fixture");
    await expect(page.getByTestId("reader")).toBeVisible();
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __playCalls?: number }).__playCalls ?? 0), { timeout: 4000 }).toBeGreaterThanOrEqual(1);
    const start = page.getByTestId("start-play");
    // The first attempt hides the overlay briefly, then the stalled watchdog brings it back.
    await expect(start).toBeHidden({ timeout: 5000 });
    await expect(start).toBeVisible({ timeout: 8000 });
    await expect(start).toContainText(/Tap to play/i);
    expect(await page.evaluate(() => (window as unknown as { __playCalls?: number }).__playCalls ?? 0)).toBeGreaterThanOrEqual(2);
    await page.evaluate(() => { (window as unknown as { __blockPlay?: boolean }).__blockPlay = false; });
    await page.evaluate(() => (document.querySelector('[data-testid="start-play"]') as HTMLElement | null)?.click());
    await expect(page.getByTestId("reader")).toHaveAttribute("data-playing", "true", { timeout: 4000 });
  });
});
