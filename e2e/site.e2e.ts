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

test("pages do not carry the list of the search, and a failed one can be tried again", async ({ page }) => {
  // With 293 lessons this list made up a third of the site, which was then too large for its host.
  // A page may have its own search words, but not those of a lesson that has nothing to do with it.
  const words = JSON.stringify(lessons.at(-1)!.keywords);
  expect(await (await page.request.get("/lessons.json")).text()).toContain(words);
  expect(await (await page.request.get(path)).text()).not.toContain(words.replaceAll('"', String.raw`\"`));
  let calls = 0;
  await page.route("**/lessons.json", (route) => (++calls === 1 ? route.abort() : route.continue()));
  await page.goto("/");
  await page.getByRole("button", { name: "Find a lesson" }).click();
  await expect(search(page).getByRole("status")).toContainText("could not be loaded");
  problems = []; // the browser reports the request that we stopped
  await search(page).getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Find a lesson" }).click();
  await expect(search(page).getByRole("link")).toHaveCount(lessons.length);
});

test("typing and arrow keys in search do not move the lesson behind it", async ({ page }) => {
  await page.goto(`${path}#step-3`);
  await page.getByRole("button", { name: "Find a lesson" }).click();
  await expect(search(page).getByRole("link").first()).toBeVisible();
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
  await player.getByRole("button", { name: /^Next: / }).click();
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
  expect(Object.keys(saved)).toEqual([first.slug]);
  expect(saved[first.slug].done).toBe(true);

  await page.goto("/");
  await expect(page.getByRole("link", { name: `Start with ${second.title}` })).toBeVisible();
  await expect(page.getByRole("main").getByText("Finished", { exact: true })).toHaveCount(1);
});

test("every page fits the screen and has its own title, one heading and a share image", async ({ page, request }) => {
  const titles = new Set<string>();
  const paths = ["/", "/practice", "/compare", "/cheatsheets", "/algorithms", path, "/cheatsheets/big-o", "/cheatsheets/system-design-numbers", "/compare/tcp-vs-udp", "/practice/algorithms"];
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

test("the lands on the home page play once around and can be paused", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.clock.runFor(20_000);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  for (let i = 0; i < 30; i++) await page.clock.runFor(2_000);
  await expect(page.getByRole("button", { name: "Play again" })).toBeVisible();
});

test("a land someone points at plays and opens its subject", async ({ page, isMobile }) => {
  await page.goto("/");
  const land = page.getByRole("link", { name: `Networking ${lessons.filter((l) => l.subject === "networking").length} lessons` });
  if (!isMobile) {
    // The neighbours are drawn later, and must not cover the sign of a land that has come up.
    await land.locator("strong").hover();
    await expect(page.getByText("A phone and a server greet each other")).toBeVisible();
    await expect(land).toHaveAttribute("data-playing");
  }
  await land.locator("strong").click();
  await expect(page.getByRole("heading", { level: 1, name: /Networking/ })).toBeVisible();
});

test("the course panel opens folders, shows progress, follows the lesson and folds away", async ({ page, isMobile }) => {
  test.skip(isMobile, "wide screens only");
  await page.goto(path);
  const panel = page.getByRole("navigation", { name: "Course" });
  const inFirst = lessons.filter((l) => l.subject === first.subject).length;
  await expect(panel.getByRole("link")).toHaveCount(inFirst);
  await expect(panel.locator("[aria-current=page]")).toHaveText(first.title);

  await panel.locator("summary", { hasText: "Networking" }).click();
  await panel.getByRole("link", { name: "DNS", exact: true }).click();
  await expect(page).toHaveURL(/networking\/dns$/);
  await expect(panel.locator("[aria-current=page]")).toHaveText("DNS");
  // The first folder is still open, because the panel stays while the lesson changes.
  await expect(panel.getByRole("link", { name: second.title })).toBeVisible();
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "0");
  await page.getByRole("link", { name: /^Step \d+:/ }).last().click();
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "1");
  await expect(panel.getByRole("link", { name: /DNS \(finished\)/ })).toBeVisible();

  await panel.getByRole("button", { name: "Hide the lessons" }).click();
  await expect(panel.getByRole("link")).toHaveCount(0);
  await panel.getByRole("button", { name: "Show the lessons" }).click();
  await expect(panel.locator("[aria-current=page]")).toHaveText(/DNS/);
});

test("on a phone the menu holds the same course and the parts of the site", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phones only");
  await page.goto(path);
  const menu = page.getByRole("dialog", { name: "Menu" });
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(menu.getByRole("link", { name: "Cheat sheets" })).toBeVisible();
  await menu.getByRole("link", { name: second.title }).click();
  await expect(page).toHaveURL(new RegExp(`${second.slug}$`));
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  await menu.getByRole("link", { name: "Practice" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Practice" })).toBeVisible();
});

test("a machine in the picture says what it does, and traffic can be held still", async ({ page }) => {
  await page.goto("/system-design/load-balancing#step-4");
  const player = page.getByRole("region", { name: /interactive lesson/ });
  await player.locator("[data-id=balancer]").click();
  await expect(player.getByRole("button", { name: "Load balancer" })).toHaveAttribute("aria-pressed", "true");
  await expect(player.getByText("Gives each request to one of the servers")).toBeVisible();
  await player.getByRole("button", { name: "Traffic" }).click();
  await expect(player.getByText("Gives each request")).toBeHidden();
  const states = () => player.locator("[data-flow] > polyline").evaluateAll((lines) => [...new Set(lines.flatMap((line) => line.getAnimations().map((a) => a.playState)))]);
  expect(await states()).toEqual(["paused"]);
  await player.getByRole("button", { name: "Traffic" }).click();
  expect(await states()).toEqual(["running"]);
});

test("a live system: the learner stops servers, and lines grow until they are started again", async ({ page }) => {
  await page.goto("/system-design/load-balancing#step-4");
  const player = page.getByRole("region", { name: /interactive lesson/ });
  const button = (name: string | RegExp) => player.getByRole("button", { name, exact: true });
  const waiting = async () => Number(await player.locator("dt", { hasText: "Waiting" }).locator("+ dd").textContent());
  await button("Live").click();
  await expect(player.getByRole("heading", { name: "Three servers, room to spare" })).toBeVisible();
  await player.locator("[data-id=s1]").click();
  await expect(button("Start server 2")).toBeVisible();
  await expect(player.getByRole("heading", { name: "The balancer does not know yet" })).toBeVisible();
  await expect(player.getByRole("heading", { name: "The lines grow" })).toBeVisible({ timeout: 10_000 });
  await expect(player.locator("[data-id=line0-1]")).toBeVisible({ timeout: 10_000 });

  // Pausing holds everything still.
  await button("Pause").click();
  await page.waitForTimeout(1000);
  const held = await waiting();
  expect(held).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  expect(await waiting()).toBe(held);

  await button("Start server 2").click();
  await button("Play").click();
  await expect(player.getByRole("heading", { name: "The lines get shorter" })).toBeVisible({ timeout: 10_000 });
  await button("Return to step 4").click();
  await expect(player.getByText("Step 4 of")).toBeVisible();
  await expect(player.getByRole("heading", { name: "Put a load balancer in front" })).toBeVisible();
});
