import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Point, Scene, Tone } from "@/lib/scene";
import { bars, counters, line, listing, node, readNumber, spot, thousands } from "../kit";
import type { Place } from "../machines";
import { note } from "../security";

type Word = { name: string; size: number; alive: number };

/** Two made-up numbers from 0 to 10 for each word: how large it is, and how alive. */
export const words: Word[] = [
  { name: "mouse", size: 0.4, alive: 9 },
  { name: "cat", size: 3, alive: 9 },
  { name: "dog", size: 4.6, alive: 9.4 },
  { name: "horse", size: 7.2, alive: 8.8 },
  { name: "whale", size: 10, alive: 9.2 },
  { name: "rose", size: 0.8, alive: 5 },
  { name: "tree", size: 8.2, alive: 5.2 },
  { name: "phone", size: 0.6, alive: 0.6 },
  { name: "bike", size: 4, alive: 1.2 },
  { name: "car", size: 6.4, alive: 0.4 },
  { name: "bus", size: 8.8, alive: 1 },
];
const kitten: Word = { name: "kitten", size: 2.2, alive: 8 };

const distance = (a: Word, b: Word) => Math.hypot(a.size - b.size, a.alive - b.alive);
/** The real algorithm: the words whose places are nearest. */
export const nearest = (query: Word, n: number) => [...words].sort((a, b) => distance(query, a) - distance(query, b)).slice(0, n);

const place = ({ size, alive }: Word): Point => spot((size - 5) * 1.95, (10 - alive) * 1.5);
const at = (size: number, alive: number) => place({ name: "", size, alive });

type Picture = { shown?: Word[]; tone?: (word: Word) => Tone; query?: Word; found?: Word[]; numbers?: Word[]; axes?: boolean };

function draw({ shown = words, tone = () => "base", query, found = [], numbers = [], axes = true }: Picture): Scene {
  const entities: Entity[] = shown.map((word) => node(word.name, place(word), word.name, found.includes(word) ? "done" : tone(word)));
  if (query) {
    entities.push(node("query", place(query), "?", "active", 0.9), { kind: "pointer", id: "pointer", at: [place(query)[0], place(query)[1], 0.9], text: query.name });
    entities.push(...found.map((word) => line("query", word.name, "done")));
  }
  for (const word of numbers) {
    const [x, y] = place(word);
    entities.push({ kind: "label", id: `numbers-${word.name}`, at: [x + 1.15, y + 1.15], text: `${word.size}, ${word.alive}` });
  }
  if (axes) {
    entities.push(
      { kind: "label", id: "small", at: at(0, -2.2), text: "small" },
      { kind: "label", id: "large", at: at(10, -2.2), text: "large" },
      { kind: "label", id: "alive", at: at(-2, 9), text: "alive" },
      { kind: "label", id: "thing", at: at(-2, 0.6), text: "a thing" },
    );
  }
  return { entities };
}

/** Whole texts on a map, with a line between two that lie close together. */
const drawTexts = (texts: [id: string, text: string, at: Place, tone?: Tone][], near: [string, string]): Scene => ({
  entities: [...texts.map(([id, text, at, tone = "muted"]) => note(`text-${id}`, at, text, { tone })), line(`text-${near[0]}`, `text-${near[1]}`, "active")],
});

const animals = ["mouse", "cat", "dog", "horse", "whale"];
const vehicles = ["bike", "car", "bus"];
const close = nearest(kitten, 3);
const cat = words.find(({ name }) => name === "cat")!;
const away = (word: Word) => distance(kitten, word).toFixed(1);
const LENGTH = 1536;

