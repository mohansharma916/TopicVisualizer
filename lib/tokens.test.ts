import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { motionCssVars } from "./motion";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const colours = Object.fromEntries(
  [...css.matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)].map(
    ([, name, light, dark]) => [name, [light, dark]],
  ),
);

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const readable = ["text", "text-muted", "algorithms", "system-design", "networking", "electronics", "security", "ai", "aws"];

test.each(readable)("%s is readable on every background in both themes", (name) => {
  for (const background of ["bg", "surface"]) {
    for (const theme of [0, 1]) {
      expect(contrast(colours[name][theme], colours[background][theme])).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("motion tokens become valid CSS", () => {
  expect(motionCssVars["--motion-press"]).toBe("0.12s cubic-bezier(0.2, 0.7, 0.2, 1)");
});
