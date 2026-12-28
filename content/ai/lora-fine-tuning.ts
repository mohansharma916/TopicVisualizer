import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { machine, message, rightOf, type Place } from "../machines";

/** Trainable parameters in a single d×d layer under full fine-tuning vs. LoRA rank `r`. */
export const fullLayerParams = (d: number) => d * d;
export const loraLayerParams = (d: number, r: number) => 2 * d * r;

const places = {
  input: [-9.5, 6.6],
  base: [-1, 3],
  lora: [-1, 10.5],
  out: [8.5, 6.6],
} satisfies Record<string, Place>;

function draw(mode: "full" | "lora" | "merged"): Scene {
  const entities: Entity[] = [
    ...machine("phone", "input", places.input, "input x"),
    ...big("base", places.base, mode === "full" ? "W (4096×4096)" : "frozen W", {
      tone: mode === "full" ? "active" : "base",
    }),
    ...machine("phone", "out", places.out, "output y"),
    line("input", "base"),
    line("base", "out"),
  ];
  if (mode !== "full") {
    entities.push(
      ...machine("cache", "lora", places.lora, mode === "merged" ? "merged A×B" : "tiny A×B (rank r)", { tone: "done" }),
      line("input", "lora"),
      line("lora", "out"),
      message("plus", "out", rightOf(places.out), { text: "W+AB", tone: "done", from: "lora", size: 0.78 }),
    );
  }
  return { entities, focus: ["input", "base", "out"] };
}

const fullOne = fullLayerParams(4096);
const loraOne = loraLayerParams(4096, 16);

const steps: Step[] = [
  {
    title: "Full fine-tuning updates billions of weights",
    text: "To teach a 70B model your medical or legal style, classic fine-tuning updates EVERY weight—and needs 3×–4× extra GPU RAM just for optimizer states (hundreds of gigabytes!).",
    scene: draw("full"),
    counters: counters({ "1 layer (4096²)": "16.7M params", "All updated": "100%" }),
  },
  {
    title: "Save a separate 140 GB copy per customer?",
    text: "Even worse: if 50 customers want their own tuned model, storing 50 separate 140 GB copies takes 7 terabytes of disk and 50 separate GPU clusters!",
    callout: { kind: "watch-out", text: "Changing all weights creates huge storage and serving bills for every custom task." },
    scene: draw("full"),
    counters: counters({ "50 customers": "50 × 140 GB = 7 TB" }),
  },
  {
    title: "Freeze W, add two tiny side matrices (LoRA)",
    text: "LoRA (Low-Rank Adaptation) freezes the giant original weight matrix W untouched! Alongside it, we attach two skinny adapter matrices A and B with tiny width r (rank = 16).",
    callout: { kind: "idea", text: "Instead of rewriting a 4096×4096 matrix (16.7M numbers), train 4096×16 + 16×4096 (just 131k numbers)!" },
    scene: draw("lora"),
    counters: counters({ Frozen: "16.7M", "Trainable LoRA": "131k (0.8%)" }),
    lines: [0, 1, 2],
  },
  {
    title: "Add both paths together at runtime",
    text: "During training, gradients only update tiny A and B—cutting GPU memory by ~70%. On output, the frozen path W(x) and adapter path B(A(x)) simply add together.",
    scene: draw("lora"),
    counters: counters({ Output: "W·x + B·A·x", "VRAM savings": "~70%" }),
    lines: [3, 4],
  },
  {
    title: "Serve 100 customers from one base model",
    text: "Each customer's LoRA adapter file is only ~50 MB instead of 140 GB! One base model in GPU memory can swap tiny adapters per request—or merge A×B straight into W for zero latency overhead.",
    scene: draw("merged"),
    counters: counters({ "Adapter file": "~50 MB", "50 adapters": "2.5 GB total" }),
    lines: [5],
  },
  {
    title: "What it costs: rank limits giant new facts",
    text: "Because rank r is small (8 to 64), LoRA excels at teaching new formats, tone and domain tasks, yet struggles to memorize huge encyclopedias of brand-new facts.",
    callout: { kind: "cost", text: "Use LoRA for style and tasks; use RAG for large changing facts." },
    scene: {
      entities: bars([
        { name: "LoRA", value: Math.round((loraOne / fullOne) * 1000), label: "0.8%" },
        { name: "Full", value: 100, label: "100%" },
      ]),
    },
    counters: counters({ "LoRA weights": "0.8%", "Full weights": "100%" }),
  },
  {
    title: "The whole idea",
    text: "Freeze the giant base model and train tiny low-rank adapter matrices A and B alongside it. Training fits on one GPU, adapter files shrink to megabytes, and merging adds zero runtime cost.",
    scene: draw("merged"),
  },
];

