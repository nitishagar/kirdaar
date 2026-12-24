import { expect, type Page } from "@playwright/test";

export async function ensurePlaying(page: Page): Promise<void> {
  const reader = page.getByTestId("reader");
  await expect(reader).toBeVisible({ timeout: 10000 });
  await expect.poll(async () => {
    if (!(await reader.count())) return false;
    if ((await reader.getAttribute("data-playing")) === "true") return true;
    const start = page.getByTestId("start-play");
    if ((await start.count()) > 0) {
      try { await start.click({ timeout: 800 }); } catch {
        await page.evaluate(() => (document.querySelector('[data-testid="start-play"]') as HTMLElement | null)?.click());
      }
    }
    return (await reader.getAttribute("data-playing")) === "true";
  }, { timeout: 12000, intervals: [150, 300, 500] }).toBe(true);
}

export function overflowAmount(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
