import { expect, test } from "vitest";
import { solve, wait, type Part } from "./circuit";

const battery = (volts: number, inner?: number): Part => ({ kind: "battery", id: "battery", a: "0", b: "plus", volts, inner });
const resistor = (id: string, a: string, b: string, ohms: number): Part => ({ kind: "resistor", id, a, b, ohms });
const led = (id: string, a: string, b: string, drop = 2): Part => ({ kind: "led", id, a, b, drop });

test("one resistor: 9 V over 450 ohms is 20 mA", () => {
  const { amps } = solve([battery(9), resistor("r", "plus", "0", 450)]);
  expect(amps.r).toBeCloseTo(0.02, 9);
  expect(amps.battery).toBeCloseTo(0.02, 9);
});

test("series: 9 V over 100 + 200 ohms is 30 mA, with 3 V and 6 V", () => {
  const { volts, amps } = solve([battery(9), resistor("r1", "plus", "mid", 100), resistor("r2", "mid", "0", 200)]);
  expect(volts.mid).toBeCloseTo(6, 6);
  expect([amps.r1, amps.r2]).toEqual([expect.closeTo(0.03, 9), expect.closeTo(0.03, 9)]);
});

test("parallel: 6 V over 100 and 200 ohms gives 60 mA and 30 mA, 90 mA together", () => {
  const { amps } = solve([battery(6), resistor("r1", "plus", "0", 100), resistor("r2", "plus", "0", 200)]);
  expect([amps.r1, amps.r2, amps.battery]).toEqual([0.06, 0.03, 0.09].map((n) => expect.closeTo(n, 9)));
});

test("a divider with a load: 10k over 10k with 10k beside it falls from 4.5 V to 3 V", () => {
  const divider = [battery(9), resistor("top", "plus", "out", 10_000), resistor("bottom", "out", "0", 10_000)];
  expect(solve(divider).volts.out).toBeCloseTo(4.5, 6);
  expect(solve([...divider, resistor("load", "out", "0", 10_000)]).volts.out).toBeCloseTo(3, 6);
});

test("LED: (9 - 2) / 470 is 14.9 mA; backwards or with too few volts, nothing flows", () => {
  const forward = solve([battery(9), resistor("r", "plus", "mid", 470), led("led", "mid", "0")]);
  expect(forward.amps.led).toBeCloseTo(7 / 470, 9);
  expect(forward.volts.mid).toBeCloseTo(2, 9);
  const backward = solve([battery(9), resistor("r", "plus", "mid", 470), led("led", "0", "mid")]);
  expect(Math.abs(backward.amps.r)).toBeLessThan(1e-9);
  expect(solve([battery(1.5), resistor("r", "plus", "mid", 470), led("led", "mid", "0")]).amps.led).toBe(0);
});

test("an open switch stops everything, and a short circuit is limited by the battery alone", () => {
  const withSwitch = (closed: boolean) => solve([battery(9), { kind: "switch", id: "s", a: "plus", b: "mid", closed }, resistor("r", "mid", "0", 90)]).amps.r;
  expect(withSwitch(true)).toBeCloseTo(0.1, 9);
  expect(Math.abs(withSwitch(false))).toBeLessThan(1e-9);
  const short = solve([battery(9, 1.5), { kind: "switch", id: "s", a: "plus", b: "0", closed: true }]);
  expect(short.amps.battery).toBeCloseTo(6, 6);
  expect(() => solve([battery(9), { kind: "switch", id: "s", a: "plus", b: "0", closed: true }])).toThrow("no answer");
});

test("a capacitor charges by 63% in one R × C, and follows the formula all the way", () => {
  const parts: Part[] = [battery(9), resistor("r", "plus", "top", 10_000), { kind: "capacitor", id: "c", a: "top", b: "0", farads: 0.0001, volts: 0 }];
  const after = (seconds: number) => (wait(parts, seconds).at(-1) as Extract<Part, { kind: "capacitor" }>).volts;
  for (const t of [0.5, 1, 2, 5]) expect(after(t)).toBeCloseTo(9 * (1 - Math.exp(-t)), 3);
});

test("transistor: off, partly on, and fully on", () => {
  const amps = (input: number, ohms: number) => {
    const parts: Part[] = [
      battery(9),
      { kind: "battery", id: "input", a: "0", b: "in", volts: input },
      resistor("rb", "in", "base", ohms),
      resistor("load", "plus", "collector", 100),
      { kind: "transistor", id: "q", base: "base", collector: "collector", emitter: "0", gain: 100 },
    ];
    return solve(parts).amps;
  };
  expect(amps(0.5, 1000).q).toBe(0);
  const partly = amps(5, 10_000); // (5 - 0.7) / 10k = 0.43 mA, times 100 is 43 mA
  expect([partly["q.base"], partly.q, partly.load]).toEqual([0.00043, 0.043, 0.043].map((n) => expect.closeTo(n, 8)));
  expect(amps(5, 1000).q).toBeCloseTo(8.8 / 100, 8); // the load allows no more
});
