import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, type Place } from "../machines";

/** Cost & latency blend when routing `easyPct`% of requests to a cheap small model vs. big model. */
export function routingStats(easyPct: number, smallCost = 1, bigCost = 15, smallMs = 250, bigMs = 1800) {
  const r = easyPct / 100;
  const avgCost = Math.round((r * smallCost + (1 - r) * bigCost) * 10) / 10;
  const avgMs = Math.round(r * smallMs + (1 - r) * bigMs);
  const savingsPct = Math.round(((bigCost - avgCost) / bigCost) * 100);
  return { avgCost, avgMs, savingsPct };
}

const places = {
  user: [-10, 6.6],
  router: [-3, 6.6],
  small: [6.5, 1.5],
  large: [6.5, 6.6],
  backup: [6.5, 11.7],
} satisfies Record<string, Place>;

function draw(target: "small" | "large" | "backup", largeDown?: boolean, msg = "query"): Scene {
  const entities: Entity[] = [
    ...machine("phone", "user", places.user, "user"),
    ...machine("gate", "router", places.router, "model router", { tone: "done" }),
    ...big("small", places.small, "small (fast)", { tone: target === "small" ? "done" : "base", height: 0.75 }),
    ...big("large", places.large, largeDown ? "large (429!)" : "large (smart)", {
      tone: largeDown ? "active" : target === "large" ? "done" : "base",
    }),
    ...big("backup", places.backup, "backup provider", { tone: target === "backup" ? "done" : "muted", height: 0.85 }),
    line("user", "router"),
    line("router", "small"),
    line("router", "large", largeDown ? "muted" : "base"),
    line("router", "backup", target === "backup" ? "base" : "muted"),
    message("q", target, leftOf(places[target]), { text: msg, tone: "done", from: "router", size: 0.78 }),
  ];
  return { entities, focus: ["user", "router", "small", "backup"] };
}

const steps: Step[] = [
  {
    title: "One giant model for everything wastes money",
    text: "Sending “Say thanks to Bob” and “Classify this tag” to a giant frontier model costs 15× more and waits 2 seconds when a tiny model nails it in 200 ms.",
    scene: draw("large", false, "Hi!"),
    counters: counters({ Prompt: "Hi!", Cost: "15× (wasted)", Wait: "1,800 ms" }),
  },
  {
    title: "Put a fast classifier router in front",
    text: "A tiny router inspects the prompt in ~10 ms (using rules, length, or a tiny classifier) and routes simple prompts to a cheap fast model while saving the big model for hard reasoning.",
    callout: { kind: "idea", text: "Match model size to task difficulty—don't pay frontier prices for simple tagging." },
    scene: draw("small", false, "tag"),
    counters: counters({ Easy: "Small (1×)", Wait: "250 ms" }),
    lines: [0, 1, 2],
  },
  {
    title: "Hard tasks still reach the big model",
    text: "When a complex architecture bug or multi-file refactor arrives, the router sends it straight to the large frontier model so quality never drops.",
    scene: draw("large", false, "debug"),
    counters: counters({ Hard: "Large (15×)", Quality: "Full" }),
    lines: [2, 3],
  },
  {
    title: "Automatic fallback when a provider rate-limits",
    text: "LLM APIs frequently hit 429 rate limits or brief outages. If the primary model errors or times out, the router automatically fails over to a backup model or second cloud region!",
    callout: { kind: "idea", text: "Never depend on a single LLM provider endpoint in production." },
    scene: draw("backup", true, "fallback"),
    counters: counters({ Primary: "429 Down", Backup: "Serving ok" }),
    lines: [4, 5],
  },
  {
    title: "What it costs: router mistakes",
    text: "If the router mislabels a sneaky hard question as “easy”, the tiny model gives a weak answer. Guard against this by letting the small model escalate (“I'm unsure”) or routing ambiguous cases to the big model.",
    callout: { kind: "cost", text: "Saving 60%–80% on bills requires monitoring answer quality when routing down." },
    scene: draw("small", false, "unsure?"),
  },
  {
    title: "The whole idea",
    text: "Route easy tasks to small fast models, reserve expensive frontier models for hard reasoning, and configure automatic fallbacks across providers so 429 spikes never break your app.",
    scene: draw("small", false, "routed"),
  },
];

