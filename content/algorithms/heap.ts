import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Point, Scene, Tone } from "@/lib/scene";
import { bars, count, counters, FLAT, line, listing, node, readNumbers, spot, toItems, type Item } from "../kit";

/** Whether the first value belongs above the second. A heap can have the smallest on top, or the largest. */
export type Above = (a: number, b: number) => boolean;
const smallestOnTop: Above = (a, b) => a < b;

export const parentOf = (place: number) => Math.floor((place - 1) / 2);
const swapped = (items: Item[], a: number, b: number) => items.map((item, i) => (i === a ? items[b] : i === b ? items[a] : item));

/** The real algorithm: swaps an item with its parent until the parent belongs above it. Returns the list after each swap. */
export function rise(items: Item[], place: number, above: Above = smallestOnTop): Item[][] {
  const parent = parentOf(place);
  if (place === 0 || !above(items[place].value, items[parent].value)) return [];
  const next = swapped(items, place, parent);
  return [next, ...rise(next, parent, above)];
}

/** Swaps an item with the better of its children until it belongs above both. Only the first `size` items are in the heap. */
export function sink(items: Item[], place: number, size = items.length, above: Above = smallestOnTop): Item[][] {
  let best = place;
  for (const child of [2 * place + 1, 2 * place + 2]) {
    if (child < size && above(items[child].value, items[best].value)) best = child;
  }
  if (best === place) return [];
  const next = swapped(items, place, best);
  return [next, ...sink(next, best, size, above)];
}

export const PLACES = 7;
const ACROSS = 2.2;
const DOWN = 4.2;
const LEVELS = 3;

/** Where a place of the list hangs in the tree. The first is on top, and each level is filled from the left. */
function hangs(place: number): Point {
  const level = Math.floor(Math.log2(place + 1));
  const [across, wide] = [place + 1 - 2 ** level, 2 ** level];
  return spot(((across + 0.5) / wide - 0.5) * (PLACES + 1) * ACROSS, level * DOWN);
}
const stands = (place: number, down = 0) => spot((place - (PLACES - 1) / 2) * ACROSS, (LEVELS - 1) * DOWN + 4.2 + down);

type Picture = {
  items: Item[];
  /** How many of them still belong to the heap. The others hang loose. */
  size?: number;
  tone?: (place: number) => Tone;
  pointer?: { place: number; text: string };
  tree?: boolean;
};

/** The same numbers twice: as a tree, and in front of it as the list they are stored in. */
export function drawHeap({ items, size = items.length, tone = () => "base", pointer, tree = true }: Picture): Scene {
  const entities: Entity[] = [];
  for (let place = 0; place < PLACES; place++) {
    entities.push({ kind: "label", id: `place${place}`, at: stands(place, 2.3), text: String(place) });
    const item = items[place];
    if (!item) {
      entities.push(node(`free${place}`, stands(place), "", "muted", FLAT));
      continue;
    }
    entities.push(node(`list-${item.id}`, stands(place), String(item.value), tone(place), 0.4));
    if (!tree) continue;
    entities.push(node(item.id, hangs(place), String(item.value), tone(place), place === pointer?.place ? 0.9 : 0.5));
    if (place > 0 && place < size) entities.push(line(items[parentOf(place)].id, item.id));
  }
  if (pointer) {
    const [x, y] = tree ? hangs(pointer.place) : stands(pointer.place);
    entities.push({ kind: "pointer", id: "pointer", at: [x, y, tree ? 0.9 : 0.4], text: pointer.text });
  }
  return { entities };
}

/** Adds an item, and returns the list before and after each swap. */
const add = (items: Item[], item: Item) => [[...items, item], ...rise([...items, item], items.length)];
/** Takes out the first item. The last one comes to the top, and then sinks. */
function take(items: Item[]) {
  const moved = items.length > 1 ? [items.at(-1)!, ...items.slice(1, -1)] : [];
  return moved.length ? [moved, ...sink(moved, 0)] : [moved];
}

const waiting = toItems([3, 8, 5, 14, 9, 12]);
const urgent: Item = { id: "new", value: 2 };
const [atEnd, once, onTop] = add(waiting, urgent);
const [headless, repaired] = take(onTop);
const at = (items: Item[], value: number) => items.findIndex((item) => item.value === value);
/** Marks some places in one colour and leaves the others as they are. */
const mark = (tone: Tone, ...places: number[]) => (place: number): Tone => (places.includes(place) ? tone : "base");
const PARENT = 1;
const levels = (n: number) => Math.floor(Math.log2(n)) + 1;
const sizes = [
  { name: "1K", n: 1e3 },
  { name: "1M", n: 1e6 },
  { name: "1B", n: 1e9 },
];

