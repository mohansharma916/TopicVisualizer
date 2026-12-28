import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { count, counters, readNumber } from "../kit";
import { wordRow } from "../security";

/** Splits a list of words into chunks of `size` with `overlap` shared words between neighbors. */
export function chunkWords(words: string[], size: number, overlap: number): string[][] {
  const step = Math.max(1, size - overlap);
  const chunks: string[][] = [];
  for (let i = 0; i < words.length; i += step) {
    chunks.push(words.slice(i, i + size));
    if (i + size >= words.length) break;
  }
  return chunks;
}

const sample = ["Returns:", "30", "days", "with", "receipt.", "No", "refunds", "on", "sale", "items."];

function drawChunks(chunks: string[][], activeIdx?: number, badCut?: boolean): Scene {
  return {
    entities: chunks.flatMap((words, rowIdx) =>
      wordRow(`c${rowIdx}`, [-4, rowIdx * 1.4], words.map((text) => ({
        text,
        tone: badCut ? "active" : rowIdx === activeIdx ? "done" : "base",
      }))),
    ),
  };
}

const fixedBad = chunkWords(sample, 4, 0);
const overlapped = chunkWords(sample, 5, 2);
const bySection = [
  ["Returns:", "30", "days", "with", "receipt."],
  ["No", "refunds", "on", "sale", "items."],
];

const steps: Step[] = [
  {
    title: "A 100-page manual does not fit in one search",
    text: "In RAG, you cannot embed an entire 100-page handbook into one vector—it blurs dozens of unrelated topics together and blows up prompt costs. You must split text into chunks first.",
    scene: drawChunks([sample.slice(0, 5), sample.slice(5)]),
    counters: counters({ Document: "100 pages", Goal: "Focused chunks" }),
  },
  {
    title: "Blind fixed cuts slice sentences in half!",
    text: "Cutting blindly every 4 words splits “No refunds | on sale items.” Right across the rule! Searching for “refunds” grabs half a rule and leaves out “on sale items”!",
    callout: { kind: "watch-out", text: "Bad chunk boundaries break facts in half, so retrieval brings back half an answer." },
    scene: drawChunks(fixedBad, undefined, true),
    counters: counters({ "Chunk size": "4 words", "Overlap": 0, Broken: "Yes!" }),
    lines: [0, 1],
  },
  {
    title: "Add overlap so edges share context",
    text: "Repeat the last 2 words of chunk 1 at the start of chunk 2 (overlap). Now if a key sentence crosses the border, at least one chunk holds the full thought together.",
    callout: { kind: "idea", text: "Adding 10%–20% overlap protects facts sitting near chunk borders." },
    scene: drawChunks(overlapped, 1),
    counters: counters({ "Chunk size": "5 words", Overlap: "2 words" }),
    lines: [1, 2],
  },
  {
    title: "Even better: split on headings and paragraphs",
    text: "Structure-aware chunking splits at markdown headings, blank lines or code functions first, keeping each rule or paragraph intact and attaching its section title (“Returns:”) to every chunk.",
    scene: drawChunks(bySection, 0),
    counters: counters({ Method: "By heading", "Intact rules": "100%" }),
    lines: [3, 4],
  },
  {
    title: "What it costs: tiny vs. huge chunks",
    text: "Tiny 50-word chunks match exact facts tightly yet miss surrounding context. Giant 1,000-word chunks keep context yet dilute vector embeddings and bloat LLM prompts. Most apps land around 250–500 tokens.",
    callout: { kind: "cost", text: "Small chunks sharpen search precision; larger chunks give the LLM richer context." },
    scene: drawChunks(bySection, 1),
    counters: counters({ "Sweet spot": "250–500 tok", Overlap: "10–20%" }),
  },
  {
    title: "The whole idea",
    text: "Split documents along natural boundaries (headings and paragraphs) around 250–500 tokens, add 10%–20% overlap at borders, and keep section titles inside each chunk so RAG retrieves complete facts.",
    scene: drawChunks(bySection, 0),
  },
];

