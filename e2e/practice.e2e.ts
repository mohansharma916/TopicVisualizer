import { expect, test } from "@playwright/test";

test("a lesson asks what comes next, explains the answer, and moves on without it", async ({ page }) => {
  await page.goto("/algorithms/binary-search#step-3");
  const player = page.getByRole("region", { name: "Binary Search, interactive lesson" });
  const question = player.getByRole("region", { name: /What can you ignore/ });
  await question.getByRole("button", { name: "Only 23 itself" }).click();
  await expect(question.getByRole("status")).toHaveText("Not quite. Try another answer.");
  await question.getByRole("button", { name: "Everything up to 23" }).click();
  await expect(question.getByRole("status")).toContainText("Right. The list is sorted");
  await page.keyboard.press("ArrowRight");
  await expect(player.getByText("Step 4 of")).toBeVisible();
  await expect(question).toBeHidden();
});

test("the practice page counts first tries and keeps solutions closed", async ({ page }) => {
  await page.goto("/practice/algorithms");
  const question = (name: RegExp) => page.getByRole("region", { name });
  await question(/million sorted names/).getByRole("button", { name: "20", exact: true }).click();
  await question(/every bracket is closed/).getByRole("button", { name: "A queue" }).click();
  await question(/every bracket is closed/).getByRole("button", { name: "A stack" }).click();
  await expect(page.getByText("1 of 2 right at the first try")).toBeVisible();
  const solution = page.getByText("Slide a window over the word");
  await expect(solution).toBeHidden();
  await page.getByText("Show a solution").first().click();
  await expect(solution).toBeVisible();
});

test("a lesson works in a frame on another page, without the site around it", async ({ page, baseURL }) => {
  await page.goto("/algorithms/stack");
  const line = await page.getByText(/^<iframe/).textContent();
  const src = new URL(/src="([^"]+)"/.exec(line!)![1]).pathname;
  await page.route("**/other-site", (route) => route.fulfill({ contentType: "text/html", body: `<meta name="viewport" content="width=device-width"><h1>My class</h1><iframe src="${baseURL}${src}" width="100%" height="760"></iframe>` }));
  await page.goto("/other-site");
  const frame = page.frameLocator("iframe");
  await expect(frame.getByRole("banner")).toBeHidden();
  await frame.getByRole("button", { name: "Next", exact: true }).click();
  await expect(frame.getByText("Step 2 of")).toBeVisible();
  await expect(frame.getByRole("link", { name: "Stack on TopicVisualizer" })).toHaveAttribute("target", "_blank");
  expect(await page.evaluate(() => localStorage.getItem("progress"))).toBeNull();
});
