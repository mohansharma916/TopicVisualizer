import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, hang, listing, namesIn, node, readLinks, spot } from "../kit";

/** Each name points at the one above it. The head of a group points at itself. */
export type Groups = { above: Record<string, string>; size: Record<string, number> };

export const alone = (names: string[]): Groups => ({
  above: Object.fromEntries(names.map((name) => [name, name])),
  size: Object.fromEntries(names.map((name) => [name, 1])),
});

/** The real algorithm: from a name up to the head of its group. */
export function climb(groups: Groups, name: string): string[] {
  const above = groups.above[name];
  return above === name ? [name] : [name, ...climb(groups, above)];
}
export const headOf = (groups: Groups, name: string) => climb(groups, name).at(-1)!;
export const headsIn = ({ above }: Groups) => Object.keys(above).filter((name) => above[name] === name);

/** Hangs the head of the smaller group below the other. Nothing changes if both are in one group already. */
export function join(groups: Groups, a: string, b: string) {
  const [first, second] = [headOf(groups, a), headOf(groups, b)];
  if (first === second) return { groups, big: first, small: second, joined: false };
  const [big, small] = groups.size[first] >= groups.size[second] ? [first, second] : [second, first];
  return {
    groups: { above: { ...groups.above, [small]: big }, size: { ...groups.size, [big]: groups.size[big] + groups.size[small] } },
    big,
    small,
    joined: true,
  };
}

/** Lets everybody on the way up point straight at the head. */
export function shorten(groups: Groups, name: string): Groups {
  const way = climb(groups, name);
  return { ...groups, above: { ...groups.above, ...Object.fromEntries(way.map((one) => [one, way.at(-1)!])) } };
}

const ACROSS = 2.2;
const DOWN = 6;

type Picture = { ways?: string[][]; ends?: string[]; pointer?: { name: string; text: string } };

/** The groups as trees, and in front the list that holds them: for each name, who is above it. */
export function drawGroups(groups: Groups, { ways = [], ends = [], pointer }: Picture = {}): Scene {
  const names = Object.keys(groups.above);
  const { places, columns, levels } = hang(headsIn(groups), (name) => names.filter((other) => other !== name && groups.above[other] === name));
  const at = (name: string) => {
    const { column, level } = places.get(name)!;
    return spot((column - (columns - 1) / 2) * ACROSS, level * DOWN);
  };
  const stands = (i: number, down = 0) => spot((i - (names.length - 1) / 2) * ACROSS, Math.max(levels - 1, 2) * DOWN + 4.4 + down);
  const onWay = new Set(ways.flat());
  const tone = (name: string): Tone => (ends.includes(name) ? "active" : groups.above[name] === name ? "done" : "base");
  const entities: Entity[] = names.flatMap((name, i): Entity[] => [
    node(name, at(name), name, tone(name), tone(name) === "active" ? 0.9 : 0.5),
    node(`above-${name}`, stands(i), groups.above[name], groups.above[name] === name ? "done" : "base", 0.4),
    { kind: "label", id: `of-${name}`, at: stands(i, 2.3), text: name },
  ]);
  for (const name of names) {
    if (groups.above[name] !== name) {
      entities.push({ kind: "arrow", id: `${name}-${groups.above[name]}`, from: name, to: groups.above[name], tone: onWay.has(name) ? "active" : "base" });
    }
  }
  if (pointer) {
    const [x, y] = at(pointer.name);
    entities.push({ kind: "pointer", id: "pointer", at: [x, y, ends.includes(pointer.name) ? 0.9 : 0.5], text: pointer.text });
  }
  return { entities };
}

const names = ["A", "B", "C", "D", "E", "F", "G"];
const none = alone(names);
const ab = join(none, "A", "B").groups;
const cd = join(ab, "C", "D").groups;
const four = join(cd, "B", "D").groups;
const five = join(four, "E", "D").groups;
const line = (names: string[]): Groups => ({ above: Object.fromEntries(names.map((name, i) => [name, names[i + 1] ?? name])), size: {} });
const long = line(["A", "B", "C", "D"]);
const groupsNow = (groups: Groups) => counters({ Groups: headsIn(groups).length });

