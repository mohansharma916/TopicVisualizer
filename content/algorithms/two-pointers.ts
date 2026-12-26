import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { bars, count, counters, pointAt, readNumber, readNumbers, row, sorted, strip, type LookName } from "../kit";

type Event = { kind: "found" | "small" | "big" | "none"; left: number; right: number; sum: number; sums: number };

/** The real algorithm. It records what it does, and the lesson draws that record. */
export function findPair(numbers: number[], target: number): Event[] {
  const events: Event[] = [];
  let left = 0;
  let right = numbers.length - 1;
  let sums = 0;
  while (left < right) {
    const sum = numbers[left] + numbers[right];
    sums++;
    if (sum === target) {
      events.push({ kind: "found", left, right, sum, sums });
      return events;
    }
    events.push({ kind: sum < target ? "small" : "big", left, right, sum, sums });
    if (sum < target) left++;
    else right--;
  }
  events.push({ kind: "none", left, right, sum: 0, sums });
  return events;
}

type Picture = { left: number; right: number; /** Mark these two instead of the ends. */ pair?: [number, number]; found?: boolean; pointers?: boolean; order?: number[]; lost?: number };

function draw(numbers: number[], { left, right, pair = [left, right], found, pointers = true, order, lost }: Picture): Scene {
  const look = (i: number): LookName => {
    if (i === lost) return "lost";
    if (i < left || i > right) return "out";
    if (!pointers || !pair.includes(i)) return "waiting";
    return found ? "done" : "active";
  };
  const scene: Scene = {
    entities: [...row(numbers, look, order), strip(left, right)],
    focus: numbers.map((_, i) => `n${i}`),
  };
  if (pointers) scene.entities.push(pointAt("left", pair[0], "left"), pointAt("right", pair[1], "right"));
  return scene;
}

function record(numbers: number[], target: number): Step[] {
  return findPair(numbers, target).map(({ kind, left, right, sum, sums }): Step => {
    const [a, b] = [numbers[left], numbers[right]];
    const base = {
      scene: draw(numbers, { left, right, found: kind === "found", pointers: kind !== "none" }),
      counters: counters({ Sums: sums, ...(kind !== "none" && { "This sum": sum }), Target: target }),
    };
    switch (kind) {
      case "big":
        return {
          ...base,
          title: `${a} + ${b} is too big`,
          text: `The sum is ${sum}, and we want ${target}. ${a} is the smallest number left, so ${b} is too big with any partner. Drop ${b} and move right one place in.`,
          callout: sums === 1 ? { kind: "idea", text: "One sum rules out every pair that uses that number." } : undefined,
          lines: [3, 6],
        };
      case "small":
        return {
          ...base,
          title: `${a} + ${b} is too small`,
          text: `The sum is ${sum}, and we want ${target}. ${b} is the biggest number left, so ${a} is too small with any partner. Drop ${a} and move left one place in.`,
          callout: sums === 1 ? { kind: "idea", text: "One sum rules out every pair that uses that number." } : undefined,
          lines: [3, 5],
        };
      case "found":
        return {
          ...base,
          title: `${a} + ${b} is ${target}`,
          text: `That is the pair, found after ${count(sums, "sum")}. These ${numbers.length} numbers make ${count((numbers.length * (numbers.length - 1)) / 2, "different pair")}.`,
          lines: [4],
        };
      case "none":
        return {
          ...base,
          title: `No pair adds up to ${target}`,
          text: `The two pointers have met at ${a}, and one number is not a pair. It took ${count(sums, "sum")} to be sure.`,
          lines: [7],
        };
    }
  });
}

const numbers = [2, 5, 9, 12, 16, 21, 27];
const target = 21;
const all = { left: 0, right: numbers.length - 1 };

/** Two numbers swapped, which breaks the search. Checked in the tests. */
export const unsorted = [16, 5, 9, 12, 2, 21, 27];

const steps: Step[] = [
  {
    title: `Which two add up to ${target}?`,
    text: `Here are seven numbers, sorted from small to large. Two of them add up to ${target}. How do you find them without trying every pair?`,
    scene: draw(numbers, { ...all, pointers: false }),
    counters: counters({ Sums: 0, Target: target }),
  },
  {
    title: "Trying every pair is slow",
    text: "You could add 2 to each of the others, then 5 to each of the others, and so on. Seven numbers make 21 pairs. A thousand numbers make almost half a million.",
    scene: draw(numbers, { ...all, pair: [0, 1] }),
    counters: counters({ Pairs: 21, Target: target }),
  },
  ...record(numbers, target),
  {
    title: "The numbers must be sorted",
    text: "Swap 2 and 16, and the pair is missed. The search adds 16 + 2, gets 18, and drops 16 for being too small. But 16 + 5 was the answer.",
    callout: { kind: "watch-out", text: "Dropping a number is only safe when everything left is on the known side of it." },
    scene: draw(numbers, { order: [4, 1, 2, 3, 0, 5, 6], left: 1, right: 4, lost: 0 }),
    lines: [5],
  },
  {
    title: "Each sum drops one number",
    text: "Every sum moves one pointer one place, so n numbers need at most n - 1 sums. Seven numbers need at most 6 sums, not 21.",
    callout: { kind: "cost", text: "The time grows with n, written O(n). Trying every pair is O(n²)." },
    scene: {
      entities: bars([
        { name: "n", value: 6, label: "6 sums" },
        { name: "n²", value: 21, label: "21 pairs" },
      ]),
    },
  },
  {
    title: "The whole idea",
    text: "Start with one pointer at each end of a sorted list. If the sum is too small, move left inwards. If it is too big, move right inwards. Stop when it matches or they meet.",
    scene: draw(numbers, { left: 1, right: 4, found: true }),
  },
];

