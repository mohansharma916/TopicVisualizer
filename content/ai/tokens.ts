import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { bars, count, counters, listing } from "../kit";
import { wordRow } from "../security";

type Merge = { pair: [string, string]; times: number };

const glue = (tokens: string[], [a, b]: [string, string]) => {
  const result: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === a && tokens[i + 1] === b) result.push(a + tokens[++i]);
    else result.push(tokens[i]);
  }
  return result;
};

/** Byte-pair encoding, the real algorithm: glues the most frequent pair of neighbours, again and again. */
export function learn(words: string[], most: number): Merge[] {
  let split = words.map((word) => [...word]);
  const merges: Merge[] = [];
  while (merges.length < most) {
    const pairs = new Map<string, Merge>();
    for (const tokens of split) {
      tokens.slice(1).forEach((token, i) => {
        const key = `${tokens[i]} ${token}`;
        pairs.set(key, { pair: [tokens[i], token], times: (pairs.get(key)?.times ?? 0) + 1 });
      });
    }
    const best = [...pairs.values()].reduce<Merge | null>((top, one) => (one.times > (top?.times ?? 1) ? one : top), null);
    if (!best) break; // no pair occurs twice
    merges.push(best);
    split = split.map((tokens) => glue(tokens, best.pair));
  }
  return merges;
}

/** Cuts a word into tokens, by using the learned pairs in the same order. */
export const cut = (word: string, merges: Merge[]) => merges.reduce((tokens, { pair }) => glue(tokens, pair), [...word]);

/** Letters are 1 to 26, and each new token gets the next number. */
export const numberOf = (token: string, merges: Merge[]) => (token.length === 1 ? token.charCodeAt(0) - 96 : 27 + merges.findIndex(({ pair }) => pair.join("") === token));

/** The words, one below the other, cut into tokens. A token keeps the id of its first letter, so letters slide together. */
function drawWords(words: string[], merges: Merge[], extra: Entity[] = []): Scene {
  const latest = merges.at(-1)?.pair.join("");
  return {
    entities: [
      ...[...new Set(words)].flatMap((word, row): Entity[] => {
        const y = row * 1.35;
        let x = 0;
        let letter = 0;
        const times = words.filter((one) => one === word).length;
        return [
          { kind: "label", id: `times-${word}`, at: [-1.1, y + 0.5], text: `${times} ×` },
          ...cut(word, merges).map((token): Entity => {
            const width = token.length * 0.45 + 0.55;
            const block: Entity = { kind: "block", id: `${word}-${letter}`, at: [x, y], size: [width, 1, token === latest ? 0.5 : 0.35], tone: token === latest ? "active" : token.length > 1 ? "done" : "base", text: token };
            x += width + 0.12;
            letter += token.length;
            return block;
          }),
        ];
      }),
      ...extra,
    ],
  };
}

/** Pieces of text in one row, and their numbers in front. */
function drawNumbers(pieces: string[], numbers: (number | string)[], tone: Tone = "done"): Scene {
  const widths = pieces.map((piece, i) => Math.max(piece.length, String(numbers[i]).length) * 0.26 + 0.6);
  return { entities: [...wordRow("piece", [0, 0], pieces.map((text) => ({ text })), widths), ...wordRow("number", [0, 1.8], numbers.map((n) => ({ text: String(n), tone })), widths)] };
}

const words = "ring ring ring sing sing sing sing singing singing king king".split(" ");
const merges = learn(words, 4);
const [first, second, third, fourth] = merges;
const fresh = "swinging";
const freshCut = cut(fresh, merges);

/** Cut by a real tokenizer, o200k_base, with OpenAI's library tiktoken. */
export const real = {
  sentence: { pieces: ["The", " strawberry", " is", " red", "."], numbers: [976, 101830, 382, 3592, 13] },
  alone: { pieces: ["st", "raw", "berry"], numbers: [302, 1618, 19772] },
  hello: { English: 7, German: 8, Hindi: 10 },
};

