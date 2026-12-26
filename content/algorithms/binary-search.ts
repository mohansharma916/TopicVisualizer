import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { bars, count, counters, GAP, pointAt, readNumber, readNumbers, row, sorted, strip, type LookName } from "../kit";

type Event = { low: number; high: number; middle: number; looks: number } & (
  | { kind: "look" | "found" | "missing" }
  | { kind: "narrow"; side: "left" | "right" }
);

/** The real algorithm. It records what it does, and the lesson draws that record. */
export function search(numbers: number[], target: number): Event[] {
  const events: Event[] = [];
  let low = 0;
  let high = numbers.length - 1;
  let looks = 0;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    looks++;
    if (numbers[middle] === target) {
      events.push({ kind: "found", low, high, middle, looks });
      return events;
    }
    events.push({ kind: "look", low, high, middle, looks });
    const side = numbers[middle] < target ? "left" : "right";
    if (side === "left") low = middle + 1;
    else high = middle - 1;
    if (low <= high) events.push({ kind: "narrow", side, low, high, middle, looks });
    else events.push({ kind: "missing", low, high, middle, looks });
  }
  return events;
}

type Picture = {
  low: number;
  high: number;
  pointer?: { at: number; text: string };
  found?: boolean;
  bounds?: boolean;
  /** Which number stands at each position, if not the sorted order. */
  order?: number[];
  /** Position of a ruled-out number to mark in red. */
  lost?: number;
};

function draw(numbers: number[], { low, high, pointer, found, bounds, order, lost }: Picture): Scene {
  const look = (i: number): LookName => {
    if (i === lost) return "lost";
    if (i < low || i > high) return "out";
    if (i !== pointer?.at) return "waiting";
    return found ? "done" : "active";
  };
  const scene: Scene = { entities: row(numbers, look, order), focus: numbers.map((_, i) => `n${i}`) };
  if (low <= high) {
    scene.entities.push(strip(low, high));
    if (bounds) {
      scene.entities.push({ kind: "label", id: "low", at: [low * GAP + 0.5, 1.85], text: "low" });
      scene.entities.push({ kind: "label", id: "high", at: [high * GAP + 0.5, low === high ? 2.75 : 1.85], text: "high" });
    }
  }
  if (pointer) scene.entities.push(pointAt("pointer", pointer.at, pointer.text, look(pointer.at)));
  return scene;
}

function record(numbers: number[], target: number): Step[] {
  return search(numbers, target).map((event): Step => {
    const { low, high, middle, looks } = event;
    const value = numbers[middle];
    const left = Math.max(0, high - low + 1);
    const base = {
      counters: counters({ Looks: looks, "Still possible": event.kind === "found" ? 1 : left, low, middle, high }),
      scene: draw(numbers, {
        low,
        high,
        bounds: true,
        pointer: { at: middle, text: event.kind === "found" ? "found" : "middle" },
        found: event.kind === "found",
      }),
    };
    switch (event.kind) {
      case "look":
        return {
          ...base,
          title: looks === 1 ? "Look in the middle" : `Look ${looks}: the new middle`,
          text:
            looks === 1
              ? `Start halfway along. The middle number is ${value}, not ${target}. But the list is sorted, so this one look tells you about every other number too.`
              : `The middle of what is left is ${value}. That is ${value < target ? "smaller" : "bigger"} than ${target}, so we know which way to go.`,
          callout:
            looks === 1
              ? { kind: "idea", text: "Smaller numbers are all on the left. Bigger ones are all on the right." }
              : undefined,
          lines: [3],
        };
      case "narrow":
        return {
          ...base,
          title: `${value} is too ${event.side === "left" ? "small" : "big"}`,
          text:
            event.side === "left"
              ? `${target} is bigger than ${value}, so it cannot be ${value} or anything to its left. Move low to just after the middle. ${count(left, "number")} left.`
              : `${target} is smaller than ${value}, so it cannot be ${value} or anything to its right. Move high to just before the middle. ${count(left, "number")} left.`,
          lines: [event.side === "left" ? 5 : 6],
        };
      case "found": {
        const oneByOne = numbers.indexOf(target) + 1;
        return {
          ...base,
          title: `Found ${target} in ${count(looks, "look")}`,
          text: `The middle number is ${target}, so the search stops here. Checking from the left would have taken ${count(oneByOne, "look")}.`,
          lines: [4],
        };
      }
      case "missing":
        return {
          ...base,
          title: `${target} is not here`,
          text: `${value} was the last number it could have been. low has passed high, so there is nowhere left to look, and it took only ${count(looks, "look")} to be sure.`,
          lines: [7],
        };
    }
  });
}

const numbers = [3, 8, 12, 17, 23, 31, 42, 56, 68];
const target = 31;
const last = numbers.length - 1;
const position = numbers.indexOf(target);

