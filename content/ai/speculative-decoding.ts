import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, type Place } from "../machines";
import { wordRow } from "../security";

/** Expected accepted tokens in 1 big-model pass when drafting `k` tokens with per-token acceptance `rate`. */
export function expectedAcceptedPerPass(draftK: number, acceptRate: number): number {
  let probAllPrev = 1;
  let expected = 0;
  for (let i = 0; i < draftK; i++) {
    probAllPrev *= acceptRate;
    expected += probAllPrev;
  }
  return Math.round((expected + 1) * 10) / 10; // +1 bonus token from the verifier itself
}

const places = {
  draft: [-9, 6.6],
  big: [0, 6.6],
  out: [9, 6.6],
} satisfies Record<string, Place>;

function draw(drafted: string[], accepted: number, rejectedIdx?: number): Scene {
  const entities: Entity[] = [
    ...machine("server", "draft", places.draft, "tiny draft (0.5B)", { tone: "done" }),
    ...big("big", places.big, "verifier (70B)", { tone: "done" }),
    ...machine("phone", "out", places.out, "output"),
    line("draft", "big"),
    line("big", "out"),
    message("g", "big", leftOf(places.big), { text: `${drafted.length} guess`, tone: "base", from: "draft", size: 0.78 }),
  ];

  const cells = drafted.map((word, i) => ({
    text: word,
    tone: (i === rejectedIdx ? "active" : i < accepted ? "done" : "muted") as "active" | "done" | "muted",
  }));
  entities.push(...wordRow("tokens", [-5, 11.5], cells));
  return { entities, focus: ["draft", "big", "out"] };
}

const steps: Step[] = [
  {
    title: "Big models read all weights for just 1 word",
    text: "To write one word, a 70B model reads 140 GB of weights from GPU memory—taking ~30 ms. Checking 4 words at once takes almost the exact same 30 ms because the GPU reads those weights once!",
    callout: { kind: "idea", text: "Verifying 4 candidate words in parallel costs nearly the same time as writing 1 word." },
    scene: draw(["the"], 1),
    counters: counters({ "1 word": "30 ms", "4 words check": "~32 ms" }),
  },
  {
    title: "Let a tiny draft model guess 4 words fast",
    text: "Run a tiny 0.5B draft model (1 ms per word!) to quickly guess the next 4 easy words: [“cat”, “sat”, “on”, “the”].",
    scene: draw(["cat", "sat", "on", "the"], 0),
    counters: counters({ "Draft model": "4 ms total", Guessed: 4 }),
    lines: [0, 1],
  },
  {
    title: "The big 70B model checks all 4 in 1 pass",
    text: "Feed all 4 guessed words into the 70B model in one parallel pass. It checks every guess AND predicts the 5th word (“mat”)—getting 5 words in ~35 ms instead of 150 ms!",
    callout: { kind: "idea", text: "When easy words match (“the”, “on”, “is”), you get 3×–4× speed with zero quality change." },
    scene: draw(["cat", "sat", "on", "the", "mat"], 5),
    counters: counters({ "Tokens accepted": 5, "Time": "35 ms (vs 150)" }),
    lines: [2, 3, 4],
  },
  {
    title: "What if the tiny model guesses wrong?",
    text: "Suppose the draft guessed [“cat”, “ate”, “two”, “hats”], and the big model disagrees at “ate” (it wanted “sat”). We keep “cat”, fix “ate” to “sat”, drop “two hats”, and continue!",
    scene: draw(["cat", "ate", "two", "hats"], 1, 1),
    counters: counters({ Kept: "cat + sat (2)", Dropped: "two hats" }),
    lines: [3, 4],
  },
  {
    title: "Mathematically identical output!",
    text: "Speculative decoding uses exact rejection sampling so the final probabilities match the big 70B model 100%—you never lose accuracy or smarts.",
    scene: draw(["cat", "sat", "on", "the"], 4),
    counters: counters({ "Quality loss": "0%", Speedup: "2× – 3×" }),
  },
  {
    title: "What it costs: depends on easy guesses",
    text: "If you ask for totally random numbers or tricky code where the tiny model guesses wrong every time, drafting wastes a few milliseconds and gains little.",
    callout: { kind: "cost", text: "Needs a good small draft model (or built-in multi-token heads) and extra memory to hold it." },
    scene: draw(["?", "!", "x", "z"], 0, 0),
    counters: counters({ "High match": "3× faster", "Low match": "~1×" }),
  },
  {
    title: "The whole idea",
    text: "Use a fast tiny draft model to guess a few upcoming tokens, then let the large model verify all of them in a single parallel pass—giving 2×–3× faster replies with identical output.",
    scene: draw(["cat", "sat", "on", "the", "mat"], 5),
  },
];

