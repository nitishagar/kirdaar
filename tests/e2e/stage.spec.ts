import { test, expect } from "./fixtures";

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test.describe(`stage at ${viewport.width}`, () => {
    test.use({ viewport });
    test("puppets fill 45-55% of the stage, one lit figure, You badge, meaning default hides in one tap, three controls", async ({ page }) => {
      await page.goto("/read/fixture");
      await page.getByTestId("line-1").locator(".line-text").click();
      await expect(page.locator(".puppet.speaking")).toHaveCount(1);
      await expect(page.locator(".puppet .you-badge")).toHaveCount(1);
      const metrics = await page.evaluate(() => {
        const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
        const puppets = Array.from(document.querySelectorAll(".puppet")).map((p) => {
          const svg = p.querySelector("svg") as SVGSVGElement;
          const box = svg.getBBox();
          const rect = svg.getBoundingClientRect();
          const vb = svg.viewBox.baseVal;
          const scale = rect.height / vb.height;
          const feetY = rect.top + (box.y + box.height) * scale;
          const head = svg.querySelector('[id$="-head"]') as SVGGraphicsElement | null;
          const hb = head ? head.getBBox() : box;
          const headTopY = rect.top + hb.y * scale;
          const label = p.querySelector(".name")!.getBoundingClientRect();
          const badge = p.querySelector(".you-badge")?.getBoundingClientRect() ?? null;
          return { ratio: (box.height * scale) / stage.height, feetY, headTopY, labelTop: label.top, labelCenter: (label.left + label.right) / 2, puppetCenter: (p.getBoundingClientRect().left + p.getBoundingClientRect().right) / 2, isReader: p.classList.contains("reader"), badgeBottom: badge ? badge.bottom : null };
        });
        return { stageTop: stage.top, stageBottom: stage.bottom, puppets };
      });
      expect(metrics.puppets.length).toBeGreaterThanOrEqual(3);
      const maxRatio = Math.max(...metrics.puppets.map((p) => p.ratio));
      expect(maxRatio).toBeGreaterThanOrEqual(0.45);
      expect(maxRatio).toBeLessThanOrEqual(0.55);
      for (const p of metrics.puppets) expect(p.ratio).toBeGreaterThanOrEqual(maxRatio * 0.6);
      const feet = metrics.puppets.map((p) => p.feetY);
      expect(Math.max(...feet) - Math.min(...feet)).toBeLessThanOrEqual(4);
      for (const p of metrics.puppets) {
        expect(p.labelTop - p.feetY).toBeGreaterThanOrEqual(0);
        expect(p.labelTop - p.feetY).toBeLessThanOrEqual(22);
        expect(Math.abs(p.labelCenter - p.puppetCenter)).toBeLessThanOrEqual(45);
        if (p.isReader) {
          expect(p.badgeBottom).not.toBeNull();
          expect(p.headTopY - (p.badgeBottom as number)).toBeGreaterThanOrEqual(-3);
          expect(p.headTopY - (p.badgeBottom as number)).toBeLessThanOrEqual(20);
        }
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
