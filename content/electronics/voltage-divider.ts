import { solve, type Part } from "@/lib/circuit";
import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { inAmps, inOhms, inVolts, part, readSlider, wire } from "../circuits";
import { counters } from "../kit";

const VOLTS = 9;
const LOAD = 10_000;
const FULL = 0.0005;
const input = [
  { name: "top", label: "Upper resistor", value: "10", range: { min: 1, max: 50, step: 1, unit: "kΩ" } },
  { name: "bottom", label: "Lower resistor", value: "5", range: { min: 1, max: 50, step: 1, unit: "kΩ" } },
];

/** Two resistors in series, and maybe something connected between them. */
export function divide(top: number, bottom: number, load?: number) {
  const parts: Part[] = [
    { kind: "battery", id: "battery", a: "0", b: "plus", volts: VOLTS },
    { kind: "resistor", id: "top", a: "plus", b: "out", ohms: top },
    { kind: "resistor", id: "bottom", a: "out", b: "0", ohms: bottom },
  ];
  return solve(load ? [...parts, { kind: "resistor", id: "load", a: "out", b: "0", ohms: load }] : parts);
}

function stepsFor(top: number, bottom: number): Step[] {
  const plain = divide(top, bottom);
  const loaded = divide(top, bottom, LOAD);
  const [t10, b10] = [top / 10, bottom / 10];
  const strong = divide(t10, b10, LOAD);

  type Options = { top?: number; bottom?: number; load?: boolean; still?: boolean; tap?: boolean };
  const draw = ({ top: t = top, bottom: b = bottom, load, still, tap = true }: Options = {}): Scene => {
    const { amps, volts } = divide(t, b, load ? LOAD : undefined);
    const flow = (n: number) => (still ? 0 : n);
    return {
      entities: [
        wire("w1", [[0, 3.2], [0, 0], [7, 0], [7, 1.5]], flow(amps.top), FULL),
        wire("w2", [[7, 1.5], [7, 3.2]], flow(amps.top), FULL),
        wire("w3", [[7, 3.2], [7, 6.4]], flow(amps.bottom), FULL),
        wire("w4", [[7, 6.4], [0, 6.4], [0, 3.2]], flow(amps.top), FULL),
        ...(tap ? [wire("tap", [[7, 3.2], [10.5, 3.2], ...(load ? ([[10.5, 6.4], [7, 6.4]] as [number, number][]) : [])], flow(amps.load ?? 0), FULL)] : []),
        ...part("battery", "battery", [0, 3.2], { facing: "-y", text: inVolts(VOLTS), label: "battery" }),
        ...part("resistor", "top", [7, 1.5], { facing: "y", label: inOhms(t), ohms: t }),
        ...part("resistor", "bottom", [7, 4.9], { facing: "y", label: inOhms(b), ohms: b }),
        ...(load ? part("resistor", "load", [10.5, 4.9], { facing: "y", label: "load", tone: "active", ohms: LOAD }) : []),
        ...(tap ? [{ kind: "pointer" as const, id: "out", at: [10.5, 3.2] as [number, number], text: still ? "out" : inVolts(volts.out) }] : []),
      ],
      focus: ["battery", "w1", "w4", "out", "load"].filter((id) => (id !== "out" || tap) && (id !== "load" || load)),
    };
  };
  const share = bottom / (top + bottom);

  return [
    {
      title: `${VOLTS} volts are too many`,
      text: `A sensor board wants at most 5 V at its input, and your battery gives ${inVolts(VOLTS)}. How do you get less voltage, using only the cheapest parts there are?`,
      scene: draw({ still: true, tap: false }),
    },
    {
      title: "Two resistors in a row",
      text: `They are in series, so the same current goes through both: ${inVolts(VOLTS)} divided by ${inOhms(top + bottom)} is ${inAmps(plain.amps.top)}.`,
      scene: draw({ tap: false }),
      lines: [0],
      counters: counters({ Current: inAmps(plain.amps.top) }),
    },
    {
      title: "Each takes its share",
      text: `The upper one takes ${inVolts(VOLTS - plain.volts.out)} and the lower one ${inVolts(plain.volts.out)}. Together that is ${inVolts(VOLTS)} again. The larger a resistor, the larger its share.`,
      scene: draw({ tap: false }),
      lines: [1],
      counters: counters({ Upper: inVolts(VOLTS - plain.volts.out), Lower: inVolts(plain.volts.out) }),
    },
    {
      title: "Tap in between",
      text: `Connect a wire between the two. There you get exactly the lower share: ${inVolts(plain.volts.out)}. This is a voltage divider.`,
      callout: { kind: "idea", text: `Out = ${VOLTS} V × lower / (upper + lower)` },
      scene: draw(),
      lines: [1],
      counters: counters({ "Lower share": `${Math.round(share * 100)}%`, Out: inVolts(plain.volts.out) }),
    },
    {
      title: "Change one, and the output moves",
      text: `With a lower resistor of ${inOhms(bottom * 2)}, twice as large, its share grows, and the output rises to ${inVolts(divide(top, bottom * 2).volts.out)}. Only the ratio matters, not the size.`,
      scene: draw({ bottom: bottom * 2 }),
      lines: [1],
      counters: counters({ Out: inVolts(divide(top, bottom * 2).volts.out) }),
    },
    {
      title: "Let something change it for you",
      text: "Some parts change their resistance with light, with heat, or when you turn a knob. Put one in place of a resistor, and the output tells you how bright or warm it is.",
      callout: { kind: "idea", text: "This is how a volume knob and many sensors work." },
      scene: draw({ bottom: bottom / 2 }),
      lines: [1],
      counters: counters({ Out: inVolts(divide(top, bottom / 2).volts.out) }),
    },
    {
      title: "Use it, and it gives less",
      text: `Now connect something that takes current: ${inOhms(LOAD)}. It is in parallel with the lower resistor, so together they are smaller. The output falls from ${inVolts(plain.volts.out)} to ${inVolts(loaded.volts.out)}.`,
      callout: { kind: "watch-out", text: "A divider is for signals. Never use it to power a motor or a phone." },
      scene: draw({ load: true }),
      lines: [2],
      counters: counters({ "Without load": inVolts(plain.volts.out), "With load": inVolts(loaded.volts.out) }),
    },
    {
      title: "Smaller resistors hold better",
      text: `With ${inOhms(t10)} and ${inOhms(b10)} the ratio is the same, but the load hardly matters any more: ${inVolts(strong.volts.out)}. Make the lower one at most a tenth of the load.`,
      callout: { kind: "cost", text: `The battery now loses ${inAmps(strong.amps.top)} all the time, for nothing but heat.` },
      scene: draw({ top: t10, bottom: b10, load: true }),
      lines: [3],
      counters: counters({ Out: inVolts(strong.volts.out), "From battery": inAmps(strong.amps.top) }),
    },
    {
      title: "The whole idea",
      text: "Two resistors in series share the voltage in proportion to their size. Between them you can tap any part of it. Keep the load light, or the output sinks.",
      scene: draw(),
      lines: [0, 1, 2],
      counters: counters({ Out: inVolts(plain.volts.out) }),
    },
  ];
}

