import type { Arrow, Block, Entity, Point, Scene, Tone } from "@/lib/scene";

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

/** Empty places in a row, which stay when a number moves away. */
export const cells = (n: number): Entity[] =>
  Array.from({ length: n }, (_, i) => ({ kind: "platform", id: `cell${i}`, at: [i * GAP - 0.15, -0.15], size: [1.3, 1.3] }));

/** The number of each place in a row, counted from 0. It stands straight below the place on the screen. */
export const positions = (n: number): Entity[] =>
  Array.from({ length: n }, (_, i) => ({ kind: "label", id: `position${i}`, at: [i * GAP + 1.55, 1.55], text: String(i) }));

/** A pointer above a position in a row. */
export const pointAt = (id: string, position: number, text: string, look: LookName = "active"): Entity => ({
  kind: "pointer",
  id,
  at: [position * GAP + 0.5, 0.5, looks[look].height],
  text,
});

/** A number that keeps its identity while it moves from place to place. */
export type Item = { id: string; value: number };
export const toItems = (values: number[]): Item[] => values.map((value, i) => ({ id: `n${i}`, value }));

type Shelf = { items: (Item | null)[]; places: number; look?: (item: Item, position: number) => LookName; /** Lifted out, behind a place. */ waiting?: { item: Item; at: number }; extra?: Entity[] };

/** A row of numbered places. Some may be empty, and one number may wait behind the row. */
export function shelf({ items, places, look = () => "waiting", waiting, extra = [] }: Shelf): Scene {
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

/** A line of a graph: two names, and what it costs to go along it. */
export type Link = { from: string; to: string; cost?: number };
export type Places = Record<string, Point>;

export const namesIn = (links: Link[]) => [...new Set(links.flatMap(({ from, to }) => [from, to]))].sort();
/** The name at the other end of a line, or nothing if the line does not touch this one. */
export const otherEnd = ({ from, to }: Link, name: string) => (from === name ? to : to === name ? from : undefined);

/** Places on a ring. No line between two of them runs through a third. */
export const ring = (names: string[]): Places =>
  Object.fromEntries(
    names.map((name, i) => {
      const angle = ((i / names.length) * 2 - 0.5) * Math.PI;
      return [name, spot(Math.cos(angle) * 7, 7 + Math.sin(angle) * 7)];
    }),
  );

type Web = {
  places: Places;
  links: Link[];
  tone?: (name: string) => Tone;
  lineTone?: (link: Link) => Tone;
  directed?: boolean;
  /** A few words in front of a node. */
  below?: (name: string) => string | undefined;
  pointer?: { name: string; text: string };
  extra?: Entity[];
};

/** How much room a word has at a place, as seen on the screen. Enough is enough: then the middle of a line is best. */
const roomAt = ([x, y]: Point, taken: Point[]) => Math.min(2.4, ...taken.map(([a, b]) => Math.hypot(x - y - (a - b), x + y - (a + b))));

/** A graph: round nodes joined by lines, which may have a cost or a direction. */
export function web({ places, links, tone = () => "base", lineTone = () => "base", directed, below, pointer, extra = [] }: Web): Scene {
  const heights: Record<Tone, number> = { muted: 0.2, base: 0.5, done: 0.5, active: 0.9 };
  const entities: Entity[] = [];
  for (const [name, [x, y]] of Object.entries(places)) {
    entities.push(node(name, [x, y], name, tone(name), heights[tone(name)]));
    const words = below?.(name);
    if (words) entities.push({ kind: "label", id: `below-${name}`, at: [x + 1.1, y + 1.1], text: words });
    if (name === pointer?.name) entities.push({ kind: "pointer", id: "pointer", at: [x, y, heights[tone(name)]], text: pointer.text });
  }
  const taken = Object.values(places).flatMap(([x, y]): Point[] => (below ? [[x, y], [x + 1.1, y + 1.1]] : [[x, y]]));
  for (const link of links) {
    const { from, to, cost } = link;
    entities.push({ ...line(from, to, lineTone(link)), plain: !directed });
    if (cost === undefined) continue;
    // The cost stands on its line, where it is furthest from the nodes and the other costs.
    const [[ax, ay], [bx, by]] = [places[from], places[to]];
    const spots = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74].map((share): Point => [ax + (bx - ax) * share, ay + (by - ay) * share]);
    const at = spots.reduce((best, one) => (roomAt(one, taken) > roomAt(best, taken) + 0.01 ? one : best));
    taken.push(at);
    entities.push({ kind: "label", id: `cost-${from}-${to}`, at, text: String(cost) });
  }
  return { entities: [...entities, ...extra] };
}

