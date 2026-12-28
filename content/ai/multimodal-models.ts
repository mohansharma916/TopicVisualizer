import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, type Place } from "../machines";
import { wordRow } from "../security";

/** Number of visual patch tokens created when splitting a square image into `grid × grid` patches. */
export const patchCount = (grid: number) => grid * grid;
export const totalPromptTokens = (grid: number, textTokens: number) => patchCount(grid) + textTokens;

const places = {
  cam: [-9.5, 6.6],
  enc: [-2.5, 6.6],
  llm: [6, 6.6],
} satisfies Record<string, Place>;

function draw(patches: string[], textWords: string[], outputText?: string): Scene {
  const entities: Entity[] = [
    ...machine("phone", "cam", places.cam, "photo + question"),
    ...machine("server", "enc", places.enc, "vision encoder", { tone: "done" }),
    ...big("llm", places.llm, "multimodal LLM", { tone: "done" }),
    line("cam", "enc"),
    line("enc", "llm"),
  ];
  const combined = [
    ...patches.map((p) => ({ text: p, tone: "base" as const })),
    ...textWords.map((w) => ({ text: w, tone: "done" as const })),
    ...(outputText ? [{ text: outputText, tone: "active" as const }] : []),
  ];
  entities.push(...wordRow("stream", [-8, 11.5], combined));
  if (outputText) {
    entities.push(message("ans", "llm", leftOf(places.llm), { text: outputText, tone: "done", from: "enc", size: 0.78 }));
  }
  return { entities, focus: ["cam", "enc", "llm"] };
}

const steps: Step[] = [
  {
    title: "Text models only understand token vectors",
    text: "An LLM reads text by turning each word piece into a list of numbers (an embedding vector). A photo, however, is a 2D grid of millions of colored pixels—how can the same transformer read both?",
    scene: draw(["[pixels]"], ["What", "is", "this?"]),
    counters: counters({ Input: "Pixels + Text", Challenge: "Different shapes" }),
  },
  {
    title: "Chop the photo into small square patches",
    text: "Slice the image into a grid of small square tiles—say 16×16 pixels each—just like breaking a sentence into word tokens!",
    callout: { kind: "idea", text: "Image patches are the “tokens” of computer vision." },
    scene: draw(["p1", "p2", "p3", "p4"], ["What", "is", "this?"]),
    counters: counters({ "Image grid": "2×2 = 4 patches" }),
    lines: [0],
  },
  {
    title: "Turn each patch into an LLM vector",
    text: "A Vision Encoder (like a ViT) turns each patch into a vector, and a small projector maps those patch vectors into the exact same size and space as word embeddings.",
    scene: draw(["[v1]", "[v2]", "[v3]", "[v4]"], ["What", "is", "this?"]),
    counters: counters({ "Patch vecs": 4, "Text vecs": 3 }),
    lines: [1, 2],
  },
  {
    title: "Feed image and text tokens into one attention",
    text: "Place the image vectors right beside the text vectors in one sequence! Now attention connects the word “brake” directly to the bottom-left image patch showing a wheel.",
    callout: { kind: "idea", text: "Once projected into the same vector space, the LLM treats vision and audio tokens just like words." },
    scene: draw(["[v1]", "[v2]", "[v3]", "[v4]"], ["What", "is", "this?"], "A red bike"),
    counters: counters({ Sequence: "4 img + 3 text", Reply: "A red bike" }),
    lines: [3, 4],
  },
  {
    title: "Audio and video work the exact same way",
    text: "Chop audio into 20 ms sound slices (or video into sampled frames), project them into vectors, and mix them into the exact same transformer stream.",
    scene: draw(["[vid]", "[aud]"], ["Describe", "clip"], "A barking dog"),
    counters: counters({ Modalities: "Image + Audio + Text" }),
  },
  {
    title: "What it costs: high-res photos eat context",
    text: "A detailed 2048×2048 screenshot chopped into 16×16 tiles can burn 1,000+ tokens—just like pasting a whole essay! Most apps resize or tile images into smart crops to control cost and speed.",
    callout: { kind: "cost", text: "High-resolution images consume hundreds or thousands of input tokens and KV cache RAM." },
    scene: draw(["1024", "patch", "tokens"], ["Read", "chart"]),
    counters: counters({ "HD image": "~1,000+ tokens", "Thumbnail": "~85 tokens" }),
  },
  {
    title: "The whole idea",
    text: "Multimodal LLMs chop images and audio into small slices, encode and project each slice into the same vector language as text tokens, and run shared attention across all of them together.",
    scene: draw(["[v1]", "[v2]", "[v3]"], ["What", "is", "this?"], "A red bike"),
  },
];