const steps: Step[] = [
  {
    title: `Is ${target} in this list?`,
    text: `Here are nine numbers, sorted from small to large. You want to know whether ${target} is one of them, and where. You can only look at one number at a time.`,
    scene: draw(numbers, { low: 0, high: last }),
    counters: counters({ Looks: 0 }),
  },
  {
    title: "One by one is slow",
    text: `You could start at the left and check every number. Here that takes ${position + 1} looks. With a million numbers it could take a million.`,
    scene: draw(numbers, { low: position, high: last, found: true, pointer: { at: position, text: `look ${position + 1}` } }),
    counters: counters({ Looks: position + 1 }),
  },
  ...record(numbers, target),
  {
    title: "It only works on a sorted list",
    text: "Swap just two numbers, 8 and 31, and the same search fails. 31 is bigger than the middle number, 23, so the left half is thrown away with 31 still in it.",
    callout: { kind: "watch-out", text: "Binary search gives no warning when a list is out of order. It just gives a wrong answer." },
    scene: draw(numbers, {
      order: [0, 5, 2, 3, 4, 1, 6, 7, 8],
      low: 5,
      high: last,
      lost: 1,
      pointer: { at: 1, text: "31 is here" },
    }),
    lines: [5],
  },
  {
    title: "A billion numbers, 30 looks",
    text: "Doubling the list adds only one more look. Ten numbers need at most 4 looks, a thousand need 10, a million need 20, and a billion need 30.",
    callout: { kind: "cost", text: "The time grows with log n, written O(log n)." },
    scene: {
      entities: bars([
        { name: "10", value: 4, label: "4 looks" },
        { name: "1K", value: 10, label: "10 looks" },
        { name: "1M", value: 20, label: "20 looks" },
        { name: "1B", value: 30, label: "30 looks" },
      ]),
    },
  },
  {
    title: "The whole idea",
    text: "Keep the list sorted. Look in the middle. Throw away the half that cannot hold your number, then do it again until you find it or nothing is left.",
    scene: draw(numbers, { low: position, high: position, found: true, pointer: { at: position, text: "found" } }),
  },
];

const MAX_NUMBERS = 10;

export const build: BuildSteps = (values) => {
  const given = readNumbers(values.numbers, 2, MAX_NUMBERS);
  if (typeof given === "string") return { error: given };
  const goal = readNumber(values.target, "The number to find");
  if (typeof goal === "string") return { error: goal };
  const { numbers: own, wasSorted } = sorted(given);
  return {
    steps: [
      {
        title: `Is ${goal} in your list?`,
        text: `${wasSorted ? "Your list is already sorted, so it is ready to search." : "Binary search needs a sorted list, so your numbers have been put in order first."} There are ${own.length} of them.`,
        scene: draw(own, { low: 0, high: own.length - 1 }),
        counters: counters({ Looks: 0 }),
      },
      ...record(own, goal),
    ],
  };
};

export const python = `def binary_search(numbers, target):
    low, high = 0, len(numbers) - 1
    while low <= high:
        middle = (low + high) // 2
        if numbers[middle] == target:
            return middle
        if numbers[middle] < target:
            low = middle + 1
        else:
            high = middle - 1
    return -1`;

export const javascript = `function binarySearch(numbers, target) {
  let low = 0;
  let high = numbers.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (numbers[middle] === target) return middle;
    if (numbers[middle] < target) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "binary-search",
  title: "Binary Search",
  seoTitle: "Binary Search Visualization, Step by Step",
  description:
    "See how binary search works, one animated step at a time. Try it on your own numbers, then read the code, the speed and the common mistakes.",
  intro:
    "Binary search finds a value in a sorted list by looking at the middle and throwing away the half that cannot contain it. It repeats until it finds the value or nothing is left.",
  code: [
    "low = first position",
    "high = last position",
    "while low <= high:",
    "  middle = halfway from low to high",
    "  if numbers[middle] is target: return middle",
    "  if numbers[middle] < target: low = middle + 1",
    "  else: high = middle - 1",
    'return "not found"',
  ],
  steps,
  input: [
    { name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "5, 14, 9, 27, 40, 33, 61" },
    { name: "target", label: "Number to find", value: "40" },
  ],
  questions: [
    {
      after: "Look in the middle",
      ask: "31 is bigger than 23. What can you ignore from now on?",
      options: ["Everything up to 23", "Everything after 23", "Only 23 itself"],
      answer: 0,
      why: "The list is sorted, so everything to the left of 23 is even smaller.",
    },
    {
      after: "It only works on a sorted list",
      ask: "Ten numbers need at most 4 looks. How many do a billion numbers need?",
      options: ["About 400 million", "About 30", "About 30,000"],
      answer: 1,
      why: "Each look halves what is left, and you can halve a billion only about 30 times.",
    },
  ],
  notes: [
    {
      title: "Binary search code",
      paragraphs: ["Both versions return the position of the target, counted from 0, or -1 if it is not in the list."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is binary search?",
      list: [
        "Worst case: O(log n). A list of n numbers needs at most about log₂ n + 1 looks.",
        "Best case: O(1), when the first middle number is the one you want.",
        "Memory: O(1). It only keeps track of low, high and middle.",
        "Sorting first costs O(n log n), so for a single search of an unsorted list, checking one by one is faster.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Searching a list that is not sorted. The answer can be wrong with no error.",
        "Writing low < high instead of low <= high in the loop above. It then skips the last number left.",
        "Setting low = middle instead of middle + 1. The search can get stuck and never finish.",
        "In languages with fixed-size integers, such as Java and C++, low + high can overflow on huge lists. Use low + (high - low) / 2.",
        "Expecting the first copy when the list has duplicates. This version may return any of them.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: [
        "Use binary search when the data is already sorted, or when you will search it many times, and you can jump straight to any position, as in an array.",
        "It is a poor fit for linked lists, where reaching the middle means walking there. If you only ever check for exact matches, a hash table is usually faster.",
      ],
    },
  ],
  keywords: ["find", "sorted array", "log n", "divide"],
  related: [
    { path: "/algorithms/merge-sort", why: "Binary search needs a sorted list. This is one way to get it." },
    { path: "/algorithms/binary-tree-traversal", why: "The same halving idea, built into the shape of the data." },
  ],
};
