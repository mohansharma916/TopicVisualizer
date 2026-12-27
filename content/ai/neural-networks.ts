import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { bars, counters, readNumber, spot, web, type Link, type Places } from "../kit";
import { table } from "../security";

const bend = (x: number) => Math.max(0, x);

/** The real network: two neurons in the middle, and one that decides. `weight` is how much "both" counts against the lamp. */
export function network(a: number, b: number, weight = 2) {
  const any = bend(a + b);
  const both = bend(a + b - 1);
  return { any, both, lamp: any - weight * both };
}

const places: Places = { A: spot(-9, 0), B: spot(-9, 9), any: spot(-0.5, 0), both: spot(-0.5, 9), lamp: spot(7.5, 4.5) };
const linksWith = (weight: number): Link[] => [
  { from: "A", to: "any", cost: 1 },
  { from: "A", to: "both", cost: 1 },
  { from: "B", to: "any", cost: 1 },
  { from: "B", to: "both", cost: 1 },
  { from: "any", to: "lamp", cost: 1 },
  { from: "both", to: "lamp", cost: -weight },
];
/** With a real minus sign, not a hyphen. */
const signed = (n: number | string) => String(n).replace("-", "−");

type Picture = { names?: string[]; values?: Record<string, number>; tone?: (name: string) => Tone; weight?: number; hot?: (link: Link) => boolean };

/** The network. Under each neuron stands what comes out of it, and on each line its weight. */
function draw({ names = Object.keys(places), values = {}, tone = () => "base", weight = 2, hot = () => false }: Picture = {}): Scene {
  const scene = web({
    places: Object.fromEntries(names.map((name) => [name, places[name]])),
    links: linksWith(weight).filter(({ from, to }) => names.includes(from) && names.includes(to)),
    directed: true,
    tone,
    lineTone: (link) => (hot(link) ? "active" : "base"),
    below: (name) => (values[name] === undefined ? undefined : signed(values[name])),
  });
  return { entities: scene.entities.map((entity) => (entity.kind === "label" ? { ...entity, text: signed(entity.text) } : entity)) };
}

/** What comes out for these switches: whoever gives more than 0 is green, and the lamp is red as long as it is off. */
function drawRun(a: number, b: number, weight = 2, names?: string[]): Scene {
  const values: Record<string, number> = { A: a, B: b, ...network(a, b, weight) };
  return draw({ names, values, weight, tone: (name) => (values[name] > 0 ? "done" : "muted") });
}

const cases = [[0, 0], [0, 1], [1, 0], [1, 1]];
const wanted = ([a, b]: number[]) => (a + b === 1 ? "on" : "off");
const drawCases = (): Scene => ({
  entities: table("case", [0, 0], [
    { id: "head", cells: ["switch A", "switch B", "lamp"], tone: "muted" },
    ...cases.map(([a, b]) => ({ id: `${a}${b}`, cells: [String(a), String(b), wanted([a, b])], tones: [undefined, undefined, wanted([a, b]) === "on" ? ("done" as const) : ("base" as const)] })),
  ]),
});
const one = network(1, 0);
const two = network(1, 1);
const without = network(1, 1, 0);
const GPT3 = 175_000_000_000;

