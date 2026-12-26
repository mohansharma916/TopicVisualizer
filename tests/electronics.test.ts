import { expect, test } from "vitest";
import { charging } from "@/content/electronics/capacitor-charging";
import { lampAmps, shorted } from "@/content/electronics/closed-loop";
import { ledAmps, nextLarger } from "@/content/electronics/led-and-resistor";
import { current } from "@/content/electronics/ohms-law";
import { inParallel, inSeries } from "@/content/electronics/series-and-parallel";
import { drive } from "@/content/electronics/transistor-switch";
import { divide } from "@/content/electronics/voltage-divider";
import { inAmps, inOhms, inVolts, wire } from "@/content/circuits";
import type { BuildSteps } from "@/lib/lesson";
import { lessons } from "@/lib/lessons";
import { drawPart, resistorBands } from "@/lib/parts";
import { frameScene } from "@/lib/scene";

test("the lessons' numbers match answers worked out by hand", () => {
  expect(lampAmps(6)).toBeCloseTo(0.1, 9); // 6 / 60
  expect(Math.abs(lampAmps(6, false))).toBeLessThan(1e-9);
  expect(shorted(6).amps.wire).toBeCloseTo(3.87, 2); // 6 / (1.5 + about 0.05)
  expect(current(6, 300)).toBeCloseTo(0.02, 9);
  expect(inSeries(100, 200).volts.mid).toBeCloseTo(6, 6);
  expect(inParallel(100, 200).amps.battery).toBeCloseTo(0.135, 9); // 90 mA + 45 mA
  expect(ledAmps(9, 470)).toBeCloseTo(0.014894, 6); // 7 / 470
  expect(ledAmps(9, 470, true)).toBe(0);
  expect(ledAmps(9, null)).toBeCloseTo(7 / 1.5, 6);
  expect(divide(10_000, 5000).volts.out).toBeCloseTo(3, 6);
  expect(divide(10_000, 5000, 10_000).volts.out).toBeCloseTo(2.25, 6); // 5k and 10k side by side are 3.33k
  charging(10_000, 0.0001).forEach(({ volts, amps }, n) => {
    expect(volts).toBeCloseTo(9 * (1 - Math.exp(-n)), 2);
    expect(amps).toBeCloseTo((9 / 10_000) * Math.exp(-n), 5);
  });
  expect(drive(10_000).lamp).toBeCloseTo(0.043, 9); // (5 - 0.7) / 10k × 100
  expect(drive(1000).lamp).toBeCloseTo(0.088, 9);
  expect(drive(1000, false).lamp).toBeLessThan(1e-9);
});

test("the resistor you can buy is never smaller than needed, and at most a quarter larger", () => {
  expect([467, 470, 100, 33, 1000.5].map(nextLarger)).toEqual([470, 470, 100, 33, 1200]);
  for (let ohms = 10; ohms < 5000; ohms += 7) {
    expect(nextLarger(ohms)).toBeGreaterThanOrEqual(ohms - 1e-6);
    expect(nextLarger(ohms) / ohms).toBeLessThan(1.26);
  }
});

test("numbers are written the way people read them, with a space that does not break", () => {
  expect([0.0149, 1.5, 0, 0.00004].map(inAmps)).toEqual(["14.9\u00a0mA", "1.5\u00a0A", "0\u00a0mA", "40\u00a0µA"]);
  expect([470, 10_000, 1500].map(inOhms)).toEqual(["470\u00a0Ω", "10\u00a0kΩ", "1.5\u00a0kΩ"]);
  expect([4.5, 1e-12].map(inVolts)).toEqual(["4.5\u00a0V", "0\u00a0V"]);
  const flow = (amps: number) => (wire("w", [[0, 0], [1, 0]], amps, 0.02) as { flow: number }).flow;
  expect([0, 0.01, 0.02, 5, -0.02].map(flow)).toEqual([0, 0.5, 1, 3, -1]);
});

test.each(lessons.filter(({ subject }) => subject === "electronics"))("$slug: sliders work over their whole range, with the same number of steps", async (lesson) => {
  const { build } = (await import(`../content/electronics/${lesson.slug}.ts`)) as { build: BuildSteps };
  const fields = lesson.input!;
  const ends = fields.map(({ range }) => [range!.min, (range!.min + range!.max) / 2, range!.max]);
  for (const first of ends[0]) {
    for (const second of ends[1] ?? [0]) {
      const result = build({ [fields[0].name]: String(first), ...(fields[1] && { [fields[1].name]: String(second) }) });
      if ("error" in result) throw new Error(result.error);
      expect(result.steps).toHaveLength(lesson.steps.length);
      for (const step of result.steps) {
        frameScene(step.scene);
        expect(JSON.stringify(step)).not.toMatch(/NaN|Infinity|undefined|e-\d/);
        expect(step.text.split(/\s+/).length, step.title).toBeLessThan(60);
      }
    }
  }
});

test("the rings of a resistor spell out its value", () => {
  const names: Record<string, string> = { "#1d1d22": "black", "#7a4420": "brown", "#d0301c": "red", "#f27d16": "orange", "#f7cf1d": "yellow", "#2f9443": "green", "#8443b8": "violet", "#b98a17": "gold" };
  const read = (ohms: number) => resistorBands(ohms).map((colour) => names[colour]).join(" ");
  expect(read(470)).toBe("yellow violet brown gold");
  expect(read(10_000)).toBe("brown black orange gold");
  expect(read(4.7)).toBe("yellow violet gold gold");
  expect(read(50)).toBe("green black black gold");
  expect(read(1230)).toBe("brown red orange brown gold"); // three digits need a fifth ring
  expect(read(1_000_000)).toBe("brown black green gold");
});

test("every part can be drawn from each side, and keeps its layers while it lights up", () => {
  const pose = { x: 1, y: 2, z: 0, w: 1.4, d: 1.1, h: 0.9, o: 1 };
  for (const piece of ["battery", "resistor", "led", "lamp", "switch", "capacitor", "transistor", "chip"] as const) {
    for (const facing of ["x", "-x", "y", "-y"] as const) {
      const [off, half, on] = [1, 0.5, 0].map((off) => drawPart(piece, { ...pose, off }, facing));
      expect(JSON.stringify([off, half, on]), piece).not.toMatch(/NaN|Infinity|undefined|null/);
      const paints = [off, half, on].map(({ layers }) => layers.map((layer) => layer["data-paint"]).join());
      expect(new Set(paints).size, piece).toBe(1);
    }
  }
});