const steps: Step[] = [
  {
    title: "A search that misses the point",
    text: "Somebody searches your shop for “kitten”. You sell things for cats, but no text has the word “kitten” in it, so nothing is found. Letters say nothing about meaning. How could a computer know that the two belong together?",
    scene: draw({ axes: false }),
    counters: counters({ "Texts with “kitten”": 0 }),
  },
  {
    title: "Give each word a place",
    text: "Put the words on a map, by their meaning. To the right is what is large, and at the back is what is alive. Similar words end up side by side, though their letters have nothing in common.",
    callout: { kind: "idea", text: "Near on the map means similar in meaning." },
    scene: draw({ tone: ({ name }) => (animals.includes(name) ? "done" : vehicles.includes(name) ? "active" : "base") }),
  },
  {
    title: "A place is a list of numbers",
    text: `On this map, a cat is the pair ${cat.size} and ${cat.alive}: how large, and how alive. Such a list of numbers that stands for a meaning is called an embedding. Now meaning is something a computer can calculate with.`,
    scene: draw({ tone: (word) => (word === cat ? "active" : "muted"), numbers: [cat, words[2], words[9]] }),
    lines: [0],
  },
  {
    title: "Real maps have many directions",
    text: `Two numbers are not enough for all meanings. Real embeddings have hundreds or thousands, ${thousands(LENGTH)} for example. Nobody names the directions: a model learns them from huge amounts of text, by looking at which words appear in similar places.`,
    scene: { entities: bars([{ name: "Ours", value: 2, label: "2 numbers" }, { name: "Real", value: LENGTH, label: `${thousands(LENGTH)} numbers` }]) },
  },
  {
    title: "Put the question on the map too",
    text: "Now “kitten” arrives. The same model gives it a place. No word is there yet, but we can see what is close by.",
    scene: draw({ query: kitten }),
    lines: [1],
  },
  {
    title: "Take the nearest ones",
    text: `Measure the distance to each word, and take the smallest three: ${close.map((word) => `${word.name} at ${away(word)}`).join(", ")}. So the search shows your things for cats, although nobody wrote “kitten”.`,
    scene: draw({ query: kitten, found: close, tone: () => "muted" }),
    counters: counters({ Nearest: close[0].name, Distance: away(close[0]) }),
    lines: [2, 3],
  },
  {
    title: "Whole texts have a place, too",
    text: "It works for sentences, pages and pictures. “How do I send it back?” lands close to “Returns and refunds”. So you can search a handbook by meaning, or find photos that show the same thing.",
    scene: drawTexts(
      [["ask", "How do I send it back?", [-3, 2], "active"], ["returns", "Returns and refunds", [-5, 6.5], "done"], ["gift", "Gift cards", [7, 0]], ["repairs", "Repairs", [-9, 11]], ["hours", "Opening hours", [6, 11]]],
      ["ask", "returns"],
    ),
  },
  {
    title: "Near does not mean the same",
    text: "“Hot” and “cold” stand in the same kind of sentences, so their places are often close. A search for “open on Sunday” may well find “closed on Sunday”. Similar topic, opposite answer.",
    callout: { kind: "watch-out", text: "An embedding finds what a text is about. It does not check what the text says." },
    scene: drawTexts(
      [["ask", "open on Sunday?", [-3, 2], "active"], ["closed", "closed on Sunday", [-5, 6.5], "active"], ["gift", "Gift cards", [7, 0]], ["repairs", "Repairs", [-9, 11]], ["returns", "Returns and refunds", [6, 11]]],
      ["ask", "closed"],
    ),
  },
  {
    title: "A million places take time",
    text: "Comparing the question with every text is fine for a few thousand. For millions, a vector database keeps an index of neighbourhoods and only looks around there. It is much faster, and now and then it misses a good one.",
    callout: { kind: "cost", text: "Each text must be embedded once, and again if you change the model: two models draw two different maps." },
    scene: draw({ query: kitten, found: close, tone: ({ name }) => (animals.includes(name) ? "base" : "muted") }),
    lines: [2, 3],
  },
  {
    title: "The whole idea",
    text: "Turn every text into a list of numbers, so that similar meanings lie close together. Do the same with the question, and take what is nearest. That is how a computer searches by meaning.",
    scene: draw({ query: kitten, found: close }),
  },
];

