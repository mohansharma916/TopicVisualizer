import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { bars, counters, line, listing, spot, thousands } from "../kit";
import { table, wordRow } from "../security";

type Meaning = [water: number, money: number];

/** Made-up meanings in two numbers: how much a word has to do with water, and with money. All other words have 0 of both. */
const meanings = new Map<string, Meaning>([
  ...["swam", "river", "water", "swim"].map((word): [string, Meaning] => [word, [3, 0]]),
  ...["fish", "boat", "wet", "mud"].map((word): [string, Meaning] => [word, [2, 0]]),
  ...["paid", "money", "cash", "loan", "pay"].map((word): [string, Meaning] => [word, [0, 3]]),
  ...["gold", "rich", "bought", "work"].map((word): [string, Meaning] => [word, [0, 2]]),
  ["bank", [1, 1]],
]);
const meaningOf = (word: string): Meaning => meanings.get(word.toLowerCase()) ?? [0, 0];
const dot = (a: Meaning, b: Meaning) => a[0] * b[0] + a[1] * b[1];

/** The real calculation for the last word: compare, turn into shares, mix. */
export function attend(words: string[]) {
  const query = meaningOf(words.at(-1)!);
  const scores = words.map((word) => dot(query, meaningOf(word)));
  const raised = scores.map((score) => Math.exp(score / Math.sqrt(query.length)));
  const sum = raised.reduce((a, b) => a + b);
  const shares = raised.map((one) => one / sum);
  const mixed = [0, 1].map((i) => words.reduce((total, word, k) => total + shares[k] * meaningOf(word)[i], 0)) as Meaning;
  return { scores, shares, mixed };
}

const percent = (share: number) => `${Math.round(share * 100)}%`;
const short = (n: number) => String(Number(n.toFixed(1)));
const APART = 3.1;
const TALL = 2.6;

type Picture = {
  shares?: number[];
  /** What stands above each word. */
  above?: (word: string, i: number) => string | undefined;
  tone?: (word: string, i: number) => Tone;
  lines?: boolean;
  /** Words after "bank", which it can't see. */
  later?: string[];
  mixed?: Meaning;
  mixedTone?: Tone;
};

/** The words side by side, as high as their share. In front the word that looks back at them, and its meaning. */
function draw(words: string[], { shares, above, tone = () => "base", lines = true, later = [], mixed, mixedTone }: Picture = {}): Scene {
  const all = [...words, ...later];
  const across = (i: number) => (i - (all.length - 1) / 2) * APART;
  const height = (i: number) => (shares && i < words.length ? Math.max(0.15, shares[i] * TALL) : 0.35);
  const loudest = shares ? Math.max(...shares) : undefined;
  return {
    entities: [
      ...all.flatMap((word, i): Entity[] => {
        const [x, y] = spot(across(i), 0);
        const label = i < words.length ? above?.(word, i) : undefined;
        return [
          { kind: "block", id: `word-${i}`, at: [x - 0.7, y - 0.5], size: [1.4, 1, height(i)], tone: i < words.length ? tone(word, i) : "muted", text: word },
          ...(label === undefined ? [] : [{ kind: "label", id: `above-${i}`, at: [x, y, height(i) + 0.8], text: label } satisfies Entity]),
        ];
      }),
      { kind: "block", id: "asks", at: [spot(-2.4, 9)[0] - 1, spot(-2.4, 9)[1] - 1], size: [2, 2, 0.8], tone: "active", text: words.at(-1) },
      ...(lines ? words.map((_, i) => line("asks", `word-${i}`, shares && shares[i] === loudest ? "active" : "base")) : []),
      ...(mixed ? table("mixed", spot(3.6, 7), [["water", mixed[0]] as const, ["money", mixed[1]] as const].map(([name, value]) => ({ id: name, cells: [name, short(value)], tone: mixedTone }))) : []),
    ],
  };
}

const swam = ["we", "swam", "to", "the", "bank"];
const paid = ["we", "paid", "at", "the", "bank"];
const early = ["the", "bank"];
const wet = attend(swam);
const rich = attend(paid);
const alone = attend(early);
const isLoud = (shares: number[]) => (_: string, i: number): Tone => (shares[i] === Math.max(...shares) ? "active" : "base");
/** How many looks a text needs, if every word looks at all words before it and at itself. */
export const looks = (n: number) => (n * (n + 1)) / 2;

