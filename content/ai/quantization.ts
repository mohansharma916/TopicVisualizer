import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, counters, readNumber } from "../kit";
import { wordRow } from "../security";

/** Memory in GB for `billions` parameters at `bits` precision (16, 8, or 4). */
export const modelMemoryGb = (billions: number, bits: 16 | 8 | 4) =>
  Math.round(((billions * 1e9 * (bits / 8)) / 1e9) * 10) / 10;

/** Quantizes a weight into an integer bucket at `bits` and reconstructs it to show rounding error. */
export function quantizeWeight(w: number, bits: 8 | 4) {
  const maxQ = bits === 8 ? 127 : 7;
  const scale = 1 / maxQ;
  const q = Math.max(-maxQ, Math.min(maxQ, Math.round(w / scale)));
  const restored = Math.round(q * scale * 1000) / 1000;
  return { q, restored, error: Math.round(Math.abs(w - restored) * 1000) / 1000 };
}

function drawBuckets(items: { label: string; bits: number; value: string; tone?: "done" | "active" | "base" }[]): Scene {
  const entities: Entity[] = items.flatMap(({ label, bits, tone }, i): Entity[] => {
    const height = (bits / 16) * 3.2;
    return [
      { kind: "block", id: `b-${i}`, at: [i * 2.4, 0], size: [1.5, 1, height], tone: tone ?? "base", text: `${bits}b` },
      { kind: "label", id: `l-${i}`, at: [i * 2.4 + 0.75, 0.5, height + 0.75], text: label },
    ];
  });
  return { entities, focus: items.map((_, i) => `b-${i}`) };
}

const sample8 = quantizeWeight(0.314, 8);
const sample4 = quantizeWeight(0.314, 4);

const steps: Step[] = [
  {
    title: "70 billion weights do not fit on one GPU",
    text: "During training, each weight is stored as a 16-bit (2-byte) floating-point number like 0.314159. A 70B model needs 140 GB just to hold its weights—bigger than an 80 GB datacenter GPU!",
    scene: drawBuckets([{ label: "140 GB", bits: 16, value: "140 GB", tone: "active" }]),
    counters: counters({ Model: "70B params", "FP16 size": "140 GB" }),
  },
  {
    title: "Do we really need 6 decimal places?",
    text: "Neural networks are naturally noisy. Rounding 0.314159 to a nearby bucket like 0.286 rarely changes which word wins—so we can store weights with far fewer bits!",
    callout: { kind: "idea", text: "Quantization maps high-precision decimals onto small integer buckets plus a shared scale factor." },
    scene: {
      entities: wordRow("nums", [-1.5, 2], [
        { text: "0.314159 (16b)", tone: "base" },
        { text: "->", tone: "done" },
        { text: `${sample4.restored} (4b)`, tone: "done" },
      ]),
    },
    counters: counters({ Original: "0.314", "4-bit": String(sample4.restored), Error: String(sample4.error) }),
    lines: [0, 1, 2],
  },
  {
    title: "INT8 cuts memory in half (70 GB)",
    text: "Using 8-bit integers (256 buckets from -127 to +127) shrinks every weight from 2 bytes to 1 byte. Our 70B model drops from 140 GB to 70 GB with almost zero quality loss.",
    scene: drawBuckets([
      { label: "FP16: 140GB", bits: 16, value: "140", tone: "base" },
      { label: "INT8: 70GB", bits: 8, value: "70", tone: "done" },
    ]),
    counters: counters({ FP16: "140 GB", INT8: "70 GB" }),
    lines: [1, 2],
  },
  {
    title: "4-bit fits 70B onto one 48 GB GPU!",
    text: "4-bit quantization gives 16 buckets per weight (half a byte!). Now 70B parameters fit in ~35 GB—fitting onto a single GPU or Mac, and reading 4× faster from memory.",
    callout: { kind: "idea", text: "LLM text generation is memory-bandwidth bound, so 4× smaller weights often run 2×–3× faster too." },
    scene: drawBuckets([
      { label: "FP16: 140GB", bits: 16, value: "140", tone: "base" },
      { label: "INT8: 70GB", bits: 8, value: "70", tone: "done" },
      { label: "4-bit: 35GB", bits: 4, value: "35", tone: "done" },
    ]),
    counters: counters({ "4-bit size": "35 GB", Speed: "Faster reads" }),
    lines: [1, 2, 3],
  },
  {
    title: "Protect rare giant weights (outliers)",
    text: "A few weights are 100× larger than their neighbors. Quantizing a whole layer with one scale crushes small weights—so methods like AWQ and group quantization scale small groups of 64–128 weights separately.",
    scene: {
      entities: bars([
        { name: "group", value: 98, label: "98% qual" },
        { name: "naive", value: 75, label: "75% qual" },
      ]),
    },
    counters: counters({ "Group size": "128 weights", Quality: "Nearly FP16" }),
    lines: [4],
  },
  {
    title: "What it costs: tiny models hurt more below 4-bit",
    text: "Large models (70B) survive 4-bit easily. Tiny models (1B–3B) or pushing down to 2-bit lose noticeable accuracy on tricky math and coding.",
    callout: { kind: "cost", text: "4-bit is the sweet spot today; going lower trades real accuracy on small models." },
    scene: drawBuckets([
      { label: "8b (safe)", bits: 8, value: "8", tone: "done" },
      { label: "4b (sweet)", bits: 4, value: "4", tone: "done" },
      { label: "2b (lossy)", bits: 2, value: "2", tone: "active" },
    ]),
    counters: counters({ "Safe": "INT8 / 4-bit", "Risky": "2-bit / tiny models" }),
  },
  {
    title: "The whole idea",
    text: "Quantization compresses neural network weights from 16-bit floats into 8-bit or 4-bit buckets with per-group scaling. Models shrink 2×–4×, fit on smaller hardware, and stream faster.",
    scene: drawBuckets([
      { label: "FP16: 140GB", bits: 16, value: "140", tone: "base" },
      { label: "INT8: 70GB", bits: 8, value: "70", tone: "done" },
      { label: "4-bit: 35GB", bits: 4, value: "35", tone: "done" },
    ]),
  },
];

