import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Point, Scene, Tone } from "@/lib/scene";
import { count, counters, FLAT, line, listing, node, spot } from "../kit";
import { edges, graph, places, type Graph } from "./breadth-first-search";

type Event = { kind: "visit" | "back"; node: string; path: string[]; seen: string[]; next: string | null; skipped: string[] };

/** The real algorithm, calling itself. It records each arrival at a node and each return to one. */
export function explore(graph: Graph, start: string): Event[] {
  const seen: string[] = [];
  const path: string[] = [];
  const events: Event[] = [];
  function visit(name: string) {
    seen.push(name);
    path.push(name);
    const note = (kind: Event["kind"]) => {
      const next = graph[name].find((other) => !seen.includes(other)) ?? null;
      events.push({ kind, node: name, path: [...path], seen: [...seen], next, skipped: graph[name].filter((other) => seen.includes(other)) });
    };
    note("visit");
    for (const neighbour of graph[name]) {
      if (seen.includes(neighbour)) continue;
      visit(neighbour);
      note("back");
    }
    path.pop();
  }
  visit(start);
  return events;
}

const names = Object.keys(places);
export const SLOTS = names.length; // the path can never be longer
const slot = (i: number): Point => {
  const [x, y] = spot(-6 + i * 2.1, 16);
  return [x, y, FLAT];
};

type Picture = { tone: (name: string) => Tone; current?: string; pointer?: string; path?: string[]; showPath?: boolean };

function draw({ tone, current, pointer = "here", path = [], showPath }: Picture): Scene {
  const heights = { muted: 0.2, base: 0.5, done: 0.5, active: 0.9 };
  const entities: Entity[] = names.map((name) => node(name, places[name], name, tone(name), heights[tone(name)]));
  for (const [a, b] of edges) {
    const step = path.indexOf(a);
    entities.push(line(a, b, step !== -1 && (path[step + 1] === b || path[step - 1] === b) ? "active" : "base"));
  }
  if (showPath) {
    for (let i = 0; i < SLOTS; i++) entities.push(node(`slot${i}`, slot(i).slice(0, 2) as [number, number], "", "muted", FLAT));
    path.forEach((name, i) => entities.push(node(`path${name}`, slot(i), name, i === path.length - 1 ? "active" : "base", 0.4)));
    const [x, y] = slot(-1);
    entities.push({ kind: "label", id: "path", at: [x, y], text: "path" });
  }
  if (current) {
    const [x, y] = places[current];
    entities.push({ kind: "pointer", id: "pointer", at: [x, y, heights[tone(current)]], text: pointer });
  }
  return { entities };
}

/** One step for each arrival, and one for each run of returns until there is something new to try. */
function record(start: string): Step[] {
  const events = explore(graph, start);
  const steps: Step[] = [];
  events.forEach((event, i) => {
    const { kind, node: name, path, seen, next, skipped } = event;
    // On the way back, stop only where a new branch opens, or at the very end.
    if (kind === "back" && !next && i < events.length - 1) return;
    const done = i === events.length - 1;
    const tone = (other: string): Tone => (other === name ? "active" : path.includes(other) ? "base" : seen.includes(other) ? "done" : "muted");
    const base = {
      scene: draw({ tone: done ? () => "done" : tone, current: name, path, showPath: true }),
      counters: counters({ Seen: `${seen.length} of ${names.length}`, "On the path": path.length }),
    };
    if (kind === "visit") {
      const before = path.at(-2);
      const others = skipped.filter((other) => other !== before);
      steps.push({
        ...base,
        title: before ? `Go on to ${name}` : `Start at ${name}`,
        text: next
          ? `${name} connects to ${listing(graph[name])}. ${others.length > 0 ? `We have already seen ${listing(others)}. ` : ""}The first new one is ${next}, so go there next.`
          : `${name} connects to ${listing(graph[name])}, and we have seen ${graph[name].length === 1 ? "it" : "them all"}. This is a dead end, so we have to go back.`,
        callout: !before ? { kind: "idea", text: "Go as deep as you can. The other neighbours have to wait until you come back." } : undefined,
        lines: next ? [1, 2, 3] : [1, 2],
      });
    } else {
      steps.push({
        ...base,
        title: done ? `Back at ${name}, all done` : `Back to ${name}`,
        text: done
          ? `Going back node by node, nothing new turns up. We are at the start again, and all ${seen.length} nodes have been visited, in the order ${seen.join(", ")}.`
          : `Go back along the path until there is something new. ${name} still has ${next}, so try that.`,
        lines: done ? [2] : [2, 3],
      });
    }
  });
  return steps;
}

const START = "A";
const toF = explore(graph, START).find(({ node: name }) => name === "F")!.path;

