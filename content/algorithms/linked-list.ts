import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Block, Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, GAP, readNumber, readNumbers, sorted } from "../kit";

type ListNode = { id: string; value: number; next: ListNode | null };
type Event = { kind: "walk" | "stop" | "point" | "link"; at: ListNode; next: ListNode | null };

/** Builds a list and returns its head, a marker that holds no value and points to the first node. */
export function makeList(values: number[]): ListNode {
  const head: ListNode = { id: "head", value: -Infinity, next: null };
  values.reduce((last, value, i) => (last.next = { id: `n${i}`, value, next: null }), head);
  return head;
}

/** The real algorithm. It records what it does, and the lesson draws that record. */
export function insert(head: ListNode, value: number): Event[] {
  const events: Event[] = [];
  let node = head;
  while (node.next && node.next.value < value) {
    events.push({ kind: "walk", at: node, next: node.next });
    node = node.next;
  }
  const next = node.next;
  events.push({ kind: "stop", at: node, next });
  const added: ListNode = { id: "new", value, next: null };
  added.next = node.next;
  events.push({ kind: "point", at: node, next });
  node.next = added;
  events.push({ kind: "link", at: node, next });
  return events;
}

export function toValues(head: ListNode): number[] {
  const values = [];
  for (let node = head.next; node; node = node.next) values.push(node.value);
  return values;
}

const SPACE = 2.7; // leaves room for an arrow between two nodes
const HEIGHT = 0.5;
const FRONT = 2.7;

type Placed = { id: string; text: string; column: number; front?: boolean; tone?: Tone };
type Picture = { nodes: Placed[]; arrows: [from: string, to: string, tone?: Tone][]; at?: string; note?: string };

function draw({ nodes, arrows, at, note = "node" }: Picture): Scene {
  const block = ({ id, text, column, front, tone }: Placed): Block => ({
    kind: "block",
    id,
    at: [column * SPACE, front ? FRONT : 0],
    size: [1, 1, id === at ? 0.9 : HEIGHT],
    tone: tone ?? (id === at ? "active" : id === "head" ? "muted" : "base"),
    text,
  });
  const entities: Entity[] = nodes.map(block);
  for (const [from, to, tone] of arrows) entities.push({ kind: "arrow", id: `${from}>${to}`, from, to, tone });
  const marked = nodes.find((node) => node.id === at);
  if (marked) {
    entities.push({ kind: "pointer", id: "pointer", at: [marked.column * SPACE + 0.5, (marked.front ? FRONT : 0) + 0.5, 0.9], text: note });
  }
  return { entities };
}

const HEAD: Placed = { id: "head", text: "head", column: 0 };
const place = (values: number[]): Placed[] => [HEAD, ...values.map((value, i) => ({ id: `n${i}`, text: String(value), column: i + 1 }))];
/** Arrows from each node to the next. */
const chain = (ids: string[]): Picture["arrows"] => ids.slice(1).map((id, i) => [ids[i], id]);

function record(values: number[], value: number): Step[] {
  const nodes = place(values);
  const ids = nodes.map((node) => node.id);
  const name = (node: ListNode) => (node.id === "head" ? "the head" : String(node.value));
  let visited = 0;

  return insert(makeList(values), value).map(({ kind, at, next }): Step => {
    const position = ids.indexOf(at.id);
    const added: Placed = { id: "new", text: String(value), column: position + 0.5, front: true, tone: "active" };
    const shared = { counters: counters({ "Nodes visited": kind === "walk" || kind === "stop" ? ++visited : visited }) };
    const old = chain(ids);
    switch (kind) {
      case "walk":
        return {
          ...shared,
          title: at.id === "head" ? "Start at the head" : `Move on to ${at.value}`,
          text: `The arrow from ${name(at)} leads to ${next!.value}. That is smaller than ${value}, so ${value} belongs further along. Follow the arrow.`,
          callout:
            at.id === "head"
              ? { kind: "idea", text: "You cannot jump to the middle. The only way to a node is through the one before it." }
              : undefined,
          scene: draw({ nodes, arrows: old, at: at.id }),
          lines: visited === 1 ? [0, 1, 2] : [1, 2],
        };
      case "stop":
        return {
          ...shared,
          title: at.id === "head" ? "Stop at the head" : `Stop at ${at.value}`,
          text: next
            ? `The next node is ${next.value}, which is not smaller than ${value}. So ${value} goes here, between ${name(at)} and ${next.value}.`
            : `There is no next node: this is the end of the list. So ${value} goes here, after ${name(at)}.`,
          scene: draw({ nodes, arrows: old, at: at.id }),
          lines: [1],
        };
      case "point":
        return {
          ...shared,
          title: next ? `First, point ${value} at ${next.value}` : `First, make ${value} the end`,
          text: next
            ? `Make a node for ${value} and point it at ${next.value}. Nothing in the list has changed yet, so nothing can be lost.`
            : `Make a node for ${value}. Nothing comes after it, so it points to nothing, which marks the end of the list.`,
          scene: draw({ nodes: [...nodes, added], arrows: next ? [...old, ["new", next.id, "active"]] : old, at: at.id }),
          lines: [3],
        };
      case "link":
        return {
          ...shared,
          title: `Then point ${name(at)} at ${value}`,
          text: `Change one arrow, and ${value} is in the list. No other node had to move, however long the list is.`,
          scene: draw({
            nodes: [...nodes, { ...added, tone: "done" }],
            arrows: [
              ...old.filter(([from]) => from !== at.id),
              [at.id, "new", "done"],
              ...(next ? ([["new", next.id, "done"]] as Picture["arrows"]) : []),
            ],
            at: at.id,
          }),
          lines: [4],
        };
    }
  });
}

