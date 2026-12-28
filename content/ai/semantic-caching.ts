import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Cost & latency savings from semantic cache hits (e.g. 5ms hit vs 1200ms LLM miss). */
export function semanticCacheStats(hitRatePct: number, llmMs = 1200, cacheMs = 10) {
  const rate = hitRatePct / 100;
  const avgMs = Math.round(rate * cacheMs + (1 - rate) * llmMs);
  return { avgMs, savedPct: hitRatePct };
}

const places = {
  user: [-10, 6.6],
  cache: [-2.5, 6.6],
  llm: [6.5, 6.6],
} satisfies Record<string, Place>;

function draw(hit: boolean, queryText: string, replyText: string, sim?: string): Scene {
  const entities: Entity[] = [
    ...machine("phone", "user", places.user, queryText),
    ...machine("cache", "cache", places.cache, sim ? `semantic cache (${sim})` : "semantic cache", {
      tone: hit ? "done" : "base",
    }),
    ...big("llm", places.llm, "LLM (1200 ms)", { tone: hit ? "muted" : "active" }),
    line("user", "cache"),
    line("cache", "llm", hit ? "muted" : "base"),
  ];
  if (hit) {
    entities.push(message("hit", "user", rightOf(places.user), { text: replyText, tone: "done", from: "cache", size: 0.78 }));
  } else {
    entities.push(message("miss", "llm", leftOf(places.llm), { text: "ask LLM", tone: "active", from: "cache", size: 0.78 }));
  }
  return { entities, focus: ["user", "cache", "llm"] };
}

const steps: Step[] = [
  {
    title: "Exact text caches miss reworded questions",
    text: "User 1 asks “How do I reset my password?” User 2 asks “Forgot my password, how to change it?” A normal Redis key cache misses completely because the strings differ—paying full LLM cost again!",
    scene: draw(false, "Forgot pw?", "1200 ms"),
    counters: counters({ "String match": "Miss!", "LLM cost": "Paid twice" }),
  },
  {
    title: "Compare meaning with embeddings instead",
    text: "Embed the incoming question into a vector and search a fast semantic cache of previous questions. “Forgot my password” lands 96% similar to “How do I reset my password?”!",
    callout: { kind: "idea", text: "A semantic cache matches by vector meaning instead of exact spelling." },
    scene: draw(true, "Forgot pw?", "10 ms hit", "sim 0.96"),
    counters: counters({ Similarity: "0.96 (>= 0.92)", Reply: "10 ms" }),
    lines: [0, 1, 2],
  },
  {
    title: "Cache hits skip the LLM completely",
    text: "Because 0.96 beats our 0.92 threshold, return the saved answer in 10 ms instead of waiting 1,200 ms for an LLM—cutting both latency and API bills!",
    scene: draw(true, "Reset pw?", "10 ms hit", "hit!"),
    counters: counters({ Latency: "10 ms (120× faster)", "LLM calls": 0 }),
    lines: [2, 3],
  },
  {
    title: "Prompt caching speeds up misses too",
    text: "What when a question IS new, yet shares a huge 8,000-token system prompt and handbook prefix? Provider Prompt Caching reuses the prefix's KV cache on the server—cutting prefill time and input cost in half.",
    scene: draw(false, "New Q + prefix", "prefix cached"),
    counters: counters({ "Prefix KV": "Reused", "Input cost": "-50% to -90%" }),
  },
  {
    title: "What it costs: false hits on tiny changes!",
    text: "Careful: “Reset my password” vs. “Reset my team's billing account” can look 89% similar in vectors while meaning very different things! Never set the threshold too low, and never cache personal user answers globally.",
    callout: { kind: "watch-out", text: "Set strict similarity thresholds (0.92+) and isolate caches per user/tenant when answers contain private data." },
    scene: draw(false, "Delete acct?", "threshold!", "0.87 < 0.92"),
    counters: counters({ "0.87 < 0.92": "Safe miss", "Private data": "Scope by user" }),
    lines: [4, 5],
  },
  {
    title: "The whole idea",
    text: "Use semantic caching (high-threshold vector match) to skip redundant LLM calls on repeated FAQ questions, and use prompt prefix caching to reuse long shared system instructions on fresh questions.",
    scene: draw(true, "FAQ hit", "10 ms", "0.96"),
  },
];

