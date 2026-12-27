import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, listing, readNumber, spot } from "../kit";
import { table } from "../security";

/** Taxi rides: how far, and what they cost. */
export const rides = [[1, 3], [2, 6], [4, 12]];
const mean = (numbers: number[]) => numbers.reduce((a, b) => a + b) / numbers.length;
export const loss = (weight: number) => mean(rides.map(([km, price]) => (weight * km - price) ** 2));
export const slope = (weight: number) => mean(rides.map(([km, price]) => 2 * km * (weight * km - price)));

/** The real gradient descent: every weight on the way, the first one included. */
export function learn(start: number, rate: number, steps: number): number[] {
  const weights = [start];
  for (let i = 0; i < steps; i++) weights.push(weights[i] - rate * slope(weights[i]));
  return weights;
}

/** Two digits are enough to look at. With a real minus sign. */
export const short = (n: number) => String(Number(n.toFixed(Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2))).replace("-", "−");

/** A loss that is not quite 0 should not look like 0. */
const lossOf = (weight: number) => (loss(weight) > 0 && loss(weight) < 0.005 ? "almost 0" : short(loss(weight)));

const LAST = 5;
const TALL = 3.4;
/** Where a weight stands: the columns run straight across the screen, so that the valley looks like one. */
const across = (weight: number) => spot((weight - LAST / 2) * 4.2, 0);
const heightAt = (weight: number) => Math.max(0.12, (loss(weight) / loss(0)) * TALL);

/** The loss for each weight as a row of columns, which form a valley. The model stands on it as a pointer. */
function valley(weight?: number, before: number[] = []): Scene {
  const stands = weight === undefined ? undefined : Math.min(LAST, Math.max(0, weight));
  const columns = Array.from({ length: LAST * 2 + 1 }, (_, i) => i / 2);
  const nearestTo = (one: number) => Math.round(Math.min(LAST, Math.max(0, one)) * 2) / 2;
  const seen = before.map(nearestTo);
  return {
    entities: [
      ...columns.map((at): Entity => {
        const [x, y] = across(at);
        return { kind: "block", id: `column-${at}`, at: [x - 0.5, y - 0.5], size: [1, 1, heightAt(at)], tone: stands !== undefined && nearestTo(stands) === at ? "active" : seen.includes(at) ? "done" : "base", text: Number.isInteger(at) ? String(at) : undefined };
      }),
      ...(stands === undefined || weight === undefined
        ? []
        : [{ kind: "pointer", id: "model", at: [...(across(stands) as [number, number]), Math.max(heightAt(stands), heightAt(nearestTo(stands)))], text: weight === stands ? short(weight) : `${short(weight)}, far off` } satisfies Entity]),
    ],
  };
}

/** The rides, what the model guesses, and how far off it is. */
function guesses(weight: number, withMistake = true): Scene {
  return {
    entities: table("ride", [0, 0], [
      { id: "head", cells: ["km", "real price", "guess", ...(withMistake ? ["off by"] : [])], tone: "muted" },
      ...rides.map(([km, price]) => {
        const off = Math.abs(price - weight * km);
        return { id: String(km), cells: [String(km), `$${price}`, `$${short(weight * km)}`, ...(withMistake ? [short(off)] : [])], tones: [undefined, undefined, off < 0.1 ? ("done" as const) : ("active" as const), off < 0.1 ? ("done" as const) : ("active" as const)] };
      }),
    ]),
  };
}

const RATE = 0.05;
const way = learn(0, RATE, 5);
const [first, second, third, fourth] = way;
const last = way.at(-1)!;
const LARGE = 0.15;
const wild = learn(2, LARGE, 4);

