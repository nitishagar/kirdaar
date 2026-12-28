import { test, expect } from "./fixtures";
import { tap } from "./util";

async function overflow(page: import("@playwright/test").Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function smallTargets(page: import("@playwright/test").Page): Promise<Array<{ tag: string; label: string; w: number; h: number }>> {
  return page.evaluate(() => {
    const els = Array.from(document.querySelectorAll("button, a, select, input:not([type=checkbox]), [role=button]"));
    const bad: Array<{ tag: string; label: string; w: number; h: number }> = [];
    for (const el of els) {
      const node = el as HTMLElement;
      if (node.closest("[hidden]")) continue;
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (node.classList.contains("inline")) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      // Inline links inside running prose are exempt.
      const inlineProse = node.tagName === "A" && node.closest("p, li, dd, .fine-print, .small");
      if (inlineProse) continue;
      if (rect.width < 44 || rect.height < 44) {
        bad.push({ tag: node.tagName, label: (node.getAttribute("aria-label") || node.textContent || "").trim().slice(0, 40), w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    }
    return bad;
  });
}

test.describe("layout and targets", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("landing has no horizontal overflow at 360, hero art is disjoint from title and CTA, tap targets are at least 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/");
    await expect(page.getByTestId("hero")).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    const boxes = await page.evaluate(() => {
      const rect = (sel: string) => { const el = document.querySelector(sel); return el ? el.getBoundingClientRect().toJSON() : null; };
      return { art: rect('[data-testid="hero-art"]'), title: rect('[data-testid="hero"] h1'), cta: rect('[data-testid="story-idgah"]') };
    });
    expect(boxes.art && boxes.title && boxes.cta).toBeTruthy();
    const overlap = (a: DOMRect, b: DOMRect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    expect(overlap(boxes.art, boxes.title)).toBe(0);
    expect(overlap(boxes.art, boxes.cta)).toBe(0);
    const small = await smallTargets(page);
    expect(small).toEqual([]);
  });

  test("first screen puts the promise above the hero and keeps Enter the play on screen at 360x640", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");
    await expect(page.getByTestId("hero")).toBeVisible();
    await expect(page.getByTestId("due-card")).toHaveCount(0);
    const promise = page.getByTestId("promise");
    await expect(promise).toBeVisible();
    await expect(promise).toContainText("You're in the book.");
    await expect(promise).toContainText("Read one character's lines aloud. The others have voices already, and at the end you hear the whole scene with yours in it.");
    const info = await page.evaluate(() => {
      const rect = (sel: string) => { const el = document.querySelector(sel); return el ? el.getBoundingClientRect().toJSON() : null; };
      const promiseEl = document.querySelector('[data-testid="promise"]');
      const promiseTitle = promiseEl?.querySelector(".promise-title");
      const h1 = document.querySelector("h1");
      const headings = Array.from(document.querySelectorAll("h1,h2,h3,h4,h5,h6")).map((h) => Number(h.tagName.slice(1)));
      return {
        promise: rect('[data-testid="promise"]'), topbar: rect(".topbar"), hero: rect('[data-testid="hero"]'),
        cta: rect('[data-testid="story-idgah"]'), tiny: rect(".hero .tiny"),
        promiseSize: promiseTitle ? parseFloat(getComputedStyle(promiseTitle).fontSize) : 0,
        h1Size: h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0,
        h1Count: document.querySelectorAll("h1").length, headings, viewport: innerHeight,
      };
    });
    expect(info.promise && info.topbar && info.hero && info.cta && info.tiny).toBeTruthy();
    expect(info.promise!.top).toBeGreaterThanOrEqual(info.topbar!.bottom - 1);
    expect(info.promise!.bottom).toBeLessThanOrEqual(info.hero!.top + 1);
    expect(info.promiseSize).toBeGreaterThan(0);
    expect(info.promiseSize).toBeLessThan(info.h1Size);
    expect(info.cta!.bottom).toBeLessThanOrEqual(info.viewport);
    expect(info.tiny!.bottom).toBeLessThanOrEqual(info.viewport);
    expect(info.h1Count).toBe(1);
    expect(info.headings[0]).toBe(1);
    for (let i = 1; i < info.headings.length; i++) {
      expect(info.headings[i] - info.headings[i - 1]).toBeLessThanOrEqual(1);
      expect(info.headings[i] - info.headings[i - 1]).toBeGreaterThanOrEqual(0);
    }
  });

  test("stage, upload, recall and info screens have no overflow at 360 and tap targets >= 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const check = async (path: string, setup?: () => Promise<void>) => {
      await page.goto(path);
      if (setup) await setup();
      await page.waitForTimeout(150);
      expect(await overflow(page), `overflow on ${path}`).toBeLessThanOrEqual(1);
      expect(await smallTargets(page), `small targets on ${path}`).toEqual([]);
    };
    await check("/read/fixture");
    await check("/read/fixture", async () => { await tap(page, "my-turn"); await expect(page.getByTestId("your-turn")).toBeVisible(); });
    await check("/read/fixture", async () => { await tap(page, "menu-button"); await expect(page.getByTestId("menu")).toBeVisible(); });
    await check("/read/idgah", async () => { await tap(page, "menu-button"); await tap(page, "menu-recall"); await expect(page.getByTestId("recall-question")).toBeVisible(); });
    await check("/upload");
    await check("/readon/idgah");
    await check("/privacy");
    await check("/credits");
    await check("/how-it-works");
  });

  test("the longest line of every story fits at 390x844 with nothing overlapping", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const id of ["idgah", "kabuliwala", "kalki"]) {
      const m = await (await page.request.get(`/pages/${id}/manifest.json`)).json() as { segments: Array<{ id: number; text: string }> };
      let longest = m.segments[0];
      for (const seg of m.segments) if (Array.from(seg.text).length > Array.from(longest.text).length) longest = seg;
      await page.goto(`/read/${id}`);
      await page.getByTestId("reader").waitFor();
      for (let i = 0; i < m.segments.length * 4; i++) {
        const current = Number(await page.locator(".line.current").getAttribute("data-line"));
        if (current === longest.id) break;
        const clicked = await page.evaluate(() => {
          const turn = document.querySelector('[data-testid="tap-continue"]') as HTMLElement | null;
          if (turn) { turn.click(); return true; }
          document.querySelector('[data-testid="player-audio"]')?.dispatchEvent(new Event("ended"));
          return false;
        });
        void clicked;
        await page.waitForTimeout(25);
      }
      await expect(page.locator(".line.current")).toHaveAttribute("data-line", String(longest.id));
      expect(await overflow(page), `overflow ${id}`).toBeLessThanOrEqual(1);
      const boxes = await page.evaluate(() => {
        const rect = (el: Element | null) => el ? el.getBoundingClientRect().toJSON() : null;
        const cur = document.querySelector(".line.current");
        const meaning = document.querySelector(".line.current .meaning");
        const prev = document.querySelector(".line.past");
        const next = document.querySelector(".line.next");
        const stage = document.querySelector('[data-testid="stage"]');
        const title = document.querySelector(".small-brand");
        return { cur: rect(cur), meaning: rect(meaning), prev: rect(prev), next: rect(next), stage: rect(stage), titleOverflow: title ? title.scrollWidth - title.clientWidth : 0, textOverflow: cur ? (cur.querySelector(".line-text") as HTMLElement).scrollWidth - (cur.querySelector(".line-text") as HTMLElement).clientWidth : 0 };
      });
      const overlap = (a: DOMRect, b: DOMRect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      expect(boxes.cur && boxes.stage).toBeTruthy();
      expect(boxes.textOverflow, `text overflow ${id}`).toBeLessThanOrEqual(1);
      expect(boxes.titleOverflow, `title overflow ${id}`).toBeLessThanOrEqual(1);
      expect(boxes.cur.top).toBeGreaterThanOrEqual(boxes.stage.top - 1);
      expect(boxes.cur.bottom).toBeLessThanOrEqual(boxes.stage.bottom + 1);
      if (boxes.meaning) {
        expect(boxes.meaning.bottom).toBeLessThanOrEqual(boxes.stage.bottom + 1);
        if (boxes.next) expect(overlap(boxes.meaning, boxes.next)).toBe(0);
        if (boxes.prev) expect(overlap(boxes.meaning, boxes.prev)).toBe(0);
      }
      if (boxes.prev) expect(overlap(boxes.prev, boxes.cur)).toBe(0);
      if (boxes.next) expect(overlap(boxes.cur, boxes.next)).toBe(0);
    }
  });

  test("recall dialog takes focus on open", async ({ page }) => {
    await page.goto("/read/idgah");
    await tap(page, "menu-button");
    await tap(page, "menu-recall");
    await expect(page.getByTestId("recall-question")).toBeVisible();
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="recall-modal"]')))).toBe(true);
  });

  test("menus trap focus and close with Escape", async ({ page }) => {
    await page.goto("/read/fixture");
    await tap(page, "menu-button");
    await expect(page.getByTestId("menu")).toBeVisible();
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="menu"]')))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("menu")).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("menu-button");
  });

  test("Fraunces and script fonts load", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const checks = await page.evaluate(async () => {
      await document.fonts.load("600 30px Fraunces");
      await document.fonts.load("400 18px 'Noto Serif Devanagari'");
      return {
        fraunces: document.fonts.check("600 30px Fraunces"),
        devanagari: document.fonts.check("400 18px 'Noto Serif Devanagari'"),
      };
    });
    expect(checks.fraunces).toBe(true);
    expect(checks.devanagari).toBe(true);
  });
});
