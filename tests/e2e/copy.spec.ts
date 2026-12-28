import { test, expect } from "./fixtures";
import { tap } from "./util";

const BANNED = ["credit", "Step two", "writes nothing", "1 → 3 → 7", "Numbers are real", "3 controls", "hi-IN", "402"];
const PRODUCTS = ["Bulbul", "Saaras", "Dictate", "Vision", "105B", "Prism", "Mayura"];

async function bodyText(page: import("@playwright/test").Page): Promise<string> {
  return page.evaluate(() => document.body.innerText);
}

function escapeRe(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

test.describe("copy discipline", () => {
  test("approved privacy sentence appears on the read-aloud panel and menu; 'never leave' is absent", async ({ page }) => {
    await page.goto("/read/fixture");
    await tap(page, "my-turn");
    await expect(page.getByTestId("privacy-sentence")).toHaveText(
      "When you read aloud, that line is sent to Sarvam to check the words. We don't keep it. The recording for your performance stays in this tab.",
    );
    await tap(page, "menu-button");
    await expect(page.getByTestId("menu-privacy-sentence")).toHaveText(
      "When you read aloud, that line is sent to Sarvam to check the words. We don't keep it. The recording for your performance stays in this tab.",
    );
    expect(await bodyText(page)).not.toMatch(/never leave/i);
  });

  test("reading-flow screens contain no banned builder talk or product names; How it works lists them all", async ({ page }) => {
    for (const path of ["/", "/read/fixture", "/upload", "/readon/idgah", "/privacy", "/credits"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const text = await bodyText(page);
      for (const banned of BANNED) {
        const re = /^credit$/i.test(banned) ? /\bcredit\b/i : new RegExp(escapeRe(banned), "i");
        expect(re.test(text), `${path} contains ${banned}`).toBe(false);
      }
      for (const product of PRODUCTS) {
        expect(new RegExp(`\\b${escapeRe(product)}\\b`, "i").test(text), `${path} contains ${product}`).toBe(false);
      }
    }
    await page.goto("/");
    await expect(page.getByTestId("landing")).toContainText("Voices, listening and reading by Sarvam AI");
    await page.goto("/read/idgah");
    await tap(page, "menu-button");
    await tap(page, "menu-recall");
    await expect(page.getByTestId("recall-question")).toBeVisible();
    await expect(page.getByTestId("recall-privacy-sentence")).toHaveText(
      "When you read aloud, that line is sent to Sarvam to check the words. We don't keep it. The recording for your performance stays in this tab. An answer in your own words is sent to Sarvam to check what it means. We don't keep it.",
    );
    const recallText = await bodyText(page);
    for (const banned of BANNED) {
      const re = /^credit$/i.test(banned) ? /\bcredit\b/i : new RegExp(escapeRe(banned), "i");
      expect(re.test(recallText), `recall contains ${banned}`).toBe(false);
    }
    for (const product of PRODUCTS) expect(new RegExp(`\\b${escapeRe(product)}\\b`, "i").test(recallText), `recall contains ${product}`).toBe(false);
    await page.goto("/how-it-works");
    for (const product of PRODUCTS) {
      await expect(page.getByTestId(`product-${product}`)).toBeVisible();
    }
    await expect(page.getByTestId("info-how-it-works")).toContainText("Voices, listening and reading by Sarvam AI");
  });
});
