import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { bars, count, counters, pointAt, readNumber, readNumbers, row, strip, thousands, type LookName } from "../kit";

type Event = { start: number; end: number; sum: number; best: number; bestStart: number; isBest: boolean };

/** The real algorithm: the largest sum of `size` neighbours. It records every position of the window. */
export function slide(numbers: number[], size: number): Event[] {
  let sum = 0;
  for (let i = 0; i < size; i++) sum += numbers[i];
  let [best, bestStart] = [sum, 0];
  const events: Event[] = [{ start: 0, end: size - 1, sum, best, bestStart, isBest: true }];
  for (let end = size; end < numbers.length; end++) {
    const start = end - size + 1;
    sum += numbers[end] - numbers[start - 1];
    const isBest = sum > best;
    if (isBest) [best, bestStart] = [sum, start];
    events.push({ start, end, sum, best, bestStart, isBest });
  }
  return events;
}

type Picture = { window?: { start: number; end: number }; found?: boolean; /** The number that just left. */ left?: number; sum?: number };

function draw(numbers: number[], { window, found, left, sum }: Picture): Scene {
  const look = (i: number): LookName =>
    window && i >= window.start && i <= window.end ? (found ? "done" : "active") : i === left ? "lost" : "waiting";
  const scene: Scene = { entities: row(numbers, look), focus: numbers.map((_, i) => `n${i}`) };
  if (window) {
    scene.entities.push(strip(window.start, window.end));
    if (sum !== undefined) scene.entities.push(pointAt("sum", (window.start + window.end) / 2, `sum ${sum}`));
  }
  return scene;
}

function record(numbers: number[], size: number): Step[] {
  return slide(numbers, size).map(({ start, end, sum, best, isBest }, i): Step => {
    const shown = { scene: draw(numbers, { window: { start, end }, left: start - 1, sum }), counters: counters({ "This sum": sum, "Best so far": best }) };
    const values = numbers.slice(start, end + 1);
    if (i === 0) {
      return {
        ...shown,
        title: size === 1 ? "Start with the first number" : `Add up the first ${size}`,
        text: `${size === 1 ? `The first window holds only ${sum}.` : `${values.join(" + ")} = ${sum}.`} This is the only window we add up from nothing. It is also the best so far.`,
        lines: [0, 1],
      };
    }
    const [gone, came] = [numbers[start - 1], numbers[end]];
    return {
      ...shown,
      title: `${gone} leaves, ${came} joins`,
      text: `The old sum was ${sum - came + gone}. Take away ${gone} and add ${came}: ${sum}. ${isBest ? "That is a new best." : `The best is still ${best}.`}`,
      callout: i === 1 && size > 2 ? { kind: "idea", text: "The numbers in the middle stay, so there is no need to add them again." } : undefined,
      lines: isBest ? [3, 4] : [3],
    };
  });
}

const numbers = [5, 2, 8, 6, 9, 3, 4];
const SIZE = 3;
const best = slide(numbers, SIZE).at(-1)!;
const bestWindow = { start: best.bestStart, end: best.bestStart + SIZE - 1 };

/** Additions and subtractions for the best of n numbers with a window of k. */
export const effort = (n: number, k: number) => ({ again: (n - k + 1) * (k - 1), sliding: k - 1 + 2 * (n - k) });
const [N, K] = [1000, 30];

const steps: Step[] = [
  {
    title: "Which three days were busiest?",
    text: "A café counts its guests each day for a week. Which three days in a row had the most guests? You need the three neighbours with the largest sum.",
    scene: draw(numbers, {}),
  },
  {
    title: "Adding up every group is wasteful",
    text: `You could add ${numbers.slice(0, 3).join(" + ")}, then ${numbers.slice(1, 4).join(" + ")}, then ${numbers.slice(2, 5).join(" + ")}, and so on. But look: ${numbers[1]} and ${numbers[2]} are in both of the first two groups. You add the same numbers again and again.`,
    scene: draw(numbers, { window: { start: 1, end: 2 } }),
  },
  ...record(numbers, SIZE),
  {
    title: `The busiest three days had ${best.best} guests`,
    text: "Every group was checked, but each number was added once and taken away at most once. Whatever the size of the window, one move costs two small sums.",
    scene: draw(numbers, { window: bestWindow, found: true, sum: best.best }),
    counters: counters({ Best: best.best }),
    lines: [5],
  },
  {
    title: "The wider the window, the more you save",
    text: `Take ${thousands(N)} days and a window of ${K}. Adding up every group takes ${thousands(effort(N, K).again)} sums. Sliding takes ${thousands(effort(N, K).sliding)}.`,
    callout: { kind: "cost", text: "Sliding is O(n). Adding every group again is O(n × k), where k is the size of the window." },
    scene: {
      entities: bars([
        { name: "slide", value: effort(N, K).sliding, label: thousands(effort(N, K).sliding) },
        { name: "again", value: effort(N, K).again, label: thousands(effort(N, K).again) },
      ]),
    },
  },
  {
    title: "The whole idea",
    text: "Keep a running result for a group of neighbours. To move on, take away the one that leaves and add the one that joins. Never start again from nothing.",
    scene: draw(numbers, { window: bestWindow, found: true }),
  },
];