const steps: Step[] = [
  {
    title: "Visit every place, like in a maze",
    text: "These places are joined by paths. You want to visit all of them, starting at A. In a maze you would follow one way until it ends, then go back to the last turning and try another. Let's do that.",
    scene: draw({ tone: (name) => (name === START ? "active" : "base") }),
  },
  ...record(START),
  {
    title: "It does not find the shortest path",
    text: `We reached F by ${toF.join(", ")}: ${count(toF.length - 1, "step")}. But A, B, D, F takes only 3. Depth-first search finds a path if there is one, and it does not care how long it is.`,
    callout: { kind: "watch-out", text: "For the fewest steps, use breadth-first search." },
    scene: draw({ tone: (name) => (toF.includes(name) ? "base" : "muted"), current: "F", pointer: `${toF.length - 1} steps`, path: toF }),
  },
  {
    title: "The whole idea",
    text: "Mark where you are, and go on to a neighbour you have not seen. If there is none, go back one and look again. Stop when you are back at the start.",
    callout: { kind: "cost", text: "V nodes and E lines take O(V + E) time." },
    scene: draw({ tone: () => "done", path: toF }),
  },
];

export const build: BuildSteps = (values) => {
  const start = values.start.trim().toUpperCase();
  if (!names.includes(start)) return { error: `Use a letter from ${names[0]} to ${names.at(-1)}.` };
  return {
    steps: [
      {
        title: `Visit everything from ${start}`,
        text: "Same graph, another start. Neighbours are tried in the order of the alphabet.",
        scene: draw({ tone: (name) => (name === start ? "active" : "base") }),
      },
      ...record(start),
    ],
  };
};

export const python = `def depth_first(graph, node, seen=None):
    if seen is None:
        seen = []
    seen.append(node)
    for neighbour in graph[node]:
        if neighbour not in seen:
            depth_first(graph, neighbour, seen)
    return seen`;

export const javascript = `function depthFirst(graph, node, seen = new Set()) {
  seen.add(node);
  for (const neighbour of graph[node]) {
    if (!seen.has(neighbour)) depthFirst(graph, neighbour, seen);
  }
  return [...seen];
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "depth-first-search",
  title: "Depth-First Search",
  seoTitle: "Depth-First Search (DFS) Visualization",
  description:
    "Follow depth-first search down one path to its end, back to the last turning, and on. Pick your own start, then read the code and mistakes.",
  intro:
    "Depth-first search explores a graph by following one path as far as it goes, then stepping back to the last place with something new. It visits everything that can be reached, but not by the shortest way.",
  code: [
    "function visit(node):",
    "  mark node as seen",
    "  for each neighbour of node:",
    "    if it is not seen: visit(neighbour)",
  ],
  steps,
  input: [{ name: "start", label: "Start, from A to G", value: "E" }],
  questions: [
    {
      after: "Go on to F",
      ask: "F is a dead end. Where do you go now?",
      options: ["Back to A", "To D again", "Back to E"],
      answer: 2,
      why: "E is where you came from, and it may still have a neighbour you have not seen.",
    },
    {
      after: "Back at A, all done",
      ask: "The search reached F by A, B, D, C, E, F. Was that the shortest way?",
      options: ["Yes", "No, there is a shorter one"],
      answer: 1,
      why: "D is joined to F directly. The search went to C first, only because C came first in the list.",
    },
  ],
  notes: [
    {
      title: "Depth-first search code",
      paragraphs: [
        "The graph maps each node to a list of its neighbours. Both versions return the nodes in the order they were visited. The Python version looks through a list to see if a node was seen, which is fine for small graphs. For large ones, keep a set as well.",
      ],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "What it is good for",
      list: [
        "Finding everything that is connected to a place.",
        "Finding cycles, such as two tasks that wait for each other.",
        "Putting tasks in an order that respects what must come first.",
        "Puzzles and mazes, where you try a choice and take it back if it fails.",
      ],
    },
    {
      title: "BFS or DFS?",
      list: [
        "Both visit everything in O(V + E) time.",
        "BFS uses a queue and spreads out evenly. It finds the fewest steps.",
        "DFS uses a stack, or recursion, and goes deep first. It is often shorter to write, and needs less memory in wide graphs.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Not marking nodes as seen. In a graph with a loop, the search then runs round for ever.",
        "Trusting it to find the shortest path.",
        "Recursion that goes too deep. For a long chain of nodes, use a loop with your own stack.",
      ],
    },
  ],
  keywords: ["dfs", "graph", "backtracking", "maze", "recursion", "stack", "traversal", "connected"],
  related: [
    { path: "/algorithms/topological-sort", why: "Puts tasks in an order that respects what must come first." },
    { path: "/algorithms/breadth-first-search", why: "Same graph, other habit: explore evenly in all directions." },
    { path: "/algorithms/stack", why: "What the path is: the latest place is always on top." },
  ],
};
