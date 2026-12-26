import { BASE_DROP, solve, type Part } from "@/lib/circuit";
import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { brightness, inAmps, inOhms, inVolts, inWatts, part, readSlider, wire } from "../circuits";
import { counters } from "../kit";

const [VOLTS, PIN, LAMP, GAIN] = [9, 5, 100, 100];
const FULL = 0.06;
const input = [{ name: "kilo", label: "Base resistor", value: "2", range: { min: 1, max: 50, step: 1, unit: "kΩ" } }];

/** A chip's pin that drives a lamp through a transistor. */
export function drive(base: number, isOn = true) {
  const parts: Part[] = [
    { kind: "battery", id: "battery", a: "0", b: "plus", volts: VOLTS },
    { kind: "battery", id: "pin", a: "0", b: "pin", volts: isOn ? PIN : 0 },
    { kind: "resistor", id: "rb", a: "pin", b: "base", ohms: base },
    { kind: "resistor", id: "lamp", a: "plus", b: "collector", ohms: LAMP },
    { kind: "transistor", id: "q", base: "base", collector: "collector", emitter: "0", gain: GAIN },
  ];
  const { amps, volts } = solve(parts);
  return { base: amps["q.base"] ?? 0, lamp: amps.lamp, left: volts.collector, heat: volts.collector * amps.lamp };
}

function stepsFor(base: number): Step[] {
  const on = drive(base);
  const isFull = on.left < 0.25;
  const weak = drive(39_000);
  const most = VOLTS / LAMP;
  const needed = (VOLTS - 0.2) / LAMP / GAIN;

  type Options = { on?: boolean; ohms?: number; hasTransistor?: boolean; hasBase?: boolean };
  const draw = ({ on: isOn = true, ohms = base, hasTransistor = true, hasBase = true }: Options = {}): Scene => {
    const { base: ib, lamp: il } = hasTransistor && hasBase ? drive(ohms, isOn) : { base: 0, lamp: 0 };
    return {
      entities: [
        wire("w1", [[0, 2.4], [0, 0], [8, 0], [8, 1.6]], il, FULL),
        ...(hasTransistor
          ? [wire("w2", [[8, 1.6], [8, 4.4]], il, FULL), wire("w3", [[8, 4.4], [8, 7]], il, FULL)]
          : [wire("w2", [[8, 1.6], [8, 3]], 0)]),
        wire("w4", [[8, 7], [3, 7]], il, FULL),
        wire("w5", [[3, 7], [0, 7], [0, 2.4]], il, FULL),
        ...part("battery", "battery", [0, 2.4], { facing: "-y", text: inVolts(VOLTS), label: "battery" }),
        ...part("lamp", "lamp", [8, 1.6], { facing: "y", label: "lamp", glow: brightness(il * il * LAMP, 0.8) }),
        ...(hasBase
          ? [
              wire("b1", [[3, 7], [3, 4.4], [5.2, 4.4]], ib, FULL / 20),
              wire("b2", [[5.2, 4.4], [8, 4.4]], ib, FULL / 20),
              ...part("battery", "pin", [3, 5.7], { facing: "-y", length: 1.4, label: isOn ? "pin on" : "pin off", tone: isOn ? "done" : "muted" }),
              ...part("resistor", "rb", [5.2, 4.4], { facing: "x", label: inOhms(ohms) }),
            ]
          : []),
        ...(hasTransistor ? part("transistor", "transistor", [8, 4.4], { facing: "y", label: "transistor", glow: il / most }) : []),
      ],
      focus: ["battery", "w1", "w4", "w5"],
    };
  };

  return [
    {
      title: "The chip is too weak",
      text: `A small computer chip should turn on a lamp. The lamp needs ${inVolts(VOLTS)} and ${inAmps(most)}. A pin of the chip gives ${inVolts(PIN)} and at most about 20 mA. You need something that listens to the chip and switches the lamp.`,
      scene: draw({ hasTransistor: false, hasBase: false }),
    },
    {
      title: "A part with three legs",
      text: "A transistor sits in the lamp's loop like a switch. Current wants to go in at the collector and out at the emitter. The third leg, the base, decides whether it may.",
      scene: draw({ on: false }),
      lines: [0],
      counters: counters({ "Into the base": inAmps(0), "Through the lamp": inAmps(0) }),
    },
    {
      title: "No signal, no light",
      text: "The chip's pin is off, at 0 V. Nothing flows into the base, so the transistor blocks, and the lamp stays dark although the battery is connected.",
      scene: draw({ on: false }),
      lines: [0],
      counters: counters({ "Into the base": inAmps(0), "Through the lamp": inAmps(0) }),
    },
    {
      title: isFull ? "A little opens the way for a lot" : "It opens, but not all the way",
      text: `The pin goes to ${inVolts(PIN)}. The base takes ${inVolts(BASE_DROP)} for itself, and ${inOhms(base)} let ${inAmps(on.base)} through. That is enough for ${inAmps(on.lamp)} through the lamp.`,
      scene: draw(),
      lines: [1, 2],
      counters: counters({ "Into the base": inAmps(on.base), "Through the lamp": inAmps(on.lamp) }),
    },
    {
      title: "It multiplies",
      text: `This transistor lets up to ${GAIN} times the base current through. ${isFull ? `It could carry ${inAmps(on.base * GAIN)} now, but the lamp takes no more than it needs.` : `${inAmps(on.base)} times ${GAIN} is ${inAmps(on.lamp)}, and the lamp could take more.`}`,
      callout: { kind: "idea", text: "It creates no energy. The battery feeds the lamp, and the base only opens the gate." },
      scene: draw(),
      lines: [2],
      counters: counters({ "Base × gain": inAmps(on.base * GAIN), "Through the lamp": inAmps(on.lamp) }),
    },
    {
      title: "Half open is the worst",
      text: `With 39 kΩ the base gets only ${inAmps(weak.base)}. The lamp is dim, and ${inVolts(weak.left)} stay across the transistor. It has to turn them into heat: ${inWatts(weak.heat)}.`,
      callout: { kind: "cost", text: "A switch should be fully on or fully off. In between, it gets hot." },
      scene: draw({ ohms: 39_000 }),
      lines: [3],
      counters: counters({ "Across the transistor": inVolts(weak.left), Heat: inWatts(weak.heat) }),
    },
    {
      title: "Give the base more than enough",
      text: `The lamp's current divided by ${GAIN} is ${inAmps(needed)}. That is the least the base needs. Take about three times as much, to be safe: a base resistor of ${inOhms(Math.floor((PIN - BASE_DROP) / (3 * needed) / 100) * 100)} or a little less.`,
      callout: { kind: "watch-out", text: "Never leave the resistor out. The base is like an LED: it does not limit its own current." },
      scene: draw({ ohms: Math.floor((PIN - BASE_DROP) / (3 * needed) / 100) * 100 }),
      lines: [4],
      counters: counters({ "Least needed": inAmps(needed), "Better": inAmps(3 * needed) }),
    },
    {
      title: "And very, very fast",
      text: "Nothing moves inside, so nothing wears out. A transistor can switch millions of times a second. The chip in your phone holds billions of them, each switching others on and off.",
      scene: draw(),
      lines: [0, 2],
    },
    {
      title: "The whole idea",
      text: "A small current into the base allows a large one from collector to emitter. Give the base clearly more than it needs, always through a resistor, and you have a switch without moving parts.",
      scene: draw(),
      lines: [0, 1, 2],
      counters: counters({ "Into the base": inAmps(on.base), "Through the lamp": inAmps(on.lamp) }),
    },
  ];
}

