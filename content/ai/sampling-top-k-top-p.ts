import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { wordRow } from "../security";

export type Candidate = { word: string; prob: number };

export const candidates: Candidate[] = [
  { word: "espresso", prob: 0.45 },
  { word: "latte", prob: 0.25 },
  { word: "tea", prob: 0.15 },
  { word: "water", prob: 0.08 },
  { word: "soup", prob: 0.05 },
  { word: "lava", prob: 0.02 },
];

/** Applies Top-K then Top-P (nucleus) filtering and re-normalizes probabilities to sum to 1. */
export function filterCandidates(
  list: Candidate[],
  topK: number,
  topP: number,
): { kept: Candidate[]; dropped: string[] } {
  const byK = list.slice(0, topK);
  const kept: Candidate[] = [];
  let cumulative = 0;
  for (const item of byK) {
    kept.push(item);
    cumulative += item.prob;
    if (cumulative >= topP) break;
  }
  const sum = kept.reduce((s, item) => s + item.prob, 0);
  const normalized = kept.map((item) => ({ word: item.word, prob: item.prob / sum }));
  const keptNames = new Set(kept.map((item) => item.word));
  const dropped = list.filter((item) => !keptNames.has(item.word)).map((item) => item.word);
  return { kept: normalized, dropped };
}

const pct = (p: number) => `${Math.round(p * 100)}%`;

function draw(
  all: Candidate[],
  kept: Candidate[],
  picked?: string,
): Scene {
  const keptMap = new Map(kept.map((c) => [c.word, c.prob]));
  const entities: Entity[] = all.flatMap(({ word }, i): Entity[] => {
    const prob = keptMap.get(word) ?? 0;
    const isKept = keptMap.has(word);
    const height = isKept ? Math.max(0.25, prob * 4.5) : 0.12;
    const tone: Tone = !isKept ? "muted" : word === picked ? "done" : "base";
    return [
      { kind: "block", id: `bar-${word}`, at: [i * 1.9, 0], size: [1.4, 1, height], tone, text: word },
      { kind: "label", id: `lbl-${word}`, at: [i * 1.9 + 0.7, 0.5, height + 0.75], text: isKept ? pct(prob) : "cut" },
    ];
  });
  return {
    entities: [
      ...entities,
      ...wordRow("prompt", [-1.2, 4.2], [
        { text: "Morning", tone: "done" },
        { text: "drink:", tone: "done" },
        { text: picked ?? "?", tone: picked ? "done" : "active" },
      ]),
    ],
    focus: all.map(({ word }) => `bar-${word}`),
  };
}

const top3 = filterCandidates(candidates, 3, 1);
const nucleus = filterCandidates(candidates, 6, 0.85);
const both = filterCandidates(candidates, 4, 0.8);

const steps: Step[] = [
  {
    title: "Every word in the dictionary has a chance",
    text: "Given “Morning drink:”, the model scores thousands of words. Good options like espresso (45%) and latte (25%) lead, while weird words like “lava” (2%) sit in the long tail.",
    scene: draw(candidates, candidates),
    counters: counters({ Candidates: 6, "Tail odd": "2% lava" }),
  },
  {
    title: "A tiny tail chance still misfires",
    text: "Over a 500-word reply, picking a 2% nonsense word once is almost guaranteed! You need a way to trim absurd tail words before rolling the dice.",
    callout: { kind: "watch-out", text: "Even a 1% weird-word tail adds up across hundreds of tokens in one answer." },
    scene: draw(candidates, candidates, "lava"),
    counters: counters({ Picked: "lava (2%)", Problem: "Nonsense" }),
  },
  {
    title: "Top-K keeps only the top K words",
    text: "Set Top-K = 3. The model keeps only the 3 highest-scoring words (espresso, latte, tea), cuts the rest, and re-scales the remaining shares so they sum to 100%.",
    callout: { kind: "idea", text: "Top-K guarantees weird tail words beyond rank K can never be picked." },
    scene: draw(candidates, top3.kept, "espresso"),
    counters: counters({ "Top-K": 3, Kept: "espresso, latte, tea" }),
    lines: [0, 1],
  },
  {
    title: "Why fixed Top-K is too rigid",
    text: "For “The capital of France is”, only “Paris” (99%) makes sense—keeping 3 words forces 2 wrong options. For “Pick a hobby:”, 15 options might all be great, so K = 3 is too narrow.",
    scene: draw(candidates, filterCandidates(candidates, 2, 1).kept),
    counters: counters({ "Sharp prompt": "K=3 too wide", "Creative": "K=3 too tight" }),
  },
  {
    title: "Top-P adapts to confidence",
    text: "Set Top-P = 0.85 (nucleus sampling). Add words from highest to lowest until their combined chance reaches 85%: espresso (45%) + latte (25%) + tea (15%) = 85%. Then stop!",
    callout: { kind: "idea", text: "When the model is 99% sure, Top-P keeps just 1 word; when unsure, it keeps many." },
    scene: draw(candidates, nucleus.kept, "latte"),
    counters: counters({ "Top-P": "85%", Kept: nucleus.kept.length }),
    lines: [2, 3, 4],
  },
  {
    title: "Combine Temperature, Top-K and Top-P",
    text: "In production, temperature shapes the curve first, Top-K caps the maximum list, and Top-P trims the uncertain tail—re-normalizing the kept words before picking one.",
    scene: draw(candidates, both.kept, "espresso"),
    counters: counters({ "Top-K": 4, "Top-P": "80%", Kept: both.kept.length }),
    lines: [0, 2, 5],
  },
  {
    title: "The whole idea",
    text: "Use Top-K to set a hard cap on candidate count and Top-P (nucleus) to dynamically adapt to how confident the model is, slicing off nonsense tail words cleanly.",
    scene: draw(candidates, nucleus.kept, "espresso"),
  },
];

