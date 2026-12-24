import { test as base, expect } from "@playwright/test";
export { devices } from "@playwright/test";
export type { Page } from "@playwright/test";

// Headless browsers have no audio output: drive a deterministic media clock on HTMLMediaElement.
const MEDIA_CLOCK = () => {
  const proto = HTMLMediaElement.prototype;
  const originalPlay = proto.play;
  const originalPause = proto.pause;
  const sources = new WeakMap<object, string>();
  const state = new WeakMap<object, { t: number; playing: boolean; timer: number | null }>();
  const originalRemove = Element.prototype.removeAttribute;
  Element.prototype.removeAttribute = function removeAttribute(name: string) {
    if (name === "src" && this instanceof HTMLMediaElement) sources.delete(this);
    return originalRemove.call(this, name);
  };
  Object.defineProperty(proto, "src", {
    configurable: true,
    get(this: object) { return sources.get(this) ?? ""; },
    set(this: object, value: unknown) {
      sources.set(this, String(value));
      const s = state.get(this);
      if (s) s.t = 0;
    },
  });
  Object.defineProperty(proto, "load", { configurable: true, writable: true, value() {} });
  Object.defineProperty(proto, "duration", { configurable: true, get() { return 2; } });
  Object.defineProperty(proto, "readyState", { configurable: true, get() { return 4; } });
  const entry = (el: object) => {
    let s = state.get(el);
    if (!s) { s = { t: 0, playing: false, timer: null }; state.set(el, s); }
    return s;
  };
  Object.defineProperty(proto, "currentTime", {
    configurable: true,
    get(this: object) { return entry(this).t; },
    set(this: object, value: number) { entry(this).t = Math.max(0, Number(value) || 0); (this as unknown as EventTarget).dispatchEvent(new Event("timeupdate")); },
  });
  Object.defineProperty(proto, "paused", { configurable: true, get(this: object) { return !entry(this).playing; } });
  Object.defineProperty(proto, "play", {
    configurable: true,
    writable: true,
    value(this: HTMLMediaElement) {
      try {
        const s = entry(this);
        if (s.playing) return Promise.resolve();
        s.playing = true;
        this.dispatchEvent(new Event("play"));
        this.dispatchEvent(new Event("timeupdate"));
        s.timer = window.setInterval(() => {
          if (!s.playing) return;
          s.t = Math.min(2, s.t + 0.75);
          this.dispatchEvent(new Event("timeupdate"));
          if (s.t >= 2) {
            s.playing = false;
            if (s.timer !== null) window.clearInterval(s.timer);
            s.timer = null;
            this.dispatchEvent(new Event("ended"));
          }
        }, 150);
        return Promise.resolve();
      } catch {
        return originalPlay.call(this);
      }
    },
  });
  Object.defineProperty(proto, "pause", {
    configurable: true,
    writable: true,
    value(this: HTMLMediaElement) {
      const s = state.get(this);
      if (s?.playing) {
        s.playing = false;
        if (s.timer !== null) window.clearInterval(s.timer);
        s.timer = null;
        this.dispatchEvent(new Event("pause"));
        return;
      }
      return originalPause.call(this);
    },
  });
};

export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    let h = 0;
    for (const ch of testInfo.testId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const ip = `10.${(h % 200) + 1}.${((h >> 8) % 250) + 1}.${((h >> 16) % 250) + 2}`;
    await page.setExtraHTTPHeaders({ "x-forwarded-for": ip, "cf-connecting-ip": ip });
    await page.addInitScript(MEDIA_CLOCK);
    await use(page);
  },
});

export { expect };