export const build: BuildSteps = (values) => {
  const kilo = readSlider(values.kilo, input[0]);
  return typeof kilo === "string" ? { error: kilo } : { steps: stepsFor(kilo * 1000) };
};

export const lesson: Lesson = {
  subject: "electronics",
  slug: "transistor-switch",
  title: "Transistor as a Switch",
  seoTitle: "How a Transistor Works as a Switch, Step by Step",
  description:
    "A chip's weak pin turns on a lamp through a transistor. Drag the base resistor, see it open fully or only halfway, and learn to choose the right one.",
  intro:
    "A transistor is a switch without moving parts. A small current into its base allows a much larger one to flow from collector to emitter. That is how a weak chip can turn on lamps, motors and other transistors.",
  code: ["base current = 0: off", "base current = (pin - 0.7 V) / base R", "lamp current <= base current × gain", "half open: V × I becomes heat", "base current: 3 × lamp current / gain"],
  steps: stepsFor(Number(input[0].value) * 1000),
  input,
  questions: [
    {
      after: "No signal, no light",
      ask: "The chip gives about 2\u00a0mA. How much can flow through the lamp?",
      options: ["At most 2\u00a0mA", "Far more", "Nothing"],
      answer: 1,
      why: "The chip only opens the way. The battery feeds the lamp.",
    },
    {
      after: "It multiplies",
      ask: "What happens when the base gets too little current?",
      options: ["The chip breaks", "The lamp gets brighter", "The transistor gets warm"],
      answer: 2,
      why: "It is only half open, so part of the battery's voltage stays across it and turns into heat.",
    },
  ],
  notes: [
    {
      title: "Two families",
      list: [
        "Bipolar, as in this lesson: controlled by a small current into the base.",
        "MOSFET: controlled by a voltage at its gate, and takes almost no current. Chips are made of these, and they are the usual choice for motors and LED strips.",
        "NPN switches the minus side, as here. PNP switches the plus side, and works the other way round.",
      ],
    },
    {
      title: "Motors need one part more",
      paragraphs: [
        "When you switch off a motor or a relay, its coil keeps pushing current for a moment, and can create a voltage high enough to destroy the transistor. Put a diode across the coil, pointing towards plus, to give this current a way round.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "We count a gain of 100, 0.7 V at the base and 0.2 V left when fully open. Real transistors differ a lot: the same type may have a gain of 100 or 300. That is why you give the base more than the least it needs.",
      ],
    },
  ],
  keywords: ["transistor", "npn", "bjt", "base", "collector", "emitter", "gain", "saturation", "switch", "mosfet"],
  related: [
    { path: "/electronics/led-and-resistor", why: "Why the base, like an LED, needs a resistor." },
    { path: "/electronics/closed-loop", why: "What a switch does to a circuit." },
  ],
};
