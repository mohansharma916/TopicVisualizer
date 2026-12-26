import { solve } from "@/lib/circuit";
import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { inAmps, inOhms, inVolts, inWatts, part, readSlider, wire } from "../circuits";
import { counters } from "../kit";

const input = [
  { name: "volts", label: "Voltage", value: "6", range: { min: 1, max: 12, step: 0.5, unit: "V" } },
  { name: "ohms", label: "Resistance", value: "300", range: { min: 50, max: 1000, step: 10, unit: "Ω" } },
];
const LIMIT = 0.25; // watts a small resistor can take

export const current = (volts: number, ohms: number) =>
  solve([
    { kind: "battery", id: "battery", a: "0", b: "plus", volts },
    { kind: "resistor", id: "r", a: "plus", b: "0", ohms },
  ]).amps.r;

function stepsFor(volts: number, ohms: number): Step[] {
  const amps = current(volts, ohms);
  const power = volts * amps;
  const wanted = 0.01;
  const draw = (v: number, r: number, still = false): Scene => {
    const i = still ? 0 : current(v, r);
    return {
      entities: [
        wire("top", [[0, 2.5], [0, 0], [8, 0], [8, 2.5]], i),
        wire("bottom", [[8, 2.5], [8, 5], [0, 5], [0, 2.5]], i),
        ...part("battery", "battery", [0, 2.5], { facing: "-y", text: inVolts(v), label: inVolts(v) }),
        ...part("resistor", "resistor", [8, 2.5], { facing: "y", label: inOhms(r), ohms: r, tone: v * i > LIMIT ? "active" : undefined }),
        { kind: "label", id: "amps", at: [4.9, 5.9], text: `I = ${inAmps(i)}` },
      ],
    };
  };
  const show = (v: number, r: number) => counters({ Voltage: inVolts(v), Resistance: inOhms(r), Current: inAmps(current(v, r)) });

  return [
    {
      title: "How much will flow?",
      text: "Too much current destroys parts. Too little, and nothing happens. Before you connect anything, you want to know how much it will be. Two things decide it.",
      scene: draw(volts, ohms, true),
      counters: counters({ Voltage: inVolts(volts), Resistance: inOhms(ohms), Current: "?" }),
    },
    {
      title: "Volts push",
      text: `The battery pushes the charges through the loop. How hard it pushes is its voltage, here ${inVolts(volts)}. More volts, faster dots.`,
      scene: draw(volts, ohms),
      lines: [0],
      counters: show(volts, ohms),
    },
    {
      title: "Ohms hold back",
      text: `The striped part is a resistor. It makes it harder for the charges to pass, and gets warm while doing it. Its resistance is ${inOhms(ohms)}, which you read as ohms.`,
      scene: draw(volts, ohms),
      lines: [0],
      counters: show(volts, ohms),
    },
    {
      title: "Divide, and you know",
      text: `Current is voltage divided by resistance. ${inVolts(volts)} divided by ${inOhms(ohms)} is ${inAmps(amps)}. This is Ohm's law.`,
      callout: { kind: "idea", text: "I = V / R. The letter I stands for current." },
      scene: draw(volts, ohms),
      lines: [0],
      counters: show(volts, ohms),
    },
    {
      title: "Double the volts",
      text: `With ${inVolts(volts * 2)}, twice as much flows: ${inAmps(amps * 2)}. Push twice as hard, get twice the current.`,
      scene: draw(volts * 2, ohms),
      lines: [0],
      counters: show(volts * 2, ohms),
    },
    {
      title: "Double the ohms",
      text: `Back to ${inVolts(volts)}, but with ${inOhms(ohms * 2)}. Now only half as much flows: ${inAmps(amps / 2)}.`,
      scene: draw(volts, ohms * 2),
      lines: [0],
      counters: show(volts, ohms * 2),
    },
    {
      title: "Turn it around",
      text: `You want exactly ${inAmps(wanted)}. Which resistor do you need? Voltage divided by current: ${inVolts(volts)} divided by 0.01 A is ${inOhms(volts / wanted)}.`,
      callout: { kind: "watch-out", text: "Calculate in volts, amps and ohms. 10 mA is 0.01 A, not 10." },
      scene: draw(volts, volts / wanted),
      lines: [1],
      counters: show(volts, volts / wanted),
    },
    {
      title: power > LIMIT ? "This resistor is too hot" : "Resistors get warm",
      text: `The energy has to go somewhere: it becomes heat. Voltage times current gives the power: ${inVolts(volts)} × ${inAmps(amps)} = ${inWatts(power)}. ${
        power > LIMIT ? "That is more than a small resistor can take." : "A small resistor can take 250 mW, so this one is fine."
      }`,
      callout: { kind: "cost", text: "Double the volts, and there is four times the heat." },
      scene: draw(volts, ohms),
      lines: [3],
      counters: counters({ Power: inWatts(power), Limit: inWatts(LIMIT) }),
    },
    {
      title: "The whole idea",
      text: "Volts push, ohms hold back, and amps are what gets through. I = V / R. If you know two of them, you know the third. Move the sliders and guess the current first.",
      scene: draw(volts, ohms),
      lines: [0, 1, 2],
      counters: show(volts, ohms),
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
  slug: "ohms-law",
  title: "Volts, Amps and Ohms",
  seoTitle: "Ohm's Law Explained Visually, with Live Sliders",
  description:
    "Volts push, ohms hold back, amps flow. Drag the voltage and the resistance, see the current change at once, and learn to use I = V / R.",
  intro:
    "Ohm's law says that current is voltage divided by resistance: I = V / R. Volts are how hard the battery pushes, ohms are how much a part holds back, and amps are how much gets through. If you know two, you can work out the third.",
  code: ["I = V / R    current", "R = V / I    which resistor?", "V = I × R    voltage across it", "P = V × I    heat, in watts"],
  steps: stepsFor(Number(input[0].value), Number(input[1].value)),
  input,
  questions: [
    {
      after: "Divide, and you know",
      ask: "6\u00a0V give 20\u00a0mA. How much do 12\u00a0V give?",
      options: ["10\u00a0mA", "20\u00a0mA", "40\u00a0mA"],
      answer: 2,
      why: "Twice the push, twice the current.",
    },
    {
      after: "Double the volts",
      ask: "Back to 6\u00a0V, but now with 600\u00a0Ω and no longer 300. How much flows?",
      options: ["40\u00a0mA", "10\u00a0mA", "20\u00a0mA"],
      answer: 1,
      why: "It is twice as hard to get through, so half as much flows.",
    },
  ],
  notes: [
    {
      title: "Small and large units",
      list: ["1 A is 1,000 mA, and 1 mA is 1,000 µA.", "1 kΩ is 1,000 Ω, and 1 MΩ is 1,000,000 Ω.", "Handy: volts divided by kilo-ohms gives milliamps. 9 V over 3 kΩ is 3 mA."],
    },
    {
      title: "Where the law stops",
      paragraphs: [
        "Ohm's law is for parts whose resistance stays the same, such as resistors. LEDs, transistors and motors behave differently. For a resistor next to such a part the law still holds, as long as you use the voltage across the resistor alone.",
      ],
    },
    {
      title: "Reading the stripes",
      paragraphs: [
        "The coloured rings give the resistance. The first rings are digits, the next is the number of zeros, and gold at the end means that it may be off by 5%. Yellow, violet, brown stands for 4, 7 and one zero: 470 Ω. The rings in our drawing are only decoration.",
      ],
    },
    {
      title: "What happens in the body",
      paragraphs: [
        "Dry skin has a high resistance, so a 9 V battery pushes almost nothing through your hand. Mains voltage is about 13 to 25 times higher, and wet skin holds back much less. That is why it is deadly, and small batteries are not.",
      ],
    },
  ],
  keywords: ["ohm's law", "voltage", "current", "resistance", "resistor", "volt", "amp", "power", "watt", "i = v / r"],
  related: [
    { path: "/electronics/led-and-resistor", why: "The first real use: keep an LED alive." },
    { path: "/electronics/voltage-divider", why: "Two resistors that share the voltage." },
  ],
};
