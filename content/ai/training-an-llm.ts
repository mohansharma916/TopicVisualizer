import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { through } from "../ai";
import { bars, count, counters, readNumber, thousands } from "../kit";
import { table } from "../security";

/** What one graphics card for AI really gets done in a second, as measured while Llama 3 was trained. */
const CARD = 4e14;

/** The usual estimate: about 6 calculations for each weight and each token. */
export function training(weights: number, tokens: number, cards: number) {
  const work = 6 * weights * tokens;
  return { work, days: work / (cards * CARD) / 86_400 };
}

/** The exercises hidden in a sentence: each beginning, and the word that comes next. */
export const exercises = (sentence: string) => {
  const words = sentence.split(" ");
  return words.slice(1).map((next, i) => ({ start: words.slice(0, i + 1).join(" "), next }));
};

/** Llama 3 with 405 billion weights, from the paper about it. */
const LLAMA = { weights: 405e9, tokens: 15.6e12, cards: 16_000 };
const { days } = training(LLAMA.weights, LLAMA.tokens, LLAMA.cards);
/** Three quarters of a word for each token, 250 words a minute, without a break. */
const years = (tokens: number) => (tokens * 0.75) / 250 / 60 / 24 / 365.25;

const seen = (rows: [string, string, Tone?][], tone?: Tone): Scene => ({
  entities: table("row", [0, 0], rows.map(([left, right, mark], i) => ({ id: String(i), cells: [left, right], tones: [tone, mark] }))),
});
const talk = (...parts: Parameters<typeof through>): Scene => ({ entities: through(...parts) });

const SENTENCE = "the cat sat on the mat";
const tasks = exercises(SENTENCE);
const ASK = "Capital of France?";

