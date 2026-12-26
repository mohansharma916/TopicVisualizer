import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { cells, count, counters, GAP, listing, looks, pointAt, positions, type LookName } from "../kit";

type Item = { id: string; value: number };
type Places = (Item | null)[];
type Event =
  | { kind: "add"; item: Item; at: number; wrapped: boolean; places: Places; front: number; size: number }
  | { kind: "take"; item: Item; at: number; places: Places; front: number; size: number }
  | { kind: "full" | "empty"; item?: Item; places: Places; front: number; size: number };

/** The real thing: a queue in a fixed row of places that is used round and round. It records each operation. */
export function run(operations: (number | "take")[], capacity: number): Event[] {
  const places: Places = Array(capacity).fill(null);
  let [front, size, added] = [0, 0, 0];
  return operations.map((operation): Event => {
    const state = () => ({ places: [...places], front, size });
    if (operation === "take") {
      const item = places[front];
      if (!item) return { kind: "empty", ...state() };
      const at = front;
      places[front] = null;
      front = (front + 1) % capacity;
      size--;
      return { kind: "take", item, at, ...state() };
    }
    const item = { id: `n${added++}`, value: operation };
    if (size === capacity) return { kind: "full", item, ...state() };
    const at = (front + size) % capacity;
    places[at] = item;
    size++;
    return { kind: "add", item, at, wrapped: at < front, ...state() };
  });
}

type Picture = {
  places: Places;
  front?: number;
  size?: number;
  mark?: { id: string; look: LookName };
  /** Just taken out, or not let in: shown behind the row. */
  outside?: { item: Item; at: number; look: LookName };
  extra?: Entity[];
};

function draw({ places, front, size = 0, mark, outside, extra = [] }: Picture): Scene {
  const block = (item: Item, x: number, y: number, name: LookName): Entity => {
    // All the same height: a taller block would cover the marker next to it.
    return { kind: "block", id: item.id, at: [x, y], size: [1, 1, looks.waiting.height], tone: looks[name].tone, text: String(item.value) };
  };
  const look = (item: Item): LookName => (item.id === mark?.id ? mark.look : "waiting");
  const entities: Entity[] = [
    ...cells(places.length),
    ...positions(places.length),
    ...places.flatMap((item, i) => (item ? [block(item, i * GAP, 0, look(item))] : [])),
  ];
  if (front !== undefined) {
    entities.push(pointAt("front", front, "front", "waiting"));
    const next = (front + size) % places.length;
    if (next !== front) entities.push(pointAt("next", next, "free", "waiting"));
  }
  if (outside) entities.push(block(outside.item, outside.at * GAP, -3, outside.look));
  return { entities: [...entities, ...extra] };
}

const people = (...values: number[]): Item[] => values.map((value) => ({ id: `n${value - 1}`, value }));
const pad = (items: Item[], capacity: number): Places => [...items, ...Array(capacity - items.length).fill(null)];
const CAPACITY = 6;

// People are numbered in the order they arrive, so person 1 has the id n0, as in the record.
const events = run([1, 2, 3, 4, 5, "take", "take", 6, 7, 8], CAPACITY);
const [taken1, taken2, added6, added7, added8] = events.slice(5) as Extract<Event, { item: Item }>[];
const [one] = people(1);

