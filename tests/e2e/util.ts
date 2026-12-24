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

export async function installFakeMic(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const stream = { getTracks: () => [{ stop() {} }] };
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => stream } });
    class FakeRecorder {
      static isTypeSupported() { return true; }
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob([new Uint8Array(2048).fill(65)], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }
    Object.defineProperty(window, "MediaRecorder", { configurable: true, writable: true, value: FakeRecorder });
  });
}

export async function storyManifest(page: Page, storyId: string): Promise<{ segments: Array<{ text: string; isReader?: boolean; speaker: string; id: number }>; readerRole: string; recall: Array<{ id: string; question: string; promptAudio?: string }> }> {
  const url = storyId === "fixture" ? "/fixture/idgah/manifest.json" : `/pages/${storyId}/manifest.json`;
  const res = await page.request.get(url);
  return res.json();
}

export async function firstReaderText(page: Page, storyId: string): Promise<string> {
  const m = await storyManifest(page, storyId);
  return m.segments.find((s) => s.isReader || s.speaker === m.readerRole)!.text;
}

/** Direct DOM click for flake-free state-machine tests under heavy CI load. */
export async function tap(page: Page, testId: string): Promise<void> {
  const loc = page.locator(`[data-testid="${testId}"]`);
  await loc.waitFor({ state: "attached", timeout: 15000 });
  try {
    await loc.click({ timeout: 2500 });
  } catch {
    try {
      await loc.click({ force: true, timeout: 3000 });
    } catch {
      await page.evaluate((id) => {
        const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
        el?.click();
      }, testId);
    }
  }
}