const steps: Step[] = [
  {
    title: "Find the rule in the examples",
    text: "Three taxi rides: 1 km for $3, 2 km for $6, and 4 km for $12. You see the rule. A model has to find it: price = weight × km. It starts with any weight, say 0, so it guesses $0 for each ride.",
    scene: guesses(0, false),
    lines: [0, 1],
  },
  {
    title: "How wrong is it?",
    text: `Take each mistake, square it, and take the average. This one number says how wrong the model is, and is called the loss. Now it is ${lossOf(0)}. Squaring makes large mistakes count more.`,
    scene: guesses(0),
    counters: counters({ Loss: lossOf(0) }),
    lines: [2],
  },
  {
    title: "A valley of mistakes",
    text: "Here is the loss for each weight from 0 to 5. The best weight is at the bottom. But the model can't see this picture. It only knows the place where it stands, as if in fog.",
    scene: valley(first),
    counters: counters({ Weight: short(first), Loss: lossOf(first) }),
  },
  {
    title: "Feel the slope",
    text: `What happens to the loss if the weight grows a little? A bit of arithmetic tells: the slope here is ${short(slope(first))}. It goes down steeply, so a larger weight is better.`,
    callout: { kind: "idea", text: "The slope tells which way to go, and how steep it is." },
    scene: valley(first),
    counters: counters({ Weight: short(first), Slope: short(slope(first)) }),
    lines: [3],
  },
  {
    title: "Take a step",
    text: `Take a small part of the slope, here ${RATE}, and subtract it: 0 − ${RATE} × ${short(slope(first))} = ${short(second)}. This small part is the learning rate. The loss falls from ${lossOf(first)} to ${lossOf(second)}.`,
    scene: valley(second, [first]),
    counters: counters({ Weight: short(second), Loss: lossOf(second) }),
    lines: [4],
  },
  {
    title: "And again, and again",
    text: `Near the bottom it is less steep, so the steps get smaller by themselves: ${listing([third, fourth, last].map(short))}. This is gradient descent: feel the slope, step down, repeat.`,
    scene: valley(last, way.slice(0, -1)),
    counters: counters({ Weight: short(last), Loss: lossOf(last) }),
    lines: [1, 2, 3, 4],
  },
  {
    title: "It works for rides it never saw",
    text: `The model guesses the three rides almost exactly. Now ask for 10 km, which was in no example: ${short(last)} × 10 is $${(last * 10).toFixed(2)}. It did not store the examples. It found the rule behind them.`,
    scene: guesses(last),
    counters: counters({ "10 km": `$${(last * 10).toFixed(2)}` }),
  },
  {
    title: "Steps that are too large",
    text: `With a learning rate of ${LARGE}, it jumps across the valley, lands higher on the other side, and jumps back: ${listing(wild.map(short))}. The loss grows instead of falling.`,
    callout: { kind: "watch-out", text: "Too small is no good either: then it takes forever." },
    scene: valley(wild.at(-1), wild.slice(0, -1)),
    counters: counters({ Weight: short(wild.at(-1)!), Loss: lossOf(wild.at(-1)!) }),
    lines: [4],
  },
  {
    title: "Learned by heart",
    text: "With many weights and few examples, a model can simply learn each example by heart. It is perfect on those, and bad at everything else. This is called overfitting.",
    callout: { kind: "watch-out", text: "Keep some examples aside, and test the model with those." },
    scene: {
      entities: table("exam", [0, 0], [
        { id: "seen", cells: ["rides it has seen", "all right"], tones: [undefined, "done"] },
        { id: "new", cells: ["new rides", "mostly wrong"], tones: [undefined, "active"] },
      ]),
    },
  },
  {
    title: "The same step, for billions of weights",
    text: "For an LLM, an example is a piece of text, and the guess is its next token. If the right one got a low chance, the loss is high. Then every weight gets its own slope and its own small step.",
    callout: { kind: "cost", text: "And that for trillions of tokens. It takes thousands of graphics cards for weeks." },
    scene: { entities: table("text", [0, 0], [{ id: "example", cells: ["the cat sat on the", "mat"], tones: [undefined, "done"] }, { id: "guess", cells: ["chance it gave", "2%"], tones: ["muted", "active"] }]) },
    lines: [1, 2, 3, 4],
  },
  {
    title: "The whole idea",
    text: "Guess, measure how wrong it was, feel which way is down, and take a small step. Nobody tells the model the rule. It gets examples, and a number that says how wrong it is.",
    scene: valley(last, way.slice(0, -1)),
  },
];

