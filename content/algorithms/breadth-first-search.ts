import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Point, Scene, Tone } from "@/lib/scene";
import { count, counters, FLAT, line, listing, node, spot } from "../kit";

export type Graph = Record<string, string[]>;
type Event = {
  node: string;
  added: string[];
  skipped: string[];
  queue: string[];
  seen: string[];
  found: boolean;
};

/** The real algorithm. It records what happens at each node, and the lesson draws that record. */
export function search(graph: Graph, start: string, target: string) {
  const events: Event[] = [];
  const queue = [start];
  const cameFrom = new Map<string, string | null>([[start, null]]);
  while (queue.length > 0) {
    const node = queue.shift()!;
    if (node === target) {
      events.push({ node, added: [], skipped: [], queue: [...queue], seen: [...cameFrom.keys()], found: true });
      break;
    }
    const added = graph[node].filter((next) => !cameFrom.has(next));
    const skipped = graph[node].filter((next) => cameFrom.has(next));
    for (const next of added) {
      cameFrom.set(next, node);
      queue.push(next);
    }
    events.push({ node, added, skipped, queue: [...queue], seen: [...cameFrom.keys()], found: false });
  }
  const path: string[] = [];
  if (cameFrom.has(target)) {
    for (let at: string | null = target; at !== null; at = cameFrom.get(at)!) path.unshift(at);
  }
  return { events, path };
}

export const edges: [string, string][] = [["A", "B"], ["A", "C"], ["B", "D"], ["C", "D"], ["C", "E"], ["D", "F"], ["E", "F"], ["E", "G"]];
export const places: Record<string, Point> = {
  A: spot(-7.2, 4.6),
  B: spot(-3.6, 1),
  C: spot(-3.6, 8.2),
  D: spot(0.4, 2.6),
  E: spot(0.4, 10),
  F: spot(4.8, 4.6),
  G: spot(4.8, 11.4),
};
const names = Object.keys(places);
export const graph: Graph = Object.fromEntries(
  names.map((name) => [name, edges.flatMap(([a, b]) => (a === name ? [b] : b === name ? [a] : []))]),
);

export const SLOTS = 4; // the queue is never longer in this graph; the tests check it
const slot = (i: number): Point => {
  const [x, y] = spot(-3.2 + i * 2.4, 16);
  return [x, y, FLAT];
};

type Picture = {
  tone: (name: string) => Tone;
  current?: string;
  pointer?: string;
  queue?: string[];
  path?: string[];
};

function draw({ tone, current, pointer = "take", queue, path = [] }: Picture): Scene {
  const heights: Record<Tone, number> = { muted: 0.2, base: 0.5, done: 0.5, active: 0.9 };
  const entities: Entity[] = names.map((name) => node(name, places[name], name, tone(name), heights[tone(name)]));
  for (const [a, b] of edges) {
    const step = path.indexOf(a);
    const onPath = step !== -1 && (path[step + 1] === b || path[step - 1] === b);
    entities.push(line(a, b, onPath ? "done" : a === current || b === current ? "active" : "base"));
  }
  if (queue) {
    for (let i = 0; i < SLOTS; i++) {
      const [x, y] = slot(i);
      entities.push(node(`slot${i}`, [x, y], "", "muted", FLAT));
    }
    // A node in the queue keeps its id, so it slides forward as the front is taken.
    queue.forEach((name, i) => entities.push(node(`queued${name}`, slot(i), name, "base", 0.4)));
    const [x, y] = slot(-1);
    entities.push({ kind: "label", id: "queue", at: [x, y], text: "queue" });
  }
  if (current) {
    const [x, y] = places[current];
    entities.push({ kind: "pointer", id: "pointer", at: [x, y, heights[tone(current)]], text: pointer });
  }
  return { entities };
}

