import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, count, counters, looks, readNumbers, type LookName } from "../kit";

type Range = { start: number; end: number };
type Call = Range & { depth: number; sorted: number[] };

/** Merges two sorted lists. This is where all the sorting happens. */
export function merge(left: number[], right: number[]): number[] {
  const merged: number[] = [];
  let [l, r] = [0, 0];
  while (l < left.length && r < right.length) {
    if (left[l] <= right[r]) merged.push(left[l++]);
    else merged.push(right[r++]);
  }
  return [...merged, ...left.slice(l), ...right.slice(r)];
}

/** The real algorithm. It records every call: which part of the list it sorted, and into what order. */
export function mergeSort(numbers: number[], start = 0, depth = 0): Call[] {
  const end = start + numbers.length;
  if (numbers.length <= 1) return [{ start, end, depth, sorted: numbers }];
  const middle = Math.floor(numbers.length / 2);
  const left = mergeSort(numbers.slice(0, middle), start, depth + 1);
  const right = mergeSort(numbers.slice(middle), start + middle, depth + 1);
  return [...left, ...right, { start, end, depth, sorted: merge(left.at(-1)!.sorted, right.at(-1)!.sorted) }];
}

const STEP = 1.2;
const BREAK = 0.65;

type Picture = {
  numbers: number[];
  /** Which number stands at each position. */
  order: number[];
  groups: Range[];
  look?: (position: number) => LookName;
  /** Numbers already moved to the row in front, in order. It starts at the group that begins at `from`. */
  taken?: { from: number; numbers: number[] };
};

function draw({ numbers, order, groups, look = () => "waiting", taken }: Picture): Scene {
  // Every scene is centred, so the row opens and closes around its middle.
  const width = order.length * STEP + (groups.length - 1) * BREAK;
  const x = (i: number, group: number) => i * STEP + group * BREAK - width / 2;
  const rowStart = taken ? x(taken.from, groups.findIndex((group) => group.start === taken.from)) : 0;
  const entities: Entity[] = [];
  groups.forEach(({ start, end }, g) => {
    entities.push({
      kind: "platform",
      id: `group${start}`,
      at: [x(start, g) - 0.2, -0.25],
      size: [(end - start) * STEP + 0.2, 1.5],
    });
    for (let i = start; i < end; i++) {
      const place = taken?.numbers.indexOf(order[i]) ?? -1;
      const { tone, height } = looks[look(i)];
      entities.push({
        kind: "block",
        id: `n${order[i]}`,
        at: place === -1 ? [x(i, g), 0] : [rowStart + place * STEP, 2.4],
        size: [1, 1, place === -1 ? height : 0.9],
        tone: place === -1 ? tone : "done",
        text: String(numbers[order[i]]),
      });
    }
  });
  return { entities };
}

/** Positions after sorting each group, keeping equal numbers in their original order as merge sort does. */
function applySorted(numbers: number[], order: number[], groups: Range[]) {
  return groups.flatMap(({ start, end }) => order.slice(start, end).sort((a, b) => numbers[a] - numbers[b] || a - b));
}

