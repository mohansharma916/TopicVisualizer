import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Tone } from "@/lib/scene";
import { count, counters, readNumbers, toItems, type Item } from "../kit";
import { drawHeap, parentOf, PLACES, sink, type Above } from "./heap";

const largestOnTop: Above = (a, b) => a > b;

type Event = {
  kind: "sink" | "swap";
  /** The number that sinks, or the one that reached its final place. */
  item: Item;
  items: Item[];
  /** How many numbers still belong to the heap. */
  size: number;
  /** How many levels it sank. */
  levels: number;
};

/** The real algorithm. First it records how each parent sinks, then each swap to the end and the repair after it. */
export function heapSort(start: Item[]): Event[] {
  const events: Event[] = [];
  let items = start;
  const repair = (place: number, size: number) => {
    const states = sink(items, place, size, largestOnTop);
    const item = items[place];
    items = states.at(-1) ?? items;
    events.push({ kind: "sink", item, items, size, levels: states.length });
  };
  for (let place = parentOf(start.length - 1); place >= 0; place--) repair(place, start.length);
  for (let size = start.length - 1; size > 0; size--) {
    const item = items[0];
    items = [items[size], ...items.slice(1, size), item, ...items.slice(size + 1)];
    events.push({ kind: "swap", item, items, size, levels: 0 });
    if (size > 1) repair(0, size);
  }
  return events;
}

const swapsIn = (events: Event[]) => events.reduce((sum, event) => sum + (event.kind === "swap" ? 1 : event.levels), 0);

/** Sorted numbers are green. One number in the heap can be marked. */
function draw({ items, size }: Pick<Event, "items" | "size">, marked?: Item, text?: string) {
  const place = marked ? items.indexOf(marked) : -1;
  const tone = (at: number): Tone => (at >= size ? "done" : at === place ? "active" : "base");
  return drawHeap({ items, size, tone, pointer: marked && text ? { place, text } : undefined });
}

const items = toItems([12, 31, 7, 45, 23, 38, 16]);
const events = heapSort(items);
const [third, second, top, away, repaired] = events;
const twice = events[6];
const end = { items: events.at(-1)!.items, size: 0 };
const all = { items, size: items.length };
const swaps = swapsIn(events);

