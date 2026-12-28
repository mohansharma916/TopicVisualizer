import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, readNumber, row, type LookName } from "../kit";
import { wordRow } from "../security";

/** Remaining noise % after `step` of `total` linear denoising steps (100% -> 0%). */
export const remainingNoisePct = (step: number, total: number) =>
  Math.max(0, Math.round(((total - step) / total) * 100));

function drawCanvas(noisePct: number, promptWords: string[], toneOverride?: Tone): Scene {
  // Show 6 blocks representing image clarity: muted/active when noisy, done when sharp.
  const clarity = 100 - noisePct;
  const cleanBlocks = Math.round((clarity / 100) * 6);
  const tiles = [1, 2, 3, 4, 5, 6];
  const look = (i: number): LookName => {
    if (toneOverride === "active") return "active";
    return i < cleanBlocks ? "done" : noisePct > 60 ? "active" : "waiting";
  };
  const entities: Entity[] = [
    ...row(tiles, look),
    ...wordRow("prompt", [-1, 3.8], [
      { text: "Prompt:", tone: "base" },
      ...promptWords.map((w) => ({ text: w, tone: "done" as const })),
    ]),
  ];
  return { entities, focus: tiles.map((_, i) => `n${i}`) };
}

const steps: Step[] = [
  {
    title: "Painting a photo in one jump is too hard",
    text: "Asking a neural network to invent millions of sharp pixels from scratch in a single step produces blurry guesses. Breaking creation into small cleanup steps is far easier!",
    scene: drawCanvas(100, ["red", "fox"]),
    counters: counters({ Noise: "100%", Clarity: "0%" }),
  },
  {
    title: "Training: slowly ruin clean photos with static",
    text: "During training, take real photos (a clean red fox), add a pinch of random static step by step until nothing remains but pure TV snow, and ask the model: “Guess the static I just added!”",
    callout: { kind: "idea", text: "Learning to predict and subtract small amounts of noise is far easier than painting from zero." },
    scene: drawCanvas(50, ["add", "noise"]),
    counters: counters({ Training: "Forward noising", Target: "Predict noise" }),
    lines: [0, 1],
  },
  {
    title: "Start generation from pure random static",
    text: "To generate a brand-new image for “red fox”, begin with a canvas of 100% pure random static—different random seeds produce different paintings every time!",
    scene: drawCanvas(100, ["red", "fox"]),
    counters: counters({ Step: "0 of 4", Noise: "100% static" }),
    lines: [2],
  },
  {
    title: "Steer each cleanup step with the prompt",
    text: "Step 1: the text prompt guides the denoiser to spot blurry red shapes hiding inside the noise and subtract a layer of static (75% noise left).",
    scene: drawCanvas(75, ["red", "fox"]),
    counters: counters({ Step: "1 of 4", Noise: "75% left" }),
    lines: [3, 4],
  },
  {
    title: "Details sharpen across steps",
    text: "Steps 2 and 3 subtract more static—ears, fur and eyes emerge cleanly as noise falls to 25%.",
    scene: drawCanvas(25, ["red", "fox"]),
    counters: counters({ Step: "3 of 4", Noise: "25% left" }),
    lines: [3, 4],
  },
  {
    title: "Final clean picture",
    text: "Step 4 removes the last bit of static (0% noise left), revealing a sharp image matching “red fox”. Latent diffusion runs this inside a tiny compressed canvas for 10× speed.",
    scene: drawCanvas(0, ["red", "fox"]),
    counters: counters({ Step: "4 of 4", Noise: "0% (sharp)" }),
    lines: [5],
  },
  {
    title: "What it costs: many steps per image",
    text: "Running 20 to 50 denoising passes per image takes several seconds on a GPU—much slower than one pass. Newer distilled models cut this down to 4 steps.",
    callout: { kind: "cost", text: "More denoising steps give finer detail at the cost of linear GPU time." },
    scene: drawCanvas(0, ["20-50", "steps"]),
  },
  {
    title: "The whole idea",
    text: "Diffusion models learn by adding static to real photos and predicting the noise. At creation time, they start from pure noise and peel static away step by step, steered by your text prompt.",
    scene: drawCanvas(0, ["red", "fox"]),
  },
];