const steps: Step[] = [
  {
    title: "A lamp with two switches",
    text: "On the stairs there is a switch at the top and one at the bottom. The lamp is on if exactly one of them is up. That is easy to program. Can we get there with nothing but multiplying and adding?",
    scene: drawCases(),
  },
  {
    title: "A neuron multiplies and adds",
    text: "A neuron takes numbers, multiplies each by a weight, and adds them up. Here both weights are 1, so it gives A + B. That is all a neuron does, and its weights are all it knows.",
    scene: draw({ names: ["A", "B", "any"], values: { A: 1, B: 1, any: 2 }, tone: (name) => (name === "any" ? "active" : "base") }),
    lines: [0],
  },
  {
    title: "One neuron is not enough",
    text: "The lamp must be off, on, off as more switches go up. A sum can only keep rising or keep falling, whatever its weights are. One neuron can't go up and come down again.",
    scene: {
      entities: table("need", [0, 0], [
        { id: "up", cells: ["switches up", "0", "1", "2"], tone: "muted" },
        { id: "sum", cells: ["one neuron", "0", "1", "2"], tones: [undefined, "base", "base", "active"] },
        { id: "lamp", cells: ["we need", "0", "1", "0"], tones: [undefined, "done", "done", "done"] },
      ]),
    },
    lines: [0],
  },
  {
    title: "Add a bend",
    text: "So a neuron gets two extras. A start value, here −1, is added to its sum. And whatever is below 0 becomes 0. With no switch up, −1 turns into 0. This bend is called ReLU.",
    callout: { kind: "idea", text: "Without a bend, a hundred layers can do no more than one." },
    scene: draw({ names: ["A", "B", "both"], values: { A: 0, B: 0, both: 0 }, tone: (name) => (name === "both" ? "active" : "muted") }),
    lines: [0, 1],
  },
  {
    title: "A layer in the middle",
    text: "Two neurons share the work. “Any” adds the switches. “Both” does too, but starts at −1, so it only wakes up when both are up. The last neuron takes “any” and subtracts “both” twice.",
    scene: draw({ tone: (name) => (name === "any" || name === "both" ? "active" : "base") }),
    lines: [2, 3, 4],
  },
  {
    title: "One switch up: the lamp is on",
    text: `“Any” gives ${one.any}. “Both” gets 1 − 1 = ${one.both} and stays asleep. The lamp gets ${one.any} − 2 × ${one.both} = ${one.lamp}, so it is on.`,
    scene: drawRun(1, 0),
    counters: counters({ Lamp: "on" }),
    lines: [2, 3, 4],
  },
  {
    title: "Both up: the lamp is off",
    text: `Now “any” gives ${two.any}, and “both” wakes up with 2 − 1 = ${two.both}. The lamp gets ${two.any} − 2 × ${two.both} = ${two.lamp}. It went up and came down again, which one neuron could not do.`,
    scene: drawRun(1, 1),
    counters: counters({ Lamp: "off" }),
    lines: [2, 3, 4],
  },
  {
    title: "Nowhere does it say “exactly one”",
    text: `The rule is spread over 9 numbers: 6 weights and 3 start values. Turn the −2 into 0, and with both switches up the lamp gets ${without.lamp}. Now it is on with any switch. Same network, another rule.`,
    callout: { kind: "idea", text: "What a network knows is in its weights." },
    scene: draw({ weight: 0, values: { A: 1, B: 1, ...without }, tone: () => "done", hot: ({ from }) => from === "both" }),
    counters: counters({ Lamp: "on" }),
    lines: [4],
  },
  {
    title: "From a lamp to an LLM",
    text: "An LLM is the same idea, only larger. Tokens go in as lists of numbers and pass through many layers. Out comes a chance for each possible next token. GPT-3 had 175 billion weights.",
    callout: { kind: "cost", text: "Each new token uses all of them. Graphics cards do thousands of these sums at once." },
    scene: { entities: bars([{ name: "Ours", value: 9, label: "9 numbers" }, { name: "GPT-3", value: GPT3, label: "175 billion" }]) },
  },
  {
    title: "Nobody can simply read it",
    text: "In our network each neuron has a meaning, because we chose the weights. In a large one, nobody did. One neuron often does a bit of many things. We can test what it does, but rarely see why.",
    callout: { kind: "watch-out", text: "It is named after the brain, but it is arithmetic." },
    scene: draw({ tone: (name) => (name === "any" || name === "both" ? "muted" : "base") }),
  },
  {
    title: "The whole idea",
    text: "A neuron multiplies, adds and bends. One is weak, but layers of them can follow very complicated rules. The rules are in the weights. How do you find the right weights? That is learning.",
    scene: drawRun(1, 0),
  },
];

export const build: BuildSteps = (values) => {
  const [a, b, weight] = [readNumber(values.a, "Switch A", 0, 1), readNumber(values.b, "Switch B", 0, 1), readNumber(values.weight, "The weight", 0, 9)];
  if (typeof a === "string") return { error: a };
  if (typeof b === "string") return { error: b };
  if (typeof weight === "string") return { error: weight };
  const { any, both, lamp } = network(a, b, weight);
  const isOn = lamp > 0;
  const isRight = isOn === (wanted([a, b]) === "on");
  return {
    steps: [
      { title: "The middle layer", text: `“Any” gets ${a} + ${b} = ${any}. “Both” gets ${a} + ${b} − 1 = ${signed(a + b - 1)}${a + b === 0 ? ", which is bent up to 0" : ""}.`, scene: drawRun(a, b, weight, ["A", "B", "any", "both"]), lines: [2, 3] },
      {
        title: isOn ? "The lamp is on" : "The lamp is off",
        text: `The lamp gets ${any} − ${weight} × ${both} = ${signed(lamp)}. More than 0 means on. ${isRight ? "That is what we want." : "But with both switches up it should be off. This weight is too small."}${isRight && both === 0 && weight < 2 ? " Try both switches: does this weight still work?" : ""}`,
        scene: drawRun(a, b, weight),
        counters: counters({ Lamp: isOn ? "on" : "off" }),
        lines: [4],
      },
    ],
  };
};