export const build: BuildSteps = (values) => {
  const easyPct = readNumber(values.easyPct, "Simple queries routed small %", 0, 95);
  if (typeof easyPct === "string") return { error: easyPct };

  const stats = routingStats(easyPct);
  return {
    steps: [
      {
        title: `Route ${easyPct}% to small model, ${100 - easyPct}% to large`,
        text: `Instead of paying 15 units and waiting 1,800 ms for every prompt, ${easyPct}% run on the 1-unit fast model.`,
        scene: draw(easyPct >= 50 ? "small" : "large", false, `${easyPct}%`),
        counters: counters({ "Small share": `${easyPct}%`, "Large share": `${100 - easyPct}%` }),
        lines: [0, 1, 2, 3],
      },
      {
        title: `Cost drops ${stats.savingsPct}% (${stats.avgMs} ms avg)`,
        text: `Average unit cost falls from 15 to ${stats.avgCost} (${stats.savingsPct}% cheaper) and average response time drops to ${stats.avgMs} ms.`,
        scene: draw(easyPct >= 50 ? "small" : "large", false, `-${stats.savingsPct}%`),
        counters: counters({ "Cost saved": `${stats.savingsPct}%`, "Avg wait": `${stats.avgMs} ms` }),
        lines: [0, 1, 2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "model-routing",
  title: "Model Routing & Fallbacks",
  seoTitle: "LLM Routing & Provider Fallbacks Explained",
  description:
    "See how an AI gateway routes easy prompts to fast small models, saves frontier models for hard reasoning, and fails over during 429 outages.",
  intro:
    "Not every AI request needs your slowest, most expensive frontier model. A model router matches each prompt to the right model size and automatically fails over to backup providers when rate limits or outages hit.",
  code: [
    "level = classify_difficulty(prompt)",
    "if level == 'easy': target = small_fast_model",
    "else: target = large_smart_model",
    "try: return call(target)",
    "except (RateLimit429, Timeout):",
    "  return call(backup_provider)",
  ],
  steps,
  input: [{ name: "easyPct", label: "Simple queries routed to small model, 0 to 95%", value: "70" }],
  questions: [
    {
      after: "Put a fast classifier router in front",
      ask: "If 70% of your support queries are simple yes/no tags and greetings, what does routing them to a small model achieve?",
      options: [
        "Major cost and latency savings while keeping full quality on the hard 30%",
        "It deletes the large model's weights",
        "It turns off tokenization",
      ],
      answer: 0,
      why: "Small models are often 10×–20× cheaper and much faster, so reserving large models for complex queries cuts cost dramatically.",
    },
    {
      after: "Automatic fallback when a provider rate-limits",
      ask: "Why should a production AI router support automatic fallbacks?",
      options: [
        "Provider rate limits (429) and regional slowdowns happen often under traffic spikes",
        "Fallbacks make prompts longer",
        "Small models cannot generate JSON",
      ],
      answer: 0,
      why: "Failing over to another region, deployment, or provider keeps your app responsive when one upstream endpoint throttles.",
    },
  ],
  notes: [
    {
      title: "Cascading vs. predictive routing",
      list: [
        "Predictive routing: pick the model up front based on prompt features.",
        "Cascading: try the cheap model first; if confidence is low or schema validation fails, escalate to the large model.",
      ],
    },
    {
      title: "Keep prompts portable across fallbacks",
      paragraphs: [
        "When falling back from Provider A to Provider B, avoid model-specific quirks so your structured outputs and tool schemas still parse cleanly.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using a slow LLM call as the router itself, adding 800 ms before the real call even starts!",
      ],
    },
  ],
  keywords: ["model routing", "llm gateway", "fallback", "429", "cost optimization", "cascading"],
  related: [
    { path: "/ai/reasoning-models", why: "When to route hard problems to deeper thinking models." },
    { path: "/system-design/retries-and-circuit-breakers", why: "The reliability patterns behind automatic provider fallbacks." },
  ],
};