export const build: BuildSteps = (values) => {
  const billions = readNumber(values.billions, "Model parameters (B)", 1, 500);
  if (typeof billions === "string") return { error: billions };

  const fp16 = modelMemoryGb(billions, 16);
  const int8 = modelMemoryGb(billions, 8);
  const int4 = modelMemoryGb(billions, 4);

  return {
    steps: [
      {
        title: `${billions}B model in FP16 takes ${fp16} GB`,
        text: `At 2 bytes per weight, ${billions} billion weights need ${fp16} GB of GPU VRAM just to load (before KV cache).`,
        scene: drawBuckets([{ label: `FP16: ${fp16}GB`, bits: 16, value: String(fp16), tone: "active" }]),
        counters: counters({ Params: `${billions}B`, FP16: `${fp16} GB` }),
        lines: [0],
      },
      {
        title: `INT8: ${int8} GB · 4-bit: ${int4} GB`,
        text: `Quantizing to INT8 shrinks it to ${int8} GB, and 4-bit shrinks it to ${int4} GB—${Math.round(fp16 / int4)}× smaller than FP16.`,
        scene: drawBuckets([
          { label: `FP16 ${fp16}G`, bits: 16, value: String(fp16), tone: "base" },
          { label: `8b ${int8}G`, bits: 8, value: String(int8), tone: "done" },
          { label: `4b ${int4}G`, bits: 4, value: String(int4), tone: "done" },
        ]),
        counters: counters({ INT8: `${int8} GB`, "4-bit": `${int4} GB` }),
        lines: [1, 2, 3],
      },
    ],
  };
};

// Keep sample8 referenced cleanly.
void sample8;

export const lesson: Lesson = {
  subject: "ai",
  slug: "quantization",
  title: "Quantization",
  seoTitle: "LLM Quantization (FP16, INT8, 4-bit) Explained",
  description:
    "See how quantization shrinks AI weights from 16-bit floats to 8-bit and 4-bit buckets so huge models fit on smaller GPUs and run faster.",
  intro:
    "Quantization stores an AI model's weights using fewer bits—turning 16-bit floats into 8-bit or 4-bit numbers. It cuts memory size by 2× to 4× and speeds up reading weights from GPU memory with very little quality loss.",
  code: [
    "scale = max(abs(group)) / 7    // for 4-bit",
    "for w in group:",
    "  q = round(w / scale)         // -7 .. +7",
    "  store q as 4 bits",
    "// at runtime: w_approx = q * scale",
  ],
  steps,
  input: [{ name: "billions", label: "Model size in billions, 1 to 500", value: "70" }],
  questions: [
    {
      after: "4-bit fits 70B onto one 48 GB GPU!",
      ask: "Roughly how much memory does an 8B parameter model need just for its weights in 4-bit?",
      options: ["About 4 GB", "About 16 GB", "About 64 GB"],
      answer: 0,
      why: "4 bits = 0.5 bytes per weight, so 8 billion × 0.5 bytes ≈ 4 GB.",
    },
    {
      after: "Protect rare giant weights (outliers)",
      ask: "Why does group quantization (scaling 128 weights at a time) beat using one scale for a whole layer?",
      options: [
        "One huge outlier weight no longer crushes precision for normal small weights",
        "It adds extra parameters to the model",
        "It runs without a GPU",
      ],
      answer: 0,
      why: "Small groups isolate outliers so the remaining weights keep crisp precision inside their own 4-bit buckets.",
    },
  ],
  notes: [
    {
      title: "Popular formats you will see",
      list: [
        "FP16 / BF16 (16-bit): standard training and full-precision serving.",
        "INT8 / FP8 (8-bit): virtually lossless memory halving on modern GPUs.",
        "GGUF Q4_K_M / AWQ / GPTQ (4-bit): popular formats for running 7B–70B models locally or cheaply in production.",
      ],
    },
    {
      title: "Post-training vs. QAT",
      paragraphs: [
        "Post-Training Quantization (PTQ) converts a finished model in minutes using a small calibration set. Quantization-Aware Training (QAT) simulates rounding during training so even tiny models keep high accuracy.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Forgetting to leave room for the KV cache and activations—a 4 GB model still needs extra VRAM to hold long conversations.",
      ],
    },
  ],
  keywords: ["quantization", "4-bit", "int8", "fp16", "gguf", "awq", "vram", "model compression"],
  related: [
    { path: "/ai/kv-cache", why: "The other half of GPU memory alongside model weights." },
    { path: "/ai/training-an-llm", why: "How weights start out in 16-bit precision during training." },
  ],
};