function record(numbers: number[]): Step[] {
  const calls = mergeSort(numbers);
  const deepest = Math.max(...calls.map((call) => call.depth));
  const groupsAt = (depth: number): Range[] =>
    calls
      .filter((call) => call.depth === depth || (call.depth < depth && call.end - call.start === 1))
      .sort((a, b) => a.start - b.start);
  const steps: Step[] = [];
  let order = numbers.map((_, i) => i);

  for (let depth = 1; depth <= deepest; depth++) {
    const groups = groupsAt(depth);
    const last = depth === deepest;
    steps.push({
      title: last ? "One number each" : depth === 1 ? "Split it in half" : "Split again",
      text: last
        ? "Now every group holds a single number. A list of one is already sorted, so there is nothing to do. The splitting is over."
        : depth === 1
          ? "Sorting the whole list is hard, so make the problem smaller. Cut it in half and sort each half on its own."
          : "Each half is still a list to sort, so do the same thing again. Keep cutting until the pieces are trivial.",
      callout:
        depth === 1 && !last
          ? { kind: "idea", text: "Joining two sorted lists is easy. All the splitting is to get there." }
          : undefined,
      scene: draw({ numbers, order, groups }),
      counters: counters({ Groups: groups.length }),
      lines: last ? [1] : [2, 3],
    });
  }

  let explained = false;
  for (let depth = deepest - 1; depth >= 0; depth--) {
    const groups = groupsAt(depth);
    const before = groupsAt(depth + 1);
    const big = groups.find((group) => group.end - group.start >= 3);

    if (big && !explained) {
      explained = true;
      const { end: middle } = before.find((group) => group.start === big.start)!;
      const [a, b] = [numbers[order[big.start]], numbers[order[middle]]];
      const first = a <= b ? big.start : middle;
      const merged = applySorted(numbers, order, [big]);
      steps.push({
        title: `Compare the fronts: ${a} and ${b}`,
        text: `Both groups are sorted, so the smallest number of all must be at the front of one of them. Compare only ${a} and ${b}. ${a === b ? "They are equal, so the left one" : numbers[order[first]]} goes first.`,
        scene: draw({ numbers, order, groups: before, look: (i) => (i === big.start || i === middle ? "active" : "waiting") }),
        lines: [4],
      });
      steps.push({
        title: "Take the smaller, then repeat",
        text: `${numbers[merged[0]]} moves to the new row. Its group now has a new front, so compare again: ${numbers[merged[1]]} goes next. When one group is empty, the rest of the other simply follows.`,
        scene: draw({ numbers, order, groups: before, taken: { from: big.start, numbers: merged.slice(0, 2) } }),
        lines: [4],
      });
    }

    order = applySorted(numbers, order, groups);
    const sizes = Math.max(...groups.map((group) => group.end - group.start));
    steps.push({
      title: depth === 0 ? "One last merge" : sizes === 2 ? "Merge into pairs" : `Merge into groups of ${sizes}`,
      text:
        depth === 0
          ? `Merge the last two groups in the same way, and all ${numbers.length} numbers are in order.`
          : sizes === 2
            ? "Now join the pieces back together. For two single numbers, just put the smaller one first."
            : "Every pair of neighbouring groups is merged the same way. The groups are fewer and longer, and each one is sorted.",
      scene: draw({ numbers, order, groups, look: depth === 0 ? () => "done" : undefined }),
      counters: counters({ Groups: groups.length }),
      lines: [4],
    });
  }
  return steps;
}

const numbers = [38, 12, 45, 7, 29, 51, 16, 23];
const whole = [{ start: 0, end: numbers.length }];
const unsortedOrder = numbers.map((_, i) => i);

const steps: Step[] = [
  {
    title: "Put these in order",
    text: "Here are eight numbers in no order. Swapping neighbours until everything fits works, but it gets very slow for long lists. Merge sort takes a different route.",
    scene: draw({ numbers, order: unsortedOrder, groups: whole }),
    counters: counters({ Groups: 1 }),
  },
  ...record(numbers),
  {
    title: "A million numbers, 20 rounds",
    text: "Each round of merging looks at every number about once. Doubling the list adds only one more round: 8 numbers need 3, a thousand need 10, and a million need 20.",
    callout: { kind: "cost", text: "The time is O(n log n). It also needs a second list to merge into, so O(n) extra memory." },
    scene: {
      entities: bars([
        { name: "8", value: 3, label: "3 rounds" },
        { name: "1K", value: 10, label: "10 rounds" },
        { name: "1M", value: 20, label: "20 rounds" },
      ]),
    },
  },
  {
    title: "The whole idea",
    text: "Cut the list in half until every piece holds one number. Then merge the pieces back in pairs, always taking the smaller front number, until one sorted list is left.",
    scene: draw({ numbers, order: applySorted(numbers, unsortedOrder, whole), groups: whole, look: () => "done" }),
  },
];

