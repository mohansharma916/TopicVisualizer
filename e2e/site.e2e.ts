import { expect, test, type Page } from "@playwright/test";
import { lessons } from "../lib/lessons";

const [first, second] = lessons;
const path = `/${first.subject}/${first.slug}`;
const last = first.steps.length;
const search = (page: Page) => page.getByRole("dialog", { name: "Find a lesson" });

let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
});
test.afterEach(() => expect(problems).toEqual([]));

test("search opens with the keyboard, narrows down and opens a lesson", async ({ page }) => {
  await page.goto("/");
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(search(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(search(page).getByRole("link")).toHaveCount(lessons.length);
  await expect(page.getByRole("searchbox")).toBeFocused();
  await page.keyboard.type("zebra");
  await expect(search(page).getByRole("status")).toContainText("No lesson matches");
  await page.getByRole("searchbox").fill("two point");
  await expect(search(page).getByRole("link").first()).toContainText("Two Pointers");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/two-pointers$/);
  await expect(search(page)).toBeHidden();
});

test("typing and arrow keys in search do not move the lesson behind it", async ({ page }) => {
  await page.goto(`${path}#step-3`);
  await page.getByRole("button", { name: /lesson/i }).first().click();
  await page.keyboard.press("ArrowDown");
  await expect(search(page).getByRole("link").first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("searchbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search(page)).toBeHidden();
  await expect(page).toHaveURL(/#step-3$/);
});

test("a learner can continue where they left off, finish, and go to the next lesson", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: `Start with ${first.title}` }).click();
  const player = page.getByRole("region", { name: /interactive lesson/ });
  await player.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/#step-2$/);

  await page.goto("/");
  await page.getByRole("link", { name: `Continue ${first.title}` }).click();
  await expect(player.getByRole("heading", { name: first.steps[1].title, exact: true })).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await player.getByRole("link", { name: new RegExp(`^Step ${last}:`) }).click();
  await player.getByRole("link", { name: `Next lesson: ${second.title}` }).click();
  await expect(player.getByRole("heading", { name: second.steps[0].title, exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${second.slug}$`));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("progress")!));
  expect(Object.keys(saved)).toEqual([path]);
  expect(saved[path].done).toBe(true);

  await page.goto("/");
  await expect(page.getByRole("link", { name: `Start with ${second.title}` })).toBeVisible();
  await expect(page.getByRole("main").getByText("Finished", { exact: true })).toHaveCount(1);
});

test("every page fits the screen and has its own title, one heading and a share image", async ({ page, request }) => {
  const titles = new Set<string>();
  const paths = ["/", "/algorithms", path, "/cheatsheets/big-o", "/cheatsheets/system-design-numbers", "/compare/tcp-vs-udp", "/practice/algorithms"];
  for (const address of paths) {
    await page.goto(address);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), address).toBe(true);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator("link[rel=canonical]")).toHaveCount(1);
    titles.add(await page.title());
    const image = await page.locator("meta[property='og:image']").getAttribute("content");
    expect((await request.get(new URL(image!).pathname)).headers()["content-type"], address).toBe("image/png");
  }
  expect(titles.size).toBe(paths.length);
});

test("the home page scene plays once and can be paused", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.clock.runFor(20_000);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  for (let i = 0; i < 6; i++) await page.clock.runFor(2_000);
  await expect(page.getByRole("button", { name: "Play again" })).toBeVisible();
});

test("wide screens list the lessons beside the player", async ({ page, isMobile }) => {
  test.skip(isMobile, "wide screens only");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(path);
  const list = page.getByRole("navigation", { name: "Algorithms lessons" });
  await expect(list.getByRole("link")).toHaveCount(lessons.filter((l) => l.subject === first.subject).length);
  await expect(list.locator("[aria-current=page]")).toContainText(first.title);
});
