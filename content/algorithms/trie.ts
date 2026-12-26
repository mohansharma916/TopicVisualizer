import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Point, Scene, Tone } from "@/lib/scene";
import { count, counters, GAP, hang, line, listing, node, spot } from "../kit";

export type Trie = { isWord: boolean; next: Record<string, Trie> };
const empty = (): Trie => ({ isWord: false, next: {} });

/** The real algorithm: one node for each letter, shared by all words that begin the same way. */
export function plant(words: string[]): Trie {
  const root = empty();
  for (const word of words) {
    let at = root;
    for (const letter of word) at = at.next[letter] ??= empty();
    at.isWord = true;
  }
  return root;
}

/** Follows the letters from the top for as long as they are there. */
export function follow(root: Trie, text: string) {
  let at = root;
  let steps = 0;
  while (steps < text.length && Object.hasOwn(at.next, text[steps])) at = at.next[text[steps++]];
  return { at, found: text.slice(0, steps), complete: steps === text.length };
}

/** Every word at this node or below it. */
export const wordsBelow = (at: Trie, begin: string): string[] => [
  ...(at.isWord ? [begin] : []),
  ...Object.keys(at.next).flatMap((letter) => wordsBelow(at.next[letter], begin + letter)),
];
const sizeOf = (at: Trie): number => 1 + Object.values(at.next).reduce((sum, next) => sum + sizeOf(next), 0);

const ACROSS = 3.2;
const DOWN = 5.4;
const id = (begin: string) => `at-${begin}`;

/** The nodes are named by the letters that lead to them. Each word stands at the node where it ends. */
function draw(root: Trie, tone: (begin: string) => Tone = (begin) => (follow(root, begin).at.isWord ? "done" : "base"), pointer?: { begin: string; text: string }): Scene {
  const below = (begin: string) => Object.keys(follow(root, begin).at.next).map((letter) => begin + letter);
  const { places, columns } = hang([""], below);
  const entities: Entity[] = [];
  for (const [begin, { column, level }] of places) {
    const [x, y] = spot((column - (columns - 1) / 2) * ACROSS, level * DOWN);
    const own = tone(begin);
    const height = own === "active" ? 0.9 : 0.5;
    entities.push(node(id(begin), [x, y], begin.slice(-1), begin ? own : own === "base" ? "muted" : own, height));
    // Beside the node if the way goes on below it.
    const at: Point = below(begin).length ? [x + 0.9, y - 0.9] : [x + 1.15, y + 1.15];
    if (follow(root, begin).at.isWord) entities.push({ kind: "label", id: `word-${begin}`, at, text: begin });
    if (begin) entities.push(line(id(begin.slice(0, -1)), id(begin), own === "active" ? "active" : "base"));
    if (pointer?.begin === begin) entities.push({ kind: "pointer", id: "pointer", at: [x, y, height], text: pointer.text });
  }
  return { entities };
}

const words = ["car", "cat", "card", "do", "dog"];
const all = plant(words);
const nodes = (root: Trie) => sizeOf(root) - 1; // the top holds no letter
const letters = (list: string[]) => list.join("").length;
const upTo = (n: number) => plant(words.slice(0, n));
const status = (n: number) => counters({ Words: n, Letters: letters(words.slice(0, n)), Nodes: nodes(upTo(n)) });
/** Marks the way to a word, or to a part of it. */
const onWay = (root: Trie, text: string) => (begin: string): Tone => (text.startsWith(begin) ? "active" : follow(root, begin).at.isWord ? "done" : "base");
const suggested = wordsBelow(follow(all, "ca").at, "ca");

