import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, listing } from "../kit";
import { wordRow } from "../security";

/** Everything our tiny model has ever read. */
export const text = ["the cat sat on the mat .", "the dog sat on the mat .", "the cat ate the fish .", "the cat sat on the dog .", "the dog ran to the cat ."];
const read = text.map((sentence) => sentence.split(" "));

export type Chance = { word: string; share: number };

/** The model: how often each word followed this one in the text, as a share of 1. The most likely comes first. */
export function chances(after: string): Chance[] {
  const followers = read.flatMap((words) => words.flatMap((word, i) => (word === after && words[i + 1] ? [words[i + 1]] : [])));
  return [...new Set(followers)]
    .map((word) => ({ word, share: followers.filter((one) => one === word).length / followers.length }))
    .sort((a, b) => b.share - a.share);
}

/** Temperature: below 1 the likely words get even likelier, above 1 the rare ones get a better chance. 0 always takes the first. */
export function heated(list: Chance[], temperature: number): Chance[] {
  if (temperature === 0) return list.map(({ word }, i) => ({ word, share: i === 0 ? 1 : 0 }));
  const raised = list.map(({ share }) => share ** (1 / temperature));
  const sum = raised.reduce((a, b) => a + b);
  return list.map(({ word }, i) => ({ word, share: raised[i] / sum }));
}

/** Takes a word by a number from 0 to 1, as if the shares lay side by side. */
export function pick(list: Chance[], dice: number): string {
  let left = dice;
  return (list.find(({ share }) => (left -= share) < 0) ?? list[0]).word;
}

type Turn = { said: string[]; options: Chance[]; next: string };

/** The real loop: ask for the chances, pick one word, put it at the end, repeat. One roll of the dice for each word. */
export function write(start: string, temperature: number, rolls: number[]): Turn[] {
  const turns: Turn[] = [];
  let said = [start];
  for (const roll of rolls) {
    const options = heated(chances(said.at(-1)!), temperature);
    const next = pick(options, roll);
    turns.push({ said, options, next });
    said = [...said, next];
    if (next === ".") break;
  }
  return turns;
}

const percent = (share: number) => `${Math.round(share * 100)}%`;
const TALL = 4;

/** The chances as bars, and in front the sentence so far. The word that was picked is red. */
function draw(said: string[], options: Chance[] = [], next?: string): Scene {
  const entities: Entity[] = options.flatMap(({ word, share }, i): Entity[] => {
    const height = Math.max(0.12, share * TALL);
    return [
      { kind: "block", id: `option-${word}`, at: [i * 1.9, 0], size: [1.4, 1, height], tone: word === next ? "active" : "base", text: word },
      { kind: "label", id: `share-${word}`, at: [i * 1.9 + 0.7, 0.5, height + 0.75], text: percent(share) },
    ];
  });
  const cells = [...said.map((word) => ({ text: word, tone: "done" as const })), ...(next ? [{ text: next, tone: "active" as const }] : [])];
  return { entities: [...entities, ...wordRow("said", [-1.5, 4], cells)] };
}

const turns = write("the", 1, [0.55, 0.1, 0.5, 0.5, 0.95, 0.5]);
const [dog, sat, , , fish] = turns;
const sentence = [...turns.at(-1)!.said, turns.at(-1)!.next];
const spoken = sentence.slice(0, -1).join(" ");
const all = chances("the");
const [cold, hot] = [0.5, 2].map((temperature) => heated(all, temperature));
const list = (options: Chance[]) => listing(options.map(({ word, share }) => `${word} ${percent(share)}`));

