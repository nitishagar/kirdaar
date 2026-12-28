import { test, expect } from "@playwright/test";

test("a line whose audio fails to load says why next to Tap to play and clears when it plays", async ({ page }) => {
  let block = true;
  await page.route("**/fixture/idgah/audio/line-00.wav", async (route) => {
    if (block) return route.abort();
    return route.continue();
  });
  await page.goto("/read/fixture");
  await expect(page.getByTestId("reader")).toBeVisible();
  await expect(page.getByTestId("start-play")).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId("stage-load-error")).toHaveText("That voice didn't load. Check your connection, then tap to play.");
  block = false;
  await page.getByTestId("start-play").click();
  await expect(page.getByTestId("reader")).toHaveAttribute("data-playing", "true", { timeout: 10000 });
  await expect(page.getByTestId("stage-load-error")).toHaveCount(0);
});
