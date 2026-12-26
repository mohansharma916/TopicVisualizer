import { solve, type Part } from "@/lib/circuit";
import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { brightness, inAmps, inOhms, inVolts, part, readSlider, wire } from "../circuits";
import { counters } from "../kit";

const VOLTS = 9;
const FULL = 0.06;
const input = [
  { name: "a", label: "Lamp A", value: "100", range: { min: 50, max: 500, step: 10, unit: "Ω" } },
  { name: "b", label: "Lamp B", value: "200", range: { min: 50, max: 500, step: 10, unit: "Ω" } },
];
const battery: Part = { kind: "battery", id: "battery", a: "0", b: "plus", volts: VOLTS };
const lamp = (id: string, from: string, to: string, ohms: number): Part => ({ kind: "resistor", id, a: from, b: to, ohms });

/** Two lamps one after the other. Without B, there is a gap where it was. */
export const inSeries = (a: number, b: number | null) => solve([battery, lamp("a", "plus", "mid", a), ...(b === null ? [] : [lamp("b", "mid", "0", b)])]);
/** Two lamps side by side. */
export const inParallel = (a: number, b: number | null) => solve([battery, lamp("a", "plus", "0", a), ...(b === null ? [] : [lamp("b", "plus", "0", b)])]);

function stepsFor(a: number, b: number): Step[] {
  const glow = (amps: number, ohms: number) => brightness(amps * amps * ohms, 0.8);
  const series = (isBroken = false, still = false): Scene => {
    const { amps } = inSeries(a, isBroken ? null : b);
    const i = isBroken || still ? 0 : amps.a;
    return {
      entities: [
        wire("w1", [[0, 3], [0, 0], [8, 0], [8, 1.4]], i, FULL),
        wire("w2", [[8, 1.4], [8, 4.6]], i, FULL),
        wire("w3", [[8, 4.6], [8, 6], [0, 6], [0, 3]], i, FULL),
        ...part("battery", "battery", [0, 3], { facing: "-y", text: inVolts(VOLTS), label: "battery" }),
        ...part("lamp", "a", [8, 1.4], { facing: "y", label: `A ${inOhms(a)}`, glow: glow(i, a) }),
        ...part("lamp", "b", [8, 4.6], { facing: "y", label: isBroken ? "B broken" : `B ${inOhms(b)}`, glow: glow(i, b), down: isBroken }),
      ],
      focus: ["battery", "w1", "w3", "b"],
    };
  };
  const parallel = (isBroken = false): Scene => {
    const { amps } = inParallel(a, isBroken ? null : b);
    const [ia, ib] = [amps.a, amps.b ?? 0];
    return {
      entities: [
        wire("p1", [[0, 3], [0, 0], [5, 0]], ia + ib, FULL),
        wire("p2", [[5, 0], [5, 6]], ia, FULL),
        wire("p3", [[5, 0], [9.5, 0], [9.5, 6], [5, 6]], ib, FULL),
        wire("p4", [[5, 6], [0, 6], [0, 3]], ia + ib, FULL),
        ...part("battery", "battery", [0, 3], { facing: "-y", text: inVolts(VOLTS), label: "battery" }),
        ...part("lamp", "a", [5, 3], { facing: "y", label: `A ${inOhms(a)}`, glow: glow(ia, a) }),
        ...part("lamp", "b", [9.5, 3], { facing: "y", label: isBroken ? "B broken" : `B ${inOhms(b)}`, glow: glow(ib, b), down: isBroken }),
      ],
    };
  };
  const one = inSeries(a, b);
  const two = inParallel(a, b);
  const total = VOLTS / two.amps.battery;
  const [va, vb] = [VOLTS - one.volts.mid, one.volts.mid];

  return [
    {
      title: "Two lamps, one battery",
      text: "You want to light two lamps with one battery. You can put them one after the other, or side by side. Does it make a difference? It makes all the difference.",
      scene: series(false, true),
    },
    {
      title: "One after the other",
      text: `This is called series. There is only one way, so the same current goes through both. Their resistances add up: ${inOhms(a)} + ${inOhms(b)} = ${inOhms(a + b)}. So ${inAmps(one.amps.a)} flows.`,
      scene: series(),
      lines: [0, 1],
      counters: counters({ "Through A": inAmps(one.amps.a), "Through B": inAmps(one.amps.b) }),
    },
    {
      title: "They share the voltage",
      text: `The battery's ${inVolts(VOLTS)} are split up: ${inVolts(va)} for A and ${inVolts(vb)} for B. ${a === b ? "They are equal, so each gets half." : `${a > b ? "A" : "B"} holds back more, so it gets more, and shines brighter.`}`,
      callout: { kind: "idea", text: "In series: same current, shared voltage." },
      scene: series(),
      lines: [2],
      counters: counters({ "Across A": inVolts(va), "Across B": inVolts(vb), Together: inVolts(VOLTS) }),
    },
    {
      title: "One breaks, both go dark",
      text: "Lamp B burns out. Now there is a gap in the only loop, and lamp A goes dark too, although nothing is wrong with it. Old strings of fairy lights were like this.",
      scene: series(true),
      lines: [0],
      counters: counters({ "Through A": inAmps(0), "Through B": inAmps(0) }),
    },
    {
      title: "Side by side",
      text: `This is called parallel. Each lamp has its own loop, straight to the battery. Both get the full ${inVolts(VOLTS)}, and shine brighter than before.`,
      scene: parallel(),
      lines: [3],
      counters: counters({ "Across A": inVolts(VOLTS), "Across B": inVolts(VOLTS) }),
    },
    {
      title: "Currents add up",
      text: `${inAmps(two.amps.a)} go through A and ${inAmps(two.amps.b)} through B. Where the wires meet, they join. The battery has to deliver both: ${inAmps(two.amps.battery)}.`,
      callout: { kind: "idea", text: "In parallel: same voltage, currents add up." },
      scene: parallel(),
      lines: [4],
      counters: counters({ "Through A": inAmps(two.amps.a), "Through B": inAmps(two.amps.b), Battery: inAmps(two.amps.battery) }),
    },
    {
      title: "One breaks, the other stays on",
      text: "Lamp B burns out again. Lamp A still has its own loop, and does not even notice. This is how the lamps and sockets in your home are connected.",
      scene: parallel(true),
      lines: [3],
      counters: counters({ "Through A": inAmps(two.amps.a), "Through B": inAmps(0) }),
    },
    {
      title: "More lamps, less resistance",
      text: `To the battery, both together look like a single ${inOhms(total)}. That is less than either of them, because there are two ways instead of one.`,
      callout: { kind: "cost", text: "Each new way draws more current. Too many devices on one socket make the cable hot." },
      scene: parallel(),
      lines: [5],
      counters: counters({ "In series": inOhms(a + b), "In parallel": inOhms(total) }),
    },
    {
      title: "The whole idea",
      text: "One way means one current, and the voltage is shared. Several ways mean one voltage, and the currents add up. Follow the loops with your finger, and you see which it is.",
      scene: parallel(),
      lines: [1, 2, 3, 4],
    },
  ];
}

