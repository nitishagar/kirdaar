import { test, expect, type Page } from "./fixtures";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

async function waitForOpen(page: Page) {
  await expect(page.getByTestId("upload-open-stage")).toBeVisible({ timeout: 30000 });
}

test.describe("own page upload", () => {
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

  test("stepwise progress, first line plays before last line is requested, distinct URLs, tap to recast, then second upload refused", async ({ page }) => {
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
    // Second upload in the same day is refused with product copy and a way back.
    await page.goto("/upload");
    await page.getByTestId("upload-file").setInputFiles({ name: "page2.png", mimeType: "image/png", buffer: Buffer.concat([PNG, Buffer.from([1, 2, 3])]) });
    await expect(page.getByTestId("upload-error")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("upload-error")).toContainText(/already used today's page/);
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

  test("two concurrent first uploads from the same reader allow only one", async ({ page }) => {
    await page.goto("/upload");
    const statuses = await page.evaluate(async () => {
      await fetch("/api/profile");
      const make = () => {
        const form = new FormData();
        form.set("image", new File([new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4])], "p.png", { type: "image/png" }));
        form.set("language", "hi-IN");
        return fetch("/api/page/parse", { method: "POST", body: form });
      };
      const responses = await Promise.all([make(), make()]);
      return responses.map((r) => r.status).sort();
    });
    expect(statuses).toEqual([200, 429]);
  });
});
