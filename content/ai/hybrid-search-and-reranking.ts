import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Reciprocal Rank Fusion score: 1/(k + rank) summed across keyword and vector lists (1-indexed ranks, or null if absent). */
export function rrfScore(keywordRank: number | null, vectorRank: number | null, k = 60): number {
  const s1 = keywordRank ? 1 / (k + keywordRank) : 0;
  const s2 = vectorRank ? 1 / (k + vectorRank) : 0;
  return Math.round((s1 + s2) * 10000) / 10000;
}

const places = {
  ask: [-10, 6.6],
  bm25: [-3, 1.5],
  vec: [-3, 11.7],
  rrf: [3.5, 6.6],
  rerank: [9.5, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  mode: "vec-only" | "hybrid" | "rerank";
  messages?: Entity[];
};

function draw({ mode, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("phone", "ask", places.ask, "query: ERR-409"),
    ...machine("database", "vec", places.vec, "vector search", { tone: mode === "vec-only" ? "active" : "done", nameBeside: true }),
    line("ask", "vec"),
  ];

  if (mode !== "vec-only") {
    entities.push(
      ...machine("database", "bm25", places.bm25, "keyword (BM25)", { tone: "done", nameBeside: true }),
      ...machine("balancer", "rrf", places.rrf, "RRF merge", { tone: "done" }),
      line("ask", "bm25"),
      line("bm25", "rrf"),
      line("vec", "rrf"),
    );
  }
  if (mode === "rerank") {
    entities.push(
      ...machine("server", "rerank", places.rerank, "cross-encoder reranker", { tone: "done" }),
      line("rrf", "rerank"),
    );
  }

  return { entities: [...entities, ...messages], focus: ["ask", "vec", mode === "rerank" ? "rerank" : "ask"] };
}

const steps: Step[] = [
  {
    title: "Vector search misses exact error codes!",
    text: "A developer searches “how to fix ERR-409”. Vector embeddings look for broad meaning (“errors”, “troubleshooting”) and rank a generic guide #1 while burying the exact ERR-409 page!",
    callout: { kind: "watch-out", text: "Embeddings capture vague meaning great, yet often miss exact IDs, names and part numbers." },
    scene: draw({
      mode: "vec-only",
      messages: [message("miss", "vec", rightOf(places.vec), { text: "vague!", tone: "active", from: "ask", size: 0.78 })],
    }),
    counters: counters({ Query: "ERR-409", "Vector #1": "Generic guide" }),
  },
  {
    title: "Keyword search misses synonyms!",
    text: "Classic keyword search (BM25) nails “ERR-409” right away—yet if a user asks “bike won't stop” while the manual says “brake calibration”, plain keywords find zero matches!",
    scene: draw({
      mode: "hybrid",
      messages: [message("kw", "bm25", rightOf(places.bm25), { text: "ERR-409", tone: "done", from: "ask", size: 0.78 })],
    }),
    counters: counters({ "Exact codes": "BM25 wins", "Synonyms": "Vector wins" }),
  },
  {
    title: "Hybrid search runs BOTH together",
    text: "Send every query to both BM25 keyword search AND vector search in parallel, then merge their top ranked lists using Reciprocal Rank Fusion (RRF).",
    callout: { kind: "idea", text: "Hybrid search catches both exact words (BM25) and shared meaning (vectors)." },
    scene: draw({
      mode: "hybrid",
      messages: [message("merge", "rrf", leftOf(places.rrf), { text: "RRF", tone: "done", from: "bm25", size: 0.78 })],
    }),
    counters: counters({ "RRF score": "1/(60+rank)", "Top match": "ERR-409 doc" }),
    lines: [0, 1, 2],
  },
  {
    title: "Rerank the Top 20 with a smart Cross-Encoder",
    text: "First-stage search compares single frozen vectors fast across millions of docs. Next, take the top 20 candidates and feed (query + doc) together into a Reranker model to score exact relevance.",
    callout: { kind: "idea", text: "Fast broad retrieval (Top 20) + deep reranker (Top 3) beats either one alone." },
    scene: draw({
      mode: "rerank",
      messages: [message("top3", "rerank", rightOf(places.rerank), { text: "top 3", tone: "done", from: "rrf", size: 0.78 })],
    }),
    counters: counters({ Candidates: "Top 20 -> 3", "Accuracy": "Much higher" }),
    lines: [3, 4],
  },
  {
    title: "What it costs: extra latency for reranking",
    text: "Running a cross-encoder over 20 chunks adds ~50–150 ms. That is far too slow across 1,000,000 docs, yet plenty fast on 20 candidates—and cuts LLM hallucinations noticeably.",
    callout: { kind: "cost", text: "Rerank only the top 20–50 hits, never the whole database." },
    scene: draw({ mode: "rerank" }),
    counters: counters({ "Rerank 1M": "Minutes", "Rerank 20": "~80 ms" }),
  },
  {
    title: "The whole idea",
    text: "Combine BM25 keyword search with vector search via RRF to catch both exact terms and synonyms, then run a cross-encoder reranker on the top 20 hits to hand the LLM the cleanest top 3.",
    scene: draw({ mode: "rerank" }),
  },
];

export const build: BuildSteps = (values) => {
  const kwRank = readNumber(values.kwRank, "Keyword (BM25) rank", 1, 50);
  const vecRank = readNumber(values.vecRank, "Vector search rank", 1, 50);
  if (typeof kwRank === "string") return { error: kwRank };
  if (typeof vecRank === "string") return { error: vecRank };

  const bothScore = rrfScore(kwRank, vecRank);
  const onlyVec = rrfScore(null, vecRank);

  return {
    steps: [
      {
        title: `Doc ranked #${kwRank} (BM25) and #${vecRank} (Vector)`,
        text: `Using RRF formula 1/(60 + rank): vector alone scores ${onlyVec}, while combining keyword + vector boosts the score to ${bothScore}.`,
        scene: draw({
          mode: "hybrid",
          messages: [message("rrf-b", "rrf", leftOf(places.rrf), { text: String(bothScore), tone: "done", from: "bm25", size: 0.78 })],
        }),
        counters: counters({ "Vector RRF": onlyVec, "Combined RRF": bothScore }),
        lines: [0, 1, 2],
      },
      {
        title: `Top candidates pass to Cross-Encoder rerank`,
        text: `RRF promotes documents that score well in either or both lists into the Top 20, where a cross-encoder picks the exact best Top 3.`,
        scene: draw({ mode: "rerank" }),
        counters: counters({ "Combined RRF": bothScore, "Next": "Rerank Top 20" }),
        lines: [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "hybrid-search-and-reranking",
  title: "Hybrid Search & Reranking",
  seoTitle: "Hybrid Search (BM25 + Vectors) & Reranking",
  description:
    "See why vector search misses exact IDs, how Reciprocal Rank Fusion merges BM25 and vectors, and why cross-encoder reranking lifts RAG accuracy.",
  intro:
    "Pure vector search handles synonyms well yet misses exact error codes and product names, while keyword search does the opposite. Hybrid search merges both with RRF, then uses a cross-encoder reranker on the top candidates.",
  code: [
    "kw_hits = bm25.search(query, k=20)",
    "vec_hits = vector_db.search(query, k=20)",
    "merged = rrf(kw_hits, vec_hits) // 1 / (60 + r)",
    "top_3 = cross_encoder.rerank(query, merged[:20])",
    "return top_3",
  ],
  steps,
  input: [
    { name: "kwRank", label: "Document rank in BM25, 1 to 50", value: "1" },
    { name: "vecRank", label: "Document rank in Vector DB, 1 to 50", value: "12" },
  ],
  questions: [
    {
      after: "Hybrid search runs BOTH together",
      ask: "Why does RRF combine rank positions (1/(60+rank)) instead of adding raw BM25 and cosine similarity scores directly?",
      options: [
        "BM25 scores (0..25) and cosine scores (0..1) live on totally different scales",
        "Rank numbers are always larger",
        "Cosine similarity cannot be computed on GPUs",
      ],
      answer: 0,
      why: "Comparing raw incompatible scores needs fragile tuning; rank fusion is clean, scale-free, and works out of the box.",
    },
    {
      after: "Rerank the Top 20 with a smart Cross-Encoder",
      ask: "Why don't we use a cross-encoder reranker on all 1,000,000 documents directly?",
      options: [
        "Cross-encoders cannot read English",
        "Scoring query + doc pairs jointly is too slow for 1M docs, yet great for the top 20",
        "Cross-encoders delete exact matches",
      ],
      answer: 1,
      why: "Bi-encoders pre-compute document vectors once for millisecond retrieval; cross-encoders run full cross-attention only over the short shortlist.",
    },
  ],
  notes: [
    {
      title: "Two-stage retrieval funnel",
      list: [
        "Stage 1 (Recall): BM25 + Vector DB grab the top 20–50 candidates in ~10 ms.",
        "Stage 2 (Precision): Cross-encoder reranker reads (query, chunk) side by side and returns the sharpest 3–5 chunks.",
      ],
    },
    {
      title: "Tuning alpha vs. RRF",
      paragraphs: [
        "Some search engines let you blend normalized scores (`0.7 * vector + 0.3 * bm25`), while RRF (`1 / (60 + rank)`) requires almost zero tuning across datasets.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Stuffing 30 unranked chunks into the LLM prompt instead of reranking down to the best 3–5.",
      ],
    },
  ],
  keywords: ["hybrid search", "bm25", "reranking", "cross encoder", "rrf", "reciprocal rank fusion", "rag"],
  related: [
    { path: "/ai/vector-search", why: "How fast approximate vector search retrieves the vector half." },
    { path: "/ai/chunking-for-rag", why: "Preparing clean chunks before indexing them for hybrid search." },
  ],
};
