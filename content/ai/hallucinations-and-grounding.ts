import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Checks which cited facts in a reply actually appear in the provided source snippet. */
export function verifyCitations(claims: string[], sourceText: string) {
  const lower = sourceText.toLowerCase();
  const supported = claims.filter((c) => lower.includes(c.toLowerCase()));
  const hallucinated = claims.filter((c) => !lower.includes(c.toLowerCase()));
  return { supported, hallucinated, grounded: hallucinated.length === 0 };
}

const places = {
  user: [-10, 6.6],
  llm: [-1.5, 6.6],
  docs: [-1.5, 12],
  checker: [6.5, 6.6],
} satisfies Record<string, Place>;

function draw(
  hasDocs: boolean,
  hasChecker: boolean,
  outWord: string,
  good: boolean,
): Scene {
  const entities: Entity[] = [
    ...machine("phone", "user", places.user, "user asks"),
    ...big("llm", places.llm, "LLM", { tone: good ? "done" : "active" }),
    line("user", "llm"),
  ];
  if (hasDocs) {
    entities.push(
      ...machine("database", "docs", places.docs, "trusted source"),
      line("docs", "llm"),
    );
  }
  if (hasChecker) {
    entities.push(
      ...machine("gate", "checker", places.checker, "grounding check", { tone: good ? "done" : "active" }),
      line("llm", "checker"),
      line("docs", "checker"),
      message("res", "user", rightOf(places.user), { text: outWord, tone: good ? "done" : "active", from: "checker", size: 0.78 }),
    );
  } else {
    entities.push(
      message("raw", "user", rightOf(places.user), { text: outWord, tone: good ? "done" : "active", from: "llm", size: 0.78 }),
    );
  }
  if (hasDocs && !hasChecker) {
    entities.push(message("src", "llm", leftOf(places.llm), { text: "30 days", tone: "done", from: "docs", size: 0.78 }));
  }
  return { entities, focus: ["user", "llm", ...(hasChecker ? ["checker"] : [])] };
}

const steps: Step[] = [
  {
    title: "Why models invent plausible falsehoods",
    text: "An LLM predicts words that sound natural, not facts from a verified database. Ask for a court case or library API it never memorized, and it smoothly invents a fake citation that sounds 100% confident!",
    callout: { kind: "watch-out", text: "Tone and confidence tell you nothing about accuracy—false answers sound just as smooth as true ones." },
    scene: draw(false, false, "fake cite!", false),
    counters: counters({ Source: "None", Answer: "Confident & wrong" }),
  },
  {
    title: "Always-guessing training teaches guessing",
    text: "Most benchmarks reward guessing over staying silent. When unsure, models guess rather than admit “I do not know”—turning small memory gaps into hallucinations.",
    scene: draw(false, false, "guesses!", false),
    counters: counters({ "Model unsure": "Yes", "Behavior": "Guesses anyway" }),
  },
  {
    title: "Anchor answers in retrieved sources (Grounding)",
    text: "Give the model the exact paragraph from your handbook (“Returns: 30 days with receipt”) and instruct it: answer ONLY using the provided text, and cite the source.",
    callout: { kind: "idea", text: "Grounding shifts the LLM from remembering distant training text to reading facts right in front of it." },
    scene: draw(true, false, "30 days [1]", true),
    counters: counters({ Source: "Handbook p.4", Cited: "[1]" }),
    lines: [0, 1, 2],
  },
  {
    title: "Permit “I don't know” when sources lack it",
    text: "Explicitly tell the model: “If the answer is not in the sources, say I do not know.” Now when someone asks “Do you sell skis?” about a bike shop, it declines cleanly instead of inventing ski prices.",
    scene: draw(true, true, "not found", true),
    counters: counters({ "In source": "No", Reply: "Abstained safely" }),
    lines: [2, 3],
  },
  {
    title: "Verify citations before showing users",
    text: "A lightweight grounding check inspects the draft reply against the retrieved chunks. If the LLM cites a number or rule that never appeared in the source, flag or block it!",
    scene: draw(true, true, "verified!", true),
    counters: counters({ Claims: "2 of 2 backed", Hallucinated: 0 }),
    lines: [4, 5],
  },
  {
    title: "What it costs: strict rules curb creativity",
    text: "Strict source-only grounding is essential for support, law and medicine—yet turns off helpful outside knowledge for general brainstorming. Choose strictness per feature.",
    callout: { kind: "cost", text: "High-precision grounding trades general conversational freedom for trustworthy facts." },
    scene: draw(true, true, "strict", true),
  },
  {
    title: "The whole idea",
    text: "LLMs hallucinate when forced to guess from memory. Ground answers in retrieved documents, explicitly permit abstaining (“I don't know”), and verify citations against the source before replying.",
    scene: draw(true, true, "grounded", true),
  },
];