export const build: BuildSteps = (values) => {
  const grid = readNumber(values.grid, "Image grid side (e.g. 4 = 4x4)", 2, 16);
  const words = readNumber(values.words, "Text prompt tokens", 1, 200);
  if (typeof grid === "string") return { error: grid };
  if (typeof words === "string") return { error: words };

  const patches = patchCount(grid);
  const total = totalPromptTokens(grid, words);

  return {
    steps: [
      {
        title: `Slice photo into ${grid}×${grid} = ${patches} patches`,
        text: `A ${grid}×${grid} grid splits the image into ${count(patches, "visual patch token")}.`,
        scene: draw(Array.from({ length: Math.min(patches, 4) }, (_, i) => `p${i + 1}`), ["Describe"]),
        counters: counters({ "Grid": `${grid}×${grid}`, "Image tokens": patches }),
        lines: [0, 1],
      },
      {
        title: `Combined sequence: ${total} total tokens`,
        text: `Combining ${patches} projected image tokens with ${count(words, "text token")} feeds ${total} total tokens into shared attention.`,
        scene: draw(["[img...]", `${patches}t`], [`${words} text`], "reply"),
        counters: counters({ Image: patches, Text: words, Total: total }),
        lines: [2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "multimodal-models",
  title: "Multimodal Models",
  seoTitle: "Multimodal AI (Vision & Text) Explained",
  description:
    "See how multimodal LLMs chop photos into square patches, project them into word-like vectors, and run shared attention across text and images.",
  intro:
    "Multimodal models understand images, audio and text inside one unified brain. By slicing an image into small patches and projecting them into the same vector space as words, attention reads photos and questions together.",
  code: [
    "patches = split_grid(image, 16x16)",
    "img_vecs = vision_encoder(patches)",
    "aligned = projector(img_vecs)",
    "stream = aligned + embed(text_tokens)",
    "return llm.generate(stream)",
  ],
  steps,
  input: [
    { name: "grid", label: "Image grid side (2 to 16, e.g. 8 = 8x8)", value: "8" },
    { name: "words", label: "Text question tokens, 1 to 200", value: "12" },
  ],
  questions: [
    {
      after: "Turn each patch into an LLM vector",
      ask: "What does the projector layer do between the vision encoder and the LLM?",
      options: [
        "Translates image patch vectors into the exact dimension and space of text embeddings",
        "Compresses images into MP3 files",
        "Deletes the text prompt",
      ],
      answer: 0,
      why: "The vision encoder and LLM speak different vector sizes; the projector aligns image features so shared attention works.",
    },
    {
      after: "Feed image and text tokens into one attention",
      ask: "Why does sending ten high-resolution screenshots slow down a chat and hit context limits fast?",
      options: [
        "Each detailed image expands into hundreds or thousands of visual tokens",
        "Images reset the temperature to 2.0",
        "Screenshots disable the KV cache",
      ],
      answer: 0,
      why: "Every visual patch token occupies space in the context window and KV cache just like a text token.",
    },
  ],
  notes: [
    {
      title: "Two ways multimodal models are built",
      list: [
        "Adapter / Vision Encoder + LLM (most common): pair a pre-trained ViT vision encoder with an LLM via a projector.",
        "Native early-fusion transformers: train one model from scratch on raw image, audio and text tokens together.",
      ],
    },
    {
      title: "Watching out for small text in images",
      paragraphs: [
        "If an image is shrunk down too small before slicing into patches, tiny numbers in receipts or charts blur out—causing the model to guess or misread digits. High-res tiling crops preserve crisp text.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Uploading uncompressed 4K photos for simple yes/no classification where a 512px image costs 10× fewer tokens.",
      ],
    },
  ],
  keywords: ["multimodal", "vision language model", "vlm", "image patches", "vit", "visual tokens"],
  related: [
    { path: "/ai/embeddings", why: "How text and images both turn into meaningful number lists." },
    { path: "/ai/attention", why: "How words and image patches look at each other inside one sequence." },
  ],
};
