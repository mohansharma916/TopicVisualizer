import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { cells, count, counters, listing, pointAt, readNumbers, row, type LookName } from "../kit";

type Part = {
  start: number;
  /** One past the last place. */
  end: number;
  /** How many splits came before this one. */
  round: number;
  /** Which number was the pivot, and the place it came to. */
  pivot: number;
  at: number;
  /** The whole list after each number the walk has looked at, while the pivot still waits at the end. */
  walk: number[][];
  /** This part of the list, after the split. */
  after: number[];
};
type Pick = (start: number, end: number) => number;
const last: Pick = (_, end) => end - 1;

/** The real algorithm. It records every split. Numbers are named by their place in the original list. */
export function quickSort(numbers: number[], pick = last): Part[] {
  const order = numbers.map((_, i) => i);
  const swap = (a: number, b: number) => ([order[a], order[b]] = [order[b], order[a]]);
  const parts: Part[] = [];
  const sort = (start: number, end: number, round: number) => {
    if (start >= end) return;
    swap(pick(start, end), end - 1);
    const pivot = order[end - 1];
    const walk: number[][] = [];
    let at = start;
    for (let i = start; i < end - 1; i++) {
      if (numbers[order[i]] < numbers[pivot]) swap(i, at++);
      walk.push([...order]);
    }
    swap(at, end - 1);
    parts.push({ start, end, round, pivot, at, walk, after: order.slice(start, end) });
    sort(start, at, round + 1);
    sort(at + 1, end, round + 1);
  };
  sort(0, numbers.length, 0);
  return parts;
}

/** The list as it is after each round, if all parts of a round are split at the same time. */
function roundsOf(numbers: number[], parts: Part[]) {
  let order = numbers.map((_, i) => i);
  const placed = new Set<number>();
  return Array.from({ length: Math.max(...parts.map((part) => part.round)) + 1 }, (_, round) => {
    const now = parts.filter((part) => part.round === round);
    order = [...order];
    for (const { start, after, at } of now) {
      order.splice(start, after.length, ...after);
      placed.add(at);
    }
    return { order, placed: new Set(placed), pivots: now.map((part) => numbers[part.pivot]).sort((a, b) => a - b) };
  });
}

/** Numbers at their final place are green, unless `look` says something else. */
const draw = (numbers: number[], order: number[], placed: Set<number>, look: (place: number) => LookName = (place) => (placed.has(place) ? "done" : "waiting"), extra: Entity[] = []): Scene => ({
  entities: [...cells(numbers.length), ...row(numbers, look, order), ...extra],
});

const numbers = [12, 45, 7, 38, 29, 5, 51, 23];
const parts = quickSort(numbers);
const rounds = roundsOf(numbers, parts);
const [first] = parts;
const none = new Set<number>();
const start = numbers.map((_, i) => i);
const LAST = numbers.length - 1;
const PIVOT = numbers[first.pivot];
const inOrder = [...numbers].sort((a, b) => a - b);
const unlucky = quickSort(inOrder);
const unluckyRounds = roundsOf(inOrder, unlucky);
const lucky = quickSort(inOrder, (from, to) => Math.floor((from + to) / 2));
const luckyRounds = roundsOf(inOrder, lucky);
const comparisons = (list: Part[]) => list.reduce((sum, part) => sum + part.walk.length, 0);
/** How the walk looks: the pivot is red, and the smaller ones found so far are green. */
const walking = (smaller: number) => (place: number): LookName => (place === LAST ? "active" : place < smaller ? "done" : "waiting");
const values = (places: number[]) => listing(places.map(String));

const SEEN = 3; // the walk is shown once after this many numbers
const COLLECTED = numbers.slice(0, SEEN).filter((n) => n < PIVOT).length;

