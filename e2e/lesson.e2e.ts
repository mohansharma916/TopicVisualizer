import { expect, test, type Page } from "@playwright/test";
import { lesson } from "../content/algorithms/binary-search";

const path = "/algorithms/binary-search";
const { steps } = lesson;

const player = (page: Page) => page.getByRole("region", { name: "Binary Search, interactive lesson" });
const heading = (page: Page, name: string) => player(page).getByRole("heading", { name, exact: true });
const button = (page: Page, name: string) => player(page).getByRole("button", name === "Next" ? { name: /^Next: / } : { name, exact: true });
const onStep = (page: Page, index: number) => expect(heading(page, steps[index].title)).toBeVisible();

/** Block numbers as drawn, in list order, so a test can tell a finished scene from a broken one. */
const blockCount = (page: Page) => player(page).locator("[data-layer=blocks] > g").count();

let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
});
test.afterEach(() => expect(problems).toEqual([]));

test("a step link opens that step, and Back in the browser leaves the lesson", async ({ page }) => {
  await page.goto("/");
  await page.goto(`${path}#step-4`);
  await onStep(page, 3);
  await button(page, "Next").click();
  await expect(page).toHaveURL(/#step-5$/);
  await player(page).getByRole("link", { name: /^Step 8:/ }).click();
  await onStep(page, 7);
  await page.goBack();
  await expect(page).toHaveURL(/localhost:\d+\/$/);
});

test("a step number that does not exist opens the nearest one", async ({ page }) => {
  await page.goto(`${path}#step-99`);
  await onStep(page, steps.length - 1);
});

test("the keyboard moves through the lesson but leaves text fields alone", async ({ page }) => {
  await page.goto(path);
  await onStep(page, 0);
  await expect(async () => {
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(/#step-\d+$/, { timeout: 500 });
  }).toPass();
  await page.goto(`${path}#step-3`);
  await onStep(page, 2);
  await page.keyboard.press("ArrowRight");
  await onStep(page, 3);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await onStep(page, 1);
  await page.keyboard.press("r");
  await onStep(page, 1);
  await page.keyboard.press("Space");
  await onStep(page, 2);
  await expect(button(page, "Pause")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(button(page, "Play")).toBeVisible();
  await page.keyboard.press("ArrowLeft");

  await player(page).getByLabel("Number to find").fill("7");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Space");
  await onStep(page, 1);
  await expect(button(page, "Play")).toBeVisible();
});

test("Play moves at once, then by itself, and stops at the end", async ({ page }) => {
  await page.clock.install();
  await page.goto(`${path}#step-${steps.length - 2}`);
  await onStep(page, steps.length - 3);
  await button(page, "Play").click();
  await onStep(page, steps.length - 2);
  await expect(button(page, "Pause")).toBeVisible();
  await page.clock.runFor(15_000);
  await onStep(page, steps.length - 1);
  // From the end it starts over. Onto the last step, there is nothing left to wait for.
  await button(page, "Play").click();
  await onStep(page, 0);
  await button(page, "Pause").click();
  await page.goto(`${path}#step-${steps.length - 1}`);
  await onStep(page, steps.length - 2);
  await button(page, "Play").click();
  await onStep(page, steps.length - 1);
  await expect(button(page, "Play")).toBeVisible();
});

test("learners can search their own numbers and come back", async ({ page }) => {
  await page.goto(path);
  await player(page).getByLabel(/^Your numbers/).fill("9, 4, cat");
  await button(page, "Show the steps").click();
  await expect(player(page).getByRole("alert")).toContainText('"cat"');
  await onStep(page, 0);

  await player(page).getByLabel(/^Your numbers/).fill("9, 4, 300, 1");
  await player(page).getByLabel("Number to find").fill("9");
  await button(page, "Show the steps").click();
  await expect(heading(page, "Is 9 in your list?")).toBeVisible();
  await expect(player(page).getByRole("alert")).toBeEmpty();
  await expect.poll(() => player(page).locator("[data-layer=blocks] text").allTextContents()).toEqual(["1", "4", "9", "300"]);
  for (const title of ["Look in the middle", "4 is too small", "Found 9 in 2 looks"]) {
    await button(page, "Next").click();
    await expect(heading(page, title)).toBeVisible();
  }
  await button(page, "Return to the lesson").click();
  await onStep(page, 0);
});

test("Replay plays the step's animation again and ends where it was", async ({ page }) => {
  await page.goto(`${path}#step-4`);
  await onStep(page, 3);
  const range = () => player(page).locator("[data-id=range] polygon").getAttribute("points");
  const settled = async () => {
    let last = "";
    await expect.poll(async () => { const now = await range(); const same = now === last; last = now ?? ""; return same; }, { intervals: [300] }).toBe(true);
    return last;
  };
  const before = await settled();
  await button(page, "Speed 1×").click();
  await button(page, "Speed 2×").click();
  await button(page, "Replay").click();
  expect(await range()).not.toBe(before);
  await expect.poll(range).toBe(before);
});

test("a message travels to its machine, and back again with Back", async ({ page }) => {
  await page.goto("/system-design/how-a-request-travels#step-2");
  const region = page.getByRole("region", { name: /interactive lesson/ });
  const across = async () => (await region.locator("[data-id=lookup]").boundingBox())!.x;
  const settled = async () => {
    let last = NaN;
    await expect.poll(async () => { const now = await across(); const same = now === last; last = now; return same; }, { intervals: [300] }).toBe(true);
    return last;
  };
  const atResolver = await settled();
  await region.getByRole("button", { name: /^Next: / }).click();
  await expect.poll(across, { intervals: [50] }).toBeLessThan(atResolver - 20);
  const atPhone = await settled();
  expect(atPhone).toBeLessThan(atResolver - 30);
  await region.getByRole("button", { name: "Back", exact: true }).click();
  expect(await settled()).toBeCloseTo(atResolver, 0);
});

test("with reduced motion, steps change at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${path}#step-8`);
  await onStep(page, 7);
  await button(page, "Next").click();
  await onStep(page, 8);
  expect(await blockCount(page)).toBe(4);
});

test("the page fits the screen and Next is in reach without scrolling", async ({ page }) => {
  await page.goto(path);
  await expect(button(page, "Next")).toBeInViewport({ ratio: 1 });
  await expect(player(page).getByText(steps[0].text)).toBeInViewport({ ratio: 1 });
  const stepLink = await player(page).getByRole("link", { name: /^Step 1:/ }).boundingBox();
  expect(Math.min(stepLink!.width, stepLink!.height)).toBeGreaterThanOrEqual(24);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("swiping moves between steps, scrolling does not", async ({ page, isMobile }) => {
  test.skip(!isMobile, "touch only");
  await page.goto(`${path}#step-3`);
  await onStep(page, 2);
  const swipe = (dx: number, dy: number) =>
    player(page).locator("svg").first().evaluate((svg, [dx, dy]) => {
      const fire = (type: string, x: number, y: number) => {
        const event = new Event(type, { bubbles: true });
        const points = [{ clientX: x, clientY: y }];
        Object.assign(event, { touches: type === "touchend" ? [] : points, changedTouches: points });
        svg.dispatchEvent(event);
      };
      fire("touchstart", 200, 200);
      fire("touchend", 200 + dx, 200 + dy);
    }, [dx, dy]);
  await swipe(-90, 10);
  await onStep(page, 3);
  await swipe(90, 10);
  await onStep(page, 2);
  await swipe(-60, 200);
  await onStep(page, 2);
});

test("search engines get the whole lesson without JavaScript", async ({ request }) => {
  const response = await request.get(path);
  const html = (await response.text()).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
  const body = html.replace(/<script[\s\S]*?<\/script>/g, "");
  for (const step of steps) {
    expect(body).toContain(step.title);
    expect(body).toContain(step.text);
  }
  expect(body.match(/<h1/g)).toHaveLength(1);
  expect(html).toMatch(new RegExp(`<link rel="canonical" href="[^"]+${path}"`));
  const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)![1]);
  expect(data["@graph"]).toContainEqual(expect.objectContaining({ "@type": "LearningResource", name: "Binary Search" }));
  const image = /property="og:image" content="([^"]+)"/.exec(html)![1];
  const picture = await request.get(new URL(image).pathname);
  expect(picture.headers()["content-type"]).toBe("image/png");
});

test("addresses that do not exist return a real 404", async ({ request }) => {
  for (const missing of ["/algorithms/nope", "/nope/binary-search", "/nope"]) {
    expect((await request.get(missing)).status(), missing).toBe(404);
  }
});
