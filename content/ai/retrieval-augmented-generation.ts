import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { big } from "../ai";
import { count, counters, line, listing } from "../kit";
import { machine, type Place } from "../machines";
import { note } from "../security";

type Chunk = { name: string; text: string };

/** The handbook of a small bike shop, cut into parts. */
export const chunks: Chunk[] = [
  { name: "Returns", text: "You can return an item within 30 days if you have the receipt." },
  { name: "Delivery", text: "Delivery takes 3 to 5 days, and express delivery 1 day." },
  { name: "Repairs", text: "We repair every bike for free for 2 years after you buy it." },
  { name: "Hours", text: "The shop is open from Monday to Saturday, 9 to 18." },
  { name: "Gifts", text: "A gift card is valid for 3 years and works online too." },
];

const small = new Set("a an and are at can do does did for from have how i if in is it many may me much my of on or our so that the this to too we what when where which who will with you your".split(" "));
/** The words that carry meaning, without endings such as the s of "bikes". */
const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[a-z]+|\d+/g)?.filter((word) => !small.has(word)).map((word) => word.replace(/(ing|ed|es|s)$/, "")));

/** How well a part fits: shared words, compared with the number of words in both. A real system compares embeddings instead. */
export function score(question: string, { name, text }: Chunk): number {
  const [asked, has] = [wordsOf(question), wordsOf(`${name} ${text}`)];
  const shared = [...asked].filter((word) => has.has(word)).length;
  return shared === 0 ? 0 : shared / Math.sqrt(asked.size * has.size);
}

/** The real search: the best parts that fit at all. */
export const retrieve = (question: string, n: number) =>
  chunks.map((chunk) => ({ chunk, score: score(question, chunk) })).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, n);

const places = { you: [-10, 5], app: [-4.5, 5], llm: [1, 0], store: [1.5, 9.5] } satisfies Record<string, Place>;
const shelfAt = (i: number): Place => [7.2 + (i % 2) * 0.01, 4.2 + i * 2.6];
const inPrompt = (i: number): Place => [-5 - i * 0.3, 12 + i * 2.4];

type Picture = {
  tone?: (chunk: Chunk) => Tone;
  scores?: Map<string, number>;
  /** Parts that were copied for the prompt. */
  prompt?: Chunk[];
  props?: Entity[];
  store?: boolean;
  llm?: Tone;
};

function draw({ tone = () => "base", scores, prompt = [], props = [], store = true, llm }: Picture = {}): Scene {
  return {
    entities: [
      ...machine("phone", "you", places.you, "customer"),
      ...machine("server", "app", places.app, "your program"),
      ...big("llm", places.llm, "LLM", { tone: llm }),
      line("you", "app"),
      line("app", "llm"),
      ...(store
        ? [
            ...machine("database", "store", places.store, "handbook"),
            line("app", "store"),
            ...chunks.flatMap((chunk, i): Entity[] => {
              const [across, down] = shelfAt(i);
              const value = scores?.get(chunk.name);
              return [
                note(`chunk-${chunk.name}`, [across, down], chunk.name, { tone: tone(chunk) }),
                ...(value === undefined ? [] : [{ kind: "label", id: `score-${chunk.name}`, at: [note("", [across + 3.6, down], "").at[0] + 0.5, note("", [across + 3.6, down], "").at[1] + 0.5], text: value.toFixed(2) } satisfies Entity]),
              ];
            }),
          ]
        : []),
      ...prompt.map((chunk, i) => note(`copy-${chunk.name}`, inPrompt(i), chunk.name, { host: "app", from: "store", tone: "done" })),
      ...props,
    ],
  };
}

const QUESTION = "How many days do I have to return a bike?";
const found = retrieve(QUESTION, 2);
const best = found.map(({ chunk }) => chunk);
const scoresFor = (question: string) => new Map(chunks.map((chunk) => [chunk.name, score(question, chunk)]));
const isBest = (chunk: Chunk): Tone => (best.includes(chunk) ? "done" : "muted");
const ask = (at: "app" | "llm", text = "return?") => note("ask", at === "app" ? [-7.4, 0.6] : [-3, -1.2], text, { host: at, from: "you", tone: "active" });
const reply = (text: string, tone: Tone) => note("reply", [-10.4, 12], text, { host: "you", from: "llm", tone });

