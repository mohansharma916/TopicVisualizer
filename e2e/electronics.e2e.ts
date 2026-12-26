import { expect, test } from "@playwright/test";

test("dragging a slider changes the current in the same moment, without leaving the step", async ({ page }) => {
  await page.goto("/electronics/ohms-law#step-4");
  const current = page.locator("dl div").filter({ hasText: "Current" }).locator("dd").first();
  await expect(current).toHaveText("20 mA");
  const flow = () => page.locator('[data-id="top"]').getAttribute("data-flow");
  expect(await flow()).toBe("1");
  await page.getByRole("slider", { name: /Voltage/ }).fill("12");
  await expect(current).toHaveText("40 mA");
  expect(await flow()).toBe("2");
  await expect(page.getByRole("heading", { name: "Divide, and you know", level: 2 })).toBeVisible();
  // The arrow keys belong to a slider while it has the focus.
  await page.getByRole("slider", { name: /Voltage/ }).press("ArrowLeft");
  await expect(current).toHaveText("38.3 mA");
  await expect(page).toHaveURL(/#step-4$/);
});

test("the schematic shows the same circuit, and an LED can burn out", async ({ page }) => {
  await page.goto("/electronics/led-and-resistor#step-4");
  await page.getByRole("button", { name: "Schematic", exact: true }).click();
  const drawing = page.getByRole("img", { name: /^Schematic\./ });
  await expect(drawing.locator("text")).toHaveText(["battery", "470 Ω", "LED"]);
  await page.getByRole("slider", { name: /Resistor/ }).fill("50");
  await expect(drawing.locator("text")).toHaveText(["battery", "50 Ω", "burnt"]);
  await page.getByRole("button", { name: "Parts", exact: true }).click();
  await expect(page.locator('[data-id="led"]')).toHaveAttribute("data-tone", "muted");
});