const steps: Step[] = [
  {
    title: "Your phone finishes your words",
    text: `You type “ca”, and it offers ${listing(suggested)}. It does so after every letter, and it knows a hundred thousand words. Comparing each of them with what you typed would be a waste.`,
    scene: { entities: words.map((word, i) => ({ kind: "block", id: `list-${word}`, at: [i * GAP, 0], size: [1, 1, 0.9], tone: word.startsWith("ca") ? "active" : "base", text: word })) },
  },
  {
    title: "Give each letter a node",
    text: "A trie is a tree of letters. From the empty node on top, the word “car” leads down over c, a and r. The last one gets a mark: a word ends here. Here that mark is the colour green.",
    scene: draw(upTo(1)),
    counters: status(1),
    lines: [0, 1, 2, 3],
  },
  {
    title: "“cat” shares its beginning",
    text: "Start at the top again. The c is there, and so is the a. Only the t is new. The two words have six letters together, but need only four nodes.",
    callout: { kind: "idea", text: "Words with the same beginning share the same way down." },
    scene: draw(upTo(2), onWay(upTo(2), "cat"), { begin: "cat", text: "new" }),
    counters: status(2),
    lines: [0, 1, 2, 3],
  },
  {
    title: "“card” goes on where “car” ends",
    text: "All three letters of “car” are there, so only a d is added below. The r keeps its mark. A word may end in the middle of a longer one.",
    scene: draw(upTo(3), onWay(upTo(3), "card"), { begin: "card", text: "new" }),
    counters: status(3),
    lines: [0, 1, 2, 3],
  },
  {
    title: "“do” and “dog” start a new branch",
    text: `No word began with d yet, so a new branch grows from the top. Now ${letters(words)} letters are stored in ${nodes(all)} nodes. With a whole dictionary, far more is shared.`,
    scene: draw(all),
    counters: status(5),
  },
  {
    title: "Is “cat” in there?",
    text: "Follow c, then a, then t. The last node has the mark, so it is a word. That took three steps. With a million words in the trie, it would still be three.",
    callout: { kind: "cost", text: "Finding or adding a word of L letters takes O(L), whatever the number of words." },
    scene: draw(all, onWay(all, "cat"), { begin: "cat", text: "yes" }),
    counters: counters({ Steps: 3 }),
    lines: [4, 5, 6],
  },
  {
    title: "“cow” stops after one letter",
    text: "From c, only an a leads on. There is no o, so no word can begin with “co”. We know that after one letter, without looking at any word.",
    scene: draw(all, onWay(all, follow(all, "cow").found), { begin: "c", text: "no o here" }),
    counters: counters({ Steps: 1 }),
    lines: [4, 5],
  },
  {
    title: "“ca” is there, but it is not a word",
    text: "The way exists, because other words pass through it. But this node has no mark. Without marks, we would think that every beginning is a word.",
    callout: { kind: "watch-out", text: "Reaching a node is not enough. Check whether a word ends there." },
    scene: draw(all, onWay(all, "ca"), { begin: "ca", text: "no mark" }),
    lines: [5, 6],
  },
  {
    title: "Everything below “ca” begins with “ca”",
    text: `This is how the phone does it. Go to the node for “ca”, and collect all marks below: ${listing(suggested)}. The rest of the tree is never touched. A hash table can't do that.`,
    scene: draw(all, (begin) => (begin === "ca" ? "active" : begin.startsWith("ca") ? (follow(all, begin).at.isWord ? "done" : "base") : "muted"), { begin: "ca", text: "start here" }),
    counters: counters({ Suggestions: suggested.length }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "One node for each letter, and one way down for each beginning. Follow the letters to find a word, and collect what is below to complete it. The price is memory: each node must know which letters can follow.",
    scene: draw(all),
  },
];

const [MOST_WORDS, LONGEST] = [6, 5];

export const build: BuildSteps = (values) => {
  const own = [...new Set(values.words.toLowerCase().split(/[\s,]+/).filter(Boolean))];
  if (own.length < 1 || own.length > MOST_WORDS) return { error: `Enter between 1 and ${MOST_WORDS} different words. You entered ${own.length}.` };
  const typed = values.typed.trim().toLowerCase();
  if (!typed) return { error: "Type the beginning of a word as well." };
  const wrong = [...own, typed].find((word) => !new RegExp(`^[a-z]{1,${LONGEST}}$`).test(word));
  if (wrong) return { error: `"${wrong.slice(0, 20)}" can't be used. Use words of up to ${LONGEST} letters, from a to z.` };
  const root = plant(own);
  const { at, found, complete } = follow(root, typed);
  const matches = complete ? wordsBelow(at, typed) : [];
  return {
    steps: [
      ...own.map((word, i): Step => {
        const before = plant(own.slice(0, i));
        const now = plant(own.slice(0, i + 1));
        const shared = follow(before, word).found;
        const added = word.length - shared.length;
        return {
          title: `Add “${word}”`,
          text: `${shared ? `“${shared}” is there already.` : "Nothing begins like this yet."} ${added > 0 ? `${count(added, "new node")}, and a mark at the end.` : "No new node is needed, only a mark at the end."}`,
          scene: draw(now, onWay(now, word), { begin: word, text: "ends here" }),
          counters: counters({ Words: i + 1, Letters: letters(own.slice(0, i + 1)), Nodes: nodes(now) }),
          lines: [0, 1, 2, 3],
        };
      }),
      {
        title: complete ? `${count(matches.length, "word")} for “${typed}”` : `Nothing begins with “${typed}”`,
        text: complete
          ? `Follow “${typed}”, then collect the marks from there on: ${listing(matches)}. ${at.isWord ? `“${typed}” is a word itself.` : `“${typed}” itself is not a word.`}`
          : `${found ? `“${found}” is there, but no “${typed[found.length]}” follows it.` : `No word begins with “${typed[0]}”.`} So we can stop.`,
        scene: draw(root, (begin) => (begin === found ? "active" : complete && begin.startsWith(typed) ? (follow(root, begin).at.isWord ? "done" : "base") : "muted"), { begin: found, text: complete ? "start here" : "stop" }),
        counters: counters({ Suggestions: matches.length }),
        lines: complete ? [4, 5, 7] : [4, 5],
      },
    ],
  };
};

export const python = `class Trie:
    def __init__(self):
        self.next = {}
        self.is_word = False

    def add(self, word):
        node = self
        for letter in word:
            node = node.next.setdefault(letter, Trie())
        node.is_word = True

    def find(self, text):
        node = self
        for letter in text:
            node = node.next.get(letter)
            if node is None:
                return None
        return node

    def __contains__(self, word):
        node = self.find(word)
        return node is not None and node.is_word

    def words(self, begin=""):
        """All words that begin like this."""
        node = self.find(begin)
        if node is None:
            return
        if node.is_word:
            yield begin
        for letter in node.next:
            yield from self.words(begin + letter)`;

export const javascript = `class Trie {
  next = new Map();
  isWord = false;

  add(word) {
    let node = this;
    for (const letter of word) {
      if (!node.next.has(letter)) node.next.set(letter, new Trie());
      node = node.next.get(letter);
    }
    node.isWord = true;
  }

  find(text) {
    let node = this;
    for (const letter of text) node = node?.next.get(letter);
    return node;
  }

  has(word) {
    return this.find(word)?.isWord ?? false;
  }

  // All words that begin like this.
  words(begin = "") {
    const node = this.find(begin);
    if (!node) return [];
    const longer = [...node.next.keys()].flatMap((letter) => this.words(begin + letter));
    return node.isWord ? [begin, ...longer] : longer;
  }
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "trie",
  title: "Trie",
  seoTitle: "Trie (Prefix Tree) Visualization and Autocomplete",
  description:
    "See how a trie stores words letter by letter and completes what you type. Add your own words, follow their beginnings and read the code.",
  intro:
    "A trie is a tree that stores words letter by letter, so words with the same beginning share the same path. Finding a word takes as many steps as it has letters. And everything that begins like the text you typed hangs below one node.",
  code: [
    "add(word): start at the top",
    "  for each letter: go down to it",
    "    if there is no such node: make one",
    "  mark the last node: a word ends here",
    "find(text): start at the top",
    "  for each letter: go down, or stop: not there",
    "  it is a word if the last node has a mark",
    "complete(text): find it, collect marks below",
  ],
  steps,
  input: [
    { name: "words", label: `Up to ${MOST_WORDS} words of up to ${LONGEST} letters`, value: "sun, sum, so, song, tea, ten" },
    { name: "typed", label: "What you type", value: "so" },
  ],
  questions: [
    {
      after: "“cat” shares its beginning",
      ask: "Next comes “card”. How many new nodes does it need?",
      options: ["One", "Two", "Four"],
      answer: 0,
      why: "The way c, a, r is there already. Only the d is missing.",
    },
    {
      after: "“cow” stops after one letter",
      ask: "Nobody added “ca”, but you can follow c and a. Does the trie contain the word “ca”?",
      options: ["Yes, the way exists", "No, because no word ends there"],
      answer: 1,
      why: "The node belongs to longer words. Only a mark says that a word ends.",
    },
  ],
  notes: [
    {
      title: "Trie code",
      paragraphs: ["Each node holds the letters that can follow and a mark. For many suggestions, stop after the first few, because a short beginning can have thousands of words below it."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Trie or hash table?",
      list: [
        "To look up whole words, both need time for each letter. A hash table is usually faster in practice, and simpler.",
        "To find everything with a certain beginning, a hash table must go through all words. A trie goes straight there.",
        "A trie can also give the words in alphabetical order.",
        "A trie often needs more memory, because each node is an object of its own.",
      ],
    },
    {
      title: "Where tries are used",
      list: [
        "Suggestions while you type, and spelling checks.",
        "Routers: they look for the longest known beginning of an address.",
        "Word games, to give up early when no word begins with these letters.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Leaving out the mark, so that “ca” counts as a word.",
        "Removing a word by deleting its nodes, although others still use them. Often it is enough to take away the mark.",
        "Storing the same word as “Cat” and “cat”. Decide on small letters first.",
      ],
    },
  ],
  keywords: ["trie", "prefix tree", "autocomplete", "dictionary", "prefix", "words", "tree", "spelling"],
  related: [
    { path: "/algorithms/hash-table", why: "Finds whole words in one step, but knows nothing about beginnings." },
    { path: "/algorithms/binary-search-tree", why: "The other tree for searching. It compares whole values." },
  ],
};
