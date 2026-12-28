import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, count, counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, rightOf, type Place } from "../machines";
import { wordRow } from "../security";

/** Key/Value operations across `n` generated tokens without vs. with KV cache. */
export const workWithoutCache = (n: number) => (n * (n + 1)) / 2;
export const workWithCache = (n: number) => n;

/** Approximate KV cache RAM in MB for `tokens` across `layers` (at 0.5 MB per layer per 1k tokens). */
export const kvCacheMb = (tokens: number, layers = 32) => Math.round(((tokens * layers * 0.5) / 1000) * 10) / 10;

const places = {
  tokens: [-8.5, 6.6],
  llm: [0, 6.6],
  kv: [8, 6.6],
} satisfies Record<string, Place>;

function draw(words: string[], cached: boolean, activeWord?: string, extraMem?: string): Scene {
  const entities: Entity[] = [
    ...big("llm", places.llm, "LLM", { tone: "done" }),
    ...wordRow("said", [-9.5, 1.5], words.map((w) => ({ text: w, tone: w === activeWord ? "active" : "done" }))),
  ];
  if (cached) {
    entities.push(
      ...machine("cache", "kv", places.kv, extraMem ? `KV cache (${extraMem})` : "KV cache (GPU RAM)", { tone: "done" }),
      line("llm", "kv"),
      message("kv-hit", "llm", rightOf(places.llm), { text: "reuse", tone: "done", from: "kv", size: 0.78 }),
    );
  } else {
    entities.push(
      ...machine("server", "recomp", places.kv, "recompute all!", { tone: "active" }),
      line("llm", "recomp"),
      message("re", "recomp", leftOf(places.kv), { text: `${words.length}x`, tone: "active", from: "llm", size: 0.78 }),
    );
  }
  return { entities, focus: ["llm", cached ? "kv" : "recomp"] };
}

const steps: Step[] = [
  {
    title: "Each new word looks back at all earlier words",
    text: "To write word #5 (“sat”) in “The small cat sat”, attention compares “sat” against Keys and Values computed for every earlier word.",
    scene: draw(["The", "small", "cat", "sat"], false, "sat"),
    counters: counters({ Tokens: 4, "Attention pairs": 4 }),
  },
  {
    title: "Without caching, repeat past work every turn!",
    text: "When writing token 100, a naive model recomputes Keys and Values for tokens 1 to 99 all over again—even though tokens 1 to 99 never changed! Total work grows quadratically: O(n²).",
    callout: { kind: "watch-out", text: "Generating 1,000 tokens without a KV cache repeats half a million token calculations!" },
    scene: draw(["The", "small", "cat", "sat", "on"], false, "on"),
    counters: counters({ "100 tokens work": "5,050 ops", Growth: "O(n²)" }),
    lines: [0, 1],
  },
  {
    title: "Save each token's Key and Value once",
    text: "Compute the Key and Value vectors for “The”, “small”, and “cat” once and keep them in GPU memory inside a KV cache.",
    callout: { kind: "idea", text: "Past tokens do not change while writing, so their Key and Value matrices never change either." },
    scene: draw(["The", "small", "cat"], true, "cat"),
    counters: counters({ Cached: "3 K/V pairs", Recomputed: 0 }),
    lines: [2, 3, 4],
  },
  {
    title: "New tokens compute just 1 step",
    text: "Now when generating token #100, the GPU computes K and V for just that 1 new token, appends it to the KV cache, and reads all 99 past K/Vs straight from RAM.",
    scene: draw(["The", "small", "cat", "sat"], true, "sat"),
    counters: counters({ "Per token": "1 new K/V", Speedup: "50× on 100 tok" }),
    lines: [3, 4, 5],
  },
  {
    title: "Prefill vs. Decode phases",
    text: "Reading your whole prompt at once (prefill) fills the cache in parallel and feels fast. Writing one reply token at a time (decode) is limited by how fast the GPU reads that growing KV cache from memory.",
    scene: {
      entities: bars([
        { name: "with-KV", value: 10, label: "100 ops" },
        { name: "no-KV", value: 100, label: "5,050 ops" },
      ]),
    },
    counters: counters({ "100 tokens (KV)": "100 ops", "Without KV": "5,050 ops" }),
  },
  {
    title: "What it costs: GPU RAM fills up fast",
    text: "A 128k-token chat on a large model can need tens of gigabytes of KV cache per user! Serving many long chats runs out of GPU memory—which is why systems page KV blocks (PagedAttention) or shrink heads (GQA).",
    callout: { kind: "cost", text: "KV caching trades GPU memory for huge speedups on long outputs." },
    scene: draw(["The", "small", "cat", "sat"], true, "sat", "20 GB"),
    counters: counters({ "32k ctx": "~0.5 GB+", Bottleneck: "GPU RAM" }),
  },
  {
    title: "The whole idea",
    text: "Cache each past token's Key and Value tensors in GPU RAM instead of recomputing them on every step. Output generation drops from O(n²) to O(n), gated mainly by memory size.",
    scene: draw(["The", "small", "cat", "sat"], true, "sat"),
  },
];