const steps: Step[] = [
  {
    title: "Always take the largest",
    text: "Here is a simple way to sort: find the largest number and put it at the end. Then find the largest of the rest, and so on. But each search reads the whole row. Who can find the largest faster?",
    scene: drawHeap({ items, tree: false }),
  },
  {
    title: "The row is already a tree",
    text: "A heap does that, and it needs no extra memory, because its tree is only a way to look at a row. Below place 0 hang places 1 and 2, and so on. We want the largest on top, but nothing is in order yet.",
    scene: draw(all),
    counters: counters({ Swaps: 0 }),
  },
  {
    title: "Begin with the last parent",
    text: `The lowest numbers have nothing below them, so they are fine. The last one that does is ${third.item.value}, with 38 and 16 below. Both are larger, so ${third.item.value} sinks below the larger one, 38.`,
    scene: draw(third, third.item, "sinks"),
    counters: counters({ Swaps: swapsIn(events.slice(0, 1)) }),
    lines: [0, 1],
  },
  {
    title: "Then the parent before it",
    text: `${second.item.value} has 45 and 23 below it. 45 is larger, so the two swap. Now both small trees have their largest number on top.`,
    scene: draw(second, second.item, "sinks"),
    counters: counters({ Swaps: swapsIn(events.slice(0, 2)) }),
    lines: [0, 1],
  },
  {
    title: "The top sinks last",
    text: `${top.item.value} sinks below 45, and then below 31. It moved ${count(top.levels, "level")}, always along the larger child. The whole row is a heap now, and the largest number of all is on top.`,
    callout: { kind: "idea", text: "Most numbers hang low and sink only a little, so making the heap takes just O(n)." },
    scene: draw(top, top.item, "sank twice"),
    counters: counters({ Swaps: swapsIn(events.slice(0, 3)) }),
    lines: [0, 1],
  },
  {
    title: "The largest goes to the end",
    text: `Swap ${away.item.value} with the last number, ${away.items[0].value}. ${away.item.value} is at its final place, and no longer belongs to the heap. That now ends one place earlier.`,
    scene: draw(away, away.items[0], "too small"),
    counters: counters({ Swaps: swapsIn(events.slice(0, 4)), Sorted: 1 }),
    lines: [2, 3, 4],
  },
  {
    title: "Repair the top",
    text: `${repaired.item.value} is too small for the top, so it sinks. Only one path is touched, and the next largest, ${repaired.items[0].value}, comes up. No search through the whole row.`,
    scene: draw(repaired, repaired.item, "sinks"),
    counters: counters({ Swaps: swapsIn(events.slice(0, 5)), Sorted: 1 }),
    lines: [5],
  },
  {
    title: "Once more: swap, then repair",
    text: `${events[5].item.value} goes to the end, just before 45. The number that came up for it sinks, and ${twice.items[0].value} is on top. The green part grows from the right, and the heap gets smaller.`,
    scene: draw(twice, twice.item, "sinks"),
    counters: counters({ Swaps: swapsIn(events.slice(0, 7)), Sorted: 2 }),
    lines: [2, 3, 4, 5],
  },
  {
    title: "Until the heap is empty",
    text: `The last number left is the smallest, and it is already at place 0. All ${items.length} are in order after ${swaps} swaps, and the row never needed a helper.`,
    scene: draw(end),
    counters: counters({ Swaps: swaps, Sorted: items.length }),
    lines: [2],
  },
  {
    title: "Never bad, rarely the fastest",
    text: "Each number costs one path down the tree, so there is no unlucky order. But it jumps about in memory, and processors are quicker with neighbours. So quick sort usually wins.",
    callout: { kind: "cost", text: "O(n log n) always, with O(1) extra memory. Equal numbers can change their order." },
    scene: draw(all),
  },
  {
    title: "The whole idea",
    text: "Turn the row into a heap with the largest on top. Swap the top to the end, make the heap one shorter, and let the new top sink. Repeat until one number is left.",
    scene: draw(end),
  },
];

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 2, PLACES);
  if (typeof own === "string") return { error: own };
  const start = toItems(own);
  const record = heapSort(start);
  const parents = parentOf(own.length - 1) + 1;
  const making = record.slice(0, parents).map((event, i): Step => {
    const { item, items: now, levels } = event;
    return {
      title: levels === 0 ? `${item.value} can stay` : `${item.value} sinks ${count(levels, "level")}`,
      text: levels === 0 ? "Nothing larger hangs below it." : "Each time, it swaps with the larger of the two below it.",
      scene: draw({ items: now, size: own.length }, item, levels === 0 ? "stays" : "sinks"),
      counters: counters({ Swaps: swapsIn(record.slice(0, i + 1)) }),
      lines: [0, 1],
    };
  });
  // Each swap to the end is shown together with the repair that follows it.
  const taking = record.slice(parents).flatMap((event, i, rest): Step[] => {
    if (event.kind === "sink") return [];
    const repair = rest[i + 1];
    const { items: now } = repair ?? event;
    const isLast = !repair;
    return [
      {
        title: `${event.item.value} goes to place ${event.size}`,
        text: isLast ? "One number is left, and it is the smallest. The row is in order." : `${repair.item.value} came to the top for it${repair.levels ? ` and sank ${count(repair.levels, "level")}` : ", and can stay there"}. ${now[0].value} is the largest one left.`,
        scene: draw({ items: now, size: isLast ? 0 : event.size }),
        counters: counters({ Swaps: swapsIn(record.slice(0, parents + i + 2)), Sorted: isLast ? own.length : own.length - event.size }),
        lines: [2, 3, 4, 5],
      },
    ];
  });
  return {
    steps: [
      {
        title: "Your row, seen as a tree",
        text: `You entered ${count(own.length, "number")}. First they become a heap: each parent sinks as far as it must, from the last one to the top.`,
        scene: draw({ items: start, size: own.length }),
        counters: counters({ Swaps: 0 }),
      },
      ...making,
      ...taking,
    ],
  };
};

