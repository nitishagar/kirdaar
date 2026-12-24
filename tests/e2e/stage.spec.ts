import { test, expect } from "./fixtures";

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test.describe(`stage at ${viewport.width}`, () => {
    test.use({ viewport });
    test("puppets fill 45-55% of the stage, one lit figure, You badge, meaning default hides in one tap, three controls", async ({ page }) => {
      await page.goto("/read/fixture");
      await page.getByTestId("line-1").locator(".line-text").click();
      await expect(page.locator(".puppet.speaking")).toHaveCount(1);
      await expect(page.locator(".puppet .you-badge")).toHaveCount(1);
      const ratios = await page.evaluate(() => {
        const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
        return Array.from(document.querySelectorAll(".puppet-figure")).map((el) => el.getBoundingClientRect().height / stage.height);
      });
      expect(ratios.length).toBeGreaterThan(0);
      for (const r of ratios) {
        expect(r).toBeGreaterThanOrEqual(0.45);
        expect(r).toBeLessThanOrEqual(0.55);
      }
      await expect(page.getByTestId("meaning-panel")).toBeVisible();
      await page.getByTestId("meaning-panel").click();
      await expect(page.getByTestId("meaning-panel")).toHaveCount(0);
      await page.getByTestId("menu-button").click();
      await page.getByTestId("meaning-toggle").click();
      await page.getByTestId("menu-close").click();
      await expect(page.getByTestId("meaning-panel")).toBeVisible();
      await expect(page.locator(".controls button")).toHaveCount(3);
      await expect(page.getByTestId("menu-button")).toBeVisible();
    });
    test("reduced motion removes puppet animation", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/read/fixture");
      await page.getByTestId("line-1").locator(".line-text").click();
      const animation = await page.evaluate(() => {
        const head = document.querySelector('.puppet.speaking [id$="-head"]') as Element | null;
        return head ? getComputedStyle(head).animationName : "missing";
      });
      expect(animation).toBe("none");
    });
  });
}