const steps: Step[] = [
  {
    title: "An LLM does not see letters",
    text: "You type “The strawberry is red.” Before a large language model, or LLM, reads it, the text is cut into pieces and each piece becomes a number. The pieces are called tokens. The LLM only ever sees the numbers in front.",
    scene: drawNumbers(real.sentence.pieces.map((piece) => piece.trim()), real.sentence.numbers),
    counters: counters({ Letters: 22, Tokens: real.sentence.numbers.length }),
  },
  {
    title: "Whole words, or single letters?",
    text: "With a number for each word, the list never ends: new names, typing errors, every language. With a number for each letter, the list is short, but every text becomes very long. We want something in between.",
    scene: { entities: [...wordRow("word", [0, 0], [{ text: "singing", tone: "active" }], [3.7]), ...wordRow("letter", [0, 1.8], [..."singing"].map((text) => ({ text })), Array(7).fill(1))] },
  },
  {
    title: "Start with letters, and count pairs",
    text: `Here is a tiny text of ${words.length} words. Cut everything into letters, and count which two stand next to each other most often. It is “${first.pair[0]}” and “${first.pair[1]}”, ${first.times} times.`,
    callout: { kind: "idea", text: "What often stands together deserves a token of its own." },
    scene: drawWords(words, []),
    counters: counters({ "Most frequent pair": `${first.pair.join(" + ")}, ${first.times} times` }),
    lines: [0, 1, 2],
  },
  {
    title: `Glue them: “${first.pair.join("")}”`,
    text: `Wherever “${first.pair[0]}” stands before “${first.pair[1]}”, the two become one token. The text is shorter now. Then count all pairs again.`,
    scene: drawWords(words, merges.slice(0, 1)),
    counters: counters({ "Next pair": `${second.pair.join(" + ")}, ${second.times} times` }),
    lines: [2, 3],
  },
  {
    title: `And again: “${second.pair.join("")}”`,
    text: `Now “${second.pair[0]}” and “${second.pair[1]}” are the most frequent neighbours. So a common ending has become one token, and nobody had to explain grammar.`,
    scene: drawWords(words, merges.slice(0, 2)),
    counters: counters({ "Next pair": `${third.pair.join(" + ")}, ${third.times} times` }),
    lines: [2, 3],
  },
  {
    title: `Frequent words grow together`,
    text: `Two more rounds, and “${third.pair.join("")}” and “${fourth.pair.join("")}” are single tokens. “king” is rarer, so it is still in two pieces. We stop when the list is as long as we want.`,
    scene: drawWords(words, merges),
    counters: counters({ "New tokens": merges.length }),
    lines: [1, 2, 3],
  },
  {
    title: "A new word is no problem",
    text: `“${fresh}” never stood in our text. Use the same pairs in the same order, and it falls into ${listing(freshCut)}. Whatever you type can be cut, if need be into single letters.`,
    scene: drawNumbers(freshCut, freshCut.map((token) => numberOf(token, merges))),
    counters: counters({ Letters: fresh.length, Tokens: freshCut.length }),
    lines: [4, 5],
  },
  {
    title: "Why it miscounts the r in strawberry",
    text: "The word alone can be cut into st, raw and berry. The LLM gets three numbers, and none of them says which letters are inside. It must have learned the spelling somewhere else.",
    callout: { kind: "watch-out", text: "Spelling, rhymes and counting letters are hard for an LLM. That is not a lack of brains: it never sees the letters." },
    scene: drawNumbers(real.alone.pieces, real.alone.numbers, "active"),
    counters: counters({ Letters: 10, Tokens: 3 }),
  },
  {
    title: "Not every language gets the same deal",
    text: "“Hello, how are you today?” in three languages, cut by the same real tokenizer. Languages it saw rarely are cut into smaller pieces, so the same message takes more tokens.",
    callout: { kind: "cost", text: "You pay for each token, and the limit of an LLM is counted in tokens. English has about 4 letters in each." },
    scene: { entities: bars(Object.entries(real.hello).map(([name, value]) => ({ name, value, label: `${value} tokens` }))) },
  },
  {
    title: "The whole idea",
    text: "Start with single letters. Glue the most frequent pair, and repeat until the list is long enough. Real lists have around 100,000 tokens or more. Then every text is a row of numbers, and an LLM can work with it.",
    scene: drawWords(words, merges),
  },
];

const readWords = (text: string) => text.toLowerCase().split(/[\s,]+/).filter(Boolean);

export const build: BuildSteps = (values) => {
  const own = readWords(values.words);
  if (own.length < 2 || own.length > 20 || new Set(own).size > 6) return { error: "Enter 2 to 20 words, and no more than 6 different ones. Repeat some of them." };
  const [word, ...others] = readWords(values.word);
  if (!word || others.length > 0) return { error: "Enter one new word to cut." };
  const wrong = [...own, word].find((one) => !/^[a-z]{1,10}$/.test(one));
  if (wrong) return { error: `"${wrong.slice(0, 20)}" can't be used. Use words of up to 10 letters, from a to z.` };
  const merges = learn(own, 6);
  const pieces = cut(word, merges);
  return {
    steps: [
      { title: "Your text, in letters", text: merges.length ? "Count the pairs of neighbours, and glue the most frequent one." : "No pair of letters occurs twice, so there is nothing to glue.", scene: drawWords(own, []), lines: [0, 1] },
      ...merges.map(({ pair, times }, i): Step => ({
        title: `Glue “${pair.join("")}”`,
        text: `“${pair[0]}” stands before “${pair[1]}” ${times} times. No other pair is more frequent.`,
        scene: drawWords(own, merges.slice(0, i + 1)),
        counters: counters({ "New tokens": i + 1 }),
        lines: [2, 3],
      })),
      {
        title: `“${word}” has ${count(pieces.length, "token")}`,
        text: `It is cut into ${listing(pieces)}. Letters have the numbers 1 to 26, and the new tokens follow from 27 on.`,
        scene: drawNumbers(pieces, pieces.map((token) => numberOf(token, merges))),
        counters: counters({ Letters: word.length, Tokens: pieces.length }),
        lines: [4, 5],
      },
    ],
  };
};