function record(start: string, target: string): Step[] {
  const { events, path } = search(graph, start, target);
  const taken = new Set<string>();
  const steps = events.map(({ node, added, skipped, queue, seen, found }, i): Step => {
    taken.add(node);
    const done = new Set(taken);
    const tone = (name: string): Tone =>
      name === node ? (found ? "done" : "active") : done.has(name) ? "done" : seen.includes(name) ? "base" : "muted";
    const hops = path.length - 1;
    const base = {
      scene: draw({ tone, current: node, pointer: found ? "found" : "take", queue }),
      counters: counters({ Taken: i + 1, "In the queue": queue.length, Seen: seen.length }),
    };
    if (found) {
      return {
        ...base,
        title: `${node} is at the front`,
        text:
          hops === 0
            ? `The start is also the target, so there is nothing to search.`
            : `Take ${node} from the queue, and it is the one we want. Nodes leave the queue in order of distance, so no shorter way to ${node} exists.`,
        lines: [3, 4],
      };
    }
    const joins = added.length === 0 ? "nothing joins the queue" : `${listing(added)} ${added.length === 1 ? "joins" : "join"} the back of the queue`;
    return {
      ...base,
      title: i === 0 ? `Start with ${node}` : `Take ${node} from the front`,
      text:
        skipped.length === 0
          ? `${node} connects to ${listing(added)}. ${added.length === 1 ? "It is" : "They are"} new, so ${joins}.`
          : `${node} connects to ${listing(graph[node])}. We have already seen ${listing(skipped)}, so ${joins}.`,
      callout:
        i === 0
          ? { kind: "idea", text: "New nodes wait at the back, so everything one step away is taken before anything two steps away." }
          : undefined,
      lines: added.length > 0 ? [3, 5, 6] : [3, 5],
    };
  });
  if (path.length > 1) {
    steps.push({
      title: `The shortest path has ${count(path.length - 1, "step")}`,
      text: `Each node remembers which node added it. Follow that back from ${target} to ${start}, and you get the path: ${path.join(", ")}.`,
      scene: draw({ tone: (name) => (path.includes(name) ? "done" : "muted"), path }),
      counters: counters({ Steps: path.length - 1 }),
      lines: [4],
    });
  }
  return steps;
}

const [start, target] = ["A", "F"];

const steps: Step[] = [
  {
    title: `What is the shortest way from ${start} to ${target}?`,
    text: "This is a graph: nodes joined by lines. Think of stations and tracks, or people and friendships. You want to get from A to F in as few steps as possible.",
    scene: draw({ tone: (name) => (name === start || name === target ? "active" : "base") }),
  },
  ...record(start, target),
  {
    title: "Mark nodes when they join",
    text: "Both B and C lead to D. If D were only marked when taken, C would add it a second time. In a big graph those copies pile up and the search crawls.",
    callout: { kind: "watch-out", text: "Mark a node as seen the moment it joins the queue, not when it leaves." },
    scene: draw({ tone: (name) => (name === "D" ? "active" : name === "B" || name === "C" ? "base" : "muted"), current: "D", pointer: "added twice?" }),
    lines: [6],
  },
  {
    title: "Every node and line, once",
    text: "Each node is taken at most once, and each line is looked at once from each end. So the work grows with the size of the graph, and no faster.",
    callout: { kind: "cost", text: "Time is O(V + E): V nodes plus E lines. The queue and the seen marks need O(V) memory." },
    scene: draw({ tone: () => "done" }),
  },
  {
    title: "The whole idea",
    text: "Take the node at the front of the queue. Add its unseen neighbours to the back. Repeat. The search spreads out evenly, one step at a time, so the first time you reach a node is by a shortest path.",
    scene: draw({ tone: (name) => (["A", "B", "D", "F"].includes(name) ? "done" : "muted"), path: ["A", "B", "D", "F"] }),
  },
];

export const build: BuildSteps = (values) => {
  const [from, to] = [values.start, values.target].map((text) => text.trim().toUpperCase());
  for (const name of [from, to]) {
    if (!names.includes(name)) return { error: `Use a letter from ${names[0]} to ${names.at(-1)} for each field.` };
  }
  return {
    steps: [
      {
        title: `What is the shortest way from ${from} to ${to}?`,
        text: "Same graph, new question. Watch how the queue decides which node comes next.",
        scene: draw({ tone: (name) => (name === from || name === to ? "active" : "base") }),
      },
      ...record(from, to),
    ],
  };
};

