import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { answerOrder } from "../../src/reading/recall";
import type { PageArtifact } from "../../src/shared/contracts";

const root = path.resolve(import.meta.dirname, "../..");
const stories = ["idgah", "kabuliwala", "kalki"];

function manifest(story: string): PageArtifact {
  return JSON.parse(fs.readFileSync(path.join(root, "public/pages", story, "manifest.json"), "utf8")) as PageArtifact;
}

describe("recall answer order", () => {
  for (const story of stories) {
    it(`${story}: every question keeps a stable order and the right answer moves around`, () => {
      const places = new Set<number>();
      for (const question of manifest(story).recall) {
        const order = answerOrder(question.id, question.options.length);
        expect([...order].sort((a, b) => a - b)).toEqual(question.options.map((_, i) => i));
        expect(answerOrder(question.id, question.options.length)).toEqual(order);
        const right = question.options.findIndex((option) => option.grade === 3);
        places.add(order.indexOf(right));
      }
      expect(places.size).toBeGreaterThanOrEqual(2);
    });
  }

  it("no place holds the right answer more than four times out of nine", () => {
    const counts = [0, 0, 0];
    let total = 0;
    for (const story of stories) {
      for (const question of manifest(story).recall) {
        const order = answerOrder(question.id, question.options.length);
        const right = question.options.findIndex((option) => option.grade === 3);
        counts[order.indexOf(right)]++;
        total++;
      }
    }
    expect(total).toBe(9);
    expect(Math.max(...counts)).toBeLessThanOrEqual(4);
  });
});
