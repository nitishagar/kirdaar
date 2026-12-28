import { test, expect } from "./fixtures";
import { installFakeMic, tap } from "./util";
import { execFileSync } from "node:child_process";
import path from "node:path";

test.describe("recall and due card", () => {
  test("first visit has no due card; a due item greets on landing and answering shows the next date", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("app-title")).toBeVisible();
    await expect(page.getByTestId("due-card")).toHaveCount(0);
    const profile = await page.evaluate(async () => (await fetch("/api/profile")).json() as Promise<{ id: string }>);
    const answer = await page.evaluate(async () => (await fetch("/api/recall/answer", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ storyId: "idgah", itemId: "idgah-q1", optionIndex: 0, preview: false }),
    })).json());
    expect(answer.written).toBe(true);
    const root = path.resolve(import.meta.dirname, "../..");
    execFileSync(path.join(root, "node_modules/.bin/wrangler"), [
      "d1", "execute", "DB", "--local", "--config", "wrangler.jsonc", "--persist-to", ".wrangler/state",
      "--command", `UPDATE recall SET due_at = 0 WHERE profile_id = '${profile.id}'`,
    ], { cwd: root, stdio: "ignore" });
    await page.goto("/");
    await expect(page.getByTestId("due-card")).toBeVisible();
    await expect(page.getByTestId("due-card")).toContainText("चिमटा");
    await page.getByTestId("due-answer").click();
    await expect(page).toHaveURL(/\/read\/idgah\?recall=1$/);
    await expect(page.getByTestId("recall-modal")).toBeVisible();
    await page.getByTestId("recall-option-0").click();
    await page.getByTestId("recall-submit").click();
    await expect(page.getByTestId("recall-next-date")).toContainText(/\d{4}-\d{2}-\d{2}/);
    await expect(page.getByTestId("recall-next-audio")).toHaveCount(1);
    await page.getByRole("button", { name: "Back to the page" }).click();
    await page.goto("/");
    await expect(page.getByTestId("due-card")).toHaveCount(0);
  });

  test("the story stays quiet behind the question and carries on when it closes", async ({ page }) => {
    const storyPaused = () => page.getByTestId("player-audio").evaluate((a) => (a as HTMLAudioElement).paused);
    await page.goto("/read/idgah?recall=1");
    await expect(page.getByTestId("recall-question")).toBeVisible();
    for (let i = 0; i < 12; i++) { expect(await storyPaused()).toBe(true); await page.waitForTimeout(100); }
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("recall-modal")).toHaveCount(0);
    await expect.poll(storyPaused).toBe(false);
    await page.getByTestId("menu-button").click();
    await page.getByTestId("menu-recall").click();
    await expect(page.getByTestId("recall-question")).toBeVisible();
    await expect.poll(storyPaused).toBe(true);
  });

  test("voice answer shows its transcript and the privacy notice before the mic", async ({ page }) => {
    await installFakeMic(page);
    let sttUrl = "";
    await page.route("**/api/stt**", (route) => {
      sttUrl = route.request().url();
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript: "चिमटा" }) });
    });
    await page.goto("/read/idgah");
    await tap(page, "menu-button");
    await tap(page, "menu-recall");
    await expect(page.getByTestId("recall-privacy-sentence")).toContainText("When you read aloud");
    await tap(page, "recall-voice");
    await tap(page, "recall-voice");
    await expect(page.getByTestId("recall-answer")).toBeVisible();
    await expect(page.getByTestId("recall-answer")).toHaveValue("चिमटा");
    expect(sttUrl).toContain("for=answer");
    await expect(page.getByTestId("recall-tidied")).toHaveText("We tidied what you said. Change anything we got wrong.");
    await expect(page.getByTestId("recall-privacy-sentence")).toContainText("An answer in your own words is sent to Sarvam");
    await page.getByTestId("recall-answer").fill("दादी का हाथ रोटी बनाते समय जल जाता था");
    await expect(page.getByTestId("recall-tidied")).toHaveCount(0);
    await page.getByTestId("recall-submit").click();
    await expect(page.getByTestId("recall-result")).toContainText("Well remembered");
  });

  test("Check my answer looks active only when an answer is ready, and the badge colour follows the grade", async ({ page }) => {
    let grade = 0;
    await page.route("**/api/recall/answer", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ grade, nextDueDate: "2027-01-01", intervalDays: 1, preview: false, written: false }) }));
    await page.goto("/read/idgah");
    await page.getByTestId("menu-button").click();
    await page.getByTestId("menu-recall").click();
    await expect(page.getByTestId("recall-question")).toBeVisible();
    const submit = page.getByTestId("recall-submit");
    const style = (locator: import("@playwright/test").Locator) => locator.evaluate((el) => { const s = getComputedStyle(el); return { bg: s.backgroundColor, color: s.color, shadow: s.boxShadow }; });
    await expect(submit).toBeDisabled();
    const off = await style(submit);
    await page.getByTestId("recall-option-0").click();
    await expect(submit).toBeEnabled();
    const on = await style(submit);
    expect(on.bg).not.toBe(off.bg);
    await page.getByTestId("recall-type-link").click();
    await page.getByTestId("recall-answer").fill("दादी की उँगलियाँ");
    await expect(submit).toBeEnabled();
    expect((await style(submit)).bg).toBe(on.bg);
    await submit.click();
    await expect(page.getByTestId("recall-result")).toContainText("Not quite");
    const neutral = await style(page.locator(".grade-badge"));
    await page.getByRole("button", { name: "Next question" }).click();
    await page.getByTestId("recall-option-0").click();
    grade = 2;
    await submit.click();
    await expect(page.getByTestId("recall-result")).toContainText("Nearly there");
    const amber = await style(page.locator(".grade-badge"));
    expect(amber.bg).not.toBe(neutral.bg);
    await page.getByRole("button", { name: "Next question" }).click();
    await page.getByTestId("recall-option-0").click();
    grade = 3;
    await submit.click();
    await expect(page.getByTestId("recall-result")).toContainText("Well remembered");
    const green = await style(page.locator(".grade-badge"));
    expect(green.bg).not.toBe(amber.bg);
    expect(green.bg).not.toBe(neutral.bg);
  });

  test("preview writes nothing; a real answer saves a date that survives reload", async ({ page }) => {
    await page.goto("/read/idgah");
    await page.getByTestId("menu-button").click();
    await page.getByTestId("menu-recall").click();
    await expect(page.getByTestId("recall-question")).toBeVisible();
    await expect(page.getByTestId("recall-preview")).not.toBeChecked();
    await page.getByTestId("recall-option-0").click();
    await page.getByTestId("recall-preview").check();
    await page.getByTestId("recall-submit").click();
    await expect(page.getByTestId("recall-result")).toContainText("Just trying it");
    await expect(page.getByTestId("recall-result")).toContainText("You remembered all of it");
    await page.getByRole("button", { name: "Back to the page" }).click();
    await page.reload();
    await page.getByTestId("menu-button").click();
    await page.getByTestId("menu-recall").click();
    await expect(page.getByTestId("recall-question")).toBeVisible();
    await expect(page.getByTestId("recall-scheduled")).toHaveCount(0);
    await page.getByTestId("recall-option-0").click();
    await page.getByTestId("recall-submit").click();
    await expect(page.getByTestId("recall-result")).toContainText("Saved to your reading schedule");
    await page.getByRole("button", { name: "Back to the page" }).click();
    await page.reload();
    await page.getByTestId("menu-button").click();
    await page.getByTestId("menu-recall").click();
    await expect(page.getByTestId("recall-scheduled")).toContainText(/\d{4}-\d{2}-\d{2}/);
  });
});