const steps: Step[] = [
  {
    title: "Who is next?",
    text: "In an emergency room, each patient gets a number. The smaller it is, the more urgent. New patients arrive all the time. Looking through everybody for the smallest is slow, and so is keeping the whole list sorted.",
    scene: drawHeap({ items: waiting, tree: false }),
  },
  {
    title: "Only the top must be right",
    text: "Hang the numbers up as a tree, with one loose rule: nobody is above someone more urgent. So each number is no larger than the two below it. The smallest must then be at the top. This is a heap.",
    callout: { kind: "idea", text: "It is far from sorted, and that is why it is so cheap to keep." },
    scene: drawHeap({ items: waiting, tone: mark("done", 0), pointer: { place: 0, text: "smallest" } }),
  },
  {
    title: "The tree is only a list",
    text: `The levels are filled from the left with no gaps, so the row in front holds it all. Below place ${PARENT} hang the places 2 × ${PARENT} + 1 and 2 × ${PARENT} + 2. No arrows are stored: the way up and down is calculated.`,
    scene: drawHeap({ items: waiting, tone: (place) => (place === PARENT ? "active" : parentOf(place) === PARENT ? "done" : "base"), pointer: { place: PARENT, text: "place 1" } }),
  },
  {
    title: `${urgent.value} comes in, at the end`,
    text: `The next free place is place ${waiting.length}, so ${urgent.value} goes there. Now the rule is broken: ${urgent.value} hangs below ${atEnd[parentOf(waiting.length)].value}, though it is more urgent.`,
    scene: drawHeap({ items: atEnd, tone: mark("active", at(atEnd, urgent.value)), pointer: { place: at(atEnd, urgent.value), text: "new" } }),
    counters: counters({ Swaps: 0 }),
    lines: [0, 1],
  },
  {
    title: "It rises past its parent",
    text: `Swap the two. ${urgent.value} is one level higher. Nothing else in the tree has to be looked at, only the one above.`,
    scene: drawHeap({ items: once, tone: mark("active", at(once, urgent.value)), pointer: { place: at(once, urgent.value), text: "rises" } }),
    counters: counters({ Swaps: 1 }),
    lines: [2],
  },
  {
    title: "And again, up to the top",
    text: `${urgent.value} is smaller than ${waiting[0].value} as well, so swap again. Now nothing is above it, and the rule holds everywhere. ${onTop.length} numbers, and only 2 swaps.`,
    scene: drawHeap({ items: onTop, tone: mark("done", 0), pointer: { place: 0, text: "smallest" } }),
    counters: counters({ Swaps: 2 }),
    lines: [2],
  },
  {
    title: "Take the most urgent",
    text: `${urgent.value} is called in, and the top is empty. Somebody must fill it, and there must be no gap in the row. So the last one, ${headless[0].value}, moves to the top. It rarely belongs there.`,
    scene: drawHeap({ items: headless, tone: mark("active", 0), pointer: { place: 0, text: "from the end" } }),
    counters: counters({ Swaps: 0 }),
    lines: [3, 4],
  },
  {
    title: "It sinks below the smaller child",
    text: `Below ${headless[0].value} hang ${headless[1].value} and ${headless[2].value}. Swap it with the smaller one, ${repaired[0].value}. With ${headless[1].value} it would go wrong, because ${headless[1].value} would then stand above ${repaired[0].value}. Repeat this until nothing smaller hangs below.`,
    scene: drawHeap({ items: repaired, tone: (place) => (place === 0 ? "done" : repaired[place] === headless[0] ? "active" : "base"), pointer: { place: 0, text: "smallest" } }),
    counters: counters({ Swaps: 1 }),
    lines: [5],
  },
  {
    title: "A billion numbers, 30 levels",
    text: "A number only moves up or down one path, never across. Each level holds twice as many as the one above, so even a huge heap is low. Adding and taking need at most one swap for each level.",
    callout: { kind: "cost", text: "Adding and taking are O(log n). Only looking at the smallest is O(1)." },
    scene: { entities: bars(sizes.map(({ name, n }) => ({ name, value: levels(n), label: `${levels(n)} levels` }))) },
  },
  {
    title: "What it cannot do",
    text: "Where is 9? The heap has no idea. It could hang on either side, so you must look at all of it. A heap answers one question well: what is the smallest?",
    callout: { kind: "watch-out", text: "The row of a heap is not sorted. Only its first place is certain." },
    scene: drawHeap({ items: waiting, tone: mark("active", at(waiting, 9)), pointer: { place: at(waiting, 9), text: "9 is here" } }),
  },
  {
    title: "The whole idea",
    text: "Each number stands above larger ones only, so the smallest is on top. New ones start at the end and rise. When the top is taken, the last one replaces it and sinks. All in one row, without gaps.",
    scene: drawHeap({ items: repaired, tone: mark("done", 0), pointer: { place: 0, text: "smallest" } }),
  },
];

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 2, PLACES);
  if (typeof own === "string") return { error: own };
  let heap: Item[] = [];
  const added = toItems(own).map((item, i): Step => {
    const states = add(heap, item);
    const swaps = states.length - 1;
    const parent = heap[parentOf(i)];
    heap = states.at(-1)!;
    const place = heap.indexOf(item);
    return {
      title: i === 0 ? `${item.value} is the first` : `Add ${item.value}`,
      text:
        i === 0
          ? "One number alone is a heap already."
          : swaps === 0
            ? `It goes to place ${i}, below ${parent.value}. That is not larger, so nothing has to move.`
            : `It starts at place ${i}, below ${parent.value}, and rises ${count(swaps, "level")}. ${place === 0 ? "Now it is the smallest of all." : `Above it is ${heap[parentOf(place)].value} now.`}`,
      scene: drawHeap({ items: heap, tone: mark("active", place), pointer: { place, text: "new" } }),
      counters: counters({ Smallest: heap[0].value, Swaps: swaps }),
      lines: i === 0 ? [0, 1] : [0, 1, 2],
    };
  });
  const [first] = heap;
  const states = take(heap);
  const rest = states.at(-1)!;
  const moved = states[0][0];
  const swaps = states.length - 1;
  return {
    steps: [
      ...added,
      {
        title: `Take the smallest: ${first.value}`,
        text: `${moved.value} came from the end to the top, and ${swaps === 0 ? "it can stay there" : `sank ${count(swaps, "level")}`}. Left are ${listing(rest.map((item) => String(item.value)))}, and the next smallest is on top.`,
        scene: drawHeap({ items: rest, tone: mark("done", 0), pointer: { place: 0, text: "smallest" } }),
        counters: counters({ Smallest: rest[0].value, Swaps: swaps }),
        lines: [3, 4, 5],
      },
    ],
  };
};

