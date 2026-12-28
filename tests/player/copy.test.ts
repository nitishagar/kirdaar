import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { Landing } from "../../src/player/Landing";
import { InfoPage } from "../../src/player/InfoPage";
import { Upload } from "../../src/player/Upload";
import { StoryLines } from "../../src/player/Reader";
import { Performance } from "../../src/player/Performance";
import { RecallModal } from "../../src/player/RecallModal";
import { YourTurn } from "../../src/player/YourTurn";
import { Menu } from "../../src/player/Menu";
import { BANNED_READING_COPY, PRIVACY_SENTENCE, PRODUCT_NAMES, PROVIDER_LINE } from "../../src/player/copy";

const root = path.resolve(import.meta.dirname, "../..");
const fixture = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/pages/idgah/manifest.json"), "utf8"));
const decode = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const readingFlow = decode([
  renderToStaticMarkup(createElement(Landing, { navigate: () => undefined })),
  renderToStaticMarkup(createElement(Upload, { navigate: () => undefined })),
  renderToStaticMarkup(createElement(YourTurn, { busy: false, checking: false, recording: false, feedback: "", onReadAloud: () => undefined, onHearFirst: () => undefined, onTapContinue: () => undefined })),
  renderToStaticMarkup(createElement(Menu, { open: true, onClose: () => undefined, artifact: fixture, level: "whole-page", onLevel: () => undefined, meaning: true, onMeaning: () => undefined, onRecall: () => undefined, onNavigate: () => undefined })),
  renderToStaticMarkup(createElement(StoryLines, { segments: fixture.segments, current: 2, activeWord: 0, showMeaning: true, readerRole: fixture.readerRole, awaitingTurn: true, onPick: () => undefined })),
  renderToStaticMarkup(createElement(Performance, { artifact: fixture, recordings: new Map(), linesReadAloud: 1, midway: false, onBack: () => undefined, onReadOn: () => undefined, onShelf: () => undefined })),
  renderToStaticMarkup(createElement(RecallModal, { storyId: "idgah", langCode: "hi-IN", onClose: () => undefined })),
  renderToStaticMarkup(createElement(InfoPage, { kind: "privacy", navigate: () => undefined })),
  renderToStaticMarkup(createElement(InfoPage, { kind: "credits", navigate: () => undefined })),
].join("\n"));

function escape(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
const visibleText = readingFlow.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

describe("reading-flow copy discipline", () => {
  it("has no banned builder phrases and no product names in the reading flow", () => {
    for (const phrase of BANNED_READING_COPY) {
      const re = /^credit$/i.test(phrase) ? /\bcredit\b/i : new RegExp(escape(phrase), "i");
      expect(re.test(visibleText), `banned phrase: ${phrase}`).toBe(false);
    }
    for (const name of PRODUCT_NAMES) {
      expect(new RegExp(`\\b${escape(name)}\\b`, "i").test(visibleText), `product name: ${name}`).toBe(false);
    }
  });
  it("carries the approved privacy sentence and the single provider line on landing", () => {
    const landing = decode(renderToStaticMarkup(createElement(Landing, { navigate: () => undefined })));
    expect(landing).toContain(PRIVACY_SENTENCE);
    expect(landing).toContain(PROVIDER_LINE);
    expect(landing).not.toMatch(/never leave/i);
  });
  it("/how-it-works names every Sarvam product", () => {
    const how = decode(renderToStaticMarkup(createElement(InfoPage, { kind: "how-it-works", navigate: () => undefined })));
    for (const name of PRODUCT_NAMES) expect(how).toContain(name);
    expect(how).toContain(PROVIDER_LINE);
  });
  it("how-it-works shows one plain row per tool in order", () => {
    const how = decode(renderToStaticMarkup(createElement(InfoPage, { kind: "how-it-works", navigate: () => undefined })));
    const rows: Array<[string, string]> = [
      ["Vision", "reads your page"],
      ["105B", "works out who says each line"],
      ["Bulbul", "gives each character a voice"],
      ["Saaras", "hears you read and times the words"],
      ["Dictate", "tidies a spoken answer"],
      ["Prism", "judges what your answer means"],
      ["Mayura", "writes the English meanings"],
    ];
    let last = -1;
    for (const [name, text] of rows) {
      const at = how.indexOf(`data-testid="product-${name}"`);
      expect(at, name).toBeGreaterThan(last);
      last = at;
      const end = how.indexOf("</li>", at);
      expect(how.slice(at, end)).toContain(text);
    }
  });
});