const steps: Step[] = [
  {
    title: "Put these in order, without a second list",
    text: "Merge sort needs a second list to merge into. For a very long list that is a lot of memory. Can the numbers sort themselves out inside the one row they already have?",
    scene: draw(numbers, start, none),
  },
  {
    title: `Pick one number: ${PIVOT}`,
    text: `Any number will do. We take the last one, ${PIVOT}, and call it the pivot. We don't sort yet. We only ask each of the others: are you smaller than ${PIVOT}?`,
    scene: draw(numbers, start, none, walking(0), [pointAt("pivot", LAST, "pivot")]),
    lines: [2],
  },
  {
    title: "Collect the smaller ones at the left",
    text: `Walk along the row. 12 is smaller, and is already at the left. 45 is not, so leave it. 7 is smaller, so swap it with 45. Now the first ${COLLECTED} places hold smaller numbers.`,
    scene: draw(numbers, first.walk[SEEN - 1], none, walking(COLLECTED), [pointAt("pivot", LAST, "pivot")]),
    counters: counters({ Compared: SEEN }),
    lines: [3, 4],
  },
  {
    title: "Smaller left, the others right",
    text: `At the end of the walk, ${values(numbers.filter((n) => n < PIVOT))} stand at the left, and everything larger is behind them. Neither side is in order. That does not matter yet.`,
    scene: draw(numbers, first.walk.at(-1)!, none, walking(first.at), [pointAt("pivot", LAST, "pivot")]),
    counters: counters({ Compared: first.walk.length }),
    lines: [3, 4],
  },
  {
    title: "The pivot goes in between",
    text: `Swap ${PIVOT} with the first of the larger ones. Now everything before it is smaller, and everything after it is not. So ${PIVOT} is at its final place, and never moves again.`,
    callout: { kind: "idea", text: "One walk puts one number where it belongs, and cuts the rest in two." },
    scene: draw(numbers, rounds[0].order, rounds[0].placed),
    counters: counters({ Compared: first.walk.length, "At their place": 1 }),
    lines: [5],
  },
  {
    title: "Each side is a smaller list",
    text: `Do the same on both sides. At the left ${rounds[1].pivots[0]} was the last one, at the right ${rounds[1].pivots[1]}. After a walk along each side, both are at their final places too.`,
    scene: draw(numbers, rounds[1].order, rounds[1].placed),
    counters: counters({ "At their place": rounds[1].placed.size }),
    lines: [6],
  },
  {
    title: "Until every part is one number",
    text: `A part with a single number is in order by itself. After ${rounds.length} rounds all ${numbers.length} are at their places. Nothing was ever merged, and no second list was needed.`,
    scene: draw(numbers, rounds.at(-1)!.order, rounds.at(-1)!.placed),
    counters: counters({ "At their place": numbers.length, Rounds: rounds.length }),
    lines: [1],
  },
  {
    title: "Bad luck with the pivot",
    text: `Give it a list that is already in order. The last number is the largest, so nothing goes to its right. Each round places one number and leaves all the others: ${unluckyRounds.length} rounds, and ${comparisons(unlucky)} comparisons.`,
    callout: { kind: "cost", text: "At worst it is as slow as insertion sort: O(n²)." },
    scene: draw(inOrder, unluckyRounds[0].order, unluckyRounds[0].placed),
    counters: counters({ Rounds: unluckyRounds.length, Compared: comparisons(unlucky) }),
  },
  {
    title: "So don't always take the last",
    text: `Take one from the middle, and the same list needs ${luckyRounds.length} rounds. Better still, take one at random. Then no list is a bad one, and you would need bad luck again and again.`,
    callout: { kind: "idea", text: "With a random pivot, expect O(n log n) for every list." },
    scene: draw(inOrder, luckyRounds[0].order, luckyRounds[0].placed),
    counters: counters({ Rounds: luckyRounds.length, Compared: comparisons(lucky) }),
    lines: [2],
  },
  {
    title: "The whole idea",
    text: "Pick a pivot. Bring everything smaller to its left, and put the pivot behind them. It is now at its final place. Do the same on each side, until no part has more than one number.",
    scene: draw(numbers, rounds.at(-1)!.order, rounds.at(-1)!.placed),
  },
];

const MAX_NUMBERS = 8;

export const build: BuildSteps = (input) => {
  const own = readNumbers(input.numbers, 2, MAX_NUMBERS);
  if (typeof own === "string") return { error: own };
  const ownParts = quickSort(own);
  const [split, ...later] = roundsOf(own, ownParts);
  const [{ at, walk }] = ownParts;
  const end = own.length - 1;
  const pivot = own[end];
  return {
    steps: [
      {
        title: `The pivot is ${pivot}`,
        text: `You entered ${count(own.length, "number")}. The last one is the pivot. Each of the others is compared with it.`,
        scene: draw(own, own.map((_, i) => i), none, (place) => (place === end ? "active" : "waiting"), [pointAt("pivot", end, "pivot")]),
        lines: [2],
      },
      {
        title: at === 0 ? `Nothing is smaller than ${pivot}` : `${count(at, "number is", "numbers are")} smaller`,
        text: at === 0 ? "So the left side stays empty, and nothing moves on this walk." : `After the walk ${at === 1 ? "it stands" : "they stand"} at the left. The order among them is still by chance.`,
        scene: draw(own, walk.at(-1)!, none, (place) => (place === end ? "active" : place < at ? "done" : "waiting"), [pointAt("pivot", end, "pivot")]),
        counters: counters({ Compared: walk.length }),
        lines: [3, 4],
      },
      {
        title: `${pivot} goes to place ${at}`,
        text: at === 0 || at === end ? "That is one end of the row, so one side is empty. This is the unlucky case, where only one number is sorted out." : "It stands between the two sides, at its final place.",
        scene: draw(own, split.order, split.placed),
        counters: counters({ "At their place": 1 }),
        lines: [5],
      },
      ...later.map(
        ({ order, placed, pivots }, i): Step => ({
          title: `Round ${i + 2}: ${listing(pivots.map(String))}`,
          text: `${pivots.length === 1 ? "This number was the last of its part, and is" : "These numbers were the last of their parts, and are"} now at the final place.${placed.size === own.length ? " All of them are, so the list is in order." : ""}`,
          scene: draw(own, order, placed),
          counters: counters({ "At their place": placed.size }),
          lines: [6],
        }),
      ),
    ],
  };
};