export const python = `def bend(x):  # called ReLU
    return max(0, x)

def neuron(inputs, weights, start=0):
    return sum(i * w for i, w in zip(inputs, weights)) + start

def lamp(a, b):
    any_up = bend(neuron([a, b], [1, 1]))
    both_up = bend(neuron([a, b], [1, 1], start=-1))
    return neuron([any_up, both_up], [1, -2])

print([lamp(a, b) for a, b in [(0, 0), (0, 1), (1, 0), (1, 1)]])  # [0, 1, 1, 0]`;

export const javascript = `const bend = (x) => Math.max(0, x); // called ReLU

const neuron = (inputs, weights, start = 0) =>
  inputs.reduce((sum, input, i) => sum + input * weights[i], start);

function lamp(a, b) {
  const anyUp = bend(neuron([a, b], [1, 1]));
  const bothUp = bend(neuron([a, b], [1, 1], -1));
  return neuron([anyUp, bothUp], [1, -2]);
}`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "neural-networks",
  title: "Neural Networks",
  seoTitle: "Neural Networks Explained Visually, Neuron by Neuron",
  description:
    "Build a tiny neural network that switches a lamp. See what a neuron does, why it needs a bend and a middle layer, and change a weight yourself.",
  intro:
    "A neural network is many small sums in layers. Each neuron multiplies its inputs by weights, adds them up and cuts off what is below zero. What the network knows is in these weights. An LLM is such a network with billions of them.",
  code: [
    "neuron: sum of input * weight, plus start",
    "bend: below 0 becomes 0",
    "any  = bend(A + B)",
    "both = bend(A + B - 1)",
    "lamp = any - 2 * both",
  ],
  steps,
  input: [
    { name: "a", label: "Switch A, 0 or 1", value: "1" },
    { name: "b", label: "Switch B, 0 or 1", value: "1" },
    { name: "weight", label: "How often to subtract “both”, 0 to 9", value: "1" },
  ],
  questions: [
    {
      after: "A neuron multiplies and adds",
      ask: "Can one neuron alone switch the lamp correctly, if we find the right weights?",
      options: ["Yes, with the right weights", "No, whatever the weights are"],
      answer: 1,
      why: "Its sum only rises or only falls as switches go up. The lamp must go on, and then off again.",
    },
    {
      after: "Both up: the lamp is off",
      ask: "Where in the network is the rule “exactly one switch”?",
      options: ["In the last neuron", "In a list of rules", "Spread over all the weights"],
      answer: 2,
      why: "No single part knows it. Change one weight, and the network follows another rule.",
    },
  ],
  notes: [
    {
      title: "The same network in code",
      paragraphs: ["Large networks do exactly this, but with whole tables of numbers at once. That is why people who build them talk about matrices."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Words you will meet",
      list: [
        "Parameters: all the numbers that are learned, so the weights and the start values. A “7B” model has 7 billion.",
        "Bias: the start value of a neuron.",
        "Activation function: the bend. ReLU is the simplest, and there are smoother ones.",
        "Deep learning: networks with many layers.",
        "XOR: the name for “exactly one of the two”. In 1969 a famous book showed that a single layer can't do it.",
      ],
    },
    {
      title: "Common misunderstandings",
      list: [
        "It does not store the examples it learned from in a table. It only has weights, though it can know some texts by heart.",
        "More layers are not always better. A small network that fits the task is faster, and often just as good.",
        "It gives an answer to everything, also to things it was never made for.",
      ],
    },
  ],
  keywords: ["neural network", "neuron", "weights", "bias", "relu", "activation function", "deep learning", "xor", "perceptron", "parameters", "layer"],
  related: [
    { path: "/ai/how-a-model-learns", why: "Shows how the right weights are found." },
    { path: "/ai/how-an-llm-writes", why: "What the chances at the end are used for." },
  ],
};
