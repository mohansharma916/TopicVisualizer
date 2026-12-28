import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Nudges chosen vs. rejected reply odds using preference strength `beta` and `rounds` steps. */
export function preferenceOdds(rounds: number, betaPct: number) {
  const step = (betaPct / 100) * 8;
  const chosen = Math.min(96, Math.round(50 + rounds * step));
  const rejected = 100 - chosen;
  return { chosen, rejected };
}

const places = {
  human: [-9.5, 6.6],
  llm: [0, 6.6],
  ref: [8.5, 2],
  reward: [8.5, 11.2],
} satisfies Record<string, Place>;

function draw(mode: "base" | "rlhf" | "dpo", chosenText: string, rejectedText?: string): Scene {
  const entities: Entity[] = [
    ...machine("phone", "human", places.human, "human rater"),
    ...big("llm", places.llm, mode === "base" ? "base LLM" : "tuned LLM", { tone: mode === "base" ? "active" : "done" }),
    line("human", "llm"),
  ];
  if (mode !== "base") {
    entities.push(
      ...big("ref", places.ref, "frozen ref", { tone: "base", height: 0.7 }),
      line("llm", "ref"),
    );
  }
  if (mode === "rlhf") {
    entities.push(
      ...machine("server", "reward", places.reward, "reward model", { tone: "done" }),
      line("llm", "reward"),
    );
  }
  entities.push(
    message("ch", "llm", rightOf(places.llm), { text: chosenText, tone: mode === "base" ? "active" : "done", from: "human", size: 0.8 }),
  );
  if (rejectedText) {
    entities.push(message("rej", "llm", leftOf(places.llm), { text: rejectedText, tone: "active", from: "human", size: 0.8 }));
  }
  return { entities, focus: ["human", "llm"] };
}

const steps: Step[] = [
  {
    title: "Next-word training is not enough",
    text: "After pre-training on web text, a base model predicts what might follow “How do I bake bread?”—and might just write “How do I bake cake? How do I bake pie?” instead of helping!",
    scene: draw("base", "more Qs?"),
    counters: counters({ Stage: "Pre-trained base", Helpful: "Not yet" }),
  },
  {
    title: "Humans compare two answers side by side",
    text: "Writing perfect essays by hand for every prompt is slow, yet humans easily pick which of two replies is better: clear recipe (Chosen 👍) vs. rambling nonsense (Rejected 👎).",
    callout: { kind: "idea", text: "Comparing two replies is much faster and cleaner than writing gold answers from scratch." },
    scene: draw("rlhf", "recipe 👍", "ramble 👎"),
    counters: counters({ Chosen: "Clear recipe", Rejected: "Ramble" }),
    lines: [0],
  },
  {
    title: "RLHF: train a Reward Model to score replies",
    text: "In RLHF (Reinforcement Learning from Human Feedback), a second model—the Reward Model—learns from thousands of human comparisons to score any reply from bad to great.",
    scene: draw("rlhf", "score +8"),
    counters: counters({ "Reward model": "Trained", Role: "Automatic judge" }),
    lines: [1, 2],
  },
  {
    title: "Nudge the LLM without forgetting English",
    text: "The LLM practices thousands of prompts and gets rewarded for higher scores—with a “KL penalty” keeping it close to the frozen reference model so it doesn't game the judge with weird gibberish.",
    callout: { kind: "watch-out", text: "Without the frozen reference anchor, the model exploits quirks in the reward model (reward hacking)." },
    scene: draw("rlhf", "helpful!"),
    counters: counters({ "Reward": "Rising", "KL anchor": "Safe" }),
    lines: [2, 3],
  },
  {
    title: "DPO: skip the separate Reward Model",
    text: "Direct Preference Optimization (DPO) skips building a separate reward model. It directly raises the odds of Chosen 👍 replies and lowers Rejected 👎 replies inside one simple training step.",
    callout: { kind: "idea", text: "DPO achieves similar alignment with half the models and far simpler training." },
    scene: draw("dpo", "chosen ↑", "rejected ↓"),
    counters: counters({ Method: "DPO", "Models needed": "2 (not 4)" }),
    lines: [4, 5],
  },
  {
    title: "What it costs: sycophancy & style bias",
    text: "Human raters often prefer confident, polite, longer answers—so tuned models can become overly wordy or agree with a user even when the user is wrong (sycophancy).",
    callout: { kind: "cost", text: "Models optimize for whatever raters reward, including length or politeness over blunt truth." },
    scene: {
      entities: bars([
        { name: "chosen", value: 84, label: "84%" },
        { name: "rejected", value: 16, label: "16%" },
      ]),
    },
    counters: counters({ "Chosen odds": "84%", Risk: "Sycophancy" }),
  },
  {
    title: "The whole idea",
    text: "Pre-training teaches knowledge; preference tuning (RLHF or DPO) teaches how to be helpful, honest and safe using Chosen vs. Rejected human comparisons anchored to a reference model.",
    scene: draw("dpo", "helpful"),
  },
];