export const python = `from collections import Counter

def glue(tokens, pair):
    result = []
    for token in tokens:
        if result and (result[-1], token) == pair:
            result[-1] += token
        else:
            result.append(token)
    return result

def learn(words, most):
    split = [list(word) for word in words]
    merges = []
    while len(merges) < most:
        pairs = Counter(p for tokens in split for p in zip(tokens, tokens[1:]))
        if not pairs:
            break
        pair, times = pairs.most_common(1)[0]
        if times < 2:
            break
        merges.append(pair)
        split = [glue(tokens, pair) for tokens in split]
    return merges

def cut(word, merges):
    tokens = list(word)
    for pair in merges:
        tokens = glue(tokens, pair)
    return tokens

merges = learn(["sing", "singing", "ring"], 3)
cut("bringing", merges)`;

export const tiktoken = `# pip install tiktoken
import tiktoken

tokenizer = tiktoken.get_encoding("o200k_base")
numbers = tokenizer.encode("The strawberry is red.")
len(numbers)                                # 5
[tokenizer.decode([n]) for n in numbers]    # ["The", " strawberry", ...]`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "tokens",
  title: "Tokens",
  seoTitle: "What Are Tokens? How an LLM Reads Text, Visualized",
  description:
    "See how text is cut into tokens before an LLM reads it, why it miscounts letters, and why languages cost different amounts. Try your own words.",
  intro:
    "A token is a piece of text with a number: a word, a part of a word, or a sign. An LLM never sees letters, only these numbers. The list of tokens is learned from text, by gluing together what often stands side by side.",
  code: [
    "cut all words into single letters",
    "repeat until the list is long enough:",
    "  find the most frequent pair of neighbours",
    "  glue it everywhere: a new token",
    "to cut a new text: start with letters,",
    "  glue the same pairs in the same order",
  ],
  steps,
  input: [
    { name: "words", label: "A text to learn from. Repeat some words", value: "play play played player player plan" },
    { name: "word", label: "A new word to cut", value: "replayed" },
  ],
  questions: [
    {
      after: "Start with letters, and count pairs",
      ask: "“i” and “n” become one token. Which pair can come next?",
      options: ["Only pairs of single letters", "“in” and “g”", "No pair, we are done"],
      answer: 1,
      why: "A token that was glued counts like any other. That is how longer pieces grow.",
    },
    {
      after: "A new word is no problem",
      ask: "Why might an LLM fail to count the r in “strawberry”?",
      options: ["It can't count to three", "The word is too long", "It sees pieces, not letters"],
      answer: 2,
      why: "It gets a few numbers. How each piece is spelled is not part of them.",
    },
  ],
  notes: [
    {
      title: "Token code",
      paragraphs: ["The first program is the algorithm of this lesson, called byte-pair encoding. The second uses a real tokenizer with a list of about 200,000 tokens."],
      code: [
        { language: "Python", source: python },
        { language: "Python, real tokenizer", source: tiktoken },
      ],
    },
    {
      title: "Good to know",
      list: [
        "Real tokenizers start with bytes instead of letters, so emojis and every script work too.",
        "A space usually belongs to the word after it. So “strawberry” in the middle of a sentence is another token than at its start.",
        "Each family of models has its own list. Count with the tokenizer of the model you use.",
      ],
    },
    {
      title: "What it means for you",
      list: [
        "Prices are for each token you send, and for each token that comes back.",
        "The context window, all that an LLM can look at once, is measured in tokens.",
        "Let a program do the counting and spelling, and give the LLM the result.",
      ],
    },
  ],
  keywords: ["token", "tokenizer", "bpe", "byte pair encoding", "tiktoken", "llm", "gpt", "context window", "vocabulary", "strawberry"],
  related: [
    { path: "/ai/how-an-llm-writes", why: "What happens with the numbers: the LLM guesses the next one." },
    { path: "/algorithms/hash-table", why: "How a program finds the number of a token in one step." },
  ],
};