const steps: Step[] = [
  {
    title: "A game with one question",
    text: "“The cat sat on the …” You know how it could go on. A large language model, or LLM, plays only this game: which word comes next? All its answers, poems and programs are made this way, one piece at a time.",
    scene: draw(["the", "cat", "sat", "on", "the"], [], "?"),
  },
  {
    title: "First it reads, and counts",
    text: `Our tiny model has read ${text.length} sentences about a cat and a dog. After “the” it saw ${all.length} different words: ${list(all)}. That is all it knows. A real LLM has read a good part of the internet.`,
    scene: draw(["the"], all),
    lines: [0, 1, 2],
  },
  {
    title: `Roll the dice: “${dog.next}”`,
    text: `It does not always take the most likely word, or it would always say the same. It rolls dice, and a likely word wins more often. This time it is “${dog.next}”, with a chance of ${percent(dog.options.find(({ word }) => word === dog.next)!.share)}.`,
    scene: draw(dog.said, dog.options, dog.next),
    lines: [2, 3],
  },
  {
    title: "Put it at the end, and ask again",
    text: `The text is “${sat.said.join(" ")}” now. What follows “${sat.said.at(-1)}”? The chances are new, because the text is new. It picks “${sat.next}”.`,
    callout: { kind: "idea", text: "Its own words become part of the question. That is the whole loop." },
    scene: draw(sat.said, sat.options, sat.next),
    lines: [1, 2, 3, 4],
  },
  {
    title: "The same word, another choice",
    text: `After “on” only “the” is possible, and we are at “the” again. This time the dice say “${fish.next}”, though it had only ${percent(fish.options.find(({ word }) => word === fish.next)!.share)}. Ask an LLM twice, and you may get two answers.`,
    scene: draw(fish.said, fish.options, fish.next),
    lines: [2, 3, 4],
  },
  {
    title: "It stops when the end is likely",
    text: "The end of a text is a token like any other. Here it is the full stop. When it is picked, the answer is finished. An LLM does not know beforehand how long its answer will be.",
    scene: draw(turns.at(-1)!.said, turns.at(-1)!.options, "."),
    lines: [4, 5],
  },
  {
    title: "It sounds right. Is it true?",
    text: `“${spoken[0].toUpperCase()}${spoken.slice(1)}.” The grammar is fine, but nobody ever wrote this, and no dog did it. The model checked what usually comes next, not what happened.`,
    callout: { kind: "watch-out", text: "A false sentence that sounds right is called a hallucination. Being sure and being right look the same." },
    scene: { entities: wordRow("said", [-1.5, 4], sentence.map((word) => ({ text: word, tone: "active" }))) },
  },
  {
    title: "Low temperature: play it safe",
    text: `A setting called temperature changes the dice. At 0.5, the likely words get even likelier: ${list(cold)}. At 0, it always takes the first. Good for facts and programs.`,
    scene: draw(["the"], cold),
    counters: counters({ Temperature: 0.5 }),
    lines: [2, 3],
  },
  {
    title: "High temperature: take a chance",
    text: `At 2, the rare words catch up: ${list(hot)}. Texts get more surprising, and sooner or later they stop making sense.`,
    scene: draw(["the"], hot),
    counters: counters({ Temperature: 2 }),
    lines: [2, 3],
  },
  {
    title: "What a real LLM does better",
    text: "Our model looks only at the last word, so it forgets how the sentence began. A real one weighs up thousands of words. It does not count either: billions of numbers inside were adjusted until its guesses got good.",
    callout: { kind: "cost", text: "Each new token takes one more run through all these numbers. Long answers take longer and cost more." },
    scene: draw(fish.said, fish.options),
    lines: [1],
  },
  {
    title: "The whole idea",
    text: "Look at the text so far. Give every possible next token a chance. Pick one, put it at the end, and start over. What comes out is likely, and often it is right. But that is not the same.",
    scene: draw(turns.at(-1)!.said, turns.at(-1)!.options, "."),
  },
];

/** The same seed gives the same rolls (mulberry32). */
function rollsFrom(seed: number, n: number): number[] {
  let state = seed;
  return Array.from({ length: n }, () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  });
}

const starts = [...new Set(read.flat())].filter((word) => word !== ".");
const LONGEST = 11;

export const build: BuildSteps = (values) => {
  const start = values.start.trim().toLowerCase();
  if (!starts.includes(start)) return { error: `The tiny model only knows these words: ${listing(starts)}.` };
  const temperature = /^\d(\.\d{1,2})?$/.test(values.temperature.trim()) ? Number(values.temperature) : NaN;
  if (!(temperature <= 5)) return { error: "Temperature must be a number from 0 to 5, such as 0.7." };
  const seed = /^\d{1,6}$/.test(values.dice.trim()) ? Number(values.dice) : NaN;
  if (!(seed >= 0)) return { error: "The dice number must be a whole number, such as 7. Another number rolls differently." };
  const turns = write(start, temperature, rollsFrom(seed, LONGEST));
  const last = turns.at(-1)!;
  const whole = [...last.said, last.next].join(" ").replace(" .", ".");
  return {
    steps: [
      ...turns.map(({ said, options, next }, i): Step => ({
        title: `Word ${i + 2}: “${next}”`,
        text: `After “${said.at(-1)}” the chances are: ${list(options)}. ${options.length === 1 ? "There is nothing to choose." : `The dice pick “${next}”.`}`,
        scene: draw(said, options, next),
        counters: counters({ Temperature: temperature }),
        lines: next === "." ? [1, 2, 3, 4, 5] : [1, 2, 3, 4],
      })),
      {
        title: last.next === "." ? "Finished" : "Still not finished",
        text: `“${whole}” ${text.includes([...last.said, last.next].join(" ")) ? "This sentence was in the text it read." : "This was not in the text it read."} ${last.next === "." ? "" : `We stop after ${LONGEST + 1} words. Real programs set such a limit too.`}`.trim(),
        scene: draw([...last.said, last.next]),
        counters: counters({ Temperature: temperature }),
      },
    ],
  };
};

