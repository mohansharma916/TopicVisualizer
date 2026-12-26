import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { count, counters, pointAt, readNumbers, row, strip, type LookName } from "../kit";

type Event = { kind: "call" | "base" | "return"; start: number; result: number; waiting: number };

/** The real algorithm, calling itself. It records every call and every answer. */
export function sum(numbers: number[], start = 0, events: Event[] = []): { result: number; events: Event[] } {
  if (start === numbers.length) {
    events.push({ kind: "base", start, result: 0, waiting: start });
    return { result: 0, events };
  }
  events.push({ kind: "call", start, result: 0, waiting: start });
  const rest = sum(numbers, start + 1, events).result;
  const result = numbers[start] + rest;
  events.push({ kind: "return", start, result, waiting: start });
  return { result, events };
}

type Picture = {
  /** Numbers before this position belong to calls that are waiting. */
  start: number;
  /** The answer known so far, for everything from `start` on. */
  answer?: number;
  question?: boolean;
};

function draw(numbers: number[], { start, answer, question }: Picture): Scene {
  const look = (i: number): LookName => (i < start ? "active" : answer !== undefined ? "done" : "waiting");
  const n = numbers.length;
  const scene: Scene = { entities: row(numbers, look), focus: [...numbers.map((_, i) => `n${i}`), "end"] };
  // The empty place after the last number stands for the empty list.
  scene.entities.push({ kind: "platform", id: "end", at: [n * 1.45, 0], size: [1, 1] });
  scene.entities.push(strip(Math.min(start, n), n));
  const text = answer !== undefined ? `= ${answer}` : question ? "sum?" : "";
  if (text) scene.entities.push(pointAt("answer", (Math.min(start, n) + n) / 2, text, start === n ? "out" : "done"));
  return scene;
}

const listText = (numbers: number[]) => `[${numbers.join(", ")}]`;

function record(numbers: number[]): Step[] {
  const n = numbers.length;
  return sum(numbers).events.map(({ kind, start, result, waiting }): Step => {
    const base = { counters: counters({ "Calls waiting": kind === "return" ? waiting : start, ...(kind === "return" && { Answer: result }) }) };
    const rest = numbers.slice(start + 1);
    switch (kind) {
      case "call":
        return {
          ...base,
          title: `sum(${listText(numbers.slice(start))})`,
          text: `Keep ${numbers[start]}, and ask for the sum of ${rest.length === 0 ? "what is left, an empty list" : `the rest: ${listText(rest)}`}. ${start === 0 ? "The first call has to wait for that answer." : `Now ${count(start + 1, "call")} are waiting.`}`,
          callout: start === 0 && n > 1 ? { kind: "idea", text: "The rest is the same problem, only smaller. So the same function can solve it." } : undefined,
          scene: draw(numbers, { start: start + 1, question: true }),
          counters: counters({ "Calls waiting": start + 1 }),
          lines: [2],
        };
      case "base":
        return {
          ...base,
          title: "An empty list adds up to 0",
          text: "Nothing is left to add, so the answer is 0, with no need to ask again. This is called the base case. From here on, the answers travel back.",
          scene: draw(numbers, { start: n, answer: 0 }),
          lines: [1],
        };
      case "return":
        return {
          ...base,
          title: `${numbers[start]} + ${result - numbers[start]} = ${result}`,
          text: start === 0 ? `The first call gets its answer, adds its own ${numbers[start]}, and is finished. The whole list adds up to ${result}.` : `The call that kept ${numbers[start]} gets its answer, adds ${numbers[start]}, and hands ${result} to the call before it.`,
          scene: draw(numbers, { start, answer: result }),
          lines: [2],
        };
    }
  });
}

const numbers = [5, 3, 8];
const total = sum(numbers).result;