const values = [5, 12, 23, 31];
const value = 17;
const added = (tone?: Tone): Placed => ({ id: "new", text: String(value), column: 2.5, front: true, tone });

/** The numbers as an array: side by side, with an optional gap for the new one. */
function array(filled: boolean): Scene {
  const block = (id: string, text: string, column: number, tone: Tone = "base", y = 0): Block => ({
    kind: "block", id, at: [column * GAP, y], size: [1, 1, 0.9], tone, text,
  });
  return {
    entities: [
      { kind: "platform", id: "array", at: [-0.25, -0.25], size: [(filled ? 4 : 3) * GAP + 1.5, 1.5] },
      ...values.map((n, i) => block(`n${i}`, String(n), filled && i >= 2 ? i + 1 : i, filled && i >= 2 ? "active" : "base")),
      block("new", String(value), 2, "done", filled ? 0 : 2.4),
    ],
  };
}

const complete = [values[0], values[1], value, values[2], values[3]];
const inOrder: Placed[] = [
  HEAD,
  ...["n0", "n1", "new", "n2", "n3"].map((id, i) => ({ id, text: String(complete[i]), column: i + 1 })),
];

const steps: Step[] = [
  {
    title: `Where does ${value} go?`,
    text: `These numbers are stored in an array: side by side, with no gaps. You want to add ${value} between 12 and 23, but there is no room.`,
    scene: array(false),
  },
  {
    title: "Everything after it must move",
    text: "To make room, every number after the gap moves along by one. Here that is only two. Near the start of a million numbers, it is almost a million moves.",
    scene: array(true),
    counters: counters({ "Numbers moved": 2 }),
  },
  {
    title: "A linked list lets go of the row",
    text: "Each number sits in its own node, and each node points to the next. The nodes can be anywhere in memory. The head points to the first one, and the last one points to nothing.",
    scene: draw({ nodes: place(values), arrows: chain(["head", "n0", "n1", "n2", "n3"]) }),
  },
  ...record(values, value),
  {
    title: "Never change the old arrow first",
    text: `If 12 is pointed at ${value} first, nothing points to 23 any more. The rest of the list is lost, because its only way in was that arrow.`,
    callout: { kind: "watch-out", text: "Connect the new node to the list first. Only then change the old arrow." },
    scene: draw({
      nodes: [...place(values).map((node) => (node.column > 2 ? { ...node, tone: "muted" as const } : node)), added("active")],
      arrows: [["head", "n0"], ["n0", "n1"], ["n1", "new", "active"], ["n2", "n3", "muted"]],
    }),
  },
  {
    title: "Fast to change, slow to find",
    text: "Adding or removing a node takes one or two arrow changes. But to reach the last of a million nodes, you must follow a million arrows. An array jumps straight there.",
    callout: { kind: "cost", text: "Linking in a node is O(1) once you are there. Getting there is O(n)." },
    scene: draw({ nodes: inOrder, arrows: chain(inOrder.map((node) => node.id)), at: "n3", note: "5 arrows away" }),
  },
  {
    title: "The whole idea",
    text: "Each node knows only the next one. To add a node, walk to the one before its place, point the new node onwards, then point the old one at the new.",
    scene: draw({
      nodes: inOrder.map((node) => (node.id === "new" ? { ...node, tone: "done" as const } : node)),
      arrows: chain(inOrder.map((node) => node.id)),
    }),
  },
];