export const build: BuildSteps = (values) => {
  const dim = readNumber(values.dim, "Layer width d", 512, 8192);
  const rank = readNumber(values.rank, "LoRA rank r", 4, 128);
  if (typeof dim === "string") return { error: dim };
  if (typeof rank === "string") return { error: rank };

  const full = fullLayerParams(dim);
  const lora = loraLayerParams(dim, rank);
  const ratioPct = Math.round((lora / full) * 1000) / 10;

  return {
    steps: [
      {
        title: `Full ${dim}×${dim} layer: ${full.toLocaleString("en")} weights`,
        text: `Full fine-tuning updates all ${full.toLocaleString("en")} numbers in just one layer.`,
        scene: draw("full"),
        counters: counters({ "Full params": full.toLocaleString("en"), Share: "100%" }),
      },
      {
        title: `LoRA rank ${rank}: ${lora.toLocaleString("en")} weights (${ratioPct}%)`,
        text: `Two skinny ${dim}×${rank} matrices need only ${lora.toLocaleString("en")} trainable numbers—${ratioPct}% of the full layer!`,
        scene: draw("lora"),
        counters: counters({ "LoRA params": lora.toLocaleString("en"), Share: `${ratioPct}%` }),
        lines: [0, 1, 2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "lora-fine-tuning",
  title: "LoRA Fine-Tuning",
  seoTitle: "LoRA Fine-Tuning Explained With Animations",
  description:
    "See how LoRA freezes huge AI weights and trains tiny low-rank A and B adapter matrices, cutting fine-tuning memory and adapter size by 99%.",
  intro:
    "Fine-tuning every weight in a large model needs massive GPUs and leaves a 100+ GB copy per task. LoRA freezes the base weights and trains tiny low-rank adapter matrices alongside them, shrinking adapters to a few megabytes.",
  code: [
    "freeze(W)                   // d x d untouched",
    "A = small_matrix(d, rank)   // e.g. rank = 16",
    "B = small_matrix(rank, d)",
    "forward(x):",
    "  return W(x) + B(A(x))     // only update A, B",
    "// deploy: merge W' = W + B*A (0 extra latency)",
  ],
  steps,
  input: [
    { name: "dim", label: "Layer width d, 512 to 8192", value: "4096" },
    { name: "rank", label: "LoRA rank r, 4 to 128", value: "16" },
  ],
  questions: [
    {
      after: "Freeze W, add two tiny side matrices (LoRA)",
      ask: "Why does LoRA cut fine-tuning GPU memory so dramatically?",
      options: [
        "Only tiny matrices A and B receive gradients and optimizer states while W stays frozen",
        "LoRA deletes half the transformer layers",
        "LoRA skips activation functions",
      ],
      answer: 0,
      why: "Optimizer states and gradients usually take 2×–3× more RAM than the model itself; freezing W skips them for 99% of weights.",
    },
    {
      after: "Serve 100 customers from one base model",
      ask: "For a single-task deployment, how do you remove even the tiny runtime overhead of running A and B separately?",
      options: [
        "Add the trained product B × A directly into W once before serving",
        "Train without an optimizer",
        "Delete matrix A",
      ],
      answer: 0,
      why: "Because both branches are linear, W + B×A gives the exact same output in one matrix multiply with zero extra latency.",
    },
  ],
  notes: [
    {
      title: "QLoRA: 4-bit base + LoRA adapters",
      paragraphs: [
        "Combine 4-bit quantization on the frozen base model W with 16-bit LoRA adapters A and B (QLoRA) to fine-tune a 70B model on a single 48 GB GPU!",
      ],
    },
    {
      title: "Choosing rank r",
      list: [
        "r = 8 or 16: great for tone, JSON formatting, and classification.",
        "r = 32 or 64: better for learning tricky new coding languages or reasoning styles.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Adapting only attention Q/V projections instead of all linear layers (adapting MLP layers too gives much stronger results).",
      ],
    },
  ],
  keywords: ["lora", "qlora", "low rank adaptation", "fine tuning", "adapters", "peft", "vram"],
  related: [
    { path: "/ai/fine-tuning", why: "When to fine-tune instead of prompting or RAG." },
    { path: "/ai/quantization", why: "How QLoRA shrinks the frozen base model to 4 bits." },
  ],
};
