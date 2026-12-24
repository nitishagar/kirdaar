import { test, expect } from "./fixtures";
import { tap } from "./util";

test.describe("reading levels on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("level chip stays visible and filtering changes the stage line set", async ({ page }) => {
    const res = await page.request.get("/fixture/idgah/manifest.json");
    const m = await res.json() as { segments: Array<{ speaker: string }>; readerRole: string };
    const total = m.segments.length;
    const dialogue = m.segments.filter((s) => s.speaker !== "narrator").length;
    const mine = m.segments.filter((s) => s.speaker === m.readerRole).length;
    await page.goto("/read/fixture");
    await expect(page.getByTestId("reader")).toBeVisible();
    await expect(page.getByTestId("reading-level")).toBeVisible();
    await expect(page.getByTestId("line-progress")).toContainText(`of ${total}`);
    await tap(page, "menu-button");
    await tap(page, "level-one-role");
    await expect(page.getByTestId("line-progress")).toContainText(`of ${mine}`);
    await tap(page, "menu-button");
    await tap(page, "level-all-dialogue");
    await expect(page.getByTestId("line-progress")).toContainText(`of ${dialogue}`);
    await tap(page, "menu-button");
    await tap(page, "level-whole-page");
    await expect(page.getByTestId("line-progress")).toContainText(`of ${total}`);
  });
});
