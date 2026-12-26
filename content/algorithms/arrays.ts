import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { cells, count, counters, GAP, looks, pointAt, positions, readNumber, readNumbers, type LookName } from "../kit";

/** A number that keeps its identity while it moves from place to place. */
type Item = { id: string; value: number };
type Shift = { items: (Item | null)[]; moves: number };

/** Makes room at a position, one move at a time from the back, and records each move. The array needs one free place at its end. */
export function makeRoom(items: Item[], position: number): Shift[] {
  const places: (Item | null)[] = [...items, null];
  const record: Shift[] = [];
  for (let i = items.length; i > position; i--) {
    places[i] = places[i - 1];
    places[i - 1] = null;
    record.push({ items: [...places], moves: items.length - i + 1 });
  }
  return record;
}

/** Closes the gap at a position, one move at a time from the front. */
export function closeGap(items: Item[], position: number): Shift[] {
  const places: (Item | null)[] = items.map((item, i) => (i === position ? null : item));
  const record: Shift[] = [];
  for (let i = position; i < items.length - 1; i++) {
    places[i] = places[i + 1];
    places[i + 1] = null;
    record.push({ items: [...places], moves: i - position + 1 });
  }
  return record;
}

type Picture = { items: (Item | null)[]; places: number; look?: (item: Item, position: number) => LookName; waiting?: { item: Item; at: number }; extra?: Entity[] };

function draw({ items, places, look = () => "waiting", waiting, extra = [] }: Picture): Scene {
  const block = (item: Item, x: number, y: number, name: LookName): Entity => {
    const { tone, height } = looks[name];
    return { kind: "block", id: item.id, at: [x, y], size: [1, 1, height], tone, text: String(item.value) };
  };
  return {
    entities: [
      ...cells(places),
      ...positions(places),
      ...items.flatMap((item, i) => (item ? [block(item, i * GAP, 0, look(item, i))] : [])),
      ...(waiting ? [block(waiting.item, waiting.at * GAP, -2.4, "active")] : []),
      ...extra,
    ],
  };
}

const label = (values: number[]): Item[] => values.map((value, i) => ({ id: `n${i}`, value }));
const START = 1000;
const SIZE = 8;

const items = label([14, 27, 5, 38, 9, 21]);
const PLACES = 7;
const added: Item = { id: "new", value: 50 };
const room = makeRoom(items, 2).at(-1)!;
const inserted = room.items.map((item) => item ?? added);
const removed = closeGap(inserted, 1).at(-1)!;
const shorter = removed.items.filter((item) => item !== null);
const ended = [...shorter, { id: "end", value: 66 }];
const grown = [...ended, { id: "grown", value: 72 }];