const MAX_NUMBERS = 10;

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 2, MAX_NUMBERS);
  if (typeof own === "string") return { error: own };
  const size = readNumber(values.size, "The window", 1, own.length);
  if (typeof size === "string") return { error: size };
  const result = slide(own, size).at(-1)!;
  return {
    steps: [
      { title: `The best ${size} in a row`, text: `You entered ${count(own.length, "number")}. Which ${size === 1 ? "one is the largest" : `${size} neighbours have the largest sum`}?`, scene: draw(own, {}) },
      ...record(own, size),
      {
        title: `The largest sum is ${result.best}`,
        text: `It is found at ${own.slice(result.bestStart, result.bestStart + size).join(", ")}. If several windows are equal, this is the first of them.`,
        scene: draw(own, { window: { start: result.bestStart, end: result.bestStart + size - 1 }, found: true, sum: result.best }),
        counters: counters({ Best: result.best }),
        lines: [5],
      },
    ],
  };
};

export const python = `def best_sum(numbers, k):
    window = sum(numbers[:k])
    best = window
    for end in range(k, len(numbers)):
        window += numbers[end] - numbers[end - k]
        best = max(best, window)
    return best`;

export const javascript = `function bestSum(numbers, k) {
  let sum = 0;
  for (let i = 0; i < k; i++) sum += numbers[i];
  let best = sum;
  for (let end = k; end < numbers.length; end++) {
    sum += numbers[end] - numbers[end - k];
    best = Math.max(best, sum);
  }
  return best;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "sliding-window",
  title: "Sliding Window",
  seoTitle: "Sliding Window Algorithm, Visualized Step by Step",
  description:
    "Watch a window slide along a list to find the best group of neighbours in one pass. Use your own numbers and window size, then read the code.",
  intro:
    "The sliding window technique keeps a running result for a group of neighbours and moves that group along the list. Each move adds one value and takes one away, so nothing in the middle is counted twice.",
  code: [
    "sum = the first k numbers added up",
    "best = sum",
    "for each next number:",
    "  sum = sum + next - the one that leaves",
    "  if sum > best: best = sum",
    "return best",
  ],
  steps,
  input: [
    { name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "3, 9, 1, 7, 7, 2, 8, 4" },
    { name: "size", label: "Window size", value: "4" },
  ],
  questions: [
    {
      after: "Add up the first 3",
      ask: "The sum is 15. Now 5 leaves the window and 6 joins. What is the new sum?",
      options: ["21", "16", "10"],
      answer: 1,
      why: "15 − 5 + 6 = 16. The 2 and the 8 stay, so you need not add them again.",
    },
    {
      after: "2 leaves, 9 joins",
      ask: "The sum is 23. Now 8 leaves and 3 joins. Is that a new best?",
      options: ["Yes", "You must add up everything to know", "No"],
      answer: 2,
      why: "23 − 8 + 3 = 18, which is less than 23.",
    },
  ],
  notes: [
    {
      title: "Sliding window code",
      paragraphs: ["Both versions expect k to be at least 1 and no larger than the list."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Windows that change size",
      paragraphs: [
        "Some questions do not fix the size. For example: what is the longest piece of a text with no repeated letter? Move the right end forward to take in more. When the window breaks the rule, move the left end forward until it is fine again.",
        "Each end only ever moves forward, so this is still O(n), although it looks like a loop inside a loop.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Being off by one about which value leaves. When the window ends at place i, the value at place i - k has just left.",
        "Starting the best at 0. If all numbers are negative, 0 is a wrong answer. Start with the first window.",
        "Using a window of changing size for sums when some numbers are negative. A longer window can then have a smaller sum, so the rule for moving the ends no longer works.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: ["Look for the words “in a row”, “consecutive”, “substring” or “last 7 days”, together with longest, shortest, largest or smallest."],
    },
  ],
  keywords: ["window", "subarray", "substring", "consecutive", "maximum sum", "two pointers", "moving average"],
  related: [
    { path: "/algorithms/two-pointers", why: "Two markers again, but closing in from both ends." },
    { path: "/algorithms/big-o", why: "What O(n) and O(n × k) say about growth." },
    { path: "/algorithms/prefix-sums", why: "For sums of any run, not only of one that moves along." },
  ],
};
