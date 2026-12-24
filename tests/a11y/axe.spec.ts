import { test, expect } from "../e2e/fixtures";
import fs from "node:fs";
import path from "node:path";

const axeSource = fs.readFileSync(path.resolve(import.meta.dirname, "../../node_modules/axe-core/axe.min.js"), "utf8");

async function runAxe(page: import("@playwright/test").Page, name: string) {
  await page.addScriptTag({ content: axeSource });
  const result = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: Document, opts: unknown) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: string[] }> }> }> } }).axe;
    const out = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    return out.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  });
  expect(result, `${name} axe violations`).toEqual([]);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test.describe(`axe at ${viewport.width}`, () => {
    test.use({ viewport });
    test("landing has 0 violations", async ({ page }) => {
      await page.goto("/");
      await page.waitForSelector('[data-testid="app-title"]');
      await runAxe(page, "landing");
    });
    test("stage has 0 violations", async ({ page }) => {
      await page.goto("/read/fixture");
      await page.getByTestId("reader").waitFor();
      await runAxe(page, "stage");
    });
    test("menu has 0 violations", async ({ page }) => {
      await page.goto("/read/fixture");
      await page.getByTestId("menu-button").click();
      await page.getByTestId("menu").waitFor();
      await runAxe(page, "menu");
    });
  });
}
