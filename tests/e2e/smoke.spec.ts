import { test, expect } from "./fixtures";
import { ensurePlaying } from "./util";

test.describe("walking skeleton fixture", () => {
  test("fixture story opens, plays a line with word highlight and meaning, three controls, zero Sarvam calls", async ({ page }) => {
    const external: string[] = [];
    page.on("request", (req) => { if (/api\.sarvam\.ai/i.test(req.url())) external.push(req.url()); });
    await page.goto("/read/fixture");
    await ensurePlaying(page);
    await expect(page.locator("[data-word][data-active='true']").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("meaning-panel")).toBeVisible();
    await expect(page.getByTestId("stage")).toContainText("Public domain");
    await expect(page.locator(".controls button")).toHaveCount(3);
    await expect(page.getByTestId("menu-button")).toBeVisible();
    expect(external).toEqual([]);
  });
});
