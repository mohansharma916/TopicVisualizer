import { solve, type Part } from "@/lib/circuit";
import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { inAmps, inOhms, inVolts, part, readSlider, wire } from "../circuits";
import { counters } from "../kit";

const DROP = 2; // volts a red LED takes
const LIMIT = 0.03; // amps after which it is damaged
const WANTED = 0.015;
const INNER = 1.5;
const input = [
  { name: "volts", label: "Battery", value: "9", range: { min: 1, max: 12, step: 0.5, unit: "V" } },
  { name: "ohms", label: "Resistor", value: "470", range: { min: 50, max: 2000, step: 10, unit: "Ω" } },
];

/** The current through the LED. Without a resistor, only the battery itself holds it back. */
export function ledAmps(volts: number, ohms: number | null, isBackwards = false) {
  const [a, b] = isBackwards ? ["0", "mid"] : ["mid", "0"];
  const parts: Part[] = [
    { kind: "battery", id: "battery", a: "0", b: "plus", volts, inner: ohms === null ? INNER : 0 },
    ohms === null ? { kind: "switch", id: "r", a: "plus", b: "mid", closed: true } : { kind: "resistor", id: "r", a: "plus", b: "mid", ohms },
    { kind: "led", id: "led", a, b, drop: DROP },
  ];
  return solve(parts).amps.led;
}

/** The sizes you can buy, in each group of ten. The next larger one is the safe choice. */
export function nextLarger(ohms: number) {
  const sizes = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82, 100];
  const scale = 10 ** Math.floor(Math.log10(ohms) - 1);
  return sizes.find((size) => size * scale >= ohms - 1e-9)! * scale;
}

function stepsFor(volts: number, ohms: number): Step[] {
  const amps = ledAmps(volts, ohms);
  const bare = ledAmps(volts, null);
  const isEnough = volts > DROP;
  const isBurnt = amps > LIMIT;
  const left = Math.max(0, volts - DROP);
  const exact = left / WANTED;
  const bought = isEnough ? nextLarger(exact) : 0;

  type Options = { ohms?: number | null; amps?: number; backwards?: boolean; still?: boolean };
  const draw = ({ ohms: r = ohms, backwards, still }: Options = {}): Scene => {
    const real = still ? 0 : ledAmps(volts, r, backwards);
    const isGone = real > LIMIT;
    const i = isGone ? 0 : real; // a burnt LED is a gap
    return {
      entities: [
        wire("w1", [[0, 2.5], [0, 0], [4, 0]], i),
        wire("w2", [[4, 0], [8, 0], [8, 2.5]], i),
        wire("w3", [[8, 2.5], [8, 5], [0, 5], [0, 2.5]], i),
        ...part("battery", "battery", [0, 2.5], { facing: "-y", text: inVolts(volts), label: "battery" }),
        ...(r === null ? [] : part("resistor", "resistor", [4, 0], { facing: "x", label: inOhms(r), ohms: r })),
        ...part("led", "led", [8, 2.5], { facing: backwards ? "-y" : "y", label: isGone ? "burnt" : backwards ? "wrong way" : "LED", glow: Math.sqrt(i / 0.02), down: isGone }),
      ],
      focus: ["battery", "w1", "w2", "w3"],
    };
  };

  return [
    {
      title: "Can you just connect it?",
      text: `You have an LED and a ${inVolts(volts)} battery. An LED is a lamp made from a tiny crystal. It is bright, it lasts for years, and it breaks in an instant if you treat it like an ordinary lamp.`,
      scene: draw({ ohms: null, still: true }),
    },
    {
      title: isEnough ? "Without a resistor, it burns" : "Too few volts",
      text: isEnough
        ? `The LED hardly holds the current back. Only the battery itself does. ${inAmps(bare)} would flow, and the LED can take about ${inAmps(LIMIT)}. A flash, and it is gone.`
        : `A red LED needs about ${inVolts(DROP)} before it lets anything through. This battery has only ${inVolts(volts)}, so it stays dark.`,
      scene: draw({ ohms: null }),
      lines: [0],
      counters: counters({ Current: inAmps(bare), "LED limit": inAmps(LIMIT) }),
    },
    {
      title: "An LED takes a fixed voltage",
      text: `A red LED always takes about ${inVolts(DROP)}, whether much or little current flows. The rest, ${inVolts(left)} here, has to go somewhere else. Without another part, there is nowhere.`,
      callout: { kind: "idea", text: "It is no resistor. Ohm's law alone does not work for it." },
      scene: draw({ still: true }),
      lines: [0],
      counters: counters({ Battery: inVolts(volts), LED: inVolts(DROP), "Left over": inVolts(left) }),
    },
    {
      title: isBurnt ? "This resistor is too small" : "The resistor takes the rest",
      text: `Put a resistor into the loop. It gets the ${inVolts(left)} that are left over, and for it Ohm's law works: ${inVolts(left)} divided by ${inOhms(ohms)} is ${inAmps(amps)}.${isBurnt ? " That is too much for the LED." : ""}`,
      callout: { kind: "idea", text: "Before or after the LED makes no difference. It is one loop." },
      scene: draw(),
      lines: [1],
      counters: counters({ Current: inAmps(amps), "LED limit": inAmps(LIMIT) }),
    },
    {
      title: "Which resistor do you need?",
      text: isEnough
        ? `${inAmps(WANTED)} is plenty for a small LED. So: ${inVolts(left)} divided by 0.015 A is ${inOhms(exact)}. The next larger size in the shop is ${inOhms(bought)}.`
        : `With ${inVolts(volts)} there is nothing left over, so no resistor can help. You need a battery with more volts.`,
      scene: draw(isEnough ? { ohms: bought } : {}),
      lines: [2],
      counters: counters({ Exact: inOhms(exact), "In the shop": inOhms(bought), Current: inAmps(isEnough ? ledAmps(volts, bought) : 0) }),
    },
    {
      title: "The other way round, it blocks",
      text: "The D in LED stands for diode: a one-way street. Turned around, it lets nothing through and stays dark. Turn it back, and it works again.",
      callout: { kind: "watch-out", text: "The longer leg goes towards plus. The flat side of the case is minus." },
      scene: draw({ backwards: true }),
      lines: [3],
      counters: counters({ Current: inAmps(0) }),
    },
    {
      title: "Too large is safe, but dim",
      text: `With 10 kΩ, only ${inAmps(ledAmps(volts, 10_000))} flows. The LED glows faintly, and nothing breaks. If you are not sure, start with a large resistor and go down.`,
      scene: draw({ ohms: 10_000 }),
      lines: [1],
      counters: counters({ Current: inAmps(ledAmps(volts, 10_000)) }),
    },
    {
      title: "The whole idea",
      text: "The LED takes its fixed voltage, and the resistor takes the rest and sets the current. Subtract, then divide. Drag the sliders and try to find where the LED burns out.",
      scene: draw(),
      lines: [0, 1, 2],
      counters: counters({ Current: inAmps(amps), "LED limit": inAmps(LIMIT) }),
    },
  ];
}