const steps: Step[] = [
  {
    title: "Add these up, without a loop",
    text: `What is ${numbers.join(" + ")}? A loop could do it. But try something else: imagine a helper who can already add up any shorter list. What would be left for you to do?`,
    scene: draw(numbers, { start: 0 }),
  },
  ...record(numbers),
  {
    title: "Every waiting call takes memory",
    text: "Three numbers meant three calls waiting at once. The computer keeps them on the call stack. A million numbers would mean a million waiting calls.",
    callout: { kind: "cost", text: "O(n) memory here, where a loop needs O(1). Python stops at about 1,000 calls." },
    scene: draw(numbers, { start: numbers.length }),
    counters: counters({ "Calls waiting": numbers.length }),
  },
  {
    title: "Forget the base case, and it never ends",
    text: "Without the line for the empty list, the function would ask for the sum of nothing, and then of nothing again. The calls pile up until the memory for them is full. This is a stack overflow.",
    callout: { kind: "watch-out", text: "Two questions: when does it stop? Does each call get closer to that?" },
    scene: draw(numbers, { start: numbers.length, question: true }),
    lines: [1],
  },
  {
    title: "The whole idea",
    text: "Solve a small part yourself, and hand the rest to the same function. Stop when the problem is so small that the answer is obvious. It is at its best with things inside things, such as folders and trees.",
    scene: draw(numbers, { start: 0, answer: total }),
  },
];

const MAX_NUMBERS = 6;

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 1, MAX_NUMBERS);
  if (typeof own === "string") return { error: own };
  return {
    steps: [
      {
        title: "Add up your list",
        text: `${count(own.length, "number")}, so there will be ${count(own.length + 1, "call")}: one for each number, and one for the empty list at the end.`,
        scene: draw(own, { start: 0 }),
        counters: counters({ "Calls waiting": 0 }),
      },
      ...record(own),
    ],
  };
};

export const python = `def total(numbers):
    if not numbers:
        return 0
    return numbers[0] + total(numbers[1:])

def folder_size(folder):
    size = sum(folder["files"])
    for inner in folder["folders"]:
        size += folder_size(inner)
    return size`;

export const javascript = `function total(numbers) {
  if (numbers.length === 0) return 0;
  const [first, ...rest] = numbers;
  return first + total(rest);
}

function folderSize(folder) {
  let size = 0;
  for (const file of folder.files) size += file;
  for (const inner of folder.folders) size += folderSize(inner);
  return size;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "recursion",
  title: "Recursion",
  seoTitle: "Recursion Explained Visually, Step by Step",
  description:
    "Watch a function call itself: how the calls wait, where they stop, and how the answers come back. Try it on your own list of numbers.",
  intro:
    "Recursion is when a function solves a problem by calling itself on a smaller part of it. It needs a base case, small enough to answer directly, and every call must get closer to that.",
  code: ["function sum(list):", "  if list is empty: return 0", "  return first + sum(rest of the list)"],
  steps,
  input: [{ name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "4, 10, 1, 7" }],
  questions: [
    {
      after: "sum([8])",
      ask: "The next list is empty. What should sum([]) answer?",
      options: ["It should ask again", "0", "8"],
      answer: 1,
      why: "Adding up nothing gives 0. The function can say so without calling itself.",
    },
    {
      after: "8 + 0 = 8",
      ask: "The call that kept 3 gets 8 back. What does it hand on?",
      options: ["3", "8", "11"],
      answer: 2,
      why: "It adds the number it kept: 3 + 8.",
    },
  ],
  notes: [
    {
      title: "Recursion in code",
      paragraphs: [
        "The first function is the one from the lesson. For a plain list, a loop or the built-in sum is the better choice. The second one shows where recursion pays off: a folder can hold folders, which can hold folders, and nobody knows how deep.",
        "Copying the rest of the list for each call also takes time. The first function is therefore O(n²) in total. Passing a position instead of a copy makes it O(n).",
      ],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How to write one",
      list: [
        "Find the smallest case, and answer it directly.",
        "Assume the function already works for anything smaller.",
        "Use that answer to solve the current case.",
        "Check that every call really is smaller than the one before.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "No base case, or one that is stepped over. Stopping only at exactly 0 does not help if you count down by 2 from 5.",
        "Calling the function without returning its answer.",
        "Solving the same smaller problem again and again. Calculating Fibonacci numbers the simple way does this, and takes ages. Remember answers you already have.",
      ],
    },
    {
      title: "Recursion or a loop?",
      paragraphs: ["Use a loop for a simple list. Use recursion when the data has branches or is nested: trees, folders, mazes, or splitting a list in half as merge sort does."],
    },
  ],
  keywords: ["recursive", "base case", "call stack", "stack overflow", "function calls itself", "divide and conquer"],
  related: [
    { path: "/algorithms/stack", why: "The waiting calls are kept on one." },
    { path: "/algorithms/binary-tree-traversal", why: "Recursion where it is at its best." },
  ],
};