export const build: BuildSteps = (values) => {
  const [start, percent] = [readNumber(values.start, "The first weight", 0, 5), readNumber(values.rate, "The learning rate", 1, 20)];
  if (typeof start === "string") return { error: start };
  if (typeof percent === "string") return { error: percent };
  const rate = percent / 100;
  const weights = learn(start, rate, 5);
  const end = weights.at(-1)!;
  const [before, after] = [loss(start), loss(end)];
  const verdict =
    before === 0
      ? "It started at the bottom, where the slope is 0. So it stays there."
      : after > before
        ? "The loss grew. Each step jumps too far across the valley. Try a smaller learning rate."
        : after < 0.01
          ? "It has as good as arrived at 3."
          : "It is on its way to 3, but not there yet.";
  return {
    steps: [
      { title: `Start at ${start}`, text: `The loss is ${lossOf(start)} and the slope is ${short(slope(start))}. The step is ${rate} × the slope, in the other direction.`, scene: valley(start), counters: counters({ Weight: start, Loss: lossOf(start) }), lines: [0, 1, 2, 3] },
      { title: "One step", text: `${start} − ${rate} × ${short(slope(start))} = ${short(weights[1])}. The loss is ${lossOf(weights[1])} now.`, scene: valley(weights[1], [start]), counters: counters({ Weight: short(weights[1]), Loss: lossOf(weights[1]) }), lines: [4] },
      { title: "After five steps", text: `The weights were ${listing(weights.map(short))}. ${verdict}`, scene: valley(end, weights.slice(0, -1)), counters: counters({ Weight: short(end), Loss: lossOf(end) }), lines: [1, 2, 3, 4] },
    ],
  };
};

export const python = `def learn(examples, weight=0.0, rate=0.05, steps=5):
    for _ in range(steps):
        # How the loss changes when the weight grows a little.
        slope = sum(2 * x * (weight * x - y) for x, y in examples) / len(examples)
        weight -= rate * slope
    return weight

rides = [(1, 3), (2, 6), (4, 12)]
print(round(learn(rides), 2))  # 2.99`;

export const javascript = `function learn(examples, weight = 0, rate = 0.05, steps = 5) {
  for (let i = 0; i < steps; i++) {
    // How the loss changes when the weight grows a little.
    const slopes = examples.map(([x, y]) => 2 * x * (weight * x - y));
    weight -= (rate * slopes.reduce((a, b) => a + b)) / examples.length;
  }
  return weight;
}`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "how-a-model-learns",
  title: "How a Model Learns",
  seoTitle: "How AI Learns: Gradient Descent Explained Visually",
  description:
    "Watch a model find a rule from three examples. See the loss, the slope and the learning rate as a valley, and find out what goes wrong with large steps.",
  intro:
    "A model learns by making a guess, measuring how wrong it was, and changing its weights a little so that it is less wrong next time. This is called gradient descent. An LLM learns the same way, with billions of weights and a large part of the internet as examples.",
  code: [
    "weight = any number",
    "repeat: guess = weight * x, for each example",
    "  loss = average of (guess - y) squared",
    "  slope = how the loss changes with weight",
    "  weight = weight - rate * slope",
  ],
  steps,
  input: [
    { name: "start", label: "First weight, 0 to 5", value: "5" },
    { name: "rate", label: "Learning rate in hundredths, 1 to 20", value: "12" },
  ],
  questions: [
    {
      after: "A valley of mistakes",
      ask: "The model stands in fog. How can it find the way down?",
      options: ["Feel which way the ground slopes", "Try every possible weight", "Wait until it can see"],
      answer: 0,
      why: "The slope can be worked out right where it stands. Trying all is hopeless with billions of weights.",
    },
    {
      after: "Steps that are too large",
      ask: "A model makes no mistake on the examples it learned from. Is it a good model?",
      options: ["Yes, it can't be better", "We don't know yet", "No, mistakes are needed"],
      answer: 1,
      why: "Perhaps it learned them by heart. Only examples it has never seen can tell.",
    },
  ],
  notes: [
    {
      title: "Gradient descent in code",
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How billions of weights get their slopes",
      paragraphs: [
        "Trying each weight separately would take forever. Instead, one pass runs backwards through the network, from the loss to the first layer, and gives each weight its share of the blame. This is called backpropagation.",
        "And the model does not look at all examples before each step. It takes a small handful, steps, and takes the next. That is why it is called stochastic gradient descent, from a word for chance.",
      ],
    },
    {
      title: "Common misunderstandings",
      list: [
        "It does not learn while you talk to it. After training, the weights stay as they are.",
        "The loss is not the share of wrong answers. It also counts how wrong they are.",
        "With many weights there is not one valley but a landscape. The model finds a good place, not always the best one.",
      ],
    },
  ],
  keywords: ["gradient descent", "loss", "learning rate", "training", "backpropagation", "overfitting", "machine learning", "slope", "optimizer"],
  related: [
    { path: "/ai/neural-networks", why: "What the weights are used for." },
    { path: "/algorithms/binary-search", why: "Another way to close in on an answer step by step." },
  ],
};