export const build: BuildSteps = (values) => {
  const [volts, ohms] = input.map((field) => readSlider(values[field.name], field));
  if (typeof volts === "string") return { error: volts };
  if (typeof ohms === "string") return { error: ohms };
  return { steps: stepsFor(volts, ohms) };
};

export const lesson: Lesson = {
  subject: "electronics",
  slug: "led-and-resistor",
  title: "LED and Resistor",
  seoTitle: "Why an LED Needs a Resistor, and How to Choose It",
  description:
    "See an LED burn out without a resistor, learn the two-step calculation, and drag the battery and resistor until the LED shines, dims or breaks.",
  intro:
    "An LED takes a fixed voltage, about 2 V for a red one, and does not limit its own current. A resistor takes the rest of the voltage and sets the current. Subtract the LED's volts from the battery's, then divide by the current you want.",
  code: ["left over = battery - LED volts", "I = left over / R", "R = left over / wanted current", "wrong way round: I = 0"],
  steps: stepsFor(Number(input[0].value), Number(input[1].value)),
  input,
  questions: [
    {
      after: "The resistor takes the rest",
      ask: "You want 15\u00a0mA, and 7\u00a0V are left for the resistor. Which one do you need?",
      options: ["About 47\u00a0Ω", "About 470\u00a0Ω", "About 4.7\u00a0kΩ"],
      answer: 1,
      why: "7\u00a0V divided by 0.015\u00a0A is 467\u00a0Ω.",
    },
    {
      after: "Which resistor do you need?",
      ask: "What happens when the LED is the wrong way round?",
      options: ["It burns", "It shines as before", "It stays dark"],
      answer: 2,
      why: "A diode lets current through in one direction only.",
    },
  ],
  notes: [
    {
      title: "Volts for each colour",
      list: ["Red: about 1.8 to 2.2 V.", "Yellow and older green: about 2 to 2.4 V.", "Blue, white and bright green: about 2.8 to 3.4 V.", "Infrared, as in remote controls: about 1.2 to 1.5 V."],
    },
    {
      title: "Several LEDs",
      paragraphs: [
        "In series, add up their volts. Three red ones take 6 V, so a 9 V battery leaves 3 V for a single resistor. That wastes less than one LED alone.",
        "In parallel, give each its own resistor. No two LEDs are exactly the same, and without that, one of them takes most of the current.",
      ],
    },
    {
      title: "Why do some LEDs have no resistor?",
      list: [
        "Tiny coin batteries hold the current back themselves, so a small lamp may do without.",
        "Some LEDs have a resistor built in. They are sold for 5 V or 12 V.",
        "Bright LED lamps use a small circuit that keeps the current constant. It wastes less than a resistor.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "We count a fixed 2 V for the LED and say it is damaged above 30 mA. Real ones differ: the datasheet gives the voltage and the largest current. The voltage also rises a little with the current, which this simple model leaves out.",
      ],
    },
  ],
  keywords: ["led", "light emitting diode", "resistor", "forward voltage", "current limiting", "diode", "anode", "cathode", "which resistor"],
  related: [
    { path: "/electronics/ohms-law", why: "The division used here, from the start." },
    { path: "/electronics/transistor-switch", why: "Turn on more than a small signal can by itself." },
  ],
};