const steps: Step[] = [
  {
    title: "Get the number at place 4",
    text: "An array is a row of values. Each place has a number, called an index, and counting starts at 0. You want the value at place 4. Do you have to walk past the others to reach it?",
    scene: draw({ items, places: PLACES }),
  },
  {
    title: "Side by side, all the same size",
    text: `The values stand next to each other in memory, and each takes the same space. Say the row starts at address ${START}, and each value takes ${SIZE} bytes. Then place 1 is at ${START + SIZE}, place 2 at ${START + 2 * SIZE}, and so on.`,
    scene: draw({ items, places: PLACES, extra: [pointAt("address", 0, String(START), "waiting"), pointAt("address2", 1, String(START + SIZE), "waiting"), pointAt("address3", 2, String(START + 2 * SIZE), "waiting")] }),
    lines: [0],
  },
  {
    title: "Calculate, don't search",
    text: `Place 4 is at ${START} + 4 × ${SIZE} = ${START + 4 * SIZE}. The computer goes straight there and reads ${items[4].value}. One calculation, whether the array has six values or six million.`,
    callout: { kind: "idea", text: "Reading or changing any place takes the same short time: O(1)." },
    scene: draw({ items, places: PLACES, look: (_, i) => (i === 4 ? "active" : "waiting"), extra: [pointAt("address", 4, String(START + 4 * SIZE))] }),
    counters: counters({ Steps: 1 }),
    lines: [0],
  },
  {
    title: `Now put ${added.value} at place 2`,
    text: `There is a free place at the end, but you want ${added.value} at place 2, between ${items[1].value} and ${items[2].value}. Place 2 is taken, and an array cannot have places in between.`,
    scene: draw({ items, places: PLACES, waiting: { item: added, at: 2 } }),
    counters: counters({ Moves: 0 }),
    lines: [1],
  },
  {
    title: "First, make room",
    text: `Everything from place 2 on must move one place to the right. The last value goes first, so that nothing is overwritten. That is ${count(room.moves, "move")}.`,
    scene: draw({ items: room.items, places: PLACES, waiting: { item: added, at: 2 }, look: (_, i) => (i > 2 ? "done" : "waiting") }),
    counters: counters({ Moves: room.moves }),
    lines: [2, 3],
  },
  {
    title: "Then put it in",
    text: `Now place 2 is free, and ${added.value} goes in. In an array of a million values, inserting at the start would move all million of them.`,
    callout: { kind: "cost", text: "Inserting takes O(n): on average, half of the values must move." },
    scene: draw({ items: inserted, places: PLACES, look: (item) => (item === added ? "active" : "waiting") }),
    counters: counters({ Moves: room.moves }),
    lines: [4],
  },
  {
    title: "Removing leaves a gap to close",
    text: `Take out ${inserted[1].value} at place 1. The values after it all move one place to the left, so that the row has no hole. That is ${count(removed.moves, "move")} this time.`,
    scene: draw({ items: removed.items, places: PLACES, look: (_, i) => (i >= 1 ? "done" : "waiting") }),
    counters: counters({ Moves: removed.moves }),
  },
  {
    title: "The end is the easy place",
    text: `Adding ${ended.at(-1)!.value} at the end moves nothing. The next free place is known, so the value just goes there. Removing the last value is just as easy.`,
    scene: draw({ items: ended, places: PLACES, look: (item) => (item.id === "end" ? "active" : "waiting") }),
    counters: counters({ Moves: 0 }),
  },
  {
    title: "What if the array is full?",
    text: "There is no free place left, and the memory after it may belong to something else. So the program gets a new row, twice as long, copies everything over, and then adds the value.",
    callout: { kind: "cost", text: "That one step is slow, but it is rare. Averaged over many additions, each is still O(1)." },
    scene: draw({ items: grown, places: PLACES * 2, look: (item) => (item.id === "grown" ? "active" : "waiting") }),
    counters: counters({ Places: PLACES * 2, Copied: ended.length }),
  },
  {
    title: "The whole idea",
    text: "Values stand side by side, so the computer can calculate where any of them is. That makes reading instant. It also means there are no gaps, so putting something in the middle moves everything after it.",
    scene: draw({ items: ended, places: PLACES }),
  },
];

const MAX_NUMBERS = 7;

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 1, MAX_NUMBERS);
  if (typeof own === "string") return { error: own };
  const value = readNumber(values.value, "The new number");
  if (typeof value === "string") return { error: value };
  const position = readNumber(values.position, "The place", 0, own.length);
  if (typeof position === "string") return { error: position };
  const [ownItems, item] = [label(own), { id: "new", value }];
  const shifts = makeRoom(ownItems, position);
  const places = own.length + 1;
  const last = shifts.at(-1) ?? { items: [...ownItems, null], moves: 0 };
  return {
    steps: [
      {
        title: `Put ${value} at place ${position}`,
        text: position === own.length ? "That is the free place at the end, so nothing is in the way." : `${own[position]} is there now. It and everything after it must move first.`,
        scene: draw({ items: ownItems, places, waiting: { item, at: position } }),
        counters: counters({ Moves: 0 }),
        lines: [1],
      },
      ...shifts.map(({ items: now, moves }, i): Step => {
        const from = own.length - 1 - i;
        return {
          title: `${own[from]} moves to place ${from + 1}`,
          text: from === position ? `Place ${position} is free now.` : `Place ${from} is free now, so ${own[from - 1]} can move next.`,
          scene: draw({ items: now, places, waiting: { item, at: position }, look: (_, at) => (at === from + 1 ? "done" : "waiting") }),
          counters: counters({ Moves: moves }),
          lines: [2, 3],
        };
      }),
      {
        title: `${value} is at place ${position}`,
        text: `It took ${count(last.moves, "move")}. ${last.moves === 0 ? "The end is always the cheapest place." : `At the end it would have taken none, and at the start ${own.length}.`}`,
        scene: draw({ items: last.items.map((other) => other ?? item), places, look: (other) => (other === item ? "active" : "waiting") }),
        counters: counters({ Moves: last.moves }),
        lines: [4],
      },
    ],
  };
};