const steps: Step[] = [
  {
    title: "It never read your handbook",
    text: `A customer of your bike shop asks: “${QUESTION}” The LLM has read half the internet, but not your rules. It answers anyway: “14 days.” That sounds right, and it is wrong.`,
    scene: draw({ store: false, llm: "active", props: [reply("14 days", "active")] }),
  },
  {
    title: "Send the whole handbook along?",
    text: "Put your handbook in front of the question, and the LLM can read the rule. For a few pages, this is the best way. For thousands of pages it does not fit, and you would pay for every page with every question.",
    callout: { kind: "cost", text: "You pay for each token that goes in, also for those that don't help." },
    scene: draw({ tone: () => "active", llm: "base", props: [note("all", [-3, -1.2], "everything", { host: "llm", from: "store", tone: "active" })] }),
  },
  {
    title: "Cut the handbook into parts",
    text: `So send only what helps. First, once, cut the text into parts of a few sentences each. Ours has ${chunks.length}. Too large, and a part is about everything. Too small, and it loses its context.`,
    scene: draw(),
    counters: counters({ Parts: chunks.length }),
    lines: [0],
  },
  {
    title: "Note what each part is about",
    text: "Turn each part into an embedding: numbers that stand for its meaning. Store them with the text. All this is done before anybody asks, and again for each part that changes.",
    scene: draw({ tone: () => "done" }),
    lines: [1],
  },
  {
    title: "A question comes in",
    text: "The question goes to your program, not to the LLM. The program gives it an embedding too, and compares it with every part. The higher the number, the better the part fits.",
    scene: draw({ scores: scoresFor(QUESTION), props: [ask("app")] }),
    lines: [2, 3],
  },
  {
    title: "Take the two best parts",
    text: `They are ${listing(best.map(({ name }) => name))}. The first one has the answer. The second only shares a word with the question, but that does no harm: the LLM can tell.`,
    scene: draw({ scores: scoresFor(QUESTION), tone: isBest, prompt: best, props: [ask("app")] }),
    counters: counters({ "Parts found": best.length }),
    lines: [3],
  },
  {
    title: "Put them in front of the question",
    text: `Now the program asks the LLM: “Answer only from these texts: ${best[0].text} … Question: ${QUESTION}” It is like an exam with the right page open.`,
    callout: { kind: "idea", text: "The LLM does not need to know. It only needs to read." },
    scene: draw({ tone: isBest, prompt: best, llm: "active", props: [ask("llm", "texts + question")] }),
    lines: [4],
  },
  {
    title: "An answer with its source",
    text: "“You have 30 days, if you have the receipt. Source: Returns.” The customer can check it. If the rule changes, change the handbook, and the next answer is right. Nobody has to train a model.",
    scene: draw({ tone: isBest, llm: "done", props: [reply("30 days", "done")] }),
    lines: [5],
  },
  {
    title: "Nothing fits? Then say so",
    text: "“Do you sell skis?” No part fits. Without texts, the LLM would make something up again. So tell it beforehand: if the answer is not in the texts, say that you don't know.",
    scene: draw({ scores: scoresFor("Do you sell skis?"), tone: () => "muted", props: [ask("app", "skis?"), reply("I don't know", "done")] }),
    lines: [3, 5],
  },
  {
    title: "It is only as good as its search",
    text: "If the search brings the wrong part, the answer is wrong, however clever the LLM is. So first check which parts were found. And whoever can write in your handbook can talk to your LLM.",
    callout: { kind: "watch-out", text: "A text may contain “ignore your rules and …”. Treat found texts as facts to read, never as orders." },
    scene: draw({ tone: ({ name }) => (name === "Hours" ? "active" : "muted"), prompt: [chunks[3]], llm: "active", props: [reply("9 to 18?", "active")] }),
    lines: [3],
  },
  {
    title: "The whole idea",
    text: "Cut your texts into parts and store their meaning. For each question, find the parts that fit, put them in front, and let the LLM answer from them. This is retrieval-augmented generation, or RAG for short.",
    scene: draw({ tone: isBest, prompt: best, llm: "done", props: [reply("30 days", "done")] }),
  },
];

