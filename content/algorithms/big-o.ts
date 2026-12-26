import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { bars, counters, readNumber, thousands } from "../kit";

/** How many steps each kind of work takes for n items. */
export const work = {
  constant: () => 1,
  /** Halving until nothing is left, as binary search does in its worst case. */
  log: (n: number) => Math.floor(Math.log2(n)) + 1,
  linear: (n: number) => n,
  linearLog: (n: number) => n * Math.ceil(Math.log2(n)),
  square: (n: number) => n * n,
};

/** A field of small blocks: one row for a list, or a square for every pair. */
function field(columns: number, rows: number, tone: (column: number, row: number) => Tone = () => "active"): Scene {
  const entities: Entity[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const look = tone(column, row);
      entities.push({
        kind: "block",
        id: `b${column}-${row}`,
        at: [column * 1.15, row * 1.15],
        size: [0.95, 0.95, look === "active" || look === "done" ? 0.8 : 0.3],
        tone: look,
      });
    }
  }
  return { entities };
}

const items = (n: number, steps: number) => counters({ Items: n, Steps: steps });

const steps: Step[] = [
  {
    title: "How long will it take?",
    text: "Your program handles 1,000 names in one second. Tomorrow it gets 2,000 names. Will it need two seconds? Maybe. It could also be four seconds, or hardly any longer. It depends on how the work grows.",
    scene: field(6, 1, () => "base"),
  },
  {
    title: "Count steps, not seconds",
    text: "Seconds depend on the computer. So we count steps instead: how many items does the program look at? Then we ask what happens to that count when the list gets longer.",
    callout: { kind: "idea", text: "Big-O describes how the work grows. It does not say how fast a program is." },
    scene: field(6, 1, (column) => (column === 0 ? "active" : "base")),
  },
  {
    title: "Always one step: O(1)",
    text: "Read the item at place 3. You know where it is, so you go straight there. With six items or six million, it is one step. We write O(1), and call it constant.",
    scene: field(6, 1, (column) => (column === 3 ? "active" : "base")),
    counters: items(6, work.constant()),
    lines: [0],
  },
  {
    title: "Look at each item: O(n)",
    text: "Add up all the numbers. You have to look at every one, so six items take six steps. The letter n stands for the number of items, so we write O(n), and call it linear.",
    scene: field(6, 1),
    counters: items(6, work.linear(6)),
    lines: [1],
  },
  {
    title: "Twice the items, twice the work",
    text: "Now there are twelve items, and it takes twelve steps. That is what linear means: the work grows exactly as fast as the list.",
    scene: field(12, 1),
    counters: items(12, work.linear(12)),
    lines: [1],
  },
  {
    title: "Compare each with each: O(n²)",
    text: "Are there two equal names in the list? The simple way compares every item with every item. Three items make three rows of three: 9 steps. We write O(n²), and call it quadratic.",
    scene: field(3, 3),
    counters: items(3, work.square(3)),
    lines: [2, 3],
  },
  {
    title: "Twice the items, four times the work",
    text: "Six items make six rows of six: 36 steps instead of 9. The square grows in both directions at once. This is why some programs are fine in a test and stuck with real data.",
    callout: { kind: "watch-out", text: "A loop inside a loop over the same list is the usual sign of O(n²)." },
    scene: field(6, 6),
    counters: items(6, work.square(6)),
    lines: [2, 3],
  },
  {
    title: "Halve it each time: O(log n)",
    text: "Binary search throws away half of what is left with each look. Eight items need at most 4 looks. Sixteen need 5. Twice the items, and only one more step. This is called logarithmic.",
    scene: field(8, 1, (column) => (column > 3 ? "active" : "muted")),
    counters: items(8, work.log(8)),
    lines: [4],
  },
  {
    title: "The same list, four ways",
    text: `Here is the work for just 16 items. Good sorting takes about n log n steps, which is ${work.linearLog(16)}. With a million items, O(log n) takes 20 steps, and O(n²) takes a million million.`,
    scene: {
      entities: bars([
        { name: "log", value: work.log(16), label: String(work.log(16)) },
        { name: "n", value: work.linear(16), label: String(work.linear(16)) },
        { name: "nlog", value: work.linearLog(16), label: String(work.linearLog(16)) },
        { name: "n²", value: work.square(16), label: String(work.square(16)) },
      ]),
    },
    counters: counters({ Items: 16 }),
  },
  {
    title: "Small parts do not count",
    text: "Suppose a program takes 2n + 5 steps. For a big list the 5 is nothing, and twice the items still means twice the work. So we drop the 2 and the 5, and just write O(n).",
    callout: { kind: "cost", text: "For short lists the dropped parts can matter. An O(n²) sort often wins with ten items." },
    scene: field(6, 1),
    lines: [1],
  },
  {
    title: "The whole idea",
    text: "Ask one question: if the list gets twice as long, what happens to the work? Nothing: O(1). One more step: O(log n). Double: O(n). Four times: O(n²).",
    scene: field(6, 6, (column, row) => (row === 0 ? "active" : "muted")),
  },
];

