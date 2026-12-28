import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, type Place } from "../machines";

/** Active parameters used per token in an MoE model with `experts` total and `topK` active. */
export const activeExpertBillions = (totalB: number, experts: number, topK: number) =>
  Math.round(((totalB / experts) * topK) * 10) / 10;

const places = {
  tok: [-10, 6.6],
  router: [-3.5, 6.6],
  e0: [5.5, 0],
  e1: [5.5, 4.4],
  e2: [5.5, 8.8],
  e3: [5.5, 13.2],
} satisfies Record<string, Place>;

const expertIds = ["e0", "e1", "e2", "e3"] as const;
const expertLabels = ["code expert", "math expert", "history expert", "poem expert"];

function draw(active: number[], dense?: boolean, tokenText = "def"): Scene {
  const entities: Entity[] = [
    ...machine("phone", "tok", places.tok, `token "${tokenText}"`),
    ...machine("gate", "router", places.router, dense ? "dense (all on)" : "router (pick 2)", {
      tone: dense ? "active" : "done",
    }),
    line("tok", "router"),
  ];
  expertIds.forEach((id, i) => {
    const on = dense || active.includes(i);
    entities.push(
      ...machine("server", id, places[id], expertLabels[i], {
        tone: on ? (dense ? "active" : "done") : undefined,
        down: !on,
        nameBeside: true,
      }),
      line("router", id, on ? "base" : "muted"),
    );
    if (on) {
      entities.push(
        message(`m-${id}`, id, leftOf(places[id]), {
          text: tokenText,
          tone: dense ? "active" : "done",
          from: "router",
          size: 0.76,
        }),
      );
    }
  });
  return { entities, focus: ["tok", "router", "e0", "e3"] };
}

const steps: Step[] = [
  {
    title: "Dense models wake every weight for every word",
    text: "In a normal (dense) 70B model, predicting even a simple word like “hello” runs math through all 70 billion parameters—slow and expensive.",
    scene: draw([0, 1, 2, 3], true, "hello"),
    counters: counters({ "Total weights": "70B", "Used per word": "70B (100%)" }),
  },
  {
    title: "Split the brain into specialized experts",
    text: "A Mixture of Experts (MoE) replaces one giant feed-forward block with several smaller expert blocks—say 8 experts trained to specialize in code, math, history or style.",
    callout: { kind: "idea", text: "Keep lots of knowledge in RAM, but wake only the small pieces needed for this token." },
    scene: draw([0, 1], false, "def"),
    counters: counters({ Experts: "8 total", "Active / token": 2 }),
    lines: [0, 1],
  },
  {
    title: "A tiny router picks the best 2 experts",
    text: "When the token “def” arrives, a tiny gating network scores the experts in microseconds and sends “def” to just the top 2 (code + math). The other 6 sleep!",
    scene: draw([0, 1], false, "def"),
    counters: counters({ Token: "def", Woken: "2 of 8", Compute: "25%" }),
    lines: [1, 2, 3],
  },
  {
    title: "Different tokens wake different experts",
    text: "On the very next token, “sonnet” wakes the poem and history experts instead. Across a full conversation, the model uses all its knowledge while staying fast on every single token.",
    scene: draw([2, 3], false, "sonnet"),
    counters: counters({ Token: "sonnet", Woken: "Poem + History" }),
    lines: [2, 3],
  },
  {
    title: "Combine the 2 expert answers by weight",
    text: "The model sums the 2 chosen experts' outputs weighted by the router's confidence scores (e.g., 70% code + 30% math) and passes the result forward.",
    scene: draw([0, 1], false, "sum"),
    counters: counters({ Blend: "0.7 E1 + 0.3 E2" }),
    lines: [4],
  },
  {
    title: "What it costs: all experts still sit in RAM",
    text: "MoE makes compute fast (12B active out of 60B total), yet ALL 60B parameters still have to fit in GPU memory! Training also needs load-balancing so the router doesn't ignore half the experts.",
    callout: { kind: "cost", text: "MoE cuts FLOPs and speeds up replies, not total model memory." },
    scene: draw([0, 1], false, "RAM"),
    counters: counters({ "Active math": "12B (fast)", "VRAM needed": "60B (full)" }),
  },
  {
    title: "The whole idea",
    text: "Mixture of Experts puts a lightweight router in front of many specialized expert blocks so each token wakes only top K experts—giving huge-model quality at small-model speed.",
    scene: draw([0, 1], false, "def"),
  },
];