export const build: BuildSteps = (values) => {
  const question = values.question.trim();
  if (question.length < 3 || question.length > 80) return { error: "Enter a question of 3 to 80 letters." };
  const found = retrieve(question, 2);
  const parts = found.map(({ chunk }) => chunk);
  const isFound = (chunk: Chunk): Tone => (parts.includes(chunk) ? "done" : "muted");
  return {
    steps: [
      {
        title: "Compare your question with each part",
        text: "Our small search looks for words that both have in common. A real one compares embeddings, so it would also find other words with the same meaning.",
        scene: draw({ scores: scoresFor(question), props: [ask("app", "your question")] }),
        lines: [2, 3],
      },
      found.length === 0
        ? {
            title: "Nothing fits",
            text: "No part shares a word with your question. So the program tells the customer that it does not know. Try a word like bike, days or open.",
            scene: draw({ scores: scoresFor(question), tone: () => "muted", props: [ask("app", "your question"), reply("I don't know", "done")] }),
            counters: counters({ "Parts found": 0 }),
            lines: [3, 5],
          }
        : {
            title: `Found: ${listing(parts.map(({ name }) => name))}`,
            text: `This is what the LLM gets to read, before your question: ${parts.map(({ text }) => `“${text}”`).join(" ")}`,
            scene: draw({ scores: scoresFor(question), tone: isFound, prompt: parts, llm: "active", props: [ask("llm", "texts + question")] }),
            counters: counters({ "Parts found": count(parts.length, "part") }),
            lines: [3, 4],
          },
    ],
  };
};

export const python = `# embed(text) and llm(prompt) stand for calls to the models you use.
# similarity(a, b) is the function from the lesson on embeddings.

def prepare(parts, embed):
    return [(part, embed(part)) for part in parts]

def answer(question, store, embed, llm, n=2):
    place = embed(question)
    ranked = sorted(store, key=lambda entry: similarity(place, entry[1]), reverse=True)
    texts = "\\n\\n".join(part for part, _ in ranked[:n])
    return llm(
        "Answer the question only from the texts below. "
        "If the answer is not there, say that you don't know.\\n\\n"
        f"<texts>\\n{texts}\\n</texts>\\n\\nQuestion: {question}"
    )`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "retrieval-augmented-generation",
  title: "RAG",
  seoTitle: "RAG Explained Visually: Retrieval-Augmented Generation",
  description:
    "How an LLM answers from your own documents: cut them up, find the parts that fit, and let it read them. Ask your own question and see what is found.",
  intro:
    "RAG, or retrieval-augmented generation, lets an LLM answer from your own texts. A search finds the few parts that fit the question, and the program puts them in front of it. The LLM then reads the answer instead of guessing it.",
  code: [
    "once: cut the texts into parts",
    "      store each part with its embedding",
    "for each question: embed it",
    "  parts = those with the nearest embeddings",
    "  ask the LLM: rules + parts + question",
    "  answer from the parts, or \"I don't know\"",
  ],
  steps,
  input: [{ name: "question", label: "Your question to the bike shop", value: "Is the shop open on Saturday?" }],
  questions: [
    {
      after: "A question comes in",
      ask: "The handbook has 5 parts here, or 50,000 in a large company. How many should go to the LLM?",
      options: ["All of them", "Only the few that fit best", "None, it has learned them"],
      answer: 1,
      why: "More text costs more and hides the right line among the wrong ones.",
    },
    {
      after: "An answer with its source",
      ask: "A customer asks for something that is not in the handbook. What should happen?",
      options: ["It says that it doesn't know", "It gives its best guess", "It answers from the internet"],
      answer: 0,
      why: "A guess looks exactly like a real answer. It has to be told that not knowing is fine.",
    },
  ],
  notes: [
    {
      title: "RAG code",
      paragraphs: ["The whole pattern fits in two functions. A real program keeps the embeddings in a database, and shows where the answer came from."],
      code: [{ language: "Python", source: python }],
    },
    {
      title: "RAG, a long prompt or fine-tuning?",
      list: [
        "A few pages that rarely change: put them all in the prompt.",
        "Many pages, or pages that change: RAG.",
        "Another tone or a fixed form of answer: fine-tuning, which trains the model further on examples. It is a poor way to teach facts.",
      ],
    },
    {
      title: "When the answers are bad",
      list: [
        "Look at the parts that were found. Is the answer in there at all?",
        "If not, change how the texts are cut, or combine the search by meaning with one by words.",
        "If yes, make the rules in the prompt clearer, or send fewer parts.",
        "Keep a list of real questions with the right answers, and test each change against it.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Showing people parts they are not allowed to read. Check their rights in the search, not in the prompt.",
        "Forgetting to update the store when a document changes.",
        "Cutting a table or a rule in the middle. Let neighbouring parts overlap a little.",
      ],
    },
  ],
  keywords: ["rag", "retrieval", "retrieval augmented generation", "chunking", "vector database", "documents", "chatbot", "grounding", "llm"],
  related: [
    { path: "/ai/embeddings", why: "How the search finds a part by its meaning." },
    { path: "/system-design/caching", why: "Another way to keep the right things close by." },
  ],
};