export const build: BuildSteps = (values) => {
  const tokens = readNumber(values.tokens, "Generated tokens", 10, 4000);
  if (typeof tokens === "string") return { error: tokens };

  const noCache = workWithoutCache(tokens);
  const withCache = workWithCache(tokens);
  const mem = kvCacheMb(tokens);

  return {
    steps: [
      {
        title: `Generate ${count(tokens, "token")}: ${noCache.toLocaleString("en")} vs ${withCache.toLocaleString("en")} ops`,
        text: `Without a KV cache, generating ${tokens} tokens computes ${noCache.toLocaleString("en")} token K/Vs. With a KV cache, it computes ${withCache.toLocaleString("en")} (${Math.round(noCache / withCache)}× less compute).`,
        scene: {
          entities: bars([
            { name: "KV", value: Math.max(2, Math.round((withCache / noCache) * 100)), label: `${withCache}` },
            { name: "None", value: 100, label: `${noCache.toLocaleString("en")}` },
          ]),
        },
        counters: counters({ "Without KV": noCache.toLocaleString("en"), "With KV": withCache.toLocaleString("en") }),
        lines: [0, 3, 4],
      },
      {
        title: `Memory used: ~${mem} MB for 32 layers`,
        text: `Keeping ${tokens.toLocaleString("en")} cached K/V pairs across 32 transformer layers takes roughly ${mem} MB of GPU memory per active chat.`,
        scene: draw(["Prompt", "...", "Reply"], true, "Reply", `${mem} MB`),
        counters: counters({ "KV RAM": `${mem} MB`, Speedup: `${Math.round(noCache / withCache)}×` }),
        lines: [3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "kv-cache",
  title: "KV Cache",
  seoTitle: "LLM KV Cache Explained With Animations",
  description:
    "See why generating text without a KV cache repeats O(n²) work, how caching Key and Value tensors speeds up decoding, and why GPU RAM limits context length.",
  intro:
    "As an LLM writes word by word, earlier words never change. A KV cache stores past tokens' Key and Value vectors in GPU memory so each new word only computes 1 step instead of re-reading the entire prompt from scratch.",
  code: [
    "// without cache: recompute 1..t every step",
    "// with KV cache:",
    "on next_token(x):",
    "  k_new, v_new = project_kv(x)",
    "  K.append(k_new); V.append(v_new)",
    "  return attention(q_new, K, V)",
  ],
  steps,
  input: [{ name: "tokens", label: "Output tokens, 10 to 4,000", value: "200" }],
  questions: [
    {
      after: "Without caching, repeat past work every turn!",
      ask: "Why can an LLM reuse cached Key and Value vectors from earlier words during a reply?",
      options: [
        "Because earlier words stay fixed and causal attention only looks backward",
        "Because Keys and Values are random numbers",
        "Because the model forgets earlier words",
      ],
      answer: 0,
      why: "Earlier tokens only attend to tokens before them, so their K and V vectors stay identical as new tokens are appended.",
    },
    {
      after: "New tokens compute just 1 step",
      ask: "What becomes the main bottleneck when serving long chats with a KV cache?",
      options: [
        "Disk seek speed",
        "GPU memory (RAM) capacity and memory bandwidth to hold and read all K/V tensors",
        "Keyboard typing speed",
      ],
      answer: 1,
      why: "KV caches grow linearly with sequence length and batch size, quickly exhausting GPU VRAM.",
    },
  ],
  notes: [
    {
      title: "How modern models shrink KV cache memory",
      list: [
        "Grouped-Query Attention (GQA): several Query heads share one Key/Value head, cutting KV RAM by 4×–8×.",
        "PagedAttention (vLLM): stores KV blocks in non-contiguous memory pages like an OS virtual memory manager, avoiding fragmentation.",
      ],
    },
    {
      title: "Prompt caching builds on KV cache",
      paragraphs: [
        "When 1,000 users share the same 10,000-token system prompt, servers save that prefix's KV cache across requests so every user skips prefill wait.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Assuming context length is free—doubling context doubles KV cache RAM per concurrent user.",
      ],
    },
  ],
  keywords: ["kv cache", "prefill", "decode", "pagedattention", "gqa", "vllm", "gpu memory", "inference"],
  related: [
    { path: "/ai/attention", why: "Learn what Keys, Queries and Values do inside each step." },
    { path: "/ai/context-window", why: "Why long contexts strain both attention and KV RAM." },
  ],
};
