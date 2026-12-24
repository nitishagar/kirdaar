import { test, expect } from "./fixtures";
import { ensurePlaying } from "./util";

const stories = [
  { id: "idgah", title: "ईदगाह", author: "Premchand" },
  { id: "kabuliwala", title: "কাবুলিওয়ালা", author: "Tagore" },
  { id: "kalki", title: "பொன்னியின் செல்வன்", author: "Kalki" },
];

for (const story of stories) {
  test(`${story.id}: bundled play runs with zero Sarvam calls, word highlight, meaning and recall`, async ({ page }) => {
    const external: string[] = [];
    page.on("request", (req) => { if (/api\.sarvam\.ai/i.test(req.url())) external.push(req.url()); });
    const manifestRes = await page.request.get(`/pages/${story.id}/manifest.json`);
    expect(manifestRes.ok()).toBeTruthy();
    const m = await manifestRes.json() as {
      title: string; provider: string; model: string; placeholderAudio: boolean;
      credits: { author: string; sourceUrl: string; licence: string; authorDeathYear: number };
      segments: Array<{ speaker: string; words: unknown[]; isReader?: boolean }>;
      voices: Record<string, string>; recall: Array<{ options: Array<{ text: string; grade: number }>; promptAudio: string; nextAskAudio: string }>;
    };
    expect(m.title).toContain(story.title);
    expect(m.provider).toBe("sarvam");
    expect(m.model).toBe("bulbul:v4-flash");
    expect(m.placeholderAudio).toBe(false);
    expect(m.credits.author).toContain(story.author);
    expect(m.credits.licence).toMatch(/Public domain/);
    expect(m.credits.sourceUrl).toMatch(/^https:\/\/[^/]+\/wiki\/.+/);
    const speakers = new Set(m.segments.map((s) => s.speaker));
    expect(speakers.size).toBeGreaterThanOrEqual(3);
    expect(new Set(Object.values(m.voices)).size).toBe(Object.values(m.voices).length);
    expect(m.recall.length).toBeGreaterThanOrEqual(1);
    for (const q of m.recall) {
      expect(new Set(q.options.map((o) => o.text)).size).toBe(3);
      expect(q.options.filter((o) => o.grade === 3).length).toBe(1);
      expect(q.promptAudio).toBeTruthy();
      expect(q.nextAskAudio).toBeTruthy();
    }
    await page.goto(`/read/${story.id}`);
    await ensurePlaying(page);
    await expect(page.locator("[data-word][data-active='true']").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("stage")).toContainText("Public domain");
    const domSpeakers = await page.locator(".puppet").evaluateAll((els) => Array.from(new Set(els.map((e) => e.getAttribute("data-speaker")))));
    expect(domSpeakers.length).toBeGreaterThanOrEqual(3);
    await expect(page.getByTestId("meaning-panel")).toBeVisible();
    await page.getByTestId("menu-button").click();
    await page.getByTestId("meaning-toggle").click();
    await page.getByTestId("menu-close").click();
    await expect(page.getByTestId("meaning-panel")).toHaveCount(0);
    await page.getByTestId("menu-button").click();
    await page.getByTestId("menu-recall").click();
    await expect(page.getByTestId("recall-question")).toBeVisible();
    await expect(page.getByTestId("recall-option-0")).toBeVisible();
    const prompt = page.getByTestId("recall-prompt-audio");
    await expect(prompt).toHaveCount(1);
    const promptState = await prompt.evaluate((el) => { const a = el as HTMLAudioElement; return { src: a.src, paused: a.paused }; });
    expect(promptState.src).toContain(`/pages/${story.id}/audio/recall-`);
    expect(promptState.paused).toBe(false);
    await page.getByTestId("recall-option-0").click();
    await page.getByTestId("recall-submit").click();
    await expect(page.getByTestId("recall-next-date")).toContainText(/\d{4}-\d{2}-\d{2}/);
    await expect(page.getByTestId("recall-next-audio")).toHaveCount(1);
    const nextState = await page.getByTestId("recall-next-audio").evaluate((el) => (el as HTMLAudioElement).src);
    expect(nextState).toContain("/pages/_shared/audio/next-");
    await page.getByRole("button", { name: "Back to the page" }).click();
    expect(external).toEqual([]);
  });
}