const steps: Step[] = [
  {
    title: "Can these two reach each other?",
    text: "Seven computers, and cables that are plugged in one after another. At any moment somebody may ask: are B and D connected? Searching the whole network for each question would be slow.",
    scene: drawGroups(none),
    counters: groupsNow(none),
  },
  {
    title: "Every group has a head",
    text: "All computers that are connected form a group, and one of them is its head. To compare two groups, compare their heads. At first each computer is alone, so it is its own head. The row in front stores that.",
    callout: { kind: "idea", text: "Two are connected if they have the same head." },
    scene: drawGroups(none, { ends: ["B", "D"] }),
    counters: groupsNow(none),
    lines: [0],
  },
  {
    title: "A cable joins A and B",
    text: "Now they are one group and need one head. Let B point at A. In the row, only one place has changed: the one for B now holds A.",
    scene: drawGroups(ab, { ends: ["B"], ways: [["B"]], pointer: { name: "A", text: "head" } }),
    counters: groupsNow(ab),
    lines: [4, 5, 7],
  },
  {
    title: "Another one joins C and D",
    text: "The same again: D points at C. Two pairs and three computers alone make 5 groups.",
    scene: drawGroups(cd, { ends: ["D"], ways: [["D"]], pointer: { name: "C", text: "head" } }),
    counters: groupsNow(cd),
    lines: [4, 5, 7],
  },
  {
    title: "Join B and D: the heads meet",
    text: "The cable runs from B to D, but both belong to groups. So climb up to their heads, A and C, and let C point at A. With it comes everybody below C, and again only one place changed.",
    scene: drawGroups(four, { ends: ["C"], ways: [["C"]], pointer: { name: "A", text: "head" } }),
    counters: groupsNow(four),
    lines: [4, 5, 7],
  },
  {
    title: "Are B and D connected?",
    text: "Climb from both. B leads to A. D leads to C and then to A. It is the same head, so yes. No cable had to be followed, and nothing had to be searched.",
    scene: drawGroups(four, { ends: ["B", "D"], ways: [climb(four, "B"), climb(four, "D")], pointer: { name: "A", text: "same head" } }),
    counters: counters({ Groups: headsIn(four).length, "Steps up": climb(four, "B").length + climb(four, "D").length - 2 }),
    lines: [1, 2],
  },
  {
    title: "The small group goes below the large one",
    text: "E joins D. If A had to point at E, four computers would be one step further from their head. If E points at A, nobody is. So the larger group keeps its head.",
    callout: { kind: "idea", text: "This rule alone keeps the way up short: fewer than 20 steps for a million." },
    scene: drawGroups(five, { ends: ["E"], ways: [["E"]], pointer: { name: "A", text: "group of 5" } }),
    counters: groupsNow(five),
    lines: [6, 7],
  },
  {
    title: "A cable between B and E changes nothing",
    text: "Both climb to A, so they are connected already. This cable is not needed. It closes a loop, and we noticed that without looking for one.",
    scene: drawGroups(five, { ends: ["B", "E"], ways: [climb(five, "B"), climb(five, "E")], pointer: { name: "A", text: "same head" } }),
    counters: groupsNow(five),
    lines: [4, 5],
  },
  {
    title: "Without care, it becomes a chain",
    text: "Suppose each head was simply hung below the next one. Then A must climb through all the others to find its head. With a million computers, that would be a million steps.",
    callout: { kind: "watch-out", text: "A tree that has grown into a line is no better than a list." },
    scene: drawGroups(long, { ends: ["A"], ways: [climb(long, "A")], pointer: { name: "D", text: "head" } }),
    counters: counters({ "Steps up": climb(long, "A").length - 1 }),
    lines: [1, 2],
  },
  {
    title: "Tidy up on the way",
    text: "Once A has climbed all the way, it knows the head. So let everybody it passed point straight at it. The next question takes one step.",
    callout: { kind: "cost", text: "With both tricks, each question takes almost O(1) on average, whatever the size." },
    scene: drawGroups(shorten(long, "A"), { ends: ["A"], ways: [climb(long, "A")], pointer: { name: "D", text: "head" } }),
    counters: counters({ "Steps up": 1 }),
    lines: [3],
  },
  {
    title: "The whole idea",
    text: "Each group is a small tree that leads up to its head. To compare two, find both heads. To join two groups, hang the smaller head below the larger one. All of it fits in one list.",
    scene: drawGroups(five, { pointer: { name: "A", text: "head" } }),
  },
];

export const build: BuildSteps = (values) => {
  const links = readLinks(values.links);
  if (typeof links === "string") return { error: links };
  let groups = alone(namesIn(links));
  const recorded = links.map(({ from, to }): Step => {
    const { groups: after, big, small, joined } = join(groups, from, to);
    const heads = [from, to].map((name) => headOf(groups, name));
    const isEven = joined && groups.size[big] === groups.size[small];
    groups = after;
    return joined
      ? {
          title: `Join ${from} and ${to}`,
          text: `Their heads are ${listing(heads)}. ${isEven ? "Both groups are equally large, so either could go below the other." : `${big} has the larger group and stays on top.`} Now ${small} points at ${big}, and the group has ${after.size[big]} members.`,
          scene: drawGroups(after, { ends: [small], ways: [[small]], pointer: { name: big, text: "head" } }),
          counters: groupsNow(after),
          lines: isEven ? [4, 5, 7] : [4, 5, 6, 7],
        }
      : {
          title: `${from} and ${to} are connected already`,
          text: `Both lead up to ${big}. So this line closes a loop, and nothing changes.`,
          scene: drawGroups(after, { ends: [from, to], ways: [climb(after, from), climb(after, to)], pointer: { name: big, text: "same head" } }),
          counters: groupsNow(after),
          lines: [4, 5],
        };
  });
  const heads = headsIn(groups);
  const members = (head: string) => Object.keys(groups.above).filter((name) => headOf(groups, name) === head);
  return {
    steps: [
      ...recorded,
      {
        title: `${count(heads.length, "group")} in the end`,
        text: heads.length === 1 ? "Everything is connected." : `Connected are ${heads.map((head) => listing(members(head))).join("; and ")}.`,
        scene: drawGroups(groups),
        counters: groupsNow(groups),
      },
    ],
  };
};

