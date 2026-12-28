import { test, expect, type Page } from "./fixtures";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

async function waitForOpen(page: Page) {
  await expect(page.getByTestId("upload-open-stage")).toBeVisible({ timeout: 30000 });
}

test.describe("own page upload", () => {
  test("ten languages to choose from, the chosen one is sent, and its script has a font", async ({ page }) => {
    await page.addInitScript(() => {
      const real = window.fetch.bind(window);
      window.fetch = (url, init) => {
        if (init?.body instanceof FormData) document.documentElement.dataset.sentLanguage = String(init.body.get("language"));
        return real(url, init);
      };
    });
    await page.goto("/upload");
    const choices = page.getByLabel("Story language");
    await expect(choices.locator("option")).toHaveText(["Hindi", "Bengali", "Tamil", "Gujarati", "Kannada", "Malayalam", "Marathi", "Odia", "Punjabi", "Telugu"]);
    await choices.selectOption({ label: "Odia" });
    await page.getByTestId("upload-file").setInputFiles({ name: "page.png", mimeType: "image/png", buffer: PNG });
    await expect(page.locator("html")).toHaveAttribute("data-sent-language", "od-IN");
    await waitForOpen(page);
    await expect(page.getByTestId("upload-file-name")).toContainText("Odia");
    const loaded = await page.evaluate(async () => {
      const samples = { "Noto Serif Gujarati": "મ", "Noto Serif Kannada": "ಮ", "Noto Serif Malayalam": "മ", "Noto Sans Oriya": "ମ", "Noto Serif Gurmukhi": "ਮ", "Noto Serif Telugu": "మ" };
      const out: string[] = [];
      for (const [family, letter] of Object.entries(samples)) if ((await document.fonts.load(`18px "${family}"`, letter)).length === 1) out.push(family);
      return out;
    });
    expect(loaded).toHaveLength(6);
  });

  test("a touch screen gets a camera button of its own, and its photo becomes a play", async ({ page }) => {
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (query: string) => (query === "(pointer: coarse)" ? ({ ...real(query), matches: true } as MediaQueryList) : real(query));
    });
    await page.goto("/upload");
    await expect(page.getByTestId("upload-camera")).toHaveText("📷 Take a photo");
    await expect(page.getByTestId("upload-choose")).toHaveText("Choose a photo");
    await expect(page.getByTestId("upload-camera-file")).toHaveAttribute("capture", "environment");
    await page.getByTestId("upload-camera-file").setInputFiles({ name: "camera.png", mimeType: "image/png", buffer: PNG });
    await waitForOpen(page);
  });

  test("stepwise progress, first line plays before last line is requested, distinct URLs, tap to recast, then the page count goes down", async ({ page }) => {
    const lineRequests: Array<{ index: number; playingBefore: boolean }> = [];
    await page.route("**/api/page/line", async (route) => {
      const body = JSON.parse(route.request().postData() || "{}") as { index: number };
      const playingBefore = await page.evaluate(() => document.querySelector('[data-testid="upload-player"]')?.getAttribute("data-first-playing") === "true");
      lineRequests.push({ index: body.index, playingBefore });
      await route.continue();
    });
    await page.goto("/upload");
    await page.getByTestId("upload-file").setInputFiles({ name: "page.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByTestId("step-reading")).toBeVisible();
    await expect(page.getByTestId("step-reading")).toContainText("Reading your page");
    await waitForOpen(page);
    await expect(page.getByTestId("step-reading")).toContainText("✓");
    await expect(page.getByTestId("step-casting")).toContainText("✓");
    await expect(page.getByTestId("step-voicing")).toContainText("✓");
    await expect(page.getByTestId("step-meanings")).toContainText("✓");
    const count = await page.locator("[data-testid^='cast-line-']").count();
    expect(count).toBeGreaterThanOrEqual(3);
    expect(lineRequests.length).toBe(count);
    // The first line is already playing by the time the last line request starts.
    expect(lineRequests[lineRequests.length - 1].playingBefore).toBe(true);
    expect(lineRequests[0].index).toBe(0);
    expect(lineRequests.map((r) => r.index)).toEqual(Array.from({ length: count }, (_, i) => i));
    const urls = await page.locator("[data-testid^='cast-line-']").evaluateAll((els) => els.map((e) => e.getAttribute("data-audio-url")));
    expect(new Set(urls).size).toBe(count);
    for (const url of urls) expect(url).toMatch(/^\/api\/audio\/[a-f0-9]{64}$/);
    // Tapping a line changes who says it and gives that line a new audio URL.
    const beforeSpeaker = await page.getByTestId("cast-line-0").locator(".cast-speaker").textContent();
    const beforeUrl = urls[0];
    await page.getByTestId("cast-line-0").click();
    await expect.poll(async () => page.getByTestId("cast-line-0").getAttribute("data-audio-url")).not.toBe(beforeUrl);
    expect(await page.getByTestId("cast-line-0").locator(".cast-speaker").textContent()).not.toBe(beforeSpeaker);
    // Open the stage with the finished artifact.
    await page.getByTestId("upload-open-stage").click();
    await expect(page.getByTestId("reader")).toBeVisible();
    await page.goto("/upload");
    await expect(page.getByTestId("upload-pages-left")).toHaveText("2 pages left today.");
  });

  test("a page of the reader's own hides 'A question from yesterday' in the menu", async ({ page }) => {
    await page.goto("/upload");
    await page.getByTestId("upload-file").setInputFiles({ name: "page.png", mimeType: "image/png", buffer: PNG });
    await waitForOpen(page);
    await page.getByTestId("upload-open-stage").click();
    await expect(page.getByTestId("reader")).toBeVisible();
    await page.getByTestId("menu-button").click();
    await expect(page.getByTestId("menu")).toBeVisible();
    await expect(page.getByTestId("menu-recall")).toHaveCount(0);
    await expect(page.getByTestId("meaning-toggle")).toBeVisible();
  });

  test("a reader with no pages left is told before taking a photo", async ({ page }) => {
    await page.route("**/api/page/left", (route) => route.fulfill({ json: { left: 0, perDay: 3 } }));
    await page.goto("/upload");
    await expect(page.getByTestId("upload-pages-left")).toContainText("used all your pages for today");
    await expect(page.getByTestId("upload-choose")).toBeDisabled();
  });

  test("a page refused by the server stops saying it is being read and offers one way back", async ({ page }) => {
    await page.route("**/api/page/parse", (route) => route.fulfill({ status: 429, json: { error: "QUOTA_REACHED", message: "limit" } }));
    await page.goto("/upload");
    await page.getByTestId("upload-file").setInputFiles({ name: "page.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByTestId("upload-error")).toContainText("used all your pages for today");
    await expect(page.getByTestId("upload-message")).not.toContainText("Reading your page");
    await expect(page.getByRole("button", { name: "Back to the plays" })).toHaveCount(1);
    await page.getByTestId("upload-back").click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("failure shows product copy and Back to the plays", async ({ page }) => {
    await page.route("**/api/page/parse", (route) => route.fulfill({ status: 402, contentType: "application/json", body: JSON.stringify({ error: "CREDIT_EMPTY", message: "no credit" }) }));
    await page.goto("/upload");
    await page.getByTestId("upload-file").setInputFiles({ name: "page.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByTestId("upload-error")).toBeVisible();
    await expect(page.getByTestId("upload-error")).toContainText("Live voices are resting right now");
    await expect(page.getByTestId("upload-back")).toContainText("Back to the plays");
    await page.getByTestId("upload-back").click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("four concurrent uploads from the same reader allow only three", async ({ page }) => {
    await page.goto("/upload");
    const statuses = await page.evaluate(async () => {
      await fetch("/api/profile");
      const make = () => {
        const form = new FormData();
        form.set("image", new File([new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4])], "p.png", { type: "image/png" }));
        form.set("language", "hi-IN");
        return fetch("/api/page/parse", { method: "POST", body: form });
      };
      const responses = await Promise.all([make(), make(), make(), make()]);
      return responses.map((r) => r.status).sort();
    });
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});