export const build: BuildSteps = (values) => {
  const n = readNumber(values.n, "The number of items", 1, 100_000);
  if (typeof n === "string") return { error: n };
  const kinds = [
    { title: "O(1): nothing changes", steps: work.constant, line: [0], text: "Going straight to one item takes one step, however long the list is." },
    { title: "O(log n): one more step", steps: work.log, line: [4], text: "One extra halving deals with all the extra items." },
    { title: "O(n): twice the work", steps: work.linear, line: [1], text: "Every new item needs its own step." },
    { title: "O(n²): four times the work", steps: work.square, line: [2, 3], text: "Twice as many rows, and each row is twice as long." },
  ];
  return {
    steps: kinds.map(({ title, steps: stepsFor, line, text }) => ({
      title,
      text: `${thousands(n)} ${n === 1 ? "item takes" : "items take"} ${thousands(stepsFor(n))} ${stepsFor(n) === 1 ? "step" : "steps"}. Twice as many take ${thousands(stepsFor(2 * n))}. ${text}`,
      scene: {
        entities: bars([
          { name: "n", value: stepsFor(n), label: thousands(stepsFor(n)) },
          { name: "2n", value: stepsFor(2 * n), label: thousands(stepsFor(2 * n)) },
        ]),
      },
      counters: counters({ Items: thousands(2 * n), Steps: thousands(stepsFor(2 * n)) }),
      lines: line,
    })),
  };
};

export const python = `def first(items):              # O(1)
    return items[0]

def total(items):              # O(n)
    result = 0
    for item in items:
        result += item
    return result

def has_twins(items):          # O(n²)
    for i in range(len(items)):
        for j in range(i + 1, len(items)):
            if items[i] == items[j]:
                return True
    return False

def has_twins_fast(items):     # O(n), but uses more memory
    return len(set(items)) < len(items)`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "big-o",
  title: "Big-O Notation",
  seoTitle: "Big-O Notation Explained Visually, Step by Step",
  description:
    "See what O(1), O(log n), O(n) and O(n²) look like, and what happens to each when a list gets twice as long. Try your own list size.",
  intro:
    "Big-O notation describes how the work of a program grows as its input grows. O(n) means that twice the items take twice the steps, and O(n²) means they take four times as many.",
  code: [
    "read items[3]                  # O(1)",
    "for each item: add it          # O(n)",
    "for each item:                 # O(n²)",
    "  for each item: compare them",
    "halve the list until it is 1   # O(log n)",
  ],
  steps,
  input: [{ name: "n", label: "How many items, up to 100,000", value: "1000" }],
  questions: [
    {
      after: "Always one step: O(1)",
      ask: "Now add up all six numbers. How many steps does that take?",
      options: ["1", "6", "36"],
      answer: 1,
      why: "You have to look at each number once, so the steps grow with the list.",
    },
    {
      after: "Compare each with each: O(n²)",
      ask: "Three items took 9 steps. How many will six items take?",
      options: ["12", "18", "36"],
      answer: 2,
      why: "Six rows of six. Twice the items, four times the work.",
    },
  ],
  notes: [
    {
      title: "Big-O in code",
      paragraphs: ["The last two functions answer the same question. The second is much faster for long lists, because it remembers what it has seen in a set."],
      code: [{ language: "Python", source: python }],
    },
    {
      title: "How to work it out",
      list: [
        "One loop over the input is O(n).",
        "A loop inside a loop, both over the input, is O(n²).",
        "Halving what is left each time is O(log n).",
        "Steps one after another: add them and keep the biggest. O(n) followed by O(n²) is O(n²).",
        "Work inside a loop: multiply. An O(log n) search for each of n items is O(n log n).",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Forgetting work hidden in a function you call. Checking if a value is in a Python list looks at each item, so doing that in a loop is O(n²).",
        "Reading O as seconds. An O(n) program can be slower than an O(n²) one for short lists.",
        "Forgetting memory. Big-O is used for that as well: a second copy of the list is O(n) memory.",
      ],
    },
    {
      title: "Worst case or average?",
      paragraphs: [
        "Strictly, big-O is an upper limit on growth. People usually give it for the worst case, and say so when they mean the average. Finding a name in a hash table, for example, is O(1) on average and O(n) in the worst case.",
      ],
    },
  ],
  keywords: ["big o", "time complexity", "space complexity", "complexity analysis", "constant", "linear", "quadratic", "logarithmic", "performance"],
  related: [
    { path: "/algorithms/binary-search", why: "O(log n) in action: half the list gone with each look." },
    { path: "/algorithms/merge-sort", why: "Where the n log n of good sorting comes from." },
  ],
};