export const build: BuildSteps = (values) => {
  const source = values.source.trim();
  const claim = values.claim.trim();
  if (!source || !claim) return { error: "Enter both a short source sentence and a claim to verify." };

  const res = verifyCitations([claim], source);
  return {
    steps: [
      {
        title: "Check claim against source text",
        text: `Checking whether the source "${source}" supports the model's claim "${claim}".`,
        scene: draw(true, true, "check...", res.grounded),
        counters: counters({ Source: `${source.length} ch`, Claim: claim }),
        lines: [4, 5],
      },
      {
        title: res.grounded ? "Claim is grounded in source" : "Hallucination caught — unsupported!",
        text: res.grounded
          ? `"${claim}" appears directly in the source document, so the reply passes verification.`
          : `"${claim}" does NOT appear in the source! The grounding gate blocks or marks it as unverified (${count(res.hallucinated.length, "unsupported claim")}).`,
        scene: draw(true, true, res.grounded ? "grounded" : "blocked!", res.grounded),
        counters: counters({ Grounded: res.grounded ? "Yes" : "No", Action: res.grounded ? "Deliver" : "Abstain / Fix" }),
        lines: res.grounded ? [1, 4] : [3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "hallucinations-and-grounding",
  title: "Hallucinations & Grounding",
  seoTitle: "LLM Hallucinations & Grounding Explained",
  description:
    "Understand why LLMs invent plausible falsehoods, and how RAG grounding, abstention rules and citation verification keep replies truthful.",
  intro:
    "LLMs generate plausible-sounding text, not guaranteed truth—so when unsure, they often invent confident facts or fake citations. Grounding anchors answers to retrieved documents, permits saying “I don't know”, and checks claims against sources.",
  code: [
    "docs = retrieve_trusted_sources(question)",
    "reply = llm.ask(question, docs,",
    "  rule='Use ONLY docs, else say unknown')",
    "if not all_claims_supported(reply, docs):",
    "  return 'I could not verify that in the docs.'",
    "return reply + citations",
  ],
  steps,
  input: [
    { name: "source", label: "Trusted source text", value: "Returns accepted within 30 days with receipt." },
    { name: "claim", label: "Claim made by model", value: "60 days" },
  ],
  questions: [
    {
      after: "Always-guessing training teaches guessing",
      ask: "Why does giving a model an explicit “say I don't know if missing from the docs” rule help?",
      options: [
        "It shifts the model away from guessing when retrieved evidence is absent",
        "It increases the context window to 10 million tokens",
        "It raises temperature automatically",
      ],
      answer: 0,
      why: "Without explicit permission to abstain, instruction-tuned models try hard to please the user with a guessed answer.",
    },
    {
      after: "Anchor answers in retrieved sources (Grounding)",
      ask: "Does adding RAG automatically eliminate all hallucinations?",
      options: [
        "Yes, models never contradict retrieved text",
        "No—models can still misread, combine chunks wrongly, or ignore instructions unless verified",
        "Yes, if temperature is 2.0",
      ],
      answer: 1,
      why: "Even with RAG docs present, post-checks (citation verification, NLI/LLM grounding checks) catch subtle unsupported claims.",
    },
  ],
  notes: [
    {
      title: "Three layers against hallucinations",
      list: [
        "1. Better retrieval (hybrid search + reranking) so the right facts actually enter context.",
        "2. Clear prompt instructions allowing abstention and requiring inline citations.",
        "3. Automated verification (code checks for URLs/numbers + grounding judge) before display.",
      ],
    },
    {
      title: "Check links and numbers with code",
      paragraphs: [
        "Never trust an LLM to quote a dollar price, order ID or URL from memory—verify every ID and URL programmatically against your database or retrieved sources.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Asking the LLM “Are you sure?”—it often apologizes or doubles down on a hallucination equally smoothly.",
      ],
    },
  ],
  keywords: ["hallucinations", "grounding", "citations", "abstention", "faithfulness", "rag", "factuality"],
  related: [
    { path: "/ai/retrieval-augmented-generation", why: "Supplying trusted source documents to ground answers." },
    { path: "/ai/llm-as-a-judge", why: "Measuring faithfulness automatically across hundreds of test prompts." },
  ],
};
