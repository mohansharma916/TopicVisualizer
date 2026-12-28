import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, count, counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { machine, message, rightOf, type Place } from "../machines";
import { wordRow } from "../security";

/** Accuracy % model showing how test-time thinking steps lift accuracy on hard multi-step logic. */
export const reasoningAccuracy = (thinkSteps: number) => Math.min(96, 35 + thinkSteps * 15);

const places = {
  q: [-9.5, 6.6],
  llm: [0, 6.6],
  ans: [9.5, 6.6],
} satisfies Record<string, Place>;

function draw(think: string[], answer: string, ok: boolean): Scene {
  const entities: Entity[] = [
    ...machine("phone", "q", places.q, "riddle"),
    ...big("llm", places.llm, "LLM", { tone: ok ? "done" : "active" }),
    ...machine("phone", "ans", places.ans, "reply", { tone: ok ? "done" : "active" }),
    line("q", "llm"),
    line("llm", "ans"),
    message("out", "ans", rightOf(places.ans), { text: answer, tone: ok ? "done" : "active", from: "llm", size: 0.78 }),
  ];
  if (think.length > 0) {
    entities.push(
      ...wordRow("think", [-3.5, 11.5], think.map((t) => ({ text: t, tone: "done" }))),
    );
  }
  return { entities, focus: ["q", "llm", "ans"] };
}

const steps: Step[] = [
  {
    title: "Fast 1-pass guessing fails tricky problems",
    text: "Ask “How many r's are in strawberry?” or a 4-step math puzzle. An LLM rushing straight to the answer in one forward pass often guesses wrong immediately.",
    scene: draw([], "2 (wrong)", false),
    counters: counters({ "Thinking tokens": 0, Answer: "2 (wrong!)" }),
  },
  {
    title: "Remember: thinking happens inside tokens",
    text: "A transformer runs a fixed amount of math per token. If it prints “Answer: 2” on token #1, it only had ONE step of computation to solve the whole puzzle!",
    callout: { kind: "watch-out", text: "Asking for the final answer immediately starves the model of compute." },
    scene: draw([], "1 step", false),
    counters: counters({ "Compute per word": "Fixed", "Hard logic": "Fails" }),
  },
  {
    title: "Spend thinking tokens first (scratchpad)",
    text: "Let the model write step-by-step intermediate notes before answering: “s-t-r(1)-a-w-b-e-r(2)-r(3)-y”. Each written token becomes input context for the next step!",
    callout: { kind: "idea", text: "Writing out intermediate steps buys extra serial compute at test time." },
    scene: draw(["s-t-r(1)", "b-e-r(2)-r(3)", "count=3"], "3 (ok!)", true),
    counters: counters({ "Thinking tokens": 18, Answer: "3 (correct!)" }),
    lines: [0, 1, 2],
  },
  {
    title: "Check and backtrack inside thought",
    text: "Reasoning models trained with reinforcement learning learn to spot dead ends mid-thought (“Wait, 17 × 4 is 68, not 64—let me recheck”) and self-correct before speaking.",
    scene: draw(["try: 64", "Wait! 17×4=68", "verify ok"], "68", true),
    counters: counters({ Self_checks: 1, Result: "Fixed error" }),
    lines: [2, 3],
  },
  {
    title: "More thinking compute raises accuracy",
    text: "Instead of only making models bigger during training, letting a model think longer at answer time (test-time compute) steadily improves math, code and planning accuracy.",
    scene: {
      entities: bars([
        { name: "0-step", value: 35, label: "35%" },
        { name: "2-step", value: 65, label: "65%" },
        { name: "4-step", value: 95, label: "95%" },
      ]),
    },
    counters: counters({ "0 steps": "35%", "4 steps": "95%" }),
    lines: [3, 4],
  },
  {
    title: "What it costs: latency and token bills",
    text: "Generating 1,000 hidden thinking tokens before a 5-word reply makes simple questions like “What is 2+2?” wait seconds and cost 10× more. Save heavy reasoning for hard tasks.",
    callout: { kind: "cost", text: "Test-time compute trades time and token cost for much higher reasoning accuracy." },
    scene: draw(["check 1", "check 2", "...1000 tok"], "4", true),
    counters: counters({ "Simple task": "Overkill", "Hard task": "Worth it" }),
  },
  {
    title: "The whole idea",
    text: "Reasoning models trade extra test-time tokens for step-by-step decomposition, verification and backtracking—solving hard coding and math tasks that 1-pass guesses miss.",
    scene: draw(["plan", "verify", "answer"], "ok", true),
  },
];