export const build: BuildSteps = (values) => {
  const [top, bottom] = input.map((field) => readSlider(values[field.name], field));
  if (typeof top === "string") return { error: top };
  if (typeof bottom === "string") return { error: bottom };
  return { steps: stepsFor(top * 1000, bottom * 1000) };
};

export const lesson: Lesson = {
  subject: "electronics",
  slug: "voltage-divider",
  title: "Voltage Divider",
  seoTitle: "Voltage Divider Explained, with a Live Calculator",
  description:
    "Get a smaller voltage from two resistors. Drag both and watch the output, then connect a load and see why it sinks and what to do about it.",
  intro:
    "A voltage divider is two resistors in series with a tap between them. The output is the battery's voltage times the lower resistor's share of the total. It is right for signals and sensors, but not for powering things.",
  code: ["I = V / (upper + lower)", "out = V × lower / (upper + lower)", "with load: lower and load in parallel", "rule: lower at most load / 10"],
  steps: stepsFor(Number(input[0].value) * 1000, Number(input[1].value) * 1000),
  input,
  questions: [
    {
      after: "Two resistors in a row",
      ask: "10\u00a0kΩ and 5\u00a0kΩ share 9\u00a0V. How much does the smaller one get?",
      options: ["3\u00a0V", "4.5\u00a0V", "6\u00a0V"],
      answer: 0,
      why: "It has a third of the resistance, so it gets a third of the voltage.",
    },
    {
      after: "Let something change it for you",
      ask: "Now you connect something to the output that takes current. What does the output do?",
      options: ["It rises", "It stays the same", "It falls"],
      answer: 2,
      why: "The new part sits beside the lower resistor. Together they are smaller, so their share is smaller.",
    },
  ],
  notes: [
    {
      title: "Choosing the two",
      list: [
        "Pick the lower one first, about a tenth of what you connect to the output, or less.",
        "Upper = lower × (V / out - 1). From 9 V to 3 V: the upper one is twice the lower.",
        "For battery devices, choose large resistors, so that little is wasted.",
      ],
    },
    {
      title: "Parts that change",
      list: [
        "Potentiometer: a resistor with a sliding tap. It is a whole divider in one part.",
        "LDR: less resistance in bright light.",
        "NTC thermistor: less resistance when it is warm.",
      ],
    },
    {
      title: "What to use for power",
      paragraphs: [
        "To run something from a lower voltage, use a voltage regulator. It keeps its output steady, whatever you connect, up to its limit. For more than a small current, choose a switching regulator: it turns very little into heat.",
      ],
    },
  ],
  keywords: ["voltage divider", "potential divider", "potentiometer", "sensor", "ldr", "thermistor", "load", "calculator", "resistors"],
  related: [
    { path: "/electronics/series-and-parallel", why: "Why resistors in a row share the voltage." },
    { path: "/electronics/capacitor-charging", why: "Swap the lower resistor for a part that takes time." },
  ],
};