export const python = `class UnionFind:
    def __init__(self, names):
        self.above = {name: name for name in names}
        self.size = {name: 1 for name in names}

    def head(self, name):
        top = name
        while self.above[top] != top:
            top = self.above[top]
        while self.above[name] != top:      # tidy up on the way
            self.above[name], name = top, self.above[name]
        return top

    def join(self, a, b):
        a, b = self.head(a), self.head(b)
        if a == b:
            return False        # already connected
        if self.size[a] < self.size[b]:
            a, b = b, a
        self.above[b] = a
        self.size[a] += self.size[b]
        return True`;

export const javascript = `class UnionFind {
  constructor(names) {
    this.above = new Map(names.map((name) => [name, name]));
    this.size = new Map(names.map((name) => [name, 1]));
  }

  head(name) {
    let top = name;
    while (this.above.get(top) !== top) top = this.above.get(top);
    while (name !== top) {
      const next = this.above.get(name);
      this.above.set(name, top); // tidy up on the way
      name = next;
    }
    return top;
  }

  join(a, b) {
    let [big, small] = [this.head(a), this.head(b)];
    if (big === small) return false; // already connected
    if (this.size.get(big) < this.size.get(small)) [big, small] = [small, big];
    this.above.set(small, big);
    this.size.set(big, this.size.get(big) + this.size.get(small));
    return true;
  }
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "union-find",
  title: "Union-Find",
  seoTitle: "Union-Find (Disjoint Sets) Explained Visually",
  description:
    "See how union-find joins groups and tells in almost no time if two things are connected. Try your own connections and read the code.",
  intro:
    "Union-find keeps track of groups that grow together. It can join two groups, and tell whether two things are in the same one, both in almost constant time. Each group is a small tree, and the one at the top stands for all of it.",
  code: [
    "above[x] = x, for every x",
    "head(x):",
    "  while above[x] is not x: go up",
    "  let all on the way point at the head",
    "join(a, b):",
    "  a, b = head(a), head(b); if equal: done",
    "  if b has the larger group: swap a and b",
    "  above[b] = a",
  ],
  steps,
  input: [{ name: "links", label: "Your connections, letters from A to H", value: "A-B, C-D, E-F, B-C, D-A, F-G" }],
  questions: [
    {
      after: "Another one joins C and D",
      ask: "Now a cable joins B and D. What must change?",
      options: ["Every computer in both groups", "Only one head", "B and D swap places"],
      answer: 1,
      why: "If C points at A, then everybody below C has the head A as well.",
    },
    {
      after: "The small group goes below the large one",
      ask: "Now a cable joins B and E. What does union-find notice?",
      options: ["Both have the same head already", "E needs a new head", "Two groups become one"],
      answer: 0,
      why: "B and E both lead up to A. The cable only adds a second way between them.",
    },
  ],
  notes: [
    {
      title: "Union-find code",
      paragraphs: ["The function that joins returns false if both were connected already. That answer is often what you want."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is it?",
      list: [
        "Neither trick: O(n) for a question in the worst case.",
        "Small below large: O(log n).",
        "Both tricks: so close to constant that the difference never matters. It is written O(α(n)), and α(n) is at most 4 for any number you could store.",
        "Memory: O(n).",
      ],
    },
    {
      title: "Where it is used",
      list: [
        "Kruskal's algorithm for the cheapest network. It skips lines that would close a loop.",
        "Finding connected areas in a picture.",
        "Accounts that share a phone number or an address: do they belong to one person?",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Joining a and b themselves instead of their heads. This tears groups apart.",
        "Comparing who is directly above two names. Only the heads say if they are together.",
        "Trying to take a connection away. Union-find can only join. For that you need a new start or another structure.",
      ],
    },
  ],
  keywords: ["union find", "disjoint set", "dsu", "connected components", "path compression", "union by size", "groups"],
  related: [
    { path: "/algorithms/minimum-spanning-tree", why: "Uses it to build the cheapest network." },
    { path: "/algorithms/graph-basics", why: "Nodes, edges and connected parts from the beginning." },
  ],
};