/** A row of places in front of a graph, filled from the left. */
export function tray(name: string, items: { id: string; text: string; tone?: Tone }[], size: number, places: Places): Entity[] {
  const down = Math.max(...Object.values(places).map(([x, y]) => x + y)) + 5;
  const at = (i: number) => spot((i - (size - 1) / 2) * 2, down);
  return [
    { kind: "label", id: "tray", at: at(-1.2), text: name },
    ...Array.from({ length: size }, (_, i): Entity => {
      const item = items[i];
      return item ? node(`tray-${item.id}`, at(i), item.text, item.tone ?? "done", 0.4) : node(`free${i}`, at(i), "", "muted", FLAT);
    }),
  ];
}

/**
 * Columns and levels for trees that stand side by side. Each leaf gets its own column,
 * and a parent stands in the middle above its children.
 */
export function hang(roots: string[], childrenOf: (id: string) => string[]) {
  const places = new Map<string, { column: number; level: number }>();
  let columns = 0;
  const place = (id: string, level: number): number => {
    const below = childrenOf(id).map((child) => place(child, level + 1));
    const column = below.length ? (below[0] + below.at(-1)!) / 2 : columns++;
    places.set(id, { column, level });
    return column;
  };
  for (const root of roots) place(root, 0);
  return { places, columns, levels: Math.max(...[...places.values()].map(({ level }) => level)) + 1 };
}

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

/** Adds up a name's letters: A is 1, B is 2, up to Z for 26. Simple enough to check by hand. */
export const letterSum = (name: string) => [...name.toUpperCase()].reduce((sum, letter) => sum + letter.charCodeAt(0) - 64, 0);
/** The sum written out: "1 + 14 + 14". */
export const letterSums = (name: string) => [...name.toUpperCase()].map((letter) => letterSum(letter)).join(" + ");

/** Reads a learner's list of short names. Returns a message instead if it cannot be used. */
export function readNames(text: string, min: number, max: number): string[] | string {
  const names = text.split(/[\s,]+/).filter(Boolean).map((name) => name[0].toUpperCase() + name.slice(1).toLowerCase());
  if (names.length < min || names.length > max) return `Enter between ${min} and ${max} names. You entered ${names.length}.`;
  const wrong = names.find((name) => !/^[A-Z][a-z]{0,3}$/.test(name));
  if (wrong) return `"${wrong.slice(0, 20)}" can't be used. Use names of up to 4 letters, from A to Z.`;
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  return twice ? `${twice} is there twice. Use each name once.` : names;
}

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

const MOST_LINKS = 10;

/** Reads a learner's lines of a graph, such as "A-B, B-C", or "A-B 4" with costs. Returns a message instead if they cannot be used. */
export function readLinks(text: string, kind: "plain" | "cost" | "arrow" = "plain"): Link[] | string {
  const parts = text.toUpperCase().split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 1 || parts.length > MOST_LINKS) return `Enter between 1 and ${MOST_LINKS} pairs. You entered ${parts.length}.`;
  const links: Link[] = [];
  for (const part of parts) {
    const [, from, to, cost] = /^([A-H])\s*-\s*([A-H])(?:\s+([1-9]\d?))?$/.exec(part) ?? [];
    if (!from || from === to || Boolean(cost) !== (kind === "cost")) {
      return `"${part.slice(0, 20)}" can't be used. Write ${kind === "cost" ? "A-B 4, with a cost from 1 to 99" : "A-B"}, and two different letters from A to H.`;
    }
    if (links.some((link) => (link.from === from && link.to === to) || (kind !== "arrow" && link.from === to && link.to === from))) return `${from}-${to} is there twice.`;
    links.push(cost ? { from, to, cost: Number(cost) } : { from, to });
  }
  return links;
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