const steps: Step[] = [
  {
    title: "One word, two meanings",
    text: "“We swam to the bank.” “We paid at the bank.” You know at once which bank is meant, because of the other words. But “bank” is the same token both times. How does an LLM tell them apart?",
    scene: {
      entities: [...wordRow("wet", [0, 0], swam.map((text) => ({ text, tone: text === "bank" ? ("active" as const) : undefined }))), ...wordRow("rich", [0, 2.4], paid.map((text) => ({ text, tone: text === "bank" ? ("active" as const) : undefined })))],
    },
  },
  {
    title: "Each word starts with numbers",
    text: "Each token comes with a list of numbers for its meaning, its embedding. Ours has just two: water and money. “Swam” is 3 and 0. “Bank” alone is 1 and 1. It could be either.",
    scene: draw(swam, { lines: false, above: (word) => meaningOf(word).join(", "), tone: (word) => (meaningOf(word)[0] + meaningOf(word)[1] ? "base" : "muted"), mixed: [1, 1] }),
    lines: [0],
  },
  {
    title: "The word looks back",
    text: "“Bank” asks all words so far, itself included: who knows something about water or money? This question is a list of numbers too, called the query. Each word answers with its key: what it has to offer.",
    scene: draw(swam),
    lines: [0, 1],
  },
  {
    title: "Compare the question with each key",
    text: `Multiply number by number and add up. For “swam” that is 1 × 3 + 1 × 0 = ${wet.scores[1]}. “Bank” itself gets ${wet.scores[4]}, and small words like “the” get 0. A high score means: this one matters.`,
    scene: draw(swam, { above: (_, i) => String(wet.scores[i]), tone: isLoud(wet.scores) }),
    lines: [1],
  },
  {
    title: "Turn scores into shares",
    text: `Now make them shares that add up to 100%, with the high scores ahead. “Swam” gets ${percent(wet.shares[1])} of the attention, “bank” ${percent(wet.shares[4])}, and the rest a little each. This is called softmax.`,
    scene: draw(swam, { shares: wet.shares, above: (_, i) => percent(wet.shares[i]), tone: isLoud(wet.shares) }),
    lines: [2],
  },
  {
    title: "Mix the meanings",
    text: `“Bank” takes ${percent(wet.shares[1])} of what “swam” means, ${percent(wet.shares[4])} of its own meaning, and so on. It was 1 and 1. Now it is ${short(wet.mixed[0])} for water and ${short(wet.mixed[1])} for money. This bank is at a river.`,
    callout: { kind: "idea", text: "After attention, the numbers of a word also hold its context." },
    scene: draw(swam, { shares: wet.shares, above: (_, i) => percent(wet.shares[i]), tone: isLoud(wet.shares), mixed: wet.mixed, mixedTone: "done" }),
    lines: [3],
  },
  {
    title: "Another sentence, another bank",
    text: `“We paid at the bank.” The same word and the same rule, but now “paid” speaks loudest. “Bank” becomes ${short(rich.mixed[0])} for water and ${short(rich.mixed[1])} for money. This one has a counter.`,
    scene: draw(paid, { shares: rich.shares, above: (_, i) => percent(rich.shares[i]), tone: isLoud(rich.shares), mixed: rich.mixed, mixedTone: "done" }),
    lines: [0, 1, 2, 3],
  },
  {
    title: "Many questions at the same time",
    text: "An LLM asks many questions at once: who is “it”? What was the verb? Each of them is a head. And it does so again in each layer, with words that are clearer than before.",
    callout: { kind: "idea", text: "Nobody writes these questions. Queries, keys and what is passed on are all learned." },
    scene: {
      entities: [
        ...["who?", "which verb?", "how many?"].flatMap((text, i): Entity[] => wordRow(`head-${i}`, [0, i * 1.8], [{ text: `head ${i + 1}`, tone: "active" }, { text }], [2.2, 3.6])),
      ],
    },
  },
  {
    title: "It only looks back",
    text: `An LLM writes from left to right, so a word can't see what comes later. In “the bank where we swam”, “bank” still stays between the two, with ${short(alone.mixed[0])} and ${short(alone.mixed[1])}. The words after it must sort that out.`,
    scene: draw(early, { shares: alone.shares, above: (_, i) => percent(alone.shares[i]), tone: isLoud(alone.shares), later: ["where", "we", "swam"], mixed: alone.mixed }),
    lines: [0],
  },
  {
    title: "Every word looks at every word",
    text: `Each word looks at all before it. For 10 words that makes ${looks(10)} looks, for 100 it is ${thousands(looks(100))}, and for 1,000 already ${thousands(looks(1000))}.`,
    callout: { kind: "cost", text: "Twice the text, four times the looks. That is one reason why long texts are expensive." },
    scene: { entities: bars([10, 100, 1000].map((n) => ({ name: thousands(n), value: looks(n), label: `${thousands(looks(n))} looks` }))) },
  },
  {
    title: "The whole idea",
    text: "Each word asks a question, compares it with the key of every word before, and takes a share of what they mean. So words get their context. Networks built on this are called transformers. That is the T in GPT.",
    scene: draw(swam, { shares: wet.shares, above: (_, i) => percent(wet.shares[i]), tone: isLoud(wet.shares), mixed: wet.mixed, mixedTone: "done" }),
  },
];

