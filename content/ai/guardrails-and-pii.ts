import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, rightOf, type Place } from "../machines";
import { wordRow } from "../security";

/** Masks emails and API tokens (`sk-...`) before text reaches an external LLM. */
export function redactPii(text: string): { safe: string; maskedCount: number } {
  let maskedCount = 0;
  const withEmail = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, () => {
    maskedCount++;
    return "[EMAIL]";
  });
  const withKeys = withEmail.replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, () => {
    maskedCount++;
    return "[SECRET]";
  });
  return { safe: withKeys, maskedCount };
}

const places = {
  user: [-10, 6.6],
  inGuard: [-4, 6.6],
  llm: [2.5, 6.6],
  outGuard: [9, 6.6],
} satisfies Record<string, Place>;

function draw(
  hasGuards: boolean,
  inWord: string,
  outWord: string,
  badIn?: boolean,
  badOut?: boolean,
): Scene {
  const entities: Entity[] = [
    ...machine("phone", "user", places.user, "user"),
    ...big("llm", places.llm, "external LLM", { tone: badIn || badOut ? "active" : "done" }),
  ];

  if (hasGuards) {
    entities.push(
      ...machine("gate", "inGuard", places.inGuard, "input guardrail", { tone: badIn ? "active" : "done" }),
      ...machine("gate", "outGuard", places.outGuard, "output guardrail", { tone: badOut ? "active" : "done" }),
      line("user", "inGuard"),
      line("inGuard", "llm"),
      line("llm", "outGuard"),
      line("outGuard", "user"),
      message("mIn", "llm", leftOf(places.llm), { text: inWord, tone: badIn ? "active" : "done", from: "inGuard", size: 0.78 }),
      message("mOut", "user", rightOf(places.user), { text: outWord, tone: badOut ? "active" : "done", from: "outGuard", size: 0.78 }),
    );
  } else {
    entities.push(
      line("user", "llm"),
      message("raw", "llm", leftOf(places.llm), { text: inWord, tone: "active", from: "user", size: 0.78 }),
      message("leak", "user", rightOf(places.user), { text: outWord, tone: "active", from: "llm", size: 0.78 }),
    );
  }
  return { entities, focus: ["user", "llm"] };
}

const steps: Step[] = [
  {
    title: "Users paste secrets straight into chat",
    text: "An engineer pastes a crash log containing “email ann@acme.com key sk-98ab12cd” straight to an external LLM—sending private customer emails and live API secrets outside your network!",
    scene: draw(false, "sk-98ab!", "leaked!"),
    counters: counters({ "PII sent": "Email + Key", "Protected": "No" }),
  },
  {
    title: "LLMs can also output unsafe or off-policy text",
    text: "Even with a clean prompt, an LLM might promise an unauthorized 90% refund or output invalid SQL/HTML. Relying on prompts alone (“please never do X”) is fragile.",
    callout: { kind: "watch-out", text: "System prompts are polite advice, not hard security walls." },
    scene: draw(false, "refund?", "90% off!"),
    counters: counters({ "Prompt rule": "Bypassed", "Output check": "None" }),
  },
  {
    title: "Input guardrail: mask PII before calling LLM",
    text: "Put a fast scanner in front of the LLM. It replaces emails and keys with placeholders (“[EMAIL]”, “[SECRET]”), logs the swap locally, and sends only scrubbed text to the model.",
    callout: { kind: "idea", text: "Fast regex, small classifiers and deterministic rules run in milliseconds before any LLM call." },
    scene: draw(true, "[SECRET]", "safe"),
    counters: counters({ Scrubbed: "Email + Key", "Sent to LLM": "[SECRET]" }),
    lines: [0, 1, 2],
  },
  {
    title: "Output guardrail: check before showing users",
    text: "Before the reply reaches the user, an output guardrail checks schema rules, forbidden claims, toxicity, or leaked secrets—blocking or regenerating unsafe responses.",
    scene: draw(true, "clean", "verified"),
    counters: counters({ "Input wall": "Pass", "Output wall": "Verified" }),
    lines: [3, 4, 5],
  },
  {
    title: "Block risky replies automatically",
    text: "If the model ever tries to print a banned phrase or ungrounded claim, the output guardrail catches it and serves a safe fallback message instead.",
    scene: draw(true, "clean", "blocked", false, true),
    counters: counters({ "Unsafe reply": "Blocked", "User sees": "Safe fallback" }),
    lines: [4, 5],
  },
  {
    title: "What it costs: false positives & latency",
    text: "Over-strict rules can accidentally mask harmless words (like “sk-learn”) or block helpful answers. Keep deterministic PII masks fast (<5 ms) and reserve heavier LLM-based judges for high-risk flows.",
    callout: { kind: "cost", text: "Tight guardrails add a few milliseconds and must avoid blocking legitimate work." },
    scene: {
      entities: wordRow("ex", [-1, 2], [
        { text: "ann@acme.com", tone: "active" },
        { text: "->", tone: "base" },
        { text: "[EMAIL]", tone: "done" },
      ]),
    },
  },
  {
    title: "The whole idea",
    text: "Wrap LLMs with fast, deterministic input and output guardrails: redact PII and secrets going in, and verify schemas, policies and groundedness coming out.",
    scene: draw(true, "[EMAIL]", "verified"),
  },
];