const MAX_NUMBERS = 10;

export const build: BuildSteps = (values) => {
  const given = readNumbers(values.numbers, 2, MAX_NUMBERS);
  if (typeof given === "string") return { error: given };
  const goal = readNumber(values.target, "The sum to find");
  if (typeof goal === "string") return { error: goal };
  const { numbers: own, wasSorted } = sorted(given);
  return {
    steps: [
      {
        title: `Which two add up to ${goal}?`,
        text: `${wasSorted ? "Your numbers are already sorted, so they are ready." : "Two pointers need sorted numbers, so yours have been put in order first."} There are ${own.length} of them.`,
        scene: draw(own, { left: 0, right: own.length - 1, pointers: false }),
        counters: counters({ Sums: 0, Target: goal }),
      },
      ...record(own, goal),
    ],
  };
};

export const python = `def find_pair(numbers, target):
    left, right = 0, len(numbers) - 1
    while left < right:
        total = numbers[left] + numbers[right]
        if total == target:
            return left, right
        if total < target:
            left += 1
        else:
            right -= 1
    return None`;

export const javascript = `function findPair(numbers, target) {
  let left = 0;
  let right = numbers.length - 1;
  while (left < right) {
    const sum = numbers[left] + numbers[right];
    if (sum === target) return [left, right];
    if (sum < target) left++;
    else right--;
  }
  return null;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "two-pointers",
  title: "Two Pointers",
  seoTitle: "Two Pointers Technique, Visualized Step by Step",
  description:
    "Watch two pointers close in on a pair that adds up to a target. Follow each step, try your own numbers, then read the code and common mistakes.",
  intro:
    "The two pointers technique starts at both ends of a sorted list and moves inwards. Each step rules out one number, so a pair with a given sum is found in one pass instead of by trying every pair.",
  code: [
    "left = first position",
    "right = last position",
    "while left < right:",
    "  sum = numbers[left] + numbers[right]",
    "  if sum is target: return left, right",
    "  if sum < target: left = left + 1",
    "  else: right = right - 1",
    'return "no pair"',
  ],
  steps,
  input: [
    { name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "4, 11, 7, 19, 25, 32" },
    { name: "target", label: "Sum to find", value: "30" },
  ],
  questions: [
    {
      after: "Trying every pair is slow",
      ask: "The smallest and the largest number, 2 + 27, make 29. That is too big. Which one can you drop?",
      options: ["2", "27", "Both"],
      answer: 1,
      why: "27 is too big even with the smallest number, so it is too big with every other one.",
    },
    {
      after: "2 + 21 is too big",
      ask: "Next comes 2 + 16 = 18, but you need 21. What now?",
      options: ["Drop 2", "Drop 16", "Give up"],
      answer: 0,
      why: "16 is the biggest number left. If 2 is too small even with that, it is too small with all.",
    },
  ],
  notes: [
    {
      title: "Two pointers code",
      paragraphs: ["Both versions return the positions of the two numbers, counted from 0, or nothing if no pair fits. The list must be sorted."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is it?",
      list: [
        "Time: O(n). Each sum moves one pointer, and the pointers can only meet once.",
        "Memory: O(1). It only keeps two positions.",
        "If the list is not sorted, sorting it first costs O(n log n), which is then the slowest part.",
        "Trying every pair is O(n²).",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using it on an unsorted list. It can miss a pair that exists.",
        "Writing left <= right. That lets one number pair up with itself.",
        "Moving both pointers after a sum that does not match. That can skip the answer.",
        "Returning positions from the sorted list when the question asks for positions in the original one.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: [
        "Look for sorted data and a question about pairs: a pair with a given sum, the closest pair, or the widest container. Checking whether a word reads the same backwards also uses a pointer at each end.",
        "If the list is unsorted and you need the original positions, a hash table finds a pair in O(n) time without sorting, using O(n) memory.",
      ],
    },
  ],
  keywords: ["pair sum", "two sum", "sorted array", "array"],
  related: [
    { path: "/algorithms/binary-search", why: "Another way to use a sorted list to skip most of the work." },
    { path: "/algorithms/sliding-window", why: "Two markers that move the same way, to study neighbours." },
  ],
};
