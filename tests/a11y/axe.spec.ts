import { test, expect } from "../e2e/fixtures";
import { installFakeMic, tap } from "../e2e/util";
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

const SCREENS: Array<{ name: string; go: (page: import("@playwright/test").Page) => Promise<void> }> = [
  { name: "landing", go: async (p) => { await p.goto("/"); await p.waitForSelector('[data-testid="app-title"]'); } },
  { name: "stage", go: async (p) => { await p.goto("/read/fixture"); await p.getByTestId("reader").waitFor(); } },
  { name: "menu", go: async (p) => { await p.goto("/read/fixture"); await tap(p, "menu-button"); await p.getByTestId("menu").waitFor(); } },
  { name: "your-turn", go: async (p) => { await p.goto("/read/fixture"); await tap(p, "my-turn"); await p.getByTestId("your-turn").waitFor(); } },
  { name: "recorded-line", go: async (p) => {
      await installFakeMic(p);
      await p.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: "zzzz qqqq" }) }));
      await p.goto("/read/fixture");
      await tap(p, "my-turn");
      await tap(p, "read-aloud");
      await tap(p, "read-aloud");
      await p.getByTestId("kept-lines").waitFor();
    } },
  { name: "performance-recorded", go: async (p) => {
      await installFakeMic(p);
      await p.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: "zzzz qqqq" }) }));
      await p.goto("/read/fixture");
      await tap(p, "my-turn");
      await tap(p, "read-aloud");
      await tap(p, "read-aloud");
      await p.getByTestId("kept-lines").waitFor();
      await tap(p, "watch-mine");
      await p.getByTestId("performance").waitFor();
    } },
  { name: "performance", go: async (p) => {
      await p.goto("/read/fixture");
      await p.getByTestId("reader").waitFor();
      for (let i = 0; i < 80; i++) {
        if (await p.getByTestId("performance").count()) break;
        if (await p.getByTestId("tap-continue").count()) { await tap(p, "tap-continue"); continue; }
        await p.evaluate(() => { const a = document.querySelector('[data-testid="player-audio"]') as HTMLAudioElement | null; if (a) a.currentTime = 1.98; });
        await p.waitForTimeout(70);
      }
      await p.getByTestId("performance").waitFor();
    } },
  { name: "recall", go: async (p) => { await p.goto("/read/idgah"); await tap(p, "menu-button"); await tap(p, "menu-recall"); await p.getByTestId("recall-question").waitFor(); } },
  { name: "recall-answered", go: async (p) => {
      await p.goto("/read/idgah");
      await tap(p, "menu-button");
      await tap(p, "menu-recall");
      await p.getByTestId("recall-question").waitFor();
      await tap(p, "recall-option-0");
      await tap(p, "recall-submit");
      await p.getByTestId("recall-story-line").waitFor();
    } },
  { name: "readon", go: async (p) => { await p.goto("/readon/idgah"); await p.getByTestId("readon-text").waitFor(); } },
  { name: "upload", go: async (p) => { await p.goto("/upload"); await p.getByTestId("upload-page").waitFor(); } },
  { name: "credits", go: async (p) => { await p.goto("/credits"); await p.getByTestId("info-credits").waitFor(); } },
  { name: "privacy", go: async (p) => { await p.goto("/privacy"); await p.getByTestId("info-privacy").waitFor(); } },
  { name: "how-it-works", go: async (p) => { await p.goto("/how-it-works"); await p.getByTestId("info-how-it-works").waitFor(); } },
];

test.skip(({ browserName }) => browserName !== "chromium", "axe runs on Chromium; behavior is covered in both engines by e2e");
for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test.describe(`axe at ${viewport.width}`, () => {
    test.use({ viewport });
    for (const screen of SCREENS) {
      test(`${screen.name} has 0 violations`, async ({ page }) => {
        await screen.go(page);
        await runAxe(page, screen.name);
      });
    }
  });
}