export const build: BuildSteps = (values) => {
  const raw = values.message.trim();
  if (!raw) return { error: "Type a short message (try including an email or sk-123456 key)." };
  if (raw.length > 140) return { error: "Keep the message under 140 characters." };

  const { safe, maskedCount } = redactPii(raw);
  return {
    steps: [
      {
        title: maskedCount > 0 ? `Found ${count(maskedCount, "secret/email")} in input` : "Input contains no email or sk- key",
        text:
          maskedCount > 0
            ? `Input scanner spotted ${count(maskedCount, "sensitive item")} in "${raw}" before calling the external LLM.`
            : `Input scanner checked "${raw}" and found no email address or sk- API key to mask.`,
        scene: draw(true, maskedCount > 0 ? "PII!" : "clean", "pending", maskedCount > 0, false),
        counters: counters({ "PII spotted": maskedCount, Length: `${raw.length} ch` }),
        lines: [0, 1],
      },
      {
        title: maskedCount > 0 ? "Scrubbed before LLM call" : "Passed safely to LLM",
        text: `The LLM receives: "${safe}". Output guardrails then check the reply before the user sees it.`,
        scene: draw(true, maskedCount > 0 ? "[MASKED]" : "clean", "verified"),
        counters: counters({ "Masked items": maskedCount, Safe: "Yes" }),
        lines: [2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "guardrails-and-pii",
  title: "Guardrails & PII Redaction",
  seoTitle: "LLM Guardrails & PII Redaction Explained",
  description:
    "See how input and output guardrails redact emails and API keys before LLM calls and block unsafe or off-policy replies before users see them.",
  intro:
    "System prompts alone cannot guarantee privacy or policy compliance. Guardrails place fast deterministic checks before and after the LLM—masking PII going in and verifying outputs before they reach users.",
  code: [
    "on chat(raw_input):",
    "  clean = redact_emails_and_keys(raw_input)",
    "  reply = llm.ask(clean)",
    "  if violates_policy(reply):",
    "    return safe_fallback()",
    "  return reply",
  ],
  steps,
  input: [{ name: "message", label: "Text to check (try an email or sk-123456 key)", value: "Help ann@acme.com fix key sk-abc12345" }],
  questions: [
    {
      after: "Input guardrail: mask PII before calling LLM",
      ask: "Why should PII redaction run in your own code BEFORE the prompt leaves for an LLM API?",
      options: [
        "Once raw secrets are sent out, they already crossed your trust boundary",
        "LLMs cannot read the @ symbol",
        "Masking doubles the model's context limit",
      ],
      answer: 0,
      why: "Scrubbing sensitive emails and API keys locally ensures raw secrets never leave your servers.",
    },
    {
      after: "Output guardrail: check before showing users",
      ask: "Why use deterministic code rules (regex, schema validators, allowlists) in guardrails whenever possible?",
      options: [
        "They run in under 5 ms and cannot be sweet-talked by prompt injection",
        "They invent creative poetry",
        "They replace the need for a database",
      ],
      answer: 0,
      why: "Code-based checks are fast, cheap and immune to prompt manipulation.",
    },
  ],
  notes: [
    {
      title: "What guardrails commonly check",
      list: [
        "Input: PII/secrets (emails, credit cards, API keys), prompt-injection patterns, topic boundaries.",
        "Output: JSON schema validity, hallucinated URLs/refund promises, toxicity, groundedness against RAG sources.",
      ],
    },
    {
      title: "Re-hydrating masked placeholders",
      paragraphs: [
        "If an agent needs to email the user back, replace ann@acme.com with [EMAIL_1] for the LLM, then swap [EMAIL_1] back in your own backend right before delivery.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using another slow LLM for every trivial check when regex or a small classifier takes 3 ms.",
      ],
    },
  ],
  keywords: ["guardrails", "pii redaction", "ai safety", "privacy", "dlp", "content filtering"],
  related: [
    { path: "/ai/prompt-injection", why: "Why input checks alone are not enough against clever attacks." },
    { path: "/ai/human-in-the-loop", why: "Adding human sign-off for high-stakes tool calls." },
  ],
};