export const python = `from collections import deque

def shortest_path(graph, start, target):
    queue = deque([start])
    came_from = {start: None}
    while queue:
        node = queue.popleft()
        if node == target:
            path = []
            while node is not None:
                path.append(node)
                node = came_from[node]
            return path[::-1]
        for neighbour in graph[node]:
            if neighbour not in came_from:
                came_from[neighbour] = node
                queue.append(neighbour)
    return None`;

export const javascript = `function shortestPath(graph, start, target) {
  const queue = [start];
  const cameFrom = new Map([[start, null]]);
  // for...of also visits nodes added to the queue during the loop
  for (const node of queue) {
    if (node === target) {
      const path = [];
      for (let at = target; at !== null; at = cameFrom.get(at)) path.push(at);
      return path.reverse();
    }
    for (const neighbour of graph[node]) {
      if (!cameFrom.has(neighbour)) {
        cameFrom.set(neighbour, node);
        queue.push(neighbour);
      }
    }
  }
  return null;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "breadth-first-search",
  title: "Breadth-First Search",
  seoTitle: "Breadth-First Search (BFS) Visualization",
  description:
    "See breadth-first search spread through a graph and find the shortest path. Pick your own start and target, then read the code and mistakes.",
  intro:
    "Breadth-first search explores a graph outwards from a starting node: first everything one step away, then two steps away, and so on. That is why it finds a path with the fewest steps.",
  code: [
    "queue = [start]",
    "mark start as seen",
    "while queue is not empty:",
    "  node = take from the front",
    "  if node is target: return its path",
    "  for each neighbour not seen:",
    "    mark it seen, add it to the back",
  ],
  steps,
  input: [
    { name: "start", label: "Start, from A to G", value: "G" },
    { name: "target", label: "Target", value: "B" },
  ],
  questions: [
    {
      after: "Start with A",
      ask: "B and C are waiting. Which one is taken first?",
      options: ["C, which came last", "B, which came first", "Both at once"],
      answer: 1,
      why: "It is a queue: first in, first out.",
    },
    {
      after: "Take B from the front",
      ask: "Next is C, which also leads to D. Does D join the queue a second time?",
      options: ["No, it has been seen", "Yes, at the back", "Yes, at the front"],
      answer: 0,
      why: "D was marked as seen when it joined.",
    },
  ],
  notes: [
    {
      title: "Breadth-first search code",
      paragraphs: ["The graph maps each node to a list of its neighbours. Both versions return the path as a list, or nothing if the target cannot be reached."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is BFS?",
      list: [
        "Time: O(V + E), where V is the number of nodes and E the number of lines.",
        "Memory: O(V) for the queue and the record of seen nodes.",
      ],
    },
    {
      title: "BFS or depth-first search?",
      list: [
        "BFS uses a queue and spreads out evenly. Use it for the fewest steps.",
        "Depth-first search uses a stack or recursion and follows one path to its end first. Use it to explore everything, find cycles or order tasks.",
        "If the lines have different lengths or costs, BFS may give the wrong answer. Use Dijkstra's algorithm instead.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Marking nodes as seen when they leave the queue instead of when they join.",
        "Forgetting to mark the start, so it gets added again.",
        "Taking from the front of a plain Python list with pop(0), which is slow for long queues. Use a deque.",
        "Using it for the cheapest route when the steps have different costs.",
      ],
    },
  ],
  keywords: ["bfs", "graph", "queue", "shortest path", "level order"],
  related: [
    { path: "/algorithms/dijkstra", why: "The fastest way when some steps take longer than others." },
    { path: "/algorithms/queue", why: "How the line it depends on adds and takes so quickly." },
    { path: "/algorithms/depth-first-search", why: "Same graph, other habit: follow one path to its end first." },
  ],
};
