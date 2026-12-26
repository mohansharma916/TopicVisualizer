import { solve, wait, type Part } from "@/lib/circuit";
import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { brightness, inAmps, inOhms, inSeconds, inVolts, part, readSlider, wire } from "../circuits";
import { counters } from "../kit";

const VOLTS = 9;
const LAMP = 50;
const input = [
  { name: "kilo", label: "Resistor", value: "10", range: { min: 1, max: 50, step: 1, unit: "kΩ" } },
  { name: "micro", label: "Capacitor", value: "100", range: { min: 10, max: 1000, step: 10, unit: "µF" } },
];

const circuit = (ohms: number, farads: number, volts = 0): Part[] => [
  { kind: "battery", id: "battery", a: "0", b: "plus", volts: VOLTS },
  { kind: "resistor", id: "r", a: "plus", b: "top", ohms },
  { kind: "capacitor", id: "c", a: "top", b: "0", farads, volts },
];

/** Voltage and current at 0, 1, 2 … times R × C, worked out by letting time pass. */
export function charging(ohms: number, farads: number, times = 5) {
  let parts = circuit(ohms, farads);
  return Array.from({ length: times + 1 }, (_, n) => {
    if (n > 0) parts = wait(parts, ohms * farads, 60);
    const volts = (parts[2] as Extract<Part, { kind: "capacitor" }>).volts;
    return { volts, amps: solve(parts).amps.r };
  });
}

function stepsFor(ohms: number, farads: number): Step[] {
  const rc = ohms * farads;
  const at = charging(ohms, farads);
  const first = at[0].amps;
  const flash = VOLTS / LAMP;

  type Options = { volts: number; amps: number; isDischarging?: boolean; open?: boolean };
  const draw = ({ volts, amps, isDischarging, open }: Options): Scene => ({
    entities: [
      wire("w1", [[0, 3.4], [0, 0], [2.6, 0]], isDischarging ? 0 : amps, first),
      wire("w2", [[2.6, 0], [7, 0], [7, 4.2]], isDischarging ? 0 : amps, first),
      wire("w3", [[7, 4.2], [7, 7]], isDischarging ? -amps : amps, isDischarging ? flash : first),
      wire("w4", [[7, 7], [0, 7], [0, 3.4]], isDischarging ? 0 : amps, first),
      ...part("battery", "battery", [0, 3.4], { facing: "-y", text: inVolts(VOLTS), label: "battery" }),
      ...part("switch", "switch", [2, 0], { facing: "x", glow: open || isDischarging ? 0 : 1 }),
      ...part("resistor", "resistor", [5, 0], { facing: "x", label: inOhms(ohms), ohms }),
      ...part("capacitor", "capacitor", [7, 4.2], { facing: "y", label: inVolts(volts), glow: volts / VOLTS }),
      ...(isDischarging
        ? [wire("flash", [[7, 0], [10.5, 0], [10.5, 7], [7, 7]], amps, flash), ...part("lamp", "lamp", [10.5, 4.2], { facing: "y", label: "lamp", glow: brightness(amps * amps * LAMP, 0.8) })]
        : []),
    ],
    focus: ["battery", "w1", "w2", "w4", ...(isDischarging ? ["flash"] : [])],
  });
  const curve = (count: number): Entity[] =>
    at.slice(0, count).flatMap(({ volts }, n): Entity[] => [
      { kind: "block", id: `t${n}`, at: [n * 1.5, 0], size: [1, 1, Math.max(0.05, volts * 0.36)], tone: n === count - 1 ? "active" : "base", text: String(n) },
      { kind: "label", id: `v${n}`, at: [n * 1.5 + 0.5, 0.5, volts * 0.36 + 0.75], text: inVolts(volts) },
    ]);
  const show = (n: number) => counters({ Time: inSeconds(rc * n), Capacitor: inVolts(at[n].volts), Current: inAmps(at[n].amps) });

  return [
    {
      title: "A flash needs a lot at once",
      text: "The flash of a camera needs more current than its battery can give, but only for a moment. Can you collect energy slowly and let it out quickly?",
      scene: draw({ volts: 0, amps: 0, open: true }),
    },
    {
      title: "A place to keep charge",
      text: "A capacitor is two metal plates, very close together but not touching. Charge that arrives on one plate cannot cross over. It stays and collects there.",
      callout: { kind: "idea", text: "How much fits is measured in farads. Usual sizes are millionths of that: µF." },
      scene: draw({ volts: 0, amps: 0, open: true }),
      counters: counters({ Capacitor: inVolts(0) }),
    },
    {
      title: "Close the switch",
      text: `The capacitor is empty and does not resist at all. So the full ${inVolts(VOLTS)} are across the resistor, and the most current flows right now: ${inAmps(first)}.`,
      scene: draw({ volts: 0, amps: first }),
      lines: [0],
      counters: show(0),
    },
    {
      title: `After ${inSeconds(rc)}: 63% full`,
      text: `${inOhms(ohms)} times ${Math.round(farads * 1e6)} µF is ${inSeconds(rc)}. After this time, every capacitor has reached 63% of the battery's voltage: ${inVolts(at[1].volts)} here.`,
      callout: { kind: "idea", text: "R × C is called the time constant." },
      scene: draw({ volts: at[1].volts, amps: at[1].amps }),
      lines: [1, 2],
      counters: show(1),
    },
    {
      title: "It gets slower and slower",
      text: `The fuller it is, the less voltage is left to push. In the next ${inSeconds(rc)} it gets 63% of what was missing, and reaches ${inVolts(at[2].volts)}.`,
      scene: draw({ volts: at[2].volts, amps: at[2].amps }),
      lines: [0, 2],
      counters: show(2),
    },
    {
      title: "Practically full",
      text: `After five times R × C, ${inSeconds(rc * 5)} here, it is at ${inVolts(at[5].volts)}. Hardly any current flows now. For a steady voltage, a full capacitor is like a gap in the wire.`,
      scene: draw({ volts: at[5].volts, amps: at[5].amps }),
      lines: [3],
      counters: show(5),
    },
    {
      title: "The same curve every time",
      text: "Here are the voltages after 0, 1, 2, 3, 4 and 5 times R × C. Big steps at first, then smaller and smaller. Drag the sliders: the time changes, but the curve does not.",
      scene: { entities: curve(6) },
      lines: [2],
      counters: counters({ "R × C": inSeconds(rc), "Nearly full after": inSeconds(rc * 5) }),
    },
    {
      title: "Let it all out",
      text: `Open the switch and join a lamp to the capacitor. With only ${inOhms(LAMP)} in the way, ${inAmps((at[5].volts / LAMP))} flow at once, far more than while charging. A bright flash, and it is empty after ${inSeconds(LAMP * farads * 5)}.`,
      callout: { kind: "watch-out", text: "Large capacitors stay charged after you pull the plug. In power supplies, that can be deadly." },
      scene: draw({ volts: at[5].volts, amps: at[5].volts / LAMP, isDischarging: true }),
      lines: [4],
      counters: counters({ "While charging": inAmps(first), "In the flash": inAmps(at[5].volts / LAMP) }),
    },
    {
      title: "The whole idea",
      text: "A capacitor collects charge, fast at first and then ever more slowly. R × C says how long it takes. It can give everything back at once, which makes it good for flashes, timers and smoothing.",
      scene: draw({ volts: at[5].volts, amps: at[5].amps }),
      lines: [0, 1, 2, 3],
      counters: counters({ "R × C": inSeconds(rc) }),
    },
  ];
}