const steps: Step[] = [
  {
    title: "It starts as noise",
    text: "A new LLM has billions of weights, all set to random numbers. Give it the beginning of a sentence, and nonsense comes out. Nobody will type in what it should know. So where does it come from?",
    scene: talk({ text: "the cat sat on" }, { text: "zq the 7 of", tone: "active" }),
  },
  {
    title: "Collect text, and throw most of it away",
    text: "Take web pages, books and code. Then clean up: out go copies, spam and broken pages. What is left decides what the model will be good at, so companies put a lot of work into this step.",
    scene: seen([["how to bake bread", "keep", "done"], ["how to bake bread", "a copy", "active"], ["buy buy buy now", "spam", "active"], ["a course on light", "keep", "done"]]),
    lines: [0],
  },
  {
    title: "Every sentence is full of exercises",
    text: `Hide the next word, and let the model guess it. The sentence “${SENTENCE}” alone gives ${tasks.length} exercises. The text itself holds every answer, so no teacher is needed.`,
    callout: { kind: "idea", text: "Really it guesses tokens, which are pieces of words." },
    scene: seen(tasks.map(({ start, next }) => [start, next, "done"])),
    counters: counters({ Exercises: tasks.length }),
    lines: [1, 2],
  },
  {
    title: "Guess, compare, correct",
    text: "The model gives each possible next token a chance. The right one got only 2%? Then all weights move a tiny bit, so that it gets a little more next time. This is the same step down the valley as in How a Model Learns.",
    scene: talk({ text: "the cat sat on the" }, { text: "mat: 2%", tone: "active" }, "active"),
    lines: [2, 3],
  },
  {
    title: "More text than anyone could read",
    text: `Llama 3, a model whose makers told how they built it, was trained on 15.6 trillion tokens. Reading day and night, you would need about ${thousands(Math.round(years(LLAMA.tokens) / 1000) * 1000)} years.`,
    scene: { entities: bars([{ name: "A life", value: 80, label: "80 years" }, { name: "Llama", value: years(LLAMA.tokens), label: `${thousands(Math.round(years(LLAMA.tokens) / 1000) * 1000)} years` }]) },
    counters: counters({ Tokens: "15.6 trillion" }),
  },
  {
    title: "Thousands of cards, for weeks",
    text: `Its largest version has 405 billion weights. Each token takes about six calculations for each weight. With ${thousands(LLAMA.cards)} graphics cards, that is roughly ${Math.round(days)} days. A single card would need about ${thousands(Math.round((days * LLAMA.cards) / 365.25 / 100) * 100)} years.`,
    callout: { kind: "cost", text: "That is why most people start from a finished model, and never train one themselves." },
    scene: seen([["weights", "405 billion"], ["tokens", "15.6 trillion"], ["cards", thousands(LLAMA.cards)], ["days", `about ${Math.round(days)}`, "active"]]),
    counters: counters({ Days: Math.round(days) }),
    lines: [1, 2, 3],
  },
  {
    title: "Now it goes on writing, but doesn't answer",
    text: "To guess well, it had to pick up grammar, facts and a bit of reasoning. But ask it for the capital of France, and it may add more questions, as on a quiz page. It only learned to continue a text. This is called a base model.",
    scene: talk({ text: ASK }, { text: "Capital of Spain?", tone: "active" }),
    lines: [4],
  },
  {
    title: "Show it how to answer",
    text: "So the training goes on, with a much smaller pile: thousands of questions, each with a good answer. The exercise stays the same, guess the next token. Now the model learns that an answer follows a question.",
    scene: talk({ text: ASK }, { text: "It is Paris.", tone: "done" }, "done"),
    lines: [5],
  },
  {
    title: "Let people choose the better one",
    text: "What is a polite or a clear answer? That is hard to write down, but easy to pick. People see two answers and choose. The model is then moved towards what they chose, and away from the other.",
    callout: { kind: "watch-out", text: "People like to hear that they are right. So a model may learn to flatter." },
    scene: seen([["It is Paris. Shall I tell you more?", "better", "done"], ["Paris, obviously.", "worse", "active"]]),
    lines: [6],
  },
  {
    title: "Then the weights stand still",
    text: "After that, the model is tested and published, and its weights no longer change. Your chats do not teach it. And whatever happened after its texts were collected, it can't know, unless you put it in the question.",
    scene: talk({ text: "Who won yesterday?" }, { text: "I can't know that.", tone: "done" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Clean a mountain of text, and let the model guess every next token. Then show it good answers, and let people choose between two. First it learns the language and the world, then how to be of use.",
    scene: talk({ text: ASK }, { text: "It is Paris.", tone: "done" }, "done"),
  },
];

const inDays = (n: number) => (n < 1 ? "less than a day" : n > 730 ? `about ${count(Math.round(n / 365.25), "year").replace(/^\d+/, (y) => thousands(Number(y)))}` : `about ${count(Math.round(n), "day")}`);

export const build: BuildSteps = (values) => {
  const weights = readNumber(values.weights, "Weights", 1, 5000);
  const tokens = readNumber(values.tokens, "Tokens", 1, 200);
  const cards = readNumber(values.cards, "Cards", 1, 500_000);
  for (const one of [weights, tokens, cards]) if (typeof one === "string") return { error: one };
  const [w, t, c] = [weights, tokens, cards] as number[];
  const { days } = training(w * 1e9, t * 1e12, c);
  const alone = training(w * 1e9, t * 1e12, 1).days;
  const rows: [string, string, Tone?][] = [["weights", `${thousands(w)} billion`], ["tokens", `${thousands(t)} trillion`], ["cards", thousands(c)]];
  return {
    steps: [
      { title: "How much work is it?", text: `Six calculations for each weight and each token: 6 × ${thousands(w)} billion × ${thousands(t)} trillion. One card does about 400 trillion a second, and alone it would need ${inDays(alone)}.`, scene: seen(rows), lines: [1, 2, 3] },
      { title: `With ${count(c, "card").replace(/^\d+/, thousands(c))}: ${inDays(days)}`, text: `This is a rough estimate. It leaves out breaks, repairs and trial runs, and it takes for granted that the cards share the work perfectly.${days > 200 ? " So long is not practical: take more cards, or a smaller model." : ""}`, scene: seen([...rows, ["time", inDays(days), days > 200 ? "active" : "done"]]), counters: counters({ Days: thousands(Math.max(1, Math.round(days))) }), lines: [1, 2, 3] },
    ],
  };
};

export const python = `def exercises(tokens):
    """Every beginning of a text, and the token that comes next."""
    return [(tokens[:i], tokens[i]) for i in range(1, len(tokens))]

def training_days(weights, tokens, cards, per_second=4e14):
    """A rough estimate: 6 calculations for each weight and token."""
    return 6 * weights * tokens / (cards * per_second) / 86_400

print(exercises("the cat sat on the mat".split()))
print(round(training_days(405e9, 15.6e12, 16_000)), "days")`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "training-an-llm",
  title: "Training an LLM",
  seoTitle: "How an LLM Is Trained, Explained Visually",
  description:
    "From random numbers to a helpful assistant: clean text, guess the next token, learn from good answers. Work out how long your own model would take.",
  intro:
    "An LLM is trained in two stages. First it guesses the next token in trillions of tokens of text, which teaches it language and facts. Then it learns from good answers and from people's choices how to be helpful.",
  code: [
    "texts = clean(web pages, books, code)",
    "for each beginning of each text:",
    "  guess the next token, compare",
    "  move all weights a tiny step",
    "now: a base model, it only continues texts",
    "train on: questions with good answers",
    "train on: which of two answers is better",
    "test it, and stop changing the weights",
  ],
  steps,
  input: [
    { name: "weights", label: "Weights, in billions", value: "70" },
    { name: "tokens", label: "Tokens, in trillions", value: "15" },
    { name: "cards", label: "Graphics cards", value: "2000" },
  ],
  questions: [
    {
      after: "Every sentence is full of exercises",
      ask: "Who writes the right answers for all these exercises?",
      options: ["Thousands of teachers", "Nobody, the text holds them", "Another LLM"],
      answer: 1,
      why: "The next word is already there. That is why so much text can be used.",
    },
    {
      after: "Let people choose the better one",
      ask: "You tell a chatbot today that your dog is called Rex. What happens to its weights?",
      options: ["They change a little", "They change tonight", "Nothing"],
      answer: 2,
      why: "The weights stand still while you chat. It only knows Rex as long as your message is sent along.",
    },
  ],
  notes: [
    {
      title: "The numbers, in code",
      paragraphs: ["The estimate leaves out breaks and repairs. With the numbers of Llama 3, it comes close to what such a training really takes."],
      code: [{ language: "Python", source: python }],
    },
    {
      title: "Words you will meet",
      list: [
        "Pre-training: the first stage, guessing the next token.",
        "Base model: what comes out of it.",
        "SFT, supervised fine-tuning: learning from good answers.",
        "RLHF and DPO: two ways to learn from what people prefer.",
        "Knowledge cutoff: the date of the newest texts.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Thinking that it stores its texts. It keeps patterns, though it can repeat a text it saw very often.",
        "Believing that it learns from your chat right away. A company may use chats to train a later model: look at its rules.",
        "Training your own model to add your documents. Looking them up is simpler and cheaper.",
      ],
    },
  ],
  keywords: ["training", "pre-training", "pretraining", "base model", "rlhf", "dpo", "sft", "llama", "gpu", "knowledge cutoff", "post-training"],
  related: [
    { path: "/ai/how-a-model-learns", why: "The small step that is repeated trillions of times here." },
    { path: "/ai/fine-tuning", why: "How to train a finished model a little further." },
  ],
};