export const build: BuildSteps = (values) => {
  const size = readNumber(values.size, "Words per chunk", 2, 8);
  const overlap = readNumber(values.overlap, "Overlap words", 0, 4);
  if (typeof size === "string") return { error: size };
  if (typeof overlap === "string") return { error: overlap };
  if (overlap >= size) return { error: `Overlap (${overlap}) must be smaller than chunk size (${size}).` };

  const chunks = chunkWords(sample, size, overlap);
  return {
    steps: [
      {
        title: `10-word policy split into ${count(chunks.length, "chunk")}`,
        text: `With size ${size} and overlap ${overlap}, adjacent chunks advance by ${size - overlap} words and produce ${chunks.length} chunks.`,
        scene: drawChunks(chunks, 0),
        counters: counters({ Chunks: chunks.length, "Step": `${size - overlap} words` }),
        lines: [0, 1, 2],
      },
      {
        title: overlap === 0 ? "0 overlap risks split sentences" : `${overlap}-word overlap bridges borders`,
        text:
          overlap === 0
            ? "With 0 overlap, words right at chunk borders never appear together inside the same chunk."
            : `Each neighboring chunk repeats ${count(overlap, "word")}, helping catch phrases that cross boundaries.`,
        scene: drawChunks(chunks, chunks.length - 1, overlap === 0),
        counters: counters({ Overlap: `${overlap} words`, "Border safety": overlap === 0 ? "Low" : "Higher" }),
        lines: [1, 2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "chunking-for-rag",
  title: "RAG Chunking Strategies",
  seoTitle: "RAG Chunking Strategies Explained Visually",
  description:
    "See why bad document chunking breaks RAG answers, and how overlap, heading-aware splits, and right-sized chunks improve retrieval quality.",
  intro:
    "Before documents go into a vector database for RAG, they must be split into chunks. How you slice them—chunk size, overlap, and splitting on headings—often decides whether your AI gives complete answers or misses key rules.",
  code: [
    "// fixed window with overlap:",
    "step = chunk_size - overlap",
    "chunks = [words[i:i+size] for i in 0..step]",
    "// better: split on headings/paragraphs,",
    "// attach title header to every chunk",
  ],
  steps,
  input: [
    { name: "size", label: "Words per chunk, 2 to 8", value: "5" },
    { name: "overlap", label: "Overlap words, 0 to 4", value: "2" },
  ],
  questions: [
    {
      after: "Blind fixed cuts slice sentences in half!",
      ask: "Why add a small overlap (like 10%–20%) between adjacent fixed-size chunks?",
      options: [
        "So a key phrase sitting on a chunk boundary still appears intact in at least one chunk",
        "To encrypt the text before embedding",
        "To double the speed of SQL databases",
      ],
      answer: 0,
      why: "Overlap ensures concepts straddling a split point stay together in one searchable chunk.",
    },
    {
      after: "Add overlap so edges share context",
      ask: "Why is prepending the section heading (like “Returns Policy:”) onto each child chunk helpful?",
      options: [
        "Otherwise a chunk saying “within 30 days” loses what topic it belongs to",
        "Embeddings require every chunk to start with a colon",
        "It deletes stopwords automatically",
      ],
      answer: 0,
      why: "Including parent headings preserves crucial context so both vector search and the LLM know what “it” or “30 days” refers to.",
    },
  ],
  notes: [
    {
      title: "Four common chunking methods",
      list: [
        "Fixed-size + overlap: fast baseline for plain text.",
        "Recursive / Markdown / Code-aware: splits cleanly on # headings, paragraphs, then sentences.",
        "Parent-child (small-to-big): search small 150-token chunks for precision, then hand the whole 600-token parent section to the LLM.",
        "Semantic chunking: start a new chunk whenever neighboring sentences drop in embedding similarity.",
      ],
    },
    {
      title: "Tables and code need special care",
      paragraphs: [
        "Never slice a markdown table row or Python function in half. Keep tables whole or convert rows into self-contained sentences.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Blaming the LLM or embeddings when broken chunking actually cut the answer in two.",
      ],
    },
  ],
  keywords: ["rag chunking", "text splitting", "chunk overlap", "parent child", "document ingestion", "rag"],
  related: [
    { path: "/ai/retrieval-augmented-generation", why: "The full RAG pipeline that uses these chunks." },
    { path: "/ai/hybrid-search-and-reranking", why: "How to search and rank those chunks accurately." },
  ],
};
