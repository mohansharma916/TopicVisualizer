import { expect, test, type Page } from "@playwright/test";
import { findLesson } from "../lib/lessons";

const exchange = findLesson("networking", "tcp")!.exchange!;
const sentAt = (step: number) => findLesson("networking", "tcp")!.steps[step - 1].sent!;
const rows = (page: Page) => page.locator("tbody tr");
const step = (page: Page, n: number) => page.getByRole("link", { name: new RegExp(`^Step ${n}:`) }).click();

test("map, packet table and sequence show the same packets, step by step", async ({ page }) => {
  await page.goto("/networking/tcp");
  await expect(page.getByText("Nothing has been sent yet.")).toBeVisible();
  for (const n of [2, 6, 10]) {
    await step(page, n);
    await expect(rows(page)).toHaveCount(sentAt(n));
    await expect(rows(page).last()).toContainText(exchange.packets[sentAt(n) - 1].info);
  }
  await page.getByRole("button", { name: "Sequence", exact: true }).click();
  const arrows = page.getByRole("region", { name: "Sequence of packets" }).locator("li:not([aria-hidden])");
  await expect(arrows).toHaveCount(sentAt(10));
  await expect(arrows.last()).toBeInViewport();
  await page.keyboard.press("ArrowLeft");
  await expect(arrows).toHaveCount(sentAt(9));
  await expect(arrows.filter({ hasText: "Lost" })).toHaveCount(1);
});

test("the inspector opens at the step's field, and the keyboard can choose another", async ({ page }) => {
  await page.goto("/networking/tcp#step-2");
  const panel = page.getByRole("region", { name: "Packets" });
  const meaning = panel.locator("p[aria-live]");
  await expect(meaning).toContainText("00 00 03 e8"); // the sequence number, 1000
  await panel.getByRole("button", { name: /^IPv4/ }).focus();
  await page.keyboard.press("Enter");
  await panel.getByRole("button", { name: /^To address/ }).focus();
  await page.keyboard.press("Enter");
  await expect(meaning).toContainText("cb 00 71 07");
  await step(page, 3);
  await expect(meaning).toContainText("Acknowledgement number");
  await rows(page).first().getByRole("button").click();
  await expect(panel.getByRole("heading", { name: /^Inside packet 1/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a learner's own name ends up in the bytes", async ({ page }) => {
  await page.goto("/networking/dns");
  await page.getByLabel("A name with two parts").fill("not a name");
  await page.getByRole("button", { name: "Show the steps" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "two parts" })).toBeVisible();
  await page.getByLabel("A name with two parts").fill("Abc.org");
  await page.getByRole("button", { name: "Show the steps" }).click();
  await step(page, 2);
  await expect(page.getByRole("region", { name: "Packets" }).locator("p[aria-live]")).toContainText("03 61 62 63 03 6f 72 67 00");
});