export const build: BuildSteps = (values) => {
  const [kilo, micro] = input.map((field) => readSlider(values[field.name], field));
  if (typeof kilo === "string") return { error: kilo };
  if (typeof micro === "string") return { error: micro };
  return { steps: stepsFor(kilo * 1000, micro / 1e6) };
};

export const lesson: Lesson = {
  subject: "electronics",
  slug: "capacitor-charging",
  title: "Capacitor Charging",
  seoTitle: "How a Capacitor Charges: The RC Time Constant",
  description:
    "Watch a capacitor fill up through a resistor: 63% after one R × C, nearly full after five. Drag both parts to change the time, then fire a flash.",
  intro:
    "A capacitor stores charge. Through a resistor it fills quickly at first, then more and more slowly. After a time of R × C it has reached 63% of the battery's voltage, and after five times that it is practically full.",
  code: ["I = (battery - capacitor) / R", "time constant = R × C", "each R × C: 63% of what is missing", "after 5 × R × C: full, I is nearly 0", "discharge: I = capacitor volts / R"],
  steps: stepsFor(Number(input[0].value) * 1000, Number(input[1].value) / 1e6),
  input,
  questions: [
    {
      after: "After 1\u00a0s: 63% full",
      ask: "The first second brought 5.69\u00a0V. How much does the next one bring?",
      options: ["The same again", "Less", "More"],
      answer: 1,
      why: "The fuller the capacitor, the less voltage is left to push.",
    },
    {
      after: "The same curve every time",
      ask: "Now you empty it through only 50\u00a0Ω. How much current flows, compared with charging?",
      options: ["Much more", "The same", "Much less"],
      answer: 0,
      why: "Hardly anything holds it back, so nearly all the charge comes out at once.",
    },
  ],
  notes: [
    {
      title: "Where you find them",
      list: [
        "Camera flash: charge slowly, release at once.",
        "Power supplies: fill the gaps between the pulses of the mains, called smoothing.",
        "Timers: wait until the voltage has reached a certain level.",
        "Next to every chip: a tiny store for sudden needs.",
        "Touchscreens: your finger changes the capacitance.",
      ],
    },
    {
      title: "The formula",
      paragraphs: [
        "While charging: volts = battery × (1 - e^(-t / RC)). The number e is about 2.718. After one R × C, e^(-1) is 0.37, so 37% is still missing and 63% is there.",
        "While discharging: volts = start × e^(-t / RC). After one R × C, 37% is left.",
      ],
    },
    {
      title: "Handle with care",
      list: [
        "Electrolytic capacitors, the small cans, have a plus and a minus side. The stripe marks minus. The wrong way round, they can burst.",
        "The voltage printed on them is the limit. Stay well below it.",
        "Never open a power supply or a microwave oven. Their capacitors can hold a deadly charge for a long time.",
      ],
    },
  ],
  keywords: ["capacitor", "rc circuit", "time constant", "charging", "discharging", "farad", "smoothing", "timer", "flash"],
  related: [
    { path: "/electronics/voltage-divider", why: "The same loop with a second resistor instead of a capacitor." },
    { path: "/electronics/ohms-law", why: "What sets the current at each moment." },
  ],
};
