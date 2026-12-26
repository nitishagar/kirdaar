import { test, expect } from "./fixtures";

test("a wrong story address says so in plain words and leads back to the plays", async ({ page }) => {
  for (const [address, box, words] of [
    ["/read/ponniyin-selvan", "stage-error", "We can't find that story."],
    ["/read/%E0%A4", "stage-error", "We can't find that story."],
    ["/read/live", "stage-error", "Photograph it again"],
    ["/readon/ponniyin-selvan", "readon-error", "We can't find that story."],
  ]) {
    await page.goto(address);
    await expect(page.getByTestId(box)).toContainText(words);
    await expect(page.getByTestId(box)).not.toContainText("token");
  }
  await page.goto("/read/ponniyin-selvan");
  await page.getByTestId("stage-error").getByRole("button").click();
  await expect(page.getByTestId("story-idgah")).toBeVisible();
});
