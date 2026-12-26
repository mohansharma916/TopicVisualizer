import type { Entity, Scene } from "@/lib/scene";

const values = [31, 8, 56, 3, 42, 17, 68, 23, 12, 47];
const sorted = [...values].sort((a, b) => a - b);
const GAP = 1.45;

function row(order: number[], middle: number): Entity[] {
  return [
    { kind: "platform", id: "range", at: [-0.25, -0.25], size: [(order.length - 1) * GAP + 1.5, 1.5] },
    ...order.map((value, i): Entity => ({
      kind: "block",
      id: `n${value}`,
      at: [i * GAP, 0],
      size: [1, 1, value === middle ? 1.7 : 0.9],
      tone: value === middle ? "active" : "base",
      text: String(value),
    })),
    { kind: "pointer", id: "middle", at: [order.indexOf(middle) * GAP + 0.5, 0.5, 1.7], text: "middle" },
  ];
}

const ends = [47, ...values.slice(1, -1), 31];

// A balanced tree of seven; the other three numbers leave.
const tree: [value: number, x: number, y: number][] = [
  [23, 0, 0],
  [8, 0.3, 4.7], [47, 4.7, 0.3],
  [3, 1.7, 8.3], [12, 3.9, 6.1], [31, 6.1, 3.9], [56, 8.3, 1.7],
];
const branches = [[23, 8], [23, 47], [8, 3], [8, 12], [47, 31], [47, 56]];

export const scenes: { name: string; description: string; scene: Scene }[] = [
  {
    name: "Row",
    description: "Ten numbered blocks in a row, with a pointer above 42",
    scene: { entities: row(values, 42) },
  },
  {
    name: "Swap the ends",
    description: "The same row with 31 and 47 swapped, and the pointer above 17",
    scene: { entities: row(ends, 17) },
  },
  {
    name: "Sorted bars",
    description: "Ten bars sorted from short to tall, with the tallest marked as done",
    scene: {
      entities: sorted.map((value, i): Entity => ({
        kind: "block",
        id: `n${value}`,
        at: [i * GAP, 0],
        size: [1, 1, 0.4 + value / 32],
        tone: value === 68 ? "done" : "base",
        text: String(value),
      })),
    },
  },
  {
    name: "Tree",
    description: "Seven numbers arranged as a tree with arrows, 23 at the root",
    scene: {
      entities: [
        ...tree.map(([value, x, y], i): Entity => ({
          kind: "block",
          id: `n${value}`,
          at: [x, y],
          tone: i === 0 ? "active" : i > 2 ? "muted" : "base",
          text: String(value),
        })),
        ...branches.map(([from, to]): Entity => ({ kind: "arrow", id: `${from}-${to}`, from: `n${from}`, to: `n${to}` })),
        { kind: "label", id: "root", at: [0.5, 0.5, 1.8], text: "root" },
      ],
    },
  },
];