const steps: Step[] = [
  {
    title: "First come, first served",
    text: "People line up at a ticket window. Who is next? The one who has waited longest. New people join at the back, and the window serves the front. This is a queue.",
    scene: draw({ places: pad(people(1, 2, 3, 4), CAPACITY) }),
    counters: counters({ Waiting: 4 }),
  },
  {
    title: "Join at the back",
    text: "Person 5 arrives and takes the next free place. Nobody else has to move, so joining is a single step, however long the line is.",
    scene: draw({ places: pad(people(1, 2, 3, 4, 5), CAPACITY), mark: { id: "n4", look: "active" } }),
    counters: counters({ Waiting: 5, Moves: 0 }),
  },
  {
    title: "Leave from the front, the slow way",
    text: "Person 1 is served and leaves. In a real line, everyone now takes one step forward. In a program, that means moving every value: 4 moves here, and a million in a line of a million.",
    callout: { kind: "cost", text: "Taking the first value out of an array this way is O(n), every single time." },
    scene: draw({ places: pad(people(2, 3, 4, 5), CAPACITY), outside: { item: one, at: 0, look: "done" } }),
    counters: counters({ Waiting: 4, Moves: 4 }),
  },
  {
    title: "Move the marker, not the people",
    text: "Let everybody stand still, and just remember where the front is. When person 1 leaves, the front marker moves to place 1. That is one step.",
    callout: { kind: "idea", text: "It does not matter where the front is, as long as you know where." },
    scene: draw({ places: taken1.places, front: taken1.front, size: taken1.size, outside: { item: taken1.item, at: 0, look: "done" } }),
    counters: counters({ Waiting: taken1.size, Moves: 0 }),
    lines: [3, 4, 5],
  },
  {
    title: "Next, please",
    text: "Person 2 is served, and the marker moves on to place 2. Places 0 and 1 are empty now. Is that space wasted?",
    scene: draw({ places: taken2.places, front: taken2.front, size: taken2.size, outside: { item: taken2.item, at: 1, look: "done" } }),
    counters: counters({ Waiting: taken2.size }),
    lines: [3, 4, 5],
  },
  {
    title: "The row comes to its end",
    text: "Person 6 takes place 5, the last one. Where should person 7 go? There is nothing after place 5, but there is free space at the start.",
    scene: draw({ places: added6.places, front: added6.front, size: added6.size, mark: { id: added6.item.id, look: "active" } }),
    counters: counters({ Waiting: added6.size }),
    lines: [0, 1, 2],
  },
  {
    title: "Go round to the start",
    text: "Person 7 takes place 0. After the last place comes the first again, as on a clock. The line now runs from place 2 to 5, and goes on at 0.",
    callout: { kind: "idea", text: "This is called a ring buffer. The mod in the code does it: (2 + 4) mod 6 = 0." },
    scene: draw({ places: added7.places, front: added7.front, size: added7.size, mark: { id: added7.item.id, look: "active" } }),
    counters: counters({ Waiting: added7.size }),
    lines: [0, 1, 2],
  },
  {
    title: "Now it is really full",
    text: "Person 8 takes the last free place. If one more came, the program would have to turn them away, or get a bigger row and copy everybody over.",
    callout: { kind: "watch-out", text: "Full and empty look alike: both markers are at the same place. So keep count as well." },
    scene: draw({ places: added8.places, front: added8.front, size: added8.size, mark: { id: added8.item.id, look: "active" } }),
    counters: counters({ Waiting: added8.size }),
    lines: [0, 1, 2],
  },
  {
    title: "The whole idea",
    text: "Add at the back, take from the front, and keep the order of arrival. Move markers instead of values, and go round when the row ends. Then both actions are one step: O(1).",
    scene: draw({ places: added7.places, front: added7.front, size: added7.size }),
  },
];

const OWN_CAPACITY = 5;

export const build: BuildSteps = (values) => {
  const words = values.operations.toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (words.length < 1 || words.length > 12) return { error: `Enter between 1 and 12 actions. You entered ${words.length}.` };
  const wrong = words.find((word) => word !== "take" && !/^\d{1,3}$/.test(word));
  if (wrong) return { error: `"${wrong.slice(0, 20)}" can't be used. Write a number from 0 to 999 to add it, or the word take.` };
  const record = run(words.map((word) => (word === "take" ? word : Number(word))), OWN_CAPACITY);
  const left = record.at(-1)!;
  const inOrder = Array.from({ length: left.size }, (_, i) => String(left.places[(left.front + i) % OWN_CAPACITY]!.value));
  return {
    steps: [
      {
        title: `An empty queue with ${OWN_CAPACITY} places`,
        text: "Each number you wrote joins at the back. Each take serves the front.",
        scene: draw({ places: Array(OWN_CAPACITY).fill(null), front: 0 }),
        counters: counters({ Waiting: 0 }),
      },
      ...record.map((event, i): Step => {
        const { places, front, size } = event;
        const shown = { places, front, size };
        const base = { counters: counters({ Waiting: size }) };
        switch (event.kind) {
          case "add":
            return {
              ...base,
              title: `${i + 1}. ${event.item.value} joins at place ${event.at}`,
              text: event.wrapped ? "The end of the row is reached, so the line goes on at the start." : "It takes the next free place, and nobody has to move.",
              scene: draw({ ...shown, mark: { id: event.item.id, look: "active" } }),
              lines: [0, 1, 2],
            };
          case "take":
            return {
              ...base,
              title: `${i + 1}. ${event.item.value} is served`,
              text: size === 0 ? "It was the last one, so the queue is empty." : `The front moves on to place ${front}, where ${places[front]!.value} is waiting.`,
              scene: draw({ ...shown, outside: { item: event.item, at: event.at, look: "done" } }),
              lines: [3, 4, 5],
            };
          case "full":
            return {
              ...base,
              title: `${i + 1}. There is no room for ${event.item!.value}`,
              text: `All ${OWN_CAPACITY} places are taken. This queue turns it away. Others would get a bigger row.`,
              scene: draw({ ...shown, outside: { item: event.item!, at: front, look: "active" } }),
              lines: [0],
            };
          case "empty":
            return { ...base, title: `${i + 1}. Nobody is waiting`, text: "The queue is empty, so there is nothing to take.", scene: draw(shown), lines: [3] };
        }
      }),
      {
        title: left.size === 0 ? "The queue is empty" : `${count(left.size, "number")} still waiting`,
        text: left.size === 0 ? "Everyone was served in the order they came." : `Next would be ${listing(inOrder)}${left.size > 1 ? ", in that order" : ""}.`,
        scene: draw({ places: left.places, front: left.front, size: left.size }),
        counters: counters({ Waiting: left.size }),
      },
    ],
  };
};

