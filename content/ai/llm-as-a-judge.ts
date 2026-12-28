import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Evaluates pairwise A-vs-B verdicts in both orders (A,B) and (B,A) to detect position bias. */
export function judgePairScore(forwardWinner: "A" | "B", swappedWinner: "A" | "B") {
  const consistent = forwardWinner === swappedWinner;
  return {
    consistent,
    verdict: consistent ? forwardWinner : ("tie" as const),
  };
}

const places = {
  app: [-10, 6.6],
  codeCheck: [-3, 1.5],
  judge: [-3, 11.7],
  report: [6.5, 6.6],
} satisfies Record<string, Place>;

function draw(mode: "manual" | "code" | "judge" | "swapped", label: string, ok = true): Scene {
  const entities: Entity[] = [
    ...machine("server", "app", places.app, "100 test prompts"),
    ...machine("database", "report", places.report, "eval scoreboard", { tone: ok ? "done" : "active" }),
  ];

  if (mode === "manual") {
    entities.push(
      ...machine("phone", "judge", places.judge, "human reading 1 by 1", { tone: "active" }),
      line("app", "judge"),
      line("judge", "report"),
    );
  } else {
    entities.push(
      ...machine("gate", "codeCheck", places.codeCheck, "code checks (JSON/ID)", { tone: "done", nameBeside: true }),
      ...big("judge", places.judge, mode === "swapped" ? "judge (swap A↔B)" : "LLM judge + rubric", {
        tone: ok ? "done" : "active",
      }),
      line("app", "codeCheck"),
      line("app", "judge"),
      line("codeCheck", "report"),
      line("judge", "report"),
      message("score", "report", leftOf(places.report), { text: label, tone: ok ? "done" : "active", from: "judge", size: 0.78 }),
    );
  }
  return { entities, focus: ["app", "report"] };
}

const steps: Step[] = [
  {
    title: "“Looks good to me” breaks in production",
    text: "You tweak a prompt and test 3 chats by hand. Everything looks great—then 100 real users try edge cases and accuracy drops silently from 88% to 71%!",
    scene: draw("manual", "71%!", false),
    counters: counters({ "Manual checks": 3, "Missed bugs": "Many" }),
  },
  {
    title: "Run cheap deterministic code checks first",
    text: "Before asking an AI judge, grade what code can prove in 1 ms: Is it valid JSON? Did it cite a real doc ID? Is it under 100 words? Code checks are 100% free and exact.",
    callout: { kind: "idea", text: "Never use an LLM judge for anything a 5-line unit test can check." },
    scene: draw("code", "JSON ok"),
    counters: counters({ "Code assertions": "Pass", Cost: "$0" }),
    lines: [0, 1],
  },
  {
    title: "Use an LLM Judge for nuanced quality",
    text: "Code cannot grade “Is this tone helpful and faithful to the handbook?” Give a strong judge LLM a clear 1–5 rubric and exact source docs, and have it score all 100 test answers.",
    scene: draw("judge", "4.6 / 5"),
    counters: counters({ Prompts: 100, "Avg rubric": "4.6 / 5" }),
    lines: [2, 3],
  },
  {
    title: "Ask for a reason before the score",
    text: "Make the judge write a 1-sentence reason BEFORE printing its 1–5 number. Just like reasoning models, writing the critique first makes scores match human graders far better.",
    scene: draw("judge", "reason->4"),
    counters: counters({ "Judge order": "Critique -> Score" }),
    lines: [2, 3],
  },
  {
    title: "Watch out: Judges prefer “Option A” & long text!",
    text: "LLM judges have subtle biases: they often pick whichever answer sits in slot A (position bias) or whichever answer is longer (verbosity bias)! Test every A vs. B pair twice—swapped as (B, A).",
    callout: { kind: "watch-out", text: "Swap A and B order; only declare a real winner if the judge picks the same answer in both orders." },
    scene: draw("swapped", "A==A ok"),
    counters: counters({ "(A, B)": "A wins", "(B, A)": "A wins (fair!)" }),
    lines: [4, 5],
  },
  {
    title: "What it costs: calibrate against humans",
    text: "An uncalibrated AI judge can drift from what your users actually care about. Hand-grade 30–50 real examples first and verify your judge agrees with humans at least 85% of the time.",
    callout: { kind: "cost", text: "Judges cost extra API tokens and must be calibrated against a human-labeled gold set." },
    scene: {
      entities: bars([
        { name: "v1", value: 74, label: "74%" },
        { name: "v2", value: 91, label: "91%" },
      ]),
    },
    counters: counters({ "v1 prompt": "74%", "v2 prompt": "91% (+17%)" }),
  },
  {
    title: "The whole idea",
    text: "Run automated eval suites on every prompt or model change: check structure and rules in code, grade faithfulness and tone with a rubric-driven LLM judge, and swap pairs to eliminate bias.",
    scene: draw("judge", "91% pass"),
  },
];