const MAX_NUMBERS = 5;

export const build: BuildSteps = (input) => {
  const given = readNumbers(input.numbers, 1, MAX_NUMBERS);
  if (typeof given === "string") return { error: given };
  const extra = readNumber(input.value, "The number to add");
  if (typeof extra === "string") return { error: extra };
  const { numbers: own, wasSorted } = sorted(given);
  return {
    steps: [
      {
        title: `Add ${extra} to your list`,
        text: `${wasSorted ? "" : "Your numbers have been put in order. "}Here they are as a linked list of ${count(own.length, "node")}. We will add ${extra} where it keeps the list in order.`,
        scene: draw({ nodes: place(own), arrows: chain(place(own).map((node) => node.id)) }),
        counters: counters({ "Nodes visited": 0 }),
      },
      ...record(own, extra),
    ],
  };
};

export const python = `class Node:
    def __init__(self, value, next=None):
        self.value = value
        self.next = next

def insert_sorted(head, value):
    # head is a marker node: its own value is never used
    node = head
    while node.next and node.next.value < value:
        node = node.next
    node.next = Node(value, node.next)

def remove(head, value):
    node = head
    while node.next and node.next.value != value:
        node = node.next
    if node.next:
        node.next = node.next.next`;

export const javascript = `class Node {
  constructor(value, next = null) {
    this.value = value;
    this.next = next;
  }
}

function insertSorted(head, value) {
  // head is a marker node: its own value is never used
  let node = head;
  while (node.next && node.next.value < value) node = node.next;
  node.next = new Node(value, node.next);
}

function remove(head, value) {
  let node = head;
  while (node.next && node.next.value !== value) node = node.next;
  if (node.next) node.next = node.next.next;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "linked-list",
  title: "Linked List",
  seoTitle: "Linked List Visualization: Insert, Step by Step",
  description:
    "See how a linked list works and how a new node is added without moving the others. Try your own values, then read the code and common mistakes.",
  intro:
    "A linked list stores each value in its own node, and each node points to the next one. Adding or removing a node only changes a pointer or two, but reaching a node means walking there from the start.",
  code: [
    "node = head",
    "while node.next is smaller than value:",
    "  node = node.next",
    "new.next = node.next",
    "node.next = new",
  ],
  steps,
  input: [
    { name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "4, 9, 21, 30" },
    { name: "value", label: "Number to add", value: "15" },
  ],
  questions: [
    {
      after: "Stop at 12",
      ask: "17 goes between 12 and 23. Which arrow do you set first?",
      options: ["From 12 to 17", "From 17 to 23", "It makes no difference"],
      answer: 1,
      why: "As long as 12 still points at 23, nothing can get lost.",
    },
    {
      after: "Then point 12 at 17",
      ask: "What if you had changed the arrow of 12 first?",
      options: ["You would lose 23 and all after it", "The numbers would be out of order", "Nothing, that works too"],
      answer: 0,
      why: "The arrow from 12 was the only way to 23.",
    },
  ],
  notes: [
    {
      title: "Linked list code",
      paragraphs: [
        "Both versions start from a marker node called the head, as in the lesson. That way, adding a value before the first one needs no special case.",
      ],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How do you remove a node?",
      paragraphs: [
        "Walk to the node before it, then point that node at the one after: node.next = node.next.next. The removed node is skipped, and nothing else changes.",
      ],
    },
    {
      title: "Linked list or array?",
      list: [
        "Reaching item n: O(1) in an array, O(n) in a linked list.",
        "Adding or removing at the front: O(n) in an array, O(1) in a linked list.",
        "Adding or removing after a node you already hold: O(n) in an array, O(1) in a linked list.",
        "Memory: a linked list stores an extra pointer with every value.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Changing the old pointer before saving where it led. The rest of the list is lost.",
        "Reading node.next.value without checking that node.next exists.",
        "Forgetting that the first node may change when you add or remove at the front.",
        "In languages without garbage collection, such as C, forgetting to free a removed node.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: [
        "Linked lists suit queues, and lists that keep changing at places you already hold a pointer to. They are often used inside other structures, such as hash tables and caches.",
        "For most everyday lists an array is faster in practice, because its items sit next to each other in memory and the processor can read them in bulk.",
      ],
    },
  ],
  keywords: ["node", "pointer", "insert", "head", "next"],
  related: [
    { path: "/algorithms/arrays", why: "The opposite trade: quick to reach, slow to insert." },
    { path: "/algorithms/binary-tree-traversal", why: "A tree is what you get when each node points to two others." },
  ],
};