export const build: BuildSteps = (values) => {
  const name = values.name.trim();
  if (!/^[a-zA-Z]{1,10}$/.test(name)) return { error: "Enter one word of up to 10 letters." };
  const [size, alive] = [readNumber(values.size, "Size", 0, 10), readNumber(values.alive, "Alive", 0, 10)];
  if (typeof size === "string") return { error: size };
  if (typeof alive === "string") return { error: alive };
  const query = { name, size, alive };
  const found = nearest(query, 3);
  // The new word may land on a known one. Then only that one is shown.
  const shown = words.filter((word) => distance(query, word) > 1);
  const hidden = words.filter((word) => !shown.includes(word));
  const visible = found.filter((word) => shown.includes(word));
  return {
    steps: [
      { title: `A place for “${name}”`, text: `You gave it the numbers ${size} and ${alive}. ${hidden.length ? `It lands right on top of ${listing(hidden.map((word) => word.name))}.` : "It has some room around it."}`, scene: draw({ query, shown }), lines: [1] },
      {
        title: `Nearest: ${found[0].name}`,
        text: `The three nearest words are ${found.map((word) => `${word.name} at ${distance(query, word).toFixed(1)}`).join(", ")}. Does that fit? If not, your two numbers don't say enough about “${name}”. That is why real embeddings have so many.`,
        scene: draw({ query, shown, found: visible, tone: () => "muted" }),
        counters: counters({ Nearest: found[0].name, Distance: distance(query, found[0]).toFixed(1) }),
        lines: [2, 3],
      },
    ],
  };
};

export const python = `from math import sqrt

def similarity(a, b):
    """Cosine similarity: 1 for the same direction, 0 for nothing in common."""
    dot = sum(x * y for x, y in zip(a, b))
    return dot / (sqrt(sum(x * x for x in a)) * sqrt(sum(y * y for y in b)))

def search(question, texts, embed, n=3):
    place = embed(question)
    return sorted(texts, key=lambda t: similarity(place, embed(t)), reverse=True)[:n]`;

export const javascript = `// Cosine similarity: 1 for the same direction, 0 for nothing in common.
function similarity(a, b) {
  const dot = (x, y) => x.reduce((sum, value, i) => sum + value * y[i], 0);
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
}

function search(question, texts, embed, n = 3) {
  const place = embed(question);
  return texts
    .map((text) => ({ text, score: similarity(place, embed(text)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map(({ text }) => text);
}`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "embeddings",
  title: "Embeddings",
  seoTitle: "Embeddings Explained Visually: Search by Meaning",
  description:
    "See words become places on a map, where near means similar. Then search by meaning, put your own word on the map, and learn where it goes wrong.",
  intro:
    "An embedding is a list of numbers that stands for the meaning of a text. Texts with a similar meaning get similar numbers, so a computer can search by meaning instead of letters. It is the part that finds things in RAG, in recommendations and in photo search.",
  code: [
    "for each text: place[text] = embed(text)",
    "query = embed(question)",
    "measure the distance to every place",
    "return the texts that are nearest",
  ],
  steps,
  input: [
    { name: "name", label: "Your word", value: "sheep" },
    { name: "size", label: "How large, 0 to 10", value: "6" },
    { name: "alive", label: "How alive, 0 to 10", value: "10" },
  ],
  questions: [
    {
      after: "Give each word a place",
      ask: "Where would “truck” belong on this map?",
      options: ["Near “tree”, both begin with t", "Near “bus”", "In the middle"],
      answer: 1,
      why: "It is large and not alive, just like a bus. The letters play no part.",
    },
    {
      after: "Whole texts have a place, too",
      ask: "“The shop is open” and “the shop is closed”: where do they land?",
      options: ["Close together", "As far apart as possible", "On the same place"],
      answer: 0,
      why: "Both are about the opening hours of a shop. The map shows the topic, not whether something is true.",
    },
  ],
  notes: [
    {
      title: "Search by meaning, in code",
      paragraphs: ["Here embed stands for a call to an embedding model. A real program would keep the places of all texts instead of asking for them each time. Most programs compare the direction of two lists, not the distance: that is called cosine similarity."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "What embeddings are used for",
      list: [
        "Search that finds “refund” when you type “money back”.",
        "RAG: finding the right pages for an LLM.",
        "“You may also like”: things near those you liked.",
        "Sorting messages into groups, and finding doubles.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Mixing two embedding models. Their numbers have nothing to do with each other.",
        "Dropping the search by letters. For order numbers and names it is better, so many programs use both.",
        "Embedding a whole book as one place. It is about everything, so it is near nothing. Cut it into parts first.",
      ],
    },
  ],
  keywords: ["embedding", "vector", "vector database", "semantic search", "cosine similarity", "nearest neighbour", "meaning", "word2vec"],
  related: [
    { path: "/ai/retrieval-augmented-generation", why: "Uses this search to give an LLM the right pages." },
    { path: "/algorithms/dijkstra", why: "Another map where the nearest one matters." },
  ],
};
