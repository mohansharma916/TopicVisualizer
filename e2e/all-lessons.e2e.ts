import { expect, test } from "@playwright/test";
import { lessonPath } from "../lib/lesson";
import { lessons } from "../lib/lessons";

for (const lesson of lessons) {
  test(`${lesson.title}: every step, then the learner's own values`, async ({ page }, { project }) => {
    // Chrome plays every animation. The others check the same steps without waiting for them.
    if (project.name !== "chrome") await page.emulateMedia({ reducedMotion: "reduce" });
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });

    await page.goto(lessonPath(lesson));
    const player = page.getByRole("region", { name: `${lesson.title}, interactive lesson` });
    const button = (name: string) => player.getByRole("button", { name, exact: true });
    const code = player.getByRole("list", { name: "Pseudocode" });
    const isWide = page.viewportSize()!.width > 960;
    const buttonTops = new Set<number>();
    for (const [i, step] of lesson.steps.entries()) {
      await expect(player.getByRole("heading", { name: step.title, exact: true })).toBeVisible();
      await expect(code.locator("[aria-current]")).toHaveText((step.lines ?? []).map((line) => lesson.code[line]));
      await expect.poll(() => player.locator("[data-layer=blocks] > g").count()).toBe(
        step.scene.entities.filter((e) => e.kind === "block").length,
      );
      buttonTops.add(Math.round((await button("Back").boundingBox())!.y));
      if (i < lesson.steps.length - 1) await button(`Next: ${lesson.steps[i + 1].title}`).click();
    }
    // On wide screens the buttons stay put from step to step, and no code is cut off.
    if (isWide) expect(buttonTops.size, `button positions: ${[...buttonTops]}`).toBe(1);
    if (isWide) expect(await code.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

    if (lesson.input?.[0].range) {
      // A slider changes the numbers of the step at once, and Reset brings them back.
      const slider = player.getByRole("slider").first();
      const { max, value } = { ...lesson.input[0].range, value: lesson.input[0].value };
      await slider.fill(String(max));
      await expect(player.getByRole("group", { name: "Change the circuit" }).getByRole("status").first()).toContainText(String(max));
      await expect(player.getByText(`Step ${lesson.steps.length} of`)).toBeVisible();
      await button("Reset").click();
      await expect(slider).toHaveValue(value);
    } else if (lesson.input) {
      await button("Show the steps").click();
      await expect(player.getByText(/^Step 1 of/)).toBeVisible();
      await expect(player.getByRole("alert")).toBeEmpty();
      const last = player.getByRole("link", { name: /^Step \d+:/ }).last();
      await last.click();
      await expect(last).toHaveAttribute("aria-current", "step");
      await button("Return to the lesson").click();
      await expect(player.getByRole("heading", { name: lesson.steps[0].title, exact: true })).toBeVisible();
    }
    expect(problems).toEqual([]);
  });
}