export const build: BuildSteps = (values) => {
  const [a, b] = input.map((field) => readSlider(values[field.name], field));
  if (typeof a === "string") return { error: a };
  if (typeof b === "string") return { error: b };
  return { steps: stepsFor(a, b) };
};

export const lesson: Lesson = {
  subject: "electronics",
  slug: "series-and-parallel",
  title: "Series and Parallel",
  seoTitle: "Series and Parallel Circuits, Compared Step by Step",
  description:
    "Two lamps, one battery, two ways to connect them. See who gets which voltage and current, what happens when one breaks, and change the lamps live.",
  intro:
    "In series, parts sit one after the other: the same current goes through all of them, and they share the voltage. In parallel, each has its own loop: all get the full voltage, and their currents add up.",
  code: ["series: one loop, one gap stops all", "  I is the same, R = A + B", "  V is shared: V = VA + VB", "parallel: a loop for each, same V", "  I = IA + IB", "  1/R = 1/A + 1/B"],
  steps: stepsFor(Number(input[0].value), Number(input[1].value)),
  input,
  questions: [
    {
      after: "They share the voltage",
      ask: "Lamp B burns out. What does lamp A do?",
      options: ["It goes dark", "It shines brighter", "Nothing changes"],
      answer: 0,
      why: "There is only one loop, and now it has a gap.",
    },
    {
      after: "Currents add up",
      ask: "Lamp B burns out again, but this time side by side. What does lamp A do?",
      options: ["It goes dark", "It gets dimmer", "Nothing changes"],
      answer: 2,
      why: "It has a loop of its own.",
    },
  ],
  notes: [
    {
      title: "Where you find them",
      list: [
        "Batteries in a remote control are in series: 1.5 V + 1.5 V = 3 V.",
        "The sockets in a home are in parallel: each device gets the full voltage.",
        "A switch or a fuse is in series with what it controls.",
        "LED strips mix both: groups of three LEDs in series, and many groups in parallel.",
      ],
    },
    {
      title: "Quick checks",
      list: [
        "Two equal resistors in parallel have half the resistance of one.",
        "In parallel, the total is always smaller than the smallest.",
        "In series, the total is always larger than the largest.",
      ],
    },
    {
      title: "Measuring",
      paragraphs: [
        "A voltmeter goes in parallel: you touch both sides of a part. An ammeter goes in series: you open the loop and let the current pass through the meter. An ammeter held across a battery is a short circuit.",
      ],
    },
  ],
  keywords: ["series circuit", "parallel circuit", "kirchhoff", "voltage", "current", "resistance", "total resistance", "lamps", "junction"],
  related: [
    { path: "/electronics/voltage-divider", why: "Sharing the voltage in series, put to use." },
    { path: "/electronics/ohms-law", why: "The rule behind all the numbers here." },
  ],
};