export const python = `import heapq

heap = [3, 8, 5, 14, 9, 12]
heapq.heapify(heap)         # makes any list a heap
heapq.heappush(heap, 2)     # add
smallest = heapq.heappop(heap)      # take the smallest: 2`;

export const javascript = `class Heap {
  items = [];

  add(value) {
    const { items } = this;
    items.push(value);
    let i = items.length - 1;
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (items[parent] <= items[i]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  take() {
    const { items } = this;
    const smallest = items[0];
    const last = items.pop();
    if (items.length === 0) return smallest;
    items[0] = last;
    let i = 0;
    for (;;) {
      let least = i;
      for (const child of [2 * i + 1, 2 * i + 2]) {
        if (child < items.length && items[child] < items[least]) least = child;
      }
      if (least === i) return smallest;
      [items[least], items[i]] = [items[i], items[least]];
      i = least;
    }
  }
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "heap",
  title: "Heap",
  seoTitle: "Heaps and Priority Queues Explained Visually",
  description:
    "See how a heap always has the smallest number on top: new ones rise, and the last one sinks. Add your own numbers and read the code.",
  intro:
    "A heap is a tree in which no number stands above a smaller one, so the smallest is always on top. It is stored in a plain list. Adding a number or taking the smallest needs O(log n) steps, which makes it the usual way to build a priority queue.",
  code: [
    "add(value):",
    "  put it at the end",
    "  while its parent is larger: swap them",
    "take the smallest:",
    "  take out the top, move the last one there",
    "  while a child is smaller: swap with smallest",
  ],
  steps,
  input: [{ name: "numbers", label: `Your numbers, up to ${PLACES}`, value: "9, 4, 7, 1, 8, 3" }],
  questions: [
    {
      after: "It rises past its parent",
      ask: "2 now hangs below 3. What happens next?",
      options: ["It stays, because it has moved once", "The whole tree is sorted", "It swaps with 3 as well"],
      answer: 2,
      why: "2 is smaller than 3, so it may not hang below it. It goes on until the one above is not larger.",
    },
    {
      after: "Take the most urgent",
      ask: "5 is at the top, and 8 and 3 hang below it. Which one should it swap with?",
      options: ["8, the larger one", "3, the smaller one", "Either of them"],
      answer: 1,
      why: "The one that goes up will stand above the other. So it must be the smaller one.",
    },
  ],
  notes: [
    {
      title: "Heap code",
      paragraphs: ["Python has a heap built in: a normal list, and the functions of heapq. JavaScript has none, so here is a small one."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is each operation?",
      list: [
        "Look at the smallest: O(1).",
        "Add a number, or take the smallest: O(log n).",
        "Make a heap from a whole list: O(n), if you let the parents sink, from the last one to the first.",
        "Find any other number: O(n).",
      ],
    },
    {
      title: "Where heaps are used",
      list: [
        "Priority queues: the most urgent task, or the next event on a clock.",
        "Shortest routes: Dijkstra's algorithm always goes on from the nearest place it knows.",
        "The 10 largest of a million: keep a heap of 10 with the smallest on top, and throw that one out whenever a larger number comes.",
        "Heap sort.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Reading the list as if it were sorted. Only the first place is certain.",
        "Letting a number sink below the larger child. The rule is then broken between the two.",
        "Mixing up the two kinds. A min-heap has the smallest on top, a max-heap the largest. In Python, negate the numbers to get a max-heap.",
        "Confusing it with the memory called the heap, where programs keep their objects. The two only share a name.",
      ],
    },
  ],
  keywords: ["heap", "priority queue", "min-heap", "max-heap", "heapq", "heapify", "binary heap", "tree"],
  related: [
    { path: "/algorithms/dijkstra", why: "Uses a heap to find the nearest place on a map." },
    { path: "/algorithms/heap-sort", why: "Uses a heap to sort a list inside itself." },
    { path: "/algorithms/queue", why: "The fair kind of line, where the first to come is served first." },
  ],
};
