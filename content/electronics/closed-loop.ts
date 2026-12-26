import { solve } from "@/lib/circuit";
import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { brightness, inAmps, inVolts, part, readSlider, wire } from "../circuits";
import { counters } from "../kit";

const LAMP = 60;
const [INNER, SHORT_WIRE] = [1.5, 0.05]; // ohms inside the battery and in a short piece of wire
const FULL = 0.1;

const input = [{ name: "volts", label: "Battery", value: "6", range: { min: 1.5, max: 9, step: 0.5, unit: "V" } }];

/** The current through the lamp, with the switch open or closed. */
export const lampAmps = (volts: number, closed = true) =>
  solve([
    { kind: "battery", id: "battery", a: "0", b: "plus", volts },
    { kind: "resistor", id: "lamp", a: "plus", b: "end", ohms: LAMP },
    { kind: "switch", id: "switch", a: "end", b: "0", closed },
  ]).amps.lamp;

/** With a wire straight across the battery, beside the lamp. */
export const shorted = (volts: number) =>
  solve([
    { kind: "battery", id: "battery", a: "0", b: "plus", volts, inner: INNER },
    { kind: "resistor", id: "lamp", a: "plus", b: "0", ohms: LAMP },
    { kind: "resistor", id: "wire", a: "plus", b: "0", ohms: SHORT_WIRE },
  ]);

function stepsFor(volts: number): Step[] {
  const amps = lampAmps(volts);
  const glow = brightness(amps * amps * LAMP, 0.8);
  const short = shorted(volts);

  type Options = { amps?: number; gap?: boolean; open?: boolean; hasSwitch?: boolean; short?: boolean };
  const draw = ({ amps = 0, gap, open, hasSwitch, short: isShort }: Options): Scene => ({
    entities: [
      ...(isShort
        ? [
            wire("s1", [[0, 2.5], [0, 0], [3.5, 0]], short.amps.battery, FULL),
            wire("s2", [[3.5, 0], [3.5, 5]], short.amps.wire, FULL),
            wire("s3", [[3.5, 5], [0, 5], [0, 2.5]], short.amps.battery, FULL),
            wire("s4", [[3.5, 0], [8, 0], [8, 2.5]], amps, FULL),
            wire("s5", [[8, 2.5], [8, 5], [3.5, 5]], amps, FULL),
          ]
        : [wire("there", [[0, 2.5], [0, 0], [8, 0], [8, 2.5]], amps, FULL)]),
      ...(isShort ? [] : gap ? [wire("back", [[8, 2.5], [8, 5], [6, 5]], amps, FULL), wire("rest", [[2, 5], [0, 5], [0, 2.5]], amps, FULL)] : [wire("back", [[8, 2.5], [8, 5], [0, 5], [0, 2.5]], amps, FULL)]),
      ...part("battery", "battery", [0, 2.5], { facing: "-y", text: inVolts(volts), label: "battery" }),
      ...part("lamp", "lamp", [8, 2.5], { facing: "y", label: "lamp", glow: isShort ? brightness(short.amps.lamp ** 2 * LAMP, 0.8) : amps ? glow : 0 }),
      ...(hasSwitch ? part("switch", "switch", [4, 5], { facing: "-x", label: open ? "open" : "closed", glow: open ? 0 : 1 }) : []),
    ],
    focus: ["battery", "lamp", ...(isShort ? ["s1", "s3", "s5"] : ["there", "back"])],
  });

  return [
    {
      title: "Why does it stay dark?",
      text: "A battery, a lamp and a wire from one to the other. In a water pipe, water would come out at the end. Here nothing happens at all. What is missing?",
      scene: draw({ gap: true }),
      counters: counters({ Current: inAmps(0) }),
    },
    {
      title: "Current needs a way back",
      text: "A wire is full of tiny charges, the dots, like a bicycle chain is full of links. They can only move if all of them can. With a gap at the end, none of them can.",
      callout: { kind: "idea", text: "No gap anywhere, or no current anywhere." },
      scene: draw({ gap: true }),
      lines: [0],
      counters: counters({ Current: inAmps(0) }),
    },
    {
      title: "Close the loop",
      text: `A second wire leads back to the battery. Now all the dots move at the same moment, and the lamp is on. How much flows is called current, measured in amps. Here it is ${inAmps(amps)}.`,
      scene: draw({ amps }),
      lines: [0, 1],
      counters: counters({ Current: inAmps(amps) }),
    },
    {
      title: "The lamp does not use up current",
      text: "Compare the dots before and after the lamp: same speed, same number. What the lamp takes is energy, which the battery gives to each charge as it passes.",
      callout: { kind: "watch-out", text: "“The current is used up” is the most common mistake in electronics." },
      scene: draw({ amps }),
      lines: [2],
      counters: counters({ "Before the lamp": inAmps(amps), "After the lamp": inAmps(amps) }),
    },
    {
      title: "Open it anywhere, and all stops",
      text: "A switch is a gap that you can open and close. This one is after the lamp, on the way back. It turns the lamp off just as well as one in front of it.",
      scene: draw({ hasSwitch: true, open: true }),
      lines: [0],
      counters: counters({ Current: inAmps(0) }),
    },
    {
      title: "From plus to minus",
      text: "Close it again. By agreement we say that current flows from plus, the golden end of the battery, through the lamp to minus. All diagrams use this.",
      callout: { kind: "watch-out", text: "In metal, it is electrons that move, and they go the other way. The calculations come out the same." },
      scene: draw({ amps, hasSwitch: true }),
      lines: [1],
      counters: counters({ Current: inAmps(amps) }),
    },
    {
      title: "Never join plus and minus directly",
      text: `A wire straight across the battery is a loop too, with almost nothing to hold the current back: ${inAmps(short.amps.wire)}. The lamp goes dark, and the wire and the battery get hot.`,
      callout: { kind: "watch-out", text: "This is a short circuit. With large batteries it can start a fire." },
      scene: draw({ amps: short.amps.lamp, short: true }),
      lines: [3],
      counters: counters({ "In the wire": inAmps(short.amps.wire), "In the lamp": inAmps(short.amps.lamp) }),
    },
    {
      title: "The whole idea",
      text: "Current flows only in a closed loop, from plus through something useful and back to minus. It is the same everywhere in the loop, and one gap stops all of it.",
      scene: draw({ amps, hasSwitch: true }),
      lines: [0, 1, 2],
      counters: counters({ Current: inAmps(amps) }),
    },
  ];
}