export const python = `def insert(items, position, value):
    items.append(None)                  # one more place at the end
    for i in range(len(items) - 1, position, -1):
        items[i] = items[i - 1]         # move right, last one first
    items[position] = value

def remove(items, position):
    for i in range(position, len(items) - 1):
        items[i] = items[i + 1]         # move left
    items.pop()`;

export const javascript = `function insert(items, position, value) {
  for (let i = items.length; i > position; i--) {
    items[i] = items[i - 1]; // move right, last one first
  }
  items[position] = value;
}

function remove(items, position) {
  for (let i = position; i < items.length - 1; i++) {
    items[i] = items[i + 1]; // move left
  }
  items.pop();
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "arrays",
  title: "Arrays",
  seoTitle: "Arrays Explained Visually: Read, Insert and Remove",
  description:
    "See why an array can read any place at once, and why inserting in the middle moves everything after it. Insert your own number, step by step.",
  intro:
    "An array keeps its values side by side in memory, so the computer can calculate where any place is and read it at once. The price is that inserting or removing in the middle moves every value after it.",
  code: [
    "read(i):   go to start + i × size",
    "insert(position, value):",
    "  for i from the end back to position:",
    "    move the value at i one place right",
    "  put value at position",
  ],
  steps,
  input: [
    { name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "8, 3, 12, 6, 19" },
    { name: "value", label: "New number", value: "40" },
    { name: "position", label: "At place", value: "1" },
  ],
  questions: [
    {
      after: "Now put 50 at place 2",
      ask: "How many values must move to make room?",
      options: ["None", "1", "4"],
      answer: 2,
      why: "Everything from place 2 on moves one place to the right.",
    },
    {
      after: "The end is the easy place",
      ask: "The row is full, and one more value comes. What can the program do?",
      options: ["Copy everything into a bigger row", "Squeeze it in between two values", "Put it anywhere in memory"],
      answer: 0,
      why: "The values must stay side by side, so the whole row needs a larger place.",
    },
  ],
  notes: [
    {
      title: "Insert and remove in code",
      paragraphs: ["Python lists and JavaScript arrays have insert, pop and splice built in. They do the same moving behind the scenes, so they take just as many steps."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is each operation?",
      list: [
        "Read or change a place: O(1).",
        "Add or remove at the end: O(1), averaged over many additions.",
        "Insert or remove anywhere else: O(n).",
        "Find a value when you do not know its place: O(n), or O(log n) with binary search if the array is sorted.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Forgetting that counting starts at 0. The last place of an array with 6 values is 5.",
        "Reading past the end. Some languages stop with an error, and C quietly gives you whatever is there.",
        "Inserting at the start inside a loop. Each insertion moves everything, so the whole loop is O(n²).",
        "Removing items from an array while a loop walks along it. The loop then skips some.",
      ],
    },
    {
      title: "Array or linked list?",
      paragraphs: [
        "Use an array unless you have a reason not to. It is compact, and processors read neighbouring memory very quickly. A linked list only wins when you often insert or remove at a place you are already holding.",
      ],
    },
  ],
  keywords: ["array", "list", "index", "insert", "remove", "dynamic array", "memory", "arraylist", "vector"],
  related: [
    { path: "/algorithms/linked-list", why: "The opposite trade: easy to insert, slow to reach." },
    { path: "/algorithms/binary-search", why: "Works only because any place can be read at once." },
  ],
};