export const python = `def heap_sort(numbers):
    def sink(place, size):
        while True:
            largest = place
            for child in (2 * place + 1, 2 * place + 2):
                if child < size and numbers[child] > numbers[largest]:
                    largest = child
            if largest == place:
                return
            numbers[place], numbers[largest] = numbers[largest], numbers[place]
            place = largest

    n = len(numbers)
    for place in range(n // 2 - 1, -1, -1):     # make the heap
        sink(place, n)
    for end in range(n - 1, 0, -1):             # largest to the end
        numbers[0], numbers[end] = numbers[end], numbers[0]
        sink(0, end)`;

export const javascript = `function heapSort(numbers) {
  const swap = (a, b) => {
    [numbers[a], numbers[b]] = [numbers[b], numbers[a]];
  };
  const sink = (place, size) => {
    for (;;) {
      let largest = place;
      for (const child of [2 * place + 1, 2 * place + 2]) {
        if (child < size && numbers[child] > numbers[largest]) largest = child;
      }
      if (largest === place) return;
      swap(place, largest);
      place = largest;
    }
  };

  const n = numbers.length;
  for (let place = Math.floor(n / 2) - 1; place >= 0; place--) {
    sink(place, n); // make the heap
  }
  for (let end = n - 1; end > 0; end--) {
    swap(0, end); // largest to the end
    sink(0, end);
  }
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "heap-sort",
  title: "Heap Sort",
  seoTitle: "Heap Sort Visualization, Step by Step",
  description:
    "Watch heap sort turn a list into a heap, then move the largest number to the end again and again. Sort your own numbers and read the code.",
  intro:
    "Heap sort arranges a list as a heap with the largest number on top, swaps the top to the end, and repairs the heap. It repeats this until everything is in order. It always takes O(n log n) time, and needs no second list.",
  code: [
    "for each parent, from the last to the first:",
    "  let it sink",
    "while the heap has more than 1 number:",
    "  swap the top with the last number",
    "  the heap now ends one place earlier",
    "  let the new top sink",
  ],
  steps,
  input: [{ name: "numbers", label: `Your numbers, up to ${PLACES}`, value: "14, 3, 27, 9, 20, 6" }],
  questions: [
    {
      after: "The top sinks last",
      ask: "The largest number is on top. Where does it belong in the sorted row?",
      options: ["At the end", "At the front, where it is", "In the middle"],
      answer: 0,
      why: "The row should rise from left to right, so the largest comes last. It swaps with the number that stands there.",
    },
    {
      after: "The largest goes to the end",
      ask: "16 is on top now, and does not belong there. How much of the heap must be looked at to repair it?",
      options: ["All of it", "Nothing, it is sorted", "One path down"],
      answer: 2,
      why: "16 swaps with its larger child until nothing larger is below it. The other branches are still in order.",
    },
  ],
  notes: [
    {
      title: "Heap sort code",
      paragraphs: ["Both versions sort the list itself. The children of place i are at 2i + 1 and 2i + 2, so no tree is ever built."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is heap sort?",
      list: [
        "Making the heap: O(n).",
        "Taking all numbers out: O(n log n), so that is the total too, in the average and the worst case.",
        "Memory: O(1).",
        "It is not stable: equal numbers can change their order.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: [
        "It is the safe choice when memory is short and a slow case is not allowed. Many built-in sorts begin with quick sort and change to heap sort when the splits go badly.",
        "If you only want the 10 smallest numbers, stop after 10: a heap gives them without sorting the rest.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using a heap with the smallest on top. The largest must be on top, because its place at the end is the one that becomes free.",
        "Making the heap from the top down with sinking. Start at the last parent, so that everything below is already in order.",
        "Forgetting that the heap gets shorter, and letting numbers sink into the sorted part.",
      ],
    },
  ],
  keywords: ["sorting", "heapsort", "max-heap", "heapify", "in place", "selection sort", "introsort"],
  related: [
    { path: "/algorithms/heap", why: "How numbers rise and sink, one step at a time." },
    { path: "/algorithms/quick-sort", why: "Also sorts inside the list, and is usually quicker." },
  ],
};
