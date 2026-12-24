import { test, expect } from "./fixtures";
import { ensurePlaying, installFakeMic, firstReaderText, tap } from "./util";

test("read-on opens from the scene with verbatim sourced text and real counts", async ({ page }) => {
  await installFakeMic(page);
  const line = await firstReaderText(page, "idgah");
  await page.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: line }) }));
  await page.goto("/read/idgah");
  await ensurePlaying(page);
  await tap(page, "my-turn");
  await tap(page, "read-aloud");
  await tap(page, "read-aloud");
  await expect(page.getByTestId("heard-words")).toBeVisible();
  await tap(page, "menu-button");
  await page.getByRole("button", { name: /Read on/ }).click();
  await expect(page).toHaveURL(/\/readon\/idgah$/);
  await expect(page.getByTestId("readon-text")).toContainText("हामिद ने चिमटे को जमीन पर पटककर कहा");
  await expect(page.getByTestId("lines-read-aloud")).toHaveText("1");
  await expect(page.getByTestId("pages-read")).toHaveText("1");
  await expect(page.locator(".gap-mark").first()).toBeVisible();
  const link = page.locator('[data-testid="readon"] a').first();
  const href = await link.getAttribute("href");
  expect(href).toMatch(/^https:\/\/hi\.wikisource\.org\/wiki\/.+/);
});