export const build: BuildSteps = (values) => {
  const totalSteps = readNumber(values.steps, "Denoising steps", 2, 50);
  if (typeof totalSteps === "string") return { error: totalSteps };

  const mid = Math.ceil(totalSteps / 2);
  const midNoise = remainingNoisePct(mid, totalSteps);

  return {
    steps: [
      {
        title: `Step 0 of ${totalSteps}: 100% random static`,
        text: "Generation begins from pure random noise with no recognizable picture yet.",
        scene: drawCanvas(100, ["your", "prompt"]),
        counters: counters({ Step: `0 / ${totalSteps}`, Noise: "100%" }),
        lines: [2],
      },
      {
        title: `Step ${mid} of ${totalSteps}: ${midNoise}% noise left`,
        text: `Halfway through ${count(totalSteps, "step")}, coarse shapes match the prompt while ${midNoise}% noise remains.`,
        scene: drawCanvas(midNoise, ["your", "prompt"]),
        counters: counters({ Step: `${mid} / ${totalSteps}`, Noise: `${midNoise}%` }),
        lines: [3, 4],
      },
      {
        title: `Step ${totalSteps} of ${totalSteps}: 0% noise (done)`,
        text: `After all ${totalSteps} denoising passes finish, the final sharp image is decoded from latent space.`,
        scene: drawCanvas(0, ["your", "prompt"]),
        counters: counters({ Step: `${totalSteps} / ${totalSteps}`, Noise: "0%" }),
        lines: [5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "diffusion-models",
  title: "Diffusion Models",
  seoTitle: "Diffusion Image Generation Explained Visually",
  description:
    "See how diffusion models learn by adding noise to photos and generate new images by peeling static away step by step from a text prompt.",
  intro:
    "Diffusion models generate crisp images by turning pure TV static into a picture across multiple small steps. Trained to predict and subtract tiny amounts of noise, they let a text prompt steer every cleanup pass.",
  code: [
    "// training: add noise t, predict that noise",
    "loss = mse(predicted_noise, true_noise)",
    "x = random_static()",
    "for step in T..1:",
    "  x = x - model.predict_noise(x, prompt, step)",
    "return decode(x)",
  ],
  steps,
  input: [{ name: "steps", label: "Denoising steps, 2 to 50", value: "20" }],
  questions: [
    {
      after: "Training: slowly ruin clean photos with static",
      ask: "What does a diffusion neural network actually predict at each step?",
      options: [
        "The noise to subtract from the current noisy image",
        "One pixel at a time from top-left to bottom-right",
        "The filename of the photo",
      ],
      answer: 0,
      why: "Predicting the noise to peel away step by step makes learning stable and produces crisp global structure.",
    },
    {
      after: "Details sharpen across steps",
      ask: "Why do systems like Stable Diffusion run denoising in compressed “latent space” instead of full 1024×1024 pixels?",
      options: [
        "Latent grids are ~48× smaller, making every denoising pass vastly faster",
        "Pixels cannot store colors",
        "Latent space needs no text prompt",
      ],
      answer: 0,
      why: "An autoencoder shrinks the image to a tiny latent tensor first, runs fast diffusion there, and decodes back to full resolution once at the end.",
    },
  ],
  notes: [
    {
      title: "Classifier-Free Guidance (CFG)",
      paragraphs: [
        "A guidance scale slider pushes the denoiser harder toward the text prompt's direction (higher CFG = follows prompt strictly, too high = oversaturated/fried colors).",
      ],
    },
    {
      title: "Video and audio diffusion",
      list: [
        "Modern video and music generators use the exact same diffusion idea across 3D (width × height × time) latent grids.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Setting 100 steps when 20–30 steps already look identical, wasting 4× GPU time.",
      ],
    },
  ],
  keywords: ["diffusion", "stable diffusion", "denoising", "latent diffusion", "image generation", "cfg"],
  related: [
    { path: "/ai/multimodal-models", why: "How text encoders understand the prompt guiding the image." },
    { path: "/ai/how-a-model-learns", why: "How neural weights learn from prediction errors." },
  ],
};