export const build: BuildSteps = (values) => {
  const draftK = readNumber(values.draftK, "Draft tokens K", 1, 8);
  const acceptPct = readNumber(values.acceptPct, "Acceptance rate %", 10, 99);
  if (typeof draftK === "string") return { error: draftK };
  if (typeof acceptPct === "string") return { error: acceptPct };

  const expected = expectedAcceptedPerPass(draftK, acceptPct / 100);
  const sample = Array.from({ length: draftK }, (_, i) => `t${i + 1}`);
  const whole = Math.min(draftK, Math.max(1, Math.floor(expected) - 1));

  return {
    steps: [
      {
        title: `Draft ${draftK} tokens at ${acceptPct}% match`,
        text: `The tiny model guesses [${sample.join(", ")}] quickly before one parallel 70B check.`,
        scene: draw(sample, 0),
        counters: counters({ "Draft K": draftK, "Match rate": `${acceptPct}%` }),
        lines: [0, 1],
      },
      {
        title: `Average ${expected} tokens per big-model pass`,
        text: `Including the bonus token predicted by the verifier, each big-model pass produces ~${expected} tokens instead of 1 (${expected}× speedup).`,
        scene: draw(sample, whole, whole < draftK ? whole : undefined),
        counters: counters({ "Tokens / pass": expected, Speedup: `~${expected}×` }),
        lines: [2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "speculative-decoding",
  title: "Speculative Decoding",
  seoTitle: "Speculative Decoding Explained With Animations",
  description:
    "See how a tiny fast draft model and one parallel large-model verification pass speed up LLM text generation 2x to 3x with zero quality loss.",
  intro:
    "Checking 4 tokens at once on a big LLM takes nearly the same time as writing 1 token. Speculative decoding lets a tiny fast model guess a few tokens ahead, then checks them all together in one pass.",
  code: [
    "loop:",
    "  guesses = tiny_model.draft(context, k=4)",
    "  checks = big_model.verify_parallel(guesses)",
    "  accept matching prefix + 1 bonus token",
    "  discard guesses after first mismatch",
  ],
  steps,
  input: [
    { name: "draftK", label: "Draft tokens K, 1 to 8", value: "4" },
    { name: "acceptPct", label: "Per-token match rate, 10 to 99%", value: "80" },
  ],
  questions: [
    {
      after: "The big 70B model checks all 4 in 1 pass",
      ask: "Why is checking 4 draft tokens at once in the 70B model much faster than generating them 1 by 1?",
      options: [
        "GPU text generation is bottlenecked by reading 140 GB of weights, which happens once for all 4 tokens",
        "The 70B model skips matrix math during verification",
        "Draft tokens delete half the weights",
      ],
      answer: 0,
      why: "Loading model weights from GPU memory dominates decode time; verifying several tokens shares that one weight read.",
    },
    {
      after: "What if the tiny model guesses wrong?",
      ask: "Does speculative decoding reduce answer quality compared to running the 70B model alone?",
      options: [
        "Yes, answers become much shorter",
        "No—it rejects mismatches and keeps exact big-model probabilities",
        "Yes, it skips punctuation",
      ],
      answer: 1,
      why: "The big model always validates every kept token and supplies a valid replacement on any mismatch.",
    },
  ],
  notes: [
    {
      title: "Draft-free variants (Medusa / MTP)",
      paragraphs: [
        "Instead of running a separate tiny model, newer architectures add small extra prediction heads straight onto the main model to guess the next 2–4 tokens in one go.",
      ],
    },
    {
      title: "Great for predictable text",
      list: [
        "Code indentation, JSON brackets, boilerplate prose, and RAG copy-backs often achieve 80%–90% draft match rates.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Picking a draft model with a different tokenizer vocabulary—draft and verifier must share the exact same tokens.",
      ],
    },
  ],
  keywords: ["speculative decoding", "draft model", "medusa", "inference speed", "llm latency", "gpu"],
  related: [
    { path: "/ai/kv-cache", why: "Why reading model weights and KV cache dominates decode speed." },
    { path: "/ai/quantization", why: "Another key technique for speeding up memory-bound decoding." },
  ],
};