export const build: BuildSteps = (values) => {
  const before = values.words.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (before.length < 1 || before.length > 7) return { error: `Enter 1 to 7 words. You entered ${before.length}.` };
  const wrong = before.find((word) => !/^[a-z]{1,7}$/.test(word));
  if (wrong) return { error: `“${wrong.slice(0, 20)}” can't be used. Use words of up to 7 letters, from a to z.` };
  const words = [...before, "bank"];
  const { scores, shares, mixed } = attend(words);
  const known = [...new Set(before.filter((word) => word !== "bank" && meanings.has(word)))];
  const gap = mixed[0] - mixed[1];
  const verdict = Math.abs(gap) < 0.05 ? "It is still open which bank this is." : `So this bank is ${gap > 0 ? "at the water" : "for money"}.`;
  const above = (_: string, i: number) => percent(shares[i]);
  return {
    steps: [
      {
        title: "Who has something to say?",
        text: known.length
          ? `Our small list knows ${listing(known.map((word) => `“${word}”`))}. All other words get a score of 0, except “bank” itself.`
          : `None of these words is on our small list. Try ${listing(["river", "boat", "cash", "loan"].map((word) => `“${word}”`))}.`,
        scene: draw(words, { above: (_, i) => String(scores[i]), tone: isLoud(scores) }),
        lines: [0, 1],
      },
      {
        title: `The new “bank”`,
        text: `Mixed by these shares, “bank” gets ${short(mixed[0])} for water and ${short(mixed[1])} for money. ${verdict}`,
        scene: draw(words, { shares, above, tone: isLoud(shares), mixed, mixedTone: "done" }),
        counters: counters({ Water: short(mixed[0]), Money: short(mixed[1]) }),
        lines: [2, 3],
      },
    ],
  };
};

export const python = `from math import exp, sqrt

def attention(query, keys, values):
    size = sqrt(len(query))
    scores = [sum(q * k for q, k in zip(query, key)) / size for key in keys]
    raised = [exp(score) for score in scores]
    shares = [one / sum(raised) for one in raised]  # softmax
    return [sum(s * v[i] for s, v in zip(shares, values)) for i in range(len(values[0]))]

words = [[0, 0], [3, 0], [0, 0], [0, 0], [1, 1]]  # we swam to the bank
print(attention([1, 1], words, words))  # about 1.9 water, 0.3 money`;

export const javascript = `function attention(query, keys, values) {
  const size = Math.sqrt(query.length);
  const scores = keys.map((key) => key.reduce((sum, k, i) => sum + k * query[i], 0) / size);
  const raised = scores.map(Math.exp);
  const total = raised.reduce((a, b) => a + b);
  const shares = raised.map((one) => one / total); // softmax
  return values[0].map((_, i) => values.reduce((sum, value, k) => sum + shares[k] * value[i], 0));
}`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "attention",
  title: "Attention",
  seoTitle: "Attention in Transformers Explained Visually",
  description:
    "River bank or money bank? See how a word looks back at the others, turns scores into shares and mixes their meanings. Then try your own sentence.",
  intro:
    "Attention lets each word in a text look at the words before it and take over what matters. It compares a query with the keys of the others, turns the scores into shares, and mixes their values. It is the main part of a transformer, the kind of network inside nearly every well-known LLM.",
  code: [
    "query = what this word is looking for",
    "score = query * key, for each word so far",
    "shares = softmax(scores), together 100%",
    "new numbers = sum of share * value",
  ],
  steps,
  input: [{ name: "words", label: "Your words before “bank”", value: "he took cash to the" }],
  questions: [
    {
      after: "The word looks back",
      ask: "“We swam to the bank.” Which word will “bank” listen to most?",
      options: ["“the”, it is the nearest", "“swam”, it offers what is asked for", "All of them equally"],
      answer: 1,
      why: "How near a word is does not decide here. What counts is how well its key fits the question.",
    },
    {
      after: "It only looks back",
      ask: "A text gets twice as long. How many more looks are needed?",
      options: ["Twice as many", "About four times as many", "The same number"],
      answer: 1,
      why: "There are twice as many words, and each has twice as many to look at.",
    },
  ],
  notes: [
    {
      title: "Attention in code",
      paragraphs: ["This is the calculation for one word and one head. In our pictures, the numbers of a word are its query, its key and its value in one. A real model makes three different lists from them, with weights it has learned."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Things we left out",
      list: [
        "The scores are divided by the square root of how many numbers a query has. Our shares include this. It keeps the largest score from taking everything.",
        "The order of the words: “dog bites man” and “man bites dog” have the same words. So a model also marks each word with its position.",
        "After attention, each word goes through a small neural network of its own. Both together make one layer.",
      ],
    },
    {
      title: "Where it comes from",
      paragraphs: ["The transformer was described in 2017, in a paper called “Attention Is All You Need”. Before that, networks read a text word by word and had to carry everything along. With attention, a word can look straight at any other, and many words can be worked on at once."],
    },
  ],
  keywords: ["attention", "self-attention", "transformer", "query key value", "softmax", "multi-head attention", "context", "causal mask", "gpt"],
  related: [
    { path: "/ai/embeddings", why: "Where the numbers of a word come from." },
    { path: "/algorithms/big-o", why: "What it means that work grows with the square." },
  ],
};