export const python = `import random
from collections import Counter

text = ("the cat sat on the mat . the dog sat on the mat . "
        "the cat ate the fish . the cat sat on the dog . "
        "the dog ran to the cat .").split()

def next_word(word, temperature=1.0):
    counts = Counter(b for a, b in zip(text, text[1:]) if a == word)
    if temperature == 0:
        return counts.most_common(1)[0][0]
    weights = [n ** (1 / temperature) for n in counts.values()]
    return random.choices(list(counts), weights)[0]

def write(start, temperature=1.0, most=12):
    said = [start]
    while said[-1] != "." and len(said) < most:
        said.append(next_word(said[-1], temperature))
    return " ".join(said)

write("the")`;

export const javascript = `const text = ("the cat sat on the mat . the dog sat on the mat . "
  + "the cat ate the fish . the cat sat on the dog . "
  + "the dog ran to the cat .").split(" ");

function nextWord(word, temperature = 1) {
  const counts = new Map();
  text.forEach((one, i) => {
    const next = text[i + 1];
    if (one === word && next) counts.set(next, (counts.get(next) ?? 0) + 1);
  });
  const options = [...counts].sort((a, b) => b[1] - a[1]);
  if (temperature === 0) return options[0][0];
  const weights = options.map(([, n]) => n ** (1 / temperature));
  let dice = Math.random() * weights.reduce((a, b) => a + b);
  return options.find((_, i) => (dice -= weights[i]) < 0)?.[0] ?? options[0][0];
}

function write(start, temperature = 1, most = 12) {
  const said = [start];
  while (said.at(-1) !== "." && said.length < most) {
    said.push(nextWord(said.at(-1), temperature));
  }
  return said.join(" ");
}`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "how-an-llm-writes",
  title: "How an LLM Writes",
  seoTitle: "How an LLM Works: Next Token and Temperature",
  description:
    "Watch a tiny language model write a sentence one word at a time. See what temperature does, and why an LLM can sound sure and still be wrong.",
  intro:
    "A large language model writes one token at a time. It gives every possible next token a chance, picks one, puts it at the end of the text, and asks again. It picks what is likely, and that is not always what is true.",
  code: [
    "text = the question",
    "repeat: chances = model(text)",
    "  change the chances by the temperature",
    "  token = roll the dice with these chances",
    "  put the token at the end of the text",
    "  stop if it is the end token",
  ],
  steps,
  input: [
    { name: "start", label: "First word", value: "the" },
    { name: "temperature", label: "Temperature, from 0 to 5", value: "1" },
    { name: "dice", label: "Dice number, for other rolls", value: "7" },
  ],
  questions: [
    {
      after: "First it reads, and counts",
      ask: "“cat” has the best chance after “the”. Will the model always say “cat”?",
      options: ["Yes, the best one wins", "No, it rolls dice", "It never repeats a word"],
      answer: 1,
      why: "“cat” wins most often, about 4 times out of 10. The others get their turns too.",
    },
    {
      after: "It stops when the end is likely",
      ask: "The model wrote a new sentence about a dog and a fish. How does it know that this happened?",
      options: ["It read about it", "It looked it up", "It does not know"],
      answer: 2,
      why: "It only knows which words tend to follow each other. The sentence sounds right, and that is all.",
    },
  ],
  notes: [
    {
      title: "A tiny language model",
      paragraphs: ["Both programs learn from five sentences by counting. A real LLM uses a neural network instead of counting, but the loop around it is the same."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Against made-up answers",
      list: [
        "Give it the facts to work with, and ask it to use only those. That is what RAG does.",
        "Let it use tools, such as a calculator or a search.",
        "Allow it to say that it does not know.",
        "Check what matters. A source you can open is worth more than a sure tone.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Thinking that temperature 0 makes answers true. It only makes them repeat.",
        "Asking the LLM how sure it is, and trusting the number.",
        "Expecting it to know what happened after its training ended.",
      ],
    },
  ],
  keywords: ["llm", "large language model", "next token", "temperature", "sampling", "hallucination", "chatgpt", "gpt", "claude", "gemini", "probability"],
  related: [
    { path: "/ai/tokens", why: "The pieces it really picks: parts of words, not whole ones." },
    { path: "/ai/retrieval-augmented-generation", why: "How to give it facts, so that it has less to make up." },
  ],
};