export const python = `import random

def quick_sort(numbers, start=0, end=None):
    if end is None:
        end = len(numbers) - 1
    if start >= end:
        return
    chosen = random.randint(start, end)     # a random pivot
    numbers[chosen], numbers[end] = numbers[end], numbers[chosen]
    pivot = numbers[end]

    place = start                           # where the next smaller one goes
    for i in range(start, end):
        if numbers[i] < pivot:
            numbers[i], numbers[place] = numbers[place], numbers[i]
            place += 1
    numbers[place], numbers[end] = numbers[end], numbers[place]

    quick_sort(numbers, start, place - 1)
    quick_sort(numbers, place + 1, end)`;

export const javascript = `function quickSort(numbers, start = 0, end = numbers.length - 1) {
  if (start >= end) return;
  const swap = (a, b) => {
    [numbers[a], numbers[b]] = [numbers[b], numbers[a]];
  };
  // A random pivot, brought to the end.
  swap(start + Math.floor(Math.random() * (end - start + 1)), end);
  const pivot = numbers[end];

  let place = start; // where the next smaller one goes
  for (let i = start; i < end; i++) {
    if (numbers[i] < pivot) swap(i, place++);
  }
  swap(place, end);

  quickSort(numbers, start, place - 1);
  quickSort(numbers, place + 1, end);
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "quick-sort",
  title: "Quick Sort",
  seoTitle: "Quick Sort Visualization: Pivot and Partition",
  description:
    "Watch quick sort pick a pivot, split the list around it and sort each side in place. See the unlucky case, try your own numbers, read the code.",
  intro:
    "Quick sort picks one number, the pivot, and brings everything smaller to its left. The pivot is then at its final place, and each side is sorted the same way. It needs no second list, and takes O(n log n) time on average.",
  code: [
    "function sort(part):",
    "  if part has fewer than 2 numbers: return",
    "  pivot = last number of the part",
    "  for each other number, from the left:",
    "    if smaller: swap it to the left side",
    "  swap the pivot in behind the smaller ones",
    "  sort(left of pivot), sort(right of pivot)",
  ],
  steps,
  input: [{ name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "31, 4, 18, 9, 26, 15" }],
  questions: [
    {
      after: "Smaller left, the others right",
      ask: `Where does the pivot ${PIVOT} belong now?`,
      options: ["At the very front", "Behind the smaller ones", "It stays at the end"],
      answer: 1,
      why: "Everything smaller comes before it and everything else after it. That is its place in the sorted list.",
    },
    {
      after: "Until every part is one number",
      ask: "The list is already in order, and the pivot is always the last number. What happens?",
      options: ["It finishes at once", "It takes the usual time", "It is as slow as it can be"],
      answer: 2,
      why: "The last number is the largest, so one side is always empty, and each round sorts out a single number.",
    },
  ],
  notes: [
    {
      title: "Quick sort code",
      paragraphs: [
        "Both versions sort the list itself, and choose the pivot at random.",
        "The lesson shows all parts of one round being split together, because that is easier to follow. The code finishes the left side before it starts on the right.",
      ],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is quick sort?",
      list: [
        "Average: O(n log n). In practice it is often faster than merge sort, because it works inside one row and reads its neighbours in order.",
        "Worst case: O(n²), if the pivot is nearly always the smallest or largest number. A random pivot makes that very unlikely.",
        "Memory: O(log n) on average, for the calls that are waiting.",
        "It is not stable: equal numbers can change their order.",
      ],
    },
    {
      title: "Quick sort or merge sort?",
      paragraphs: [
        "Quick sort saves memory. Merge sort guarantees its speed and keeps equal items in order.",
        "Many languages use a mixture: quick sort to begin with, heap sort if the splits go badly, and insertion sort for short pieces. This is called introsort.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Always taking the first or last number as the pivot. Lists that are already sorted are common, and they are the worst case.",
        "Sorting the pivot again with one of the sides. With a side that never gets shorter, the function calls itself forever.",
        "Many equal numbers. This version then puts them all on one side and becomes slow. Splitting into three groups, smaller, equal and larger, helps.",
      ],
    },
  ],
  keywords: ["sorting", "quicksort", "pivot", "partition", "divide and conquer", "in place", "introsort", "recursion"],
  related: [
    { path: "/algorithms/merge-sort", why: "Splits without looking, and does its work when it joins." },
    { path: "/algorithms/insertion-sort", why: "Slower for long lists, and quicker for the short pieces." },
  ],
};