export const build: BuildSteps = (values) => {
  const hitPct = readNumber(values.hitPct, "Semantic cache hit rate %", 0, 90);
  if (typeof hitPct === "string") return { error: hitPct };

  const stats = semanticCacheStats(hitPct);
  return {
    steps: [
      {
        title: `Without cache: every query pays 1,200 ms`,
        text: "Without caching, 100% of user questions wait ~1,200 ms for the LLM and pay full token cost.",
        scene: draw(false, "All queries", "1200 ms"),
        counters: counters({ "Avg wait": "1,200 ms", "LLM calls": "100%" }),
      },
      {
        title: `${hitPct}% semantic hit rate -> ${stats.avgMs} ms avg`,
        text: `Answering ${hitPct}% of questions in 10 ms from the semantic cache drops average wait to ${stats.avgMs} ms and cuts LLM token spend by ${stats.savedPct}%.`,
        scene: draw(true, `${hitPct}% hits`, `${stats.avgMs} ms`, `${hitPct}%`),
        counters: counters({ "Avg wait": `${stats.avgMs} ms`, "LLM spend saved": `${stats.savedPct}%` }),
        lines: [0, 1, 2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "semantic-caching",
  title: "Semantic & Prompt Caching",
  seoTitle: "Semantic Caching & Prompt Caching Explained",
  description:
    "See how semantic vector caches answer reworded FAQ questions in 10 ms, how prompt caching skips shared prefix prefill, and how to avoid false hits.",
  intro:
    "Users often ask the same question in slightly different words, and apps repeat giant system prompts on every call. Semantic caching reuses whole replies by vector meaning, while prompt caching reuses shared prefix KV caches.",
  code: [
    "vec = embed(question)",
    "hit, score = cache_db.nearest(vec)",
    "if score >= 0.92: return hit.answer  // ~10ms",
    "reply = llm.ask(cached_prefix + question)",
    "// only cache public, non-personal replies",
    "cache_db.save(vec, reply)",
  ],
  steps,
  input: [{ name: "hitPct", label: "Semantic cache hit rate, 0 to 90%", value: "40" }],
  questions: [
    {
      after: "Compare meaning with embeddings instead",
      ask: "What happens if you set the semantic cache threshold too low, like 0.70?",
      options: [
        "Different questions accidentally match and return the wrong cached answer",
        "The cache refuses every query",
        "Embeddings grow to 10,000 dimensions",
      ],
      answer: 0,
      why: "A loose threshold triggers false hits where a slightly different question receives a mismatched answer.",
    },
    {
      after: "Prompt caching speeds up misses too",
      ask: "When is Prompt Prefix Caching useful even when every user asks a brand-new question?",
      options: [
        "When all requests share the same long system prompt, tools or handbook prefix",
        "Only when temperature is 2.0",
        "When there is no system prompt",
      ],
      answer: 0,
      why: "Keeping the shared prefix at the exact start of the prompt lets the provider reuse its KV cache across calls.",
    },
  ],
  notes: [
    {
      title: "Two complementary caches",
      list: [
        "Semantic cache (your Redis/vector DB): skips the LLM completely on repeated or paraphrased FAQ questions.",
        "Prompt prefix cache (built into LLM APIs): cuts latency and cost on the shared prefix of brand-new questions.",
      ],
    },
    {
      title: "Put changing data at the END of prompts",
      paragraphs: [
        "Prefix caching only matches from token 1 onward! Always place fixed instructions and tool definitions first, and put today's timestamp or the user's message at the end.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Putting a live clock timestamp on line 1 of the system prompt—breaking prefix cache hits on every call.",
        "Caching personalized answers (“what is my order status?”) across different users.",
      ],
    },
  ],
  keywords: ["semantic caching", "prompt caching", "kv cache", "embeddings", "llm cost", "latency"],
  related: [
    { path: "/ai/kv-cache", why: "The underlying GPU cache that makes prompt prefix caching work." },
    { path: "/system-design/caching", why: "Classic key-value caching in backend systems." },
  ],
};