export const build: BuildSteps = (values) => {
  const volts = readSlider(values.volts, input[0]);
  return typeof volts === "string" ? { error: volts } : { steps: stepsFor(volts) };
};

export const lesson: Lesson = {
  subject: "electronics",
  slug: "closed-loop",
  title: "The Closed Loop",
  seoTitle: "Why Current Needs a Closed Circuit, Step by Step",
  description:
    "See why a lamp with one wire stays dark, what a switch really does, and what a short circuit is. Move a slider and watch the current change.",
  intro:
    "Electric current flows only in a closed loop: out of the battery, through the lamp and back. One gap anywhere stops all of it at once. And a loop with nothing useful in it is a short circuit, which is dangerous.",
  code: ["a gap anywhere: no current", "closed: plus -> lamp -> minus", "current before = current after", "no resistance in the loop: far too much"],
  steps: stepsFor(Number(input[0].value)),
  input,
  questions: [
    {
      after: "Close the loop",
      ask: "Is the current after the lamp smaller than before it?",
      options: ["Yes, the lamp uses some of it", "No, it is the same"],
      answer: 1,
      why: "It is one loop, so all charges move together. The lamp takes energy, not charges.",
    },
    {
      after: "The lamp does not use up current",
      ask: "You put a switch after the lamp, on the way back, and open it. What does the lamp do?",
      options: ["It goes dark", "It stays on", "It gets dimmer"],
      answer: 0,
      why: "A gap anywhere stops the whole loop.",
    },
  ],
  notes: [
    {
      title: "Words you will need",
      list: [
        "Voltage, in volts (V): how hard the battery pushes.",
        "Current, in amps (A): how much charge passes each second. 1 A is 1,000 mA.",
        "Circuit: a closed loop for the current.",
        "Open circuit: a loop with a gap. Short circuit: a loop with almost nothing to hold the current back.",
      ],
    },
    {
      title: "Work safely",
      paragraphs: [
        "Everything here is meant for small batteries. Never experiment with the mains sockets in your home: that voltage can kill.",
        "Be careful with lithium batteries, such as those from phones. When they are shorted or damaged, they can burn.",
      ],
    },
    {
      title: "Find the fault",
      list: [
        "Is the lamp good? Try it directly at the battery.",
        "Is the battery empty? Measure its voltage.",
        "Is there a gap? Follow the loop with your finger, from plus back to minus.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "A small calculator works out every current. We treat the lamp as a fixed 60 ohms. A real lamp with a glowing wire has less resistance when it is cold. For the short circuit we count 1.5 ohms inside the battery, which is typical for a small 9 V one.",
      ],
    },
  ],
  keywords: ["circuit", "current", "battery", "switch", "open circuit", "short circuit", "electricity basics", "electrons", "lamp"],
  related: [
    { path: "/electronics/ohms-law", why: "How to calculate the current instead of guessing." },
    { path: "/electronics/series-and-parallel", why: "What happens with two lamps in the loop." },
  ],
};