export const build: BuildSteps = (values) => {
  const topK = readNumber(values.topK, "Top-K", 1, 6);
  const topPct = readNumber(values.topP, "Top-P %", 10, 100);
  if (typeof topK === "string") return { error: topK };
  if (typeof topPct === "string") return { error: topPct };

  const res = filterCandidates(candidates, topK, topPct / 100);
  const top = res.kept[0];
  return {
    steps: [
      {
        title: `Start with 6 scored candidates`,
        text: `Raw probabilities before filtering: espresso 45%, latte 25%, tea 15%, water 8%, soup 5%, lava 2%.`,
        scene: draw(candidates, candidates),
        counters: counters({ Candidates: 6, "Top-K": topK, "Top-P": `${topPct}%` }),
      },
      {
        title: `Keep ${res.kept.length} word(s), drop ${res.dropped.length}`,
        text: `Top-K = ${topK} and Top-P = ${topPct}% keep [${res.kept.map((c) => `${c.word} ${pct(c.prob)}`).join(", ")}] and cut [${res.dropped.join(", ") || "none"}].`,
        scene: draw(candidates, res.kept, top.word),
        counters: counters({ Kept: res.kept.length, "Top chance": `${top.word} (${pct(top.prob)})` }),
        lines: [0, 2, 3, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "sampling-top-k-top-p",
  title: "Top-K & Top-P Sampling",
  seoTitle: "Top-K & Top-P Sampling Explained Visually",
  description:
    "See how Top-K and Top-P (nucleus) sampling trim weird long-tail tokens and adapt to model confidence before choosing the next word.",
  intro:
    "Before an LLM picks its next token, sampling filters cut out unlikely tail words. Top-K keeps a fixed number of top choices, while Top-P (nucleus sampling) keeps the smallest set whose probabilities add up to P.",
  code: [
    "pool = sorted_tokens[:top_k]   // hard cap",
    "// accumulate until sum >= top_p:",
    "for token in pool:",
    "  kept.append(token)",
    "  if sum(kept) >= top_p: break",
    "sample from renormalized(kept)",
  ],
  steps,
  input: [
    { name: "topK", label: "Top-K limit, 1 to 6", value: "4" },
    { name: "topP", label: "Top-P percentage, 10 to 100", value: "80" },
  ],
  questions: [
    {
      after: "Top-K keeps only the top K words",
      ask: "Why is Top-P (nucleus) often preferred over a fixed Top-K?",
      options: [
        "Top-P automatically keeps 1 word when confident and more words when many answers fit",
        "Top-P requires no probability scores at all",
        "Top-K always picks the lowest-scoring word",
      ],
      answer: 0,
      why: "A cumulative probability threshold adapts naturally between factual certainty and open-ended creativity.",
    },
    {
      after: "Top-P adapts to confidence",
      ask: "In [espresso 45%, latte 25%, tea 15%, water 8%], which words does Top-P = 0.70 keep?",
      options: ["Only espresso", "espresso and latte (45% + 25% = 70%)", "All six words"],
      answer: 1,
      why: "Adding espresso (0.45) + latte (0.25) hits 0.70 right away, so tea and below are cut.",
    },
  ],
  notes: [
    {
      title: "Order of operations",
      list: [
        "1. Temperature divides logits before softmax (controls sharpness).",
        "2. Top-K keeps at most K highest tokens.",
        "3. Top-P trims the tail so cumulative probability stops at P.",
        "4. Remaining shares re-normalize to 100%, and one token is sampled.",
      ],
    },
    {
      title: "Practical presets",
      paragraphs: [
        "For code and structured JSON, use temperature 0–0.2 with Top-P 0.9. For brainstorming or stories, temperature 0.7–1.0 with Top-P 0.95 gives variety without gibberish.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Cranking temperature up to 1.5 with Top-P = 1.0, flooding answers with tail nonsense.",
        "Changing both temperature and Top-P aggressively at once instead of tuning one at a time.",
      ],
    },
  ],
  keywords: ["top-k", "top-p", "nucleus sampling", "temperature", "llm sampling", "decoding"],
  related: [
    { path: "/ai/how-an-llm-writes", why: "See how temperature reshapes word chances before filtering." },
    { path: "/ai/structured-output", why: "How strict schemas constrain sampling to valid JSON." },
  ],
};