export const python = `class RingQueue:
    def __init__(self, places):
        self.items = [None] * places
        self.front = 0
        self.size = 0

    def add(self, value):
        if self.size == len(self.items):
            raise OverflowError("the queue is full")
        back = (self.front + self.size) % len(self.items)
        self.items[back] = value
        self.size += 1

    def take(self):
        if self.size == 0:
            raise IndexError("the queue is empty")
        value = self.items[self.front]
        self.items[self.front] = None
        self.front = (self.front + 1) % len(self.items)
        self.size -= 1
        return value`;

export const javascript = `class RingQueue {
  constructor(places) {
    this.items = Array(places).fill(null);
    this.front = 0;
    this.size = 0;
  }
  add(value) {
    if (this.size === this.items.length) throw new Error("the queue is full");
    this.items[(this.front + this.size) % this.items.length] = value;
    this.size++;
  }
  take() {
    if (this.size === 0) throw new Error("the queue is empty");
    const value = this.items[this.front];
    this.items[this.front] = null;
    this.front = (this.front + 1) % this.items.length;
    this.size--;
    return value;
  }
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "queue",
  title: "Queue",
  seoTitle: "Queue Data Structure Visualization, With Ring Buffer",
  description:
    "See how a queue serves first come, first served, why moving everyone is slow, and how a ring buffer fixes it. Add and take your own numbers.",
  intro:
    "A queue is a line: values join at the back and leave from the front, so the first one in is the first one out. A good queue never moves the values. It only moves a marker that says where the front is.",
  code: [
    "add(value):",
    "  put it at (front + size) mod places",
    "  size = size + 1",
    "take():",
    "  value = what is at front",
    "  front = (front + 1) mod places, one fewer",
  ],
  steps,
  input: [{ name: "operations", label: "Numbers to add, and take to serve", value: "7, 3, 9, take, take, 4, 1, 8, 6, 2, take" }],
  questions: [
    {
      after: "Join at the back",
      ask: "Person 1 leaves, and everyone behind moves up one place. How many moves is that?",
      options: ["1", "4", "5"],
      answer: 1,
      why: "Each of the four people behind takes a step. In a line of a million, it would be almost a million.",
    },
    {
      after: "The row comes to its end",
      ask: "Where can person 7 go?",
      options: ["To place 6", "Nowhere, the row is full", "To place 0"],
      answer: 2,
      why: "Persons 1 and 2 have left, so places 0 and 1 are free again.",
    },
  ],
  notes: [
    {
      title: "Queue code",
      paragraphs: ["This is the ring from the lesson. In everyday Python, use deque from the collections module, which grows by itself. In JavaScript, array.shift() is fine for short lines."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Where queues are used",
      list: [
        "Print jobs, support tickets and anything else that should be fair.",
        "Breadth-first search, which explores near places before far ones.",
        "Keyboard and network input that arrives faster than the program can read it.",
        "Message queues, which pass work from one program to another.",
      ],
    },
    {
      title: "How fast is it?",
      list: ["Add and take: O(1).", "Looking at the front: O(1).", "Finding a value in the middle: O(n)."],
    },
    {
      title: "Common mistakes",
      list: [
        "Using pop(0) on a Python list in a loop. It moves every other value each time.",
        "Mixing up full and empty in a ring. Keep the size.",
        "Forgetting to go round, and writing past the end of the row.",
        "Using a queue where you want the newest first. That is a stack.",
      ],
    },
  ],
  keywords: ["fifo", "first in first out", "enqueue", "dequeue", "ring buffer", "circular buffer", "deque", "line"],
  related: [
    { path: "/algorithms/stack", why: "The opposite rule: last in, first out." },
    { path: "/system-design/message-queues", why: "The same line, between programs instead of inside one." },
    { path: "/algorithms/heap", why: "When the most urgent should go first, not the one who came first." },
  ],
};
