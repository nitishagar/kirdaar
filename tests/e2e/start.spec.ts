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
          // First attempt and watchdog retry do nothing; the user tap works.
          if (p.__calls <= 2) return Promise.resolve();
          return p.__origPlay!.call(this);
        },
      });
    });
    await page.goto("/read/fixture");
    const start = page.getByTestId("start-play");
    await expect(start).toBeVisible({ timeout: 6000 });
    await expect(start).toContainText(/Tap to play/i);
    await page.evaluate(() => (document.querySelector('[data-testid="start-play"]') as HTMLElement).click());
    await expect(page.getByTestId("reader")).toHaveAttribute("data-playing", "true", { timeout: 4000 });
  });
});
