import type { Arrow, Block, Entity, Point, Tone } from "@/lib/scene";

/** Distance between neighbours in a row, wide enough that no block hides the next one's number. */
export const GAP = 1.45;
export const FLAT = 0.12;

type Look = { tone: Tone; height: number };
export const looks = {
  waiting: { tone: "base", height: 0.9 },
  active: { tone: "active", height: 1.7 },
  done: { tone: "done", height: 1.7 },
  out: { tone: "muted", height: FLAT },
  lost: { tone: "active", height: FLAT },
} satisfies Record<string, Look>;
export type LookName = keyof typeof looks;

/**
 * A row of numbered blocks. `order` lists which number stands at each position, if they have been moved;
 * a number keeps its id wherever it stands, so it slides there.
 */
export function row(numbers: number[], look: (position: number) => LookName, order = numbers.map((_, i) => i)): Block[] {
  return order.map((which, position) => {
    const { tone, height } = looks[look(position)];
    return { kind: "block", id: `n${which}`, at: [position * GAP, 0], size: [1, 1, height], tone, text: String(numbers[which]) };
  });
}

/** The light strip under a run of positions in a row. */
export const strip = (first: number, last: number): Entity => ({
  kind: "platform",
  id: "range",
  at: [first * GAP - 0.25, -0.25],
  size: [(last - first) * GAP + 1.5, 1.5],
});

/** A pointer above a position in a row. */
export const pointAt = (id: string, position: number, text: string, look: LookName = "active"): Entity => ({
  kind: "pointer",
  id,
  at: [position * GAP + 0.5, 0.5, looks[look].height],
  text,
});

/** A floor position given as the learner sees it: units across and down the screen. */
export const spot = (across: number, down: number): Point => [(across + down) / 2, (down - across) / 2];

export const NODE = 1.3;

/** A round node centred on a floor position. */
export function node(id: string, [x, y, z = 0]: Point, text: string, tone: Tone = "base", height = 0.5): Block {
  return { kind: "block", round: true, id, at: [x - NODE / 2, y - NODE / 2, z], size: [NODE, NODE, height], tone, text };
}

/** A line between two nodes. */
export const line = (from: string, to: string, tone: Tone = "base"): Arrow => ({
  kind: "arrow",
  id: `${from}-${to}`,
  from,
  to,
  plain: true,
  tone,
});

/** Labelled bars that rise from left to right, for comparing sizes. */
export function bars(items: { name: string; value: number; label: string }[], tallest = 3.3): Entity[] {
  const scale = tallest / Math.max(...items.map((item) => item.value));
  return items.flatMap(({ name, value, label }, i): Entity[] => {
    const y = (items.length - 1 - i) * 2.6;
    const height = value * scale;
    return [
      { kind: "block", id: `bar-${name}`, at: [0, y], size: [1, 1, height], tone: i === items.length - 1 ? "active" : "base", text: name },
      { kind: "label", id: `label-${name}`, at: [0.5, y + 0.5, height + 0.75], text: label },
    ];
  });
}

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "A", "A and B", "A, B and C" */
export const listing = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

export const thousands = (n: number) => n.toLocaleString("en");

export const counters = (values: Record<string, string | number>) =>
  Object.entries(values).map(([label, value]) => ({ label, value: String(value) }));

const isWhole = (text: string) => /^\d{1,3}$/.test(text);

/** Reads a learner's list of numbers. Returns a message instead if it cannot be used. */
export function readNumbers(text: string, min: number, max: number): number[] | string {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  const wrong = parts.find((part) => !isWhole(part));
  if (wrong !== undefined) return `"${wrong.slice(0, 20)}" can't be used. Use whole numbers from 0 to 999.`;
  if (parts.length < min || parts.length > max) return `Enter between ${min} and ${max} numbers. You entered ${parts.length}.`;
  return parts.map(Number);
}

/** Reads one number. `name` starts the message if it cannot be used. */
export function readNumber(text: string, name: string, min = 0, max = 999): number | string {
  const number = /^\d{1,9}$/.test(text.trim()) ? Number(text) : NaN;
  return number >= min && number <= max ? number : `${name} must be a whole number from ${min} to ${thousands(max)}.`;
}

export function sorted(numbers: number[]) {
  const result = [...numbers].sort((a, b) => a - b);
  return { numbers: result, wasSorted: result.every((n, i) => n === numbers[i]) };
}