export const build: BuildSteps = (values) => {
  const forward = values.forward.trim().toUpperCase();
  const swapped = values.swapped.trim().toUpperCase();
  if ((forward !== "A" && forward !== "B") || (swapped !== "A" && swapped !== "B")) {
    return { error: "Enter A or B for both forward (A vs B) and swapped (B vs A) judge picks." };
  }
  const passPct = readNumber(values.codePass, "Code checks passing %", 0, 100);
  if (typeof passPct === "string") return { error: passPct };

  const pair = judgePairScore(forward as "A" | "B", swapped as "A" | "B");

  return {
    steps: [
      {
        title: `Code assertions pass on ${passPct}% of outputs`,
        text: `Deterministic schema and rule checks catch ${100 - passPct}% of formatting or rule errors immediately at zero LLM cost.`,
        scene: draw("code", `${passPct}% ok`, passPct >= 80),
        counters: counters({ "Code pass": `${passPct}%`, "Cost": "$0" }),
        lines: [0, 1],
      },
      {
        title: pair.consistent ? `Consistent winner: Answer ${pair.verdict}` : "Position bias caught — Tie!",
        text: pair.consistent
          ? `Judge picked Answer ${pair.verdict} in both (A,B) and swapped (B,A) runs—a trustworthy improvement.`
          : `Judge picked ${forward} first, then flipped to ${swapped} when swapped! The difference was position bias, so count it as a tie.`,
        scene: draw("swapped", pair.consistent ? `Win: ${pair.verdict}` : "Bias -> Tie", pair.consistent),
        counters: counters({ "Forward": forward, "Swapped": swapped, Verdict: pair.verdict.toUpperCase() }),
        lines: [4, 5],
      },
    ],
  };
};

// Keep `rightOf` referenced cleanly if unused.
void rightOf;

export const lesson: Lesson = {
  subject: "ai",
  slug: "llm-as-a-judge",
  title: "LLM-as-a-Judge & Evals",
  seoTitle: "LLM-as-a-Judge & AI Evals Explained",
  description:
    "See how automated AI evals combine fast code assertions with rubric-based LLM judges, and how swapping A/B order catches judge position bias.",
  intro:
    "Testing AI prompts by chatting a few times misses regressions. Automated eval suites pair deterministic code checks with rubric-guided LLM judges across hundreds of test cases—measuring every prompt or model change objectively.",
  code: [
    "for case in eval_dataset:",
    "  assert valid_json_and_rules(reply)",
    "  reason, score = judge.grade(reply, rubric)",
    "// defeat position bias on A vs B:",
    "win1 = judge(A, B); win2 = judge(B, A)",
    "winner = win1 if win1 == win2 else 'tie'",
  ],
  steps,
  input: [
    { name: "codePass", label: "Code assertions passing %, 0 to 100", value: "94" },
    { name: "forward", label: "Judge pick for (A, B): A or B", value: "A" },
    { name: "swapped", label: "Judge pick when swapped (B, A): A or B", value: "B" },
  ],
  questions: [
    {
      after: "Run cheap deterministic code checks first",
      ask: "Why run code assertions before sending replies to an LLM judge?",
      options: [
        "Code checks are instant, free and exact for schemas, lengths and forbidden strings",
        "LLM judges cannot read English sentences",
        "Code assertions retrain the model automatically",
      ],
      answer: 0,
      why: "Deterministic tests catch structural bugs immediately and save expensive judge calls for nuanced qualities like tone and faithfulness.",
    },
    {
      after: "Watch out: Judges prefer “Option A” & long text!",
      ask: "In an A/B comparison, the judge picks A when shown (A, B) and picks B when shown (B, A). What happened?",
      options: [
        "Answer A is clearly superior",
        "The judge simply preferred whichever answer sat in the first slot (position bias)",
        "The prompt had zero tokens",
      ],
      answer: 1,
      why: "Swapping positions reveals whether the judge actually prefers one answer or just favored slot #1.",
    },
  ],
  notes: [
    {
      title: "Three levels of AI evals",
      list: [
        "1. Code-based: JSON schema, regex, SQL syntax, latency, cited doc IDs.",
        "2. Reference-based: compare against known gold answers (exact match or semantic similarity).",
        "3. Rubric judge: grade faithfulness, completeness and tone on clear binary or 1–5 rubrics.",
      ],
    },
    {
      title: "Binary pass/fail often beats 1–10 scales",
      paragraphs: [
        "Judges (and humans!) struggle to separate a “6” from a “7”. Breaking criteria into crisp Yes/No checks (“Did it mention the 30-day rule? Yes/No”) yields far more consistent evals.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Evaluating only on easy synthetic prompts instead of real messy user queries.",
        "Trusting an LLM judge without checking its agreement against human labels first.",
      ],
    },
  ],
  keywords: ["llm as a judge", "ai evals", "position bias", "verbosity bias", "rubric", "benchmarking"],
  related: [
    { path: "/ai/testing-ai-answers", why: "Start with basic code-level checks on AI outputs." },
    { path: "/ai/hallucinations-and-grounding", why: "Using groundedness judges to catch unsupported claims." },
  ],
};
