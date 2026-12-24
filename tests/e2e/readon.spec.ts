import { test, expect } from "./fixtures";
import { ensurePlaying, installFakeMic, firstReaderText, tap } from "./util";

test("read-on opens from the scene end with verbatim text, counts once per part, and rejects unbundled parts", async ({ page }) => {
  await installFakeMic(page);
  const line = await firstReaderText(page, "idgah");
  await page.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: line }) }));
  await page.goto("/read/idgah");
  await ensurePlaying(page);
  await tap(page, "my-turn");
  await tap(page, "read-aloud");
  await tap(page, "read-aloud");
  await expect(page.getByTestId("heard-words")).toBeVisible();
  for (let i = 0; i < 80; i++) {
    if (await page.getByTestId("performance").count()) break;
    const turn = page.getByTestId("tap-continue");
    if (await turn.isVisible().catch(() => false)) { await turn.click(); await page.waitForTimeout(30); continue; }
    await page.evaluate(() => document.querySelector('[data-testid="player-audio"]')?.dispatchEvent(new Event("ended")));
    await page.waitForTimeout(40);
  }
  await expect(page.getByTestId("performance")).toBeVisible();
  await tap(page, "perf-readon");
  await expect(page).toHaveURL(/\/readon\/idgah$/);
  await expect(page.getByTestId("readon-text")).toContainText("हामिद ने चिमटे को जमीन पर पटककर कहा");
  await expect(page.getByTestId("lines-read-aloud")).toHaveText("1");
  await expect(page.getByTestId("pages-read")).toHaveText("1");
  await expect(page.locator(".gap-mark").first()).toBeVisible();
  const link = page.locator('[data-testid="readon"] a').first();
  const href = await link.getAttribute("href");
  expect(href).toMatch(/^https:\/\/hi\.wikisource\.org\/wiki\/.+/);
  // Reopening the same part does not increment pages read again.
  await page.reload();
  await expect(page.getByTestId("pages-read")).toHaveText("1");
  // A story without bundled read-on says so instead of showing the SPA shell.
  await page.goto("/readon/kalki");
  await expect(page.getByTestId("readon")).toBeVisible();
  await expect(page.getByTestId("readon")).toContainText("not bundled yet");
});