export const build: BuildSteps = (values) => {
  const experts = readNumber(values.experts, "Total experts", 2, 16);
  const topK = readNumber(values.topK, "Active experts per token", 1, 4);
  const totalB = readNumber(values.totalB, "Total parameters (B)", 8, 400);
  if (typeof experts === "string") return { error: experts };
  if (typeof topK === "string") return { error: topK };
  if (typeof totalB === "string") return { error: totalB };
  if (topK > experts) return { error: `Active experts (${topK}) cannot exceed total experts (${experts}).` };

  const activeB = activeExpertBillions(totalB, experts, topK);
  const pct = Math.round((topK / experts) * 100);

  return {
    steps: [
      {
        title: `Total ${totalB}B across ${experts} experts`,
        text: `All ${totalB}B parameters must reside in memory across ${count(experts, "expert")}.`,
        scene: draw([0, 1, 2, 3], true, "all"),
        counters: counters({ "Total RAM": `${totalB}B`, Experts: experts }),
      },
      {
        title: `Router wakes ${topK} of ${experts} (${activeB}B active)`,
        text: `Each token computes only ${activeB}B parameters (${pct}% of the model), speeding up inference while keeping ${totalB}B capacity.`,
        scene: draw(Array.from({ length: Math.min(topK, 4) }, (_, i) => i), false, "tok"),
        counters: counters({ "Active / token": `${activeB}B`, Compute: `${pct}%` }),
        lines: [1, 2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "mixture-of-experts",
  title: "Mixture of Experts (MoE)",
  seoTitle: "Mixture of Experts (MoE) Explained Visually",
  description:
    "See how Mixture of Experts models route each token to only a few specialized sub-networks, running huge models at small-model speed.",
  intro:
    "A Mixture of Experts (MoE) model splits each layer into many smaller expert blocks and uses a tiny router to pick only the top 1 or 2 experts per token. You get the knowledge of a giant model while paying compute for a small one.",
  code: [
    "scores = router(token_vec)",
    "chosen = top_k(scores, k=2)",
    "output = 0",
    "for expert, weight in chosen:",
    "  output += weight * expert(token_vec)",
  ],
  steps,
  input: [
    { name: "totalB", label: "Total model size in B, 8 to 400", value: "64" },
    { name: "experts", label: "Total experts, 2 to 16", value: "8" },
    { name: "topK", label: "Active experts per token, 1 to 4", value: "2" },
  ],
  questions: [
    {
      after: "A tiny router picks the best 2 experts",
      ask: "An 80B MoE model has 8 experts and wakes 2 per token. Roughly how many parameters run for each word?",
      options: ["About 20B", "All 80B", "Only 1M"],
      answer: 0,
      why: "2 out of 8 experts is one-quarter of the parameters—about 20B active per token.",
    },
    {
      after: "Different tokens wake different experts",
      ask: "What does an MoE model NOT reduce compared to a dense model of the same total parameter count?",
      options: [
        "Floating-point math per token",
        "Total RAM/VRAM needed to hold all weights",
        "Per-token inference latency",
      ],
      answer: 1,
      why: "Any token might pick any expert next, so all experts must stay loaded in memory.",
    },
  ],
  notes: [
    {
      title: "Why load balancing matters in training",
      paragraphs: [
        "Without a small balancing penalty during training, the router often gets lazy and sends every token to the same 2 experts, leaving the other 6 untrained and wasted.",
      ],
    },
    {
      title: "Batching helps memory efficiency",
      list: [
        "When 64 users chat at once, each expert gets a batch of tokens—making GPU matrix math far more efficient than 1 user at a time.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Thinking a “2B active / 30B total” MoE fits on a 4 GB phone—all 30B weights still need memory (plus quantization).",
      ],
    },
  ],
  keywords: ["mixture of experts", "moe", "sparse model", "router", "gating network", "active parameters"],
  related: [
    { path: "/ai/neural-networks", why: "See the dense layers that MoE splits into experts." },
    { path: "/ai/quantization", why: "Shrink MoE weights so all experts fit in memory." },
  ],
};