const MAX_NUMBERS = 8;

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 2, MAX_NUMBERS);
  if (typeof own === "string") return { error: own };
  return {
    steps: [
      {
        title: "Put your numbers in order",
        text: `You entered ${count(own.length, "number")}. Merge sort does not mind what order they start in.`,
        scene: draw({ numbers: own, order: own.map((_, i) => i), groups: [{ start: 0, end: own.length }] }),
        counters: counters({ Groups: 1 }),
      },
      ...record(own),
    ],
  };
};

export const python = `def merge_sort(numbers):
    if len(numbers) <= 1:
        return numbers
    middle = len(numbers) // 2
    left = merge_sort(numbers[:middle])
    right = merge_sort(numbers[middle:])

    merged = []
    l = r = 0
    while l < len(left) and r < len(right):
        if left[l] <= right[r]:
            merged.append(left[l])
            l += 1
        else:
            merged.append(right[r])
            r += 1
    return merged + left[l:] + right[r:]`;

export const javascript = `function mergeSort(numbers) {
  if (numbers.length <= 1) return numbers;
  const middle = Math.floor(numbers.length / 2);
  const left = mergeSort(numbers.slice(0, middle));
  const right = mergeSort(numbers.slice(middle));

  const merged = [];
  let l = 0;
  let r = 0;
  while (l < left.length && r < right.length) {
    if (left[l] <= right[r]) merged.push(left[l++]);
    else merged.push(right[r++]);
  }
  return [...merged, ...left.slice(l), ...right.slice(r)];
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "merge-sort",
  title: "Merge Sort",
  seoTitle: "Merge Sort Visualization, Step by Step",
  description:
    "See merge sort split a list down to single numbers and merge it back in order. Sort your own numbers, then read the code, speed and mistakes.",
  intro:
    "Merge sort cuts a list in half until every piece holds one number, then merges the pieces back together in order. It takes O(n log n) time, whatever order the list starts in.",
  code: [
    "function sort(list):",
    "  if list has 1 number: return list",
    "  left = sort(first half)",
    "  right = sort(second half)",
    "  return merge(left, right)",
  ],
  steps,
  input: [{ name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "31, 4, 18, 9, 26, 2" }],
  questions: [
    {
      after: "Merge into pairs",
      ask: "You have two sorted groups. How many numbers must you compare to find the smallest of all?",
      options: ["Only the two at the front", "All of them", "Half of them"],
      answer: 0,
      why: "Each group is sorted, so its smallest number stands at the front.",
    },
    {
      after: "One last merge",
      ask: "Eight numbers took 3 rounds of merging. How many rounds do a million take?",
      options: ["About 375,000", "About 1,000", "About 20"],
      answer: 2,
      why: "Twice the numbers need only one more round.",
    },
  ],
  notes: [
    {
      title: "Merge sort code",
      paragraphs: [
        "Both versions return a new sorted list and leave the original alone.",
        "The lesson shows all groups of one size being merged together, because that is easier to follow. The code finishes the whole left half before it starts on the right. The result and the amount of work are the same.",
      ],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is merge sort?",
      list: [
        "Time: O(n log n) in the best, average and worst case.",
        "Memory: O(n) for the lists it merges into.",
        "It is stable: equal items keep their original order. That matters when you sort records by one field after another.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Forgetting the case of an empty list or a single number. The function then calls itself forever.",
        "Forgetting to add what is left when one group runs out during a merge.",
        "Taking the right number when two are equal. The result is still sorted, but the sort is no longer stable.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: [
        "Use merge sort when you need a stable sort, a guaranteed speed, or to sort linked lists or files too big for memory, since it reads its data in order.",
        "For ordinary arrays, your language's built-in sort is the right choice. Python's and most JavaScript engines' built-in sorts are based on the same merging idea.",
      ],
    },
  ],
  keywords: ["sorting", "divide and conquer", "recursion", "n log n", "stable sort"],
  related: [
    { path: "/algorithms/binary-search", why: "Now that the list is sorted, search it in a few looks." },
    { path: "/algorithms/recursion", why: "How a function can call itself, and why it stops." },
    { path: "/algorithms/quick-sort", why: "Also splits and repeats, but needs no second list." },
  ],
};
