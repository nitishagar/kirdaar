// A phone browser's own bars take 130-220 px of the screen. On a real Galaxy A55 they pushed the play buttons out of view.
import { test, expect, type Page } from "./fixtures";
import { installFakeMic, tap } from "./util";

const SIZES = [{ width: 412, height: 760 }, { width: 384, height: 696 }, { width: 390, height: 664 }, { width: 360, height: 640 }];

/** Px by which the lowest button passes the bottom of the screen, and by which the current line is cut off. */
function measure(page: Page) {
  return page.evaluate(() => {
    const rect = (sel: string) => document.querySelector(sel)?.getBoundingClientRect();
    const lines = rect(".stage-lines")!, line = rect(".stage-lines .line.current")!;
    const button = rect('[data-testid="tap-continue"]') ?? rect('[data-testid="my-turn"]')!;
    return { below: Math.round(button.bottom + scrollY - innerHeight), cut: Math.round(Math.max(line.bottom - lines.bottom, lines.top - line.top)), puppets: Math.round(rect(".puppets")!.height) };
  });
}

async function checkSizes(page: Page, where: string) {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    const m = await measure(page);
    const at = `${where} at ${size.width}x${size.height}: ${JSON.stringify(m)}`;
    expect.soft(m.below, at).toBeLessThanOrEqual(0);
    expect.soft(m.cut, at).toBeLessThanOrEqual(1);
    expect.soft(m.puppets, at).toBeGreaterThanOrEqual(120);
  }
}

test.describe("phone height", () => {
  test.use({ viewport: SIZES[1] });

  for (const story of ["idgah", "kabuliwala", "kalki"]) {
    test(`${story}: every line is whole and the buttons are in view without scrolling`, async ({ page }) => {
      // The sound never really runs, so only the test moves the play on.
      await page.addInitScript(() => { HTMLMediaElement.prototype.play = async function () { this.dispatchEvent(new Event("play")); }; });
      await page.goto(`/read/${story}`);
      const total = Number(/of (\d+)/.exec(await page.getByTestId("line-progress").innerText())![1]);
      const line = () => page.locator(".line.current").getAttribute("data-line").then(Number);
      for (let i = 0; i < total; i++) {
        await expect.poll(line).toBe(i);
        if (await page.locator(".line.current.reader-line").count()) await expect(page.getByTestId("your-turn")).toBeVisible();
        await checkSizes(page, `line ${i + 1}`);
        if (i === total - 1) break;
        if (await page.getByTestId("your-turn").count()) await tap(page, "tap-continue");
        else await page.getByTestId("player-audio").evaluate((el) => el.dispatchEvent(new Event("ended")));
      }
    });
  }

  test("the buttons stay in view once a line has been recorded", async ({ page }) => {
    await installFakeMic(page);
    await page.route("**/api/stt**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: "zzzz qqqq" }) }));
    await page.goto("/read/idgah");
    await tap(page, "my-turn");
    await tap(page, "read-aloud");
    await tap(page, "read-aloud");
    await expect(page.getByTestId("kept-lines")).toBeVisible();
    await tap(page, "tap-continue");
    await expect(page.getByTestId("stage-controls")).toBeVisible();
    await checkSizes(page, "after a recording");
    await tap(page, "my-turn");
    await expect(page.getByTestId("your-turn")).toBeVisible();
    await checkSizes(page, "next turn after a recording");
  });
});