export const build: BuildSteps = (values) => {
  const thinkSteps = readNumber(values.thinkSteps, "Thinking steps", 0, 5);
  if (typeof thinkSteps === "string") return { error: thinkSteps };

  const acc = reasoningAccuracy(thinkSteps);
  const tokensUsed = 5 + thinkSteps * 40;

  return {
    steps: [
      {
        title: `Budget: ${count(thinkSteps, "thinking step")}`,
        text:
          thinkSteps === 0
            ? "With 0 thinking steps, the model rushes straight to a 1-pass guess (~35% accuracy on hard puzzles)."
            : `Allotting ${thinkSteps} thinking steps uses ~${tokensUsed} total tokens to decompose and verify the answer.`,
        scene: draw(
          Array.from({ length: thinkSteps }, (_, i) => `step ${i + 1}`),
          thinkSteps > 0 ? "checked" : "guess",
          thinkSteps > 0,
        ),
        counters: counters({ "Thinking steps": thinkSteps, "Tokens": tokensUsed }),
        lines: thinkSteps === 0 ? [0] : [1, 2, 3],
      },
      {
        title: `Estimated puzzle accuracy: ${acc}%`,
        text: `Spending ${tokensUsed} tokens raises multi-step accuracy to ~${acc}%, showing the trade-off between compute and correctness.`,
        scene: {
          entities: bars([
            { name: "0-step", value: 35, label: "35%" },
            { name: `${thinkSteps}-step`, value: acc, label: `${acc}%` },
          ]),
        },
        counters: counters({ Accuracy: `${acc}%`, Latency: `~${(tokensUsed * 15)} ms` }),
        lines: [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "reasoning-models",
  title: "Reasoning Models",
  seoTitle: "AI Reasoning Models & Test-Time Compute",
  description:
    "See why 1-pass LLM answers fail multi-step puzzles, and how thinking tokens, verification and test-time compute dramatically boost accuracy.",
  intro:
    "An ordinary LLM gives every token the exact same amount of math, so rushing straight to an answer fails hard puzzles. Reasoning models spend extra thinking tokens before replying to plan, verify and correct mistakes.",
  code: [
    "on solve(question, max_think):",
    "  for step in range(max_think):",
    "    thought += next_step(question, thought)",
    "    if self_check(thought) == 'verified': break",
    "  return final_answer(question, thought)",
  ],
  steps,
  input: [{ name: "thinkSteps", label: "Thinking steps, 0 to 5", value: "3" }],
  questions: [
    {
      after: "Remember: thinking happens inside tokens",
      ask: "Why does writing intermediate steps help an LLM solve math better than printing the answer right away?",
      options: [
        "Each token gives another full pass through the network and stays in context for the next step",
        "Writing words doubles the model's weight count",
        "Thinking tokens never count toward context length",
      ],
      answer: 0,
      why: "Intermediate tokens turn a single hard jump into multiple small verified steps, each getting a full forward pass.",
    },
    {
      after: "More thinking compute raises accuracy",
      ask: "When is turning reasoning effort way down (or using a non-reasoning model) the better choice?",
      options: [
        "Debugging complex multi-file code architecture",
        "Simple routing, classification or greetings where fast 200 ms replies matter most",
        "Solving logic proofs",
      ],
      answer: 1,
      why: "Simple tasks don't need hundreds of hidden thinking tokens that add seconds of latency and cost.",
    },
  ],
  notes: [
    {
      title: "How reasoning models are trained",
      paragraphs: [
        "Instead of copying human essays by hand, models practice thousands of math and coding problems with automated verifiers (unit tests, exact answers) and get rewarded whenever their thinking chain arrives at a verified right answer.",
      ],
    },
    {
      title: "Adjustable reasoning effort",
      list: [
        "Many reasoning APIs let you pick low / medium / high thinking budgets per request so easy tasks stay fast and hard tasks think deeply.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using maximum reasoning effort on simple formatting or extraction tasks.",
        "Assuming long thinking guarantees truth—reasoning models still hallucinate facts if they lack real documents or tools.",
      ],
    },
  ],
  keywords: ["reasoning models", "chain of thought", "test time compute", "scratchpad", "verification", "o1", "r1"],
  related: [
    { path: "/ai/how-an-llm-writes", why: "Why one forward pass per token creates a compute limit." },
    { path: "/ai/model-routing", why: "Send easy prompts to fast models and hard ones to reasoning models." },
  ],
};