export const build: BuildSteps = (values) => {
  const rounds = readNumber(values.rounds, "Preference rounds", 1, 8);
  const beta = readNumber(values.beta, "Update strength %, 10 to 100", 10, 100);
  if (typeof rounds === "string") return { error: rounds };
  if (typeof beta === "string") return { error: beta };

  const res = preferenceOdds(rounds, beta);
  return {
    steps: [
      {
        title: "Before tuning: 50% / 50% split",
        text: "Before preference tuning, the model gives equal odds to the helpful answer and the rambling answer.",
        scene: {
          entities: bars([
            { name: "chosen", value: 50, label: "50%" },
            { name: "rejected", value: 50, label: "50%" },
          ]),
        },
        counters: counters({ Chosen: "50%", Rejected: "50%" }),
      },
      {
        title: `After ${rounds} rounds: ${res.chosen}% vs ${res.rejected}%`,
        text: `Tuning at strength ${beta}% shifts probability to ${res.chosen}% for Chosen replies while leaving ${res.rejected}% margin so it stays natural.`,
        scene: {
          entities: bars([
            { name: "chosen", value: res.chosen, label: `${res.chosen}%` },
            { name: "rejected", value: res.rejected, label: `${res.rejected}%` },
          ]),
        },
        counters: counters({ Chosen: `${res.chosen}%`, Rejected: `${res.rejected}%` }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "rlhf-and-dpo",
  title: "RLHF & DPO Alignment",
  seoTitle: "RLHF & DPO Preference Tuning Explained",
  description:
    "See how human Chosen vs Rejected comparisons turn raw next-word models into helpful assistants via RLHF reward models and DPO.",
  intro:
    "Pre-training teaches an LLM facts and grammar, not how to follow instructions politely or safely. Preference tuning (RLHF and DPO) uses human Chosen-vs-Rejected pairs to steer the model toward helpful behavior.",
  code: [
    "pair = (prompt, chosen_reply, rejected_reply)",
    "// RLHF: train reward_model, optimize with PPO",
    "score = reward_model(reply) - kl_penalty",
    "update(llm, maximize=score)",
    "// DPO: update directly on pairs",
    "push_up(P(chosen) / ref); push_down(rejected)",
  ],
  steps,
  input: [
    { name: "rounds", label: "Preference rounds, 1 to 8", value: "4" },
    { name: "beta", label: "Update strength %, 10 to 100", value: "80" },
  ],
  questions: [
    {
      after: "RLHF: train a Reward Model to score replies",
      ask: "Why does RLHF include a “KL penalty” anchored to the frozen reference model?",
      options: [
        "To stop the model from gaming the reward score with weird repetitive phrases",
        "To double the GPU memory usage",
        "To delete pre-trained facts",
      ],
      answer: 0,
      why: "Without an anchor keeping it near normal language, RL pushes the model toward reward-hacking gibberish that fools the judge.",
    },
    {
      after: "DPO: skip the separate Reward Model",
      ask: "What makes DPO simpler to run than classic RLHF?",
      options: [
        "It uses no human preference data",
        "It optimizes Chosen vs Rejected pairs directly without training a separate reward model",
        "It runs without backpropagation",
      ],
      answer: 1,
      why: "DPO turns the preference objective into a direct classification-like loss on the policy and reference models.",
    },
  ],
  notes: [
    {
      title: "The three stages of post-training",
      list: [
        "1. Pre-training: trillions of tokens → world knowledge.",
        "2. Supervised Fine-Tuning (SFT): curated Q&A examples → instruction format.",
        "3. Preference Tuning (RLHF / DPO / GRPO): comparisons & verifiers → tone, safety, reasoning.",
      ],
    },
    {
      title: "Synthetic preferences (RLAIF)",
      paragraphs: [
        "Because human raters are expensive, teams often combine human labels with strong rubric-guided AI judges to scale preference pairs.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using too weak a KL anchor so the model loses coding or math sharpness while sounding polite.",
      ],
    },
  ],
  keywords: ["rlhf", "dpo", "alignment", "reward model", "kl divergence", "post training", "sycophancy"],
  related: [
    { path: "/ai/training-an-llm", why: "The pre-training stage that comes before preference alignment." },
    { path: "/ai/fine-tuning", why: "How supervised examples prepare the model before RLHF/DPO." },
  ],
};
