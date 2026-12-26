import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, count, counters, GAP, listing, namesIn, otherEnd, readLinks, ring, spot, thousands, web, type Link, type Places } from "../kit";

/** For each name, the names it is joined to. */
export const neighbours = (names: string[], links: Link[]): Record<string, string[]> =>
  Object.fromEntries(names.map((name) => [name, links.flatMap((link) => otherEnd(link, name) ?? [])]));

/** The real algorithm: goes on from each name to everything it can reach. Returns the groups that are not joined to each other. */
export function groupsOf(names: string[], links: Link[]): string[][] {
  const next = neighbours(names, links);
  const groups: string[][] = [];
  for (const name of names) {
    if (groups.some((group) => group.includes(name))) continue;
    const group = new Set([name]);
    for (const member of group) for (const other of next[member]) group.add(other);
    groups.push([...group].sort());
  }
  return groups;
}

const pairs = (text: string): Link[] => text.split(" ").map((pair) => ({ from: pair.split("-")[0], to: pair.split("-")[1] }));
const friends = pairs("Ana-Ben Ana-Cem Ben-Cem Cem-Dia Dia-Eli Fay-Gus");
const follows = pairs("Ana-Ben Ben-Cem Cem-Ana Cem-Dia Eli-Dia Fay-Gus");
const walks = friends.map((link, i) => ({ ...link, cost: [4, 9, 3, 12, 5, 2][i] }));
const names = namesIn(friends);
const next = neighbours(names, friends);
const places: Places = {
  Ana: spot(-7.6, 3.4),
  Ben: spot(-3.8, 0),
  Cem: spot(-3.4, 8),
  Dia: spot(0.8, 4),
  Eli: spot(1.6, 11),
  Fay: spot(5.8, 1.6),
  Gus: spot(6.6, 9),
};
const has = (list: string[], { from, to }: Link) => list.includes(from) && list.includes(to);
const path = ["Ana", "Cem", "Dia", "Eli"];
const loop = ["Ana", "Ben", "Cem"];
const isOnPath = ({ from, to }: Link) => path.some((name, i) => (name === from && path[i + 1] === to) || (name === to && path[i + 1] === from));

/** Each name with the names it is joined to in front of it. */
function drawLists(names: string[], next: Record<string, string[]>): Scene {
  return {
    entities: names.flatMap((name, i): Entity[] => [
      { kind: "block", id: `list-${name}`, at: [i * GAP, 0], size: [1, 1, 0.9], tone: "active", text: name },
      ...next[name].map((other, j): Entity => ({ kind: "block", id: `${name}-has-${other}`, at: [i * GAP, (j + 1) * GAP + 0.3], size: [1, 1, 0.4], tone: "done", text: other })),
    ]),
  };
}

/** A square for every pair: 1 if the two are joined, and 0 if not. */
function drawTable(names: string[], next: Record<string, string[]>): Scene {
  return {
    entities: names.flatMap((name, i): Entity[] => [
      { kind: "label", id: `row-${name}`, at: [-0.9, i * GAP + 0.5], text: name },
      { kind: "label", id: `column-${name}`, at: [i * GAP + 0.5, -0.9], text: name },
      ...names.map((other, j): Entity => {
        const isJoined = next[name].includes(other);
        return { kind: "block", id: `${name}-${other}`, at: [j * GAP, i * GAP], size: [1, 1, isJoined ? 0.6 : 0.12], tone: isJoined ? "done" : "muted", text: isJoined ? "1" : "0" };
      }),
    ]),
  };
}

const [PEOPLE, EACH] = [1000, 10];

const steps: Step[] = [
  {
    title: "Who knows whom?",
    text: "Seven people, and a line between two of them if they are friends. A list could hold the people. But what matters here is who belongs to whom, and that is what a graph is for.",
    scene: web({ places, links: friends }),
  },
  {
    title: "Only the lines count",
    text: "We moved everybody, and nothing has changed: each person still has the same friends. So these two pictures are the same graph. The points are called nodes, and the lines edges.",
    callout: { kind: "idea", text: "A graph is a set of nodes and a set of edges. How you draw it is up to you." },
    scene: web({ places: ring(names), links: friends }),
    counters: counters({ Nodes: names.length, Edges: friends.length }),
  },
  {
    title: "Count the lines at a node",
    text: `Cem has ${next.Cem.length} friends, so the degree of Cem is ${next.Cem.length}. Add up all degrees and you get ${friends.length * 2}, twice the number of edges, because each line ends at two people.`,
    scene: web({ places, links: friends, tone: (name) => (name === "Cem" ? "active" : "base"), lineTone: (link) => (otherEnd(link, "Cem") ? "active" : "base"), below: (name) => String(next[name].length) }),
    counters: counters({ Edges: friends.length, "All degrees": friends.length * 2 }),
  },
  {
    title: "A path leads from node to node",
    text: `Ana and Eli are not friends, but there is a path: ${path.join(", ")}. It has ${path.length - 1} edges. That is how a message or a rumour gets from one to the other.`,
    scene: web({ places, links: friends, tone: (name) => (path.includes(name) ? "done" : "muted"), lineTone: (link) => (isOnPath(link) ? "done" : "muted") }),
  },
  {
    title: "A cycle leads back to the start",
    text: `${listing(loop)} are all friends of each other. So you can walk round and arrive where you began. Programs must watch for this, or they walk in a circle for ever.`,
    callout: { kind: "watch-out", text: "Mark the nodes you have visited. A graph with no cycles, all in one piece, is called a tree." },
    scene: web({ places, links: friends, tone: (name) => (loop.includes(name) ? "active" : "muted"), lineTone: (link) => (has(loop, link) ? "active" : "muted") }),
  },
  {
    title: "It may fall into pieces",
    text: "No path leads from Ana to Fay. This graph has two parts that know nothing of each other. A search that starts at Ana will never find Fay or Gus.",
    scene: web({ places, links: friends, tone: (name) => (name === "Fay" || name === "Gus" ? "active" : "done"), lineTone: ({ from }) => (from === "Fay" ? "active" : "done") }),
    counters: counters({ Parts: groupsOf(names, friends).length }),
  },
  {
    title: "Lines can have a direction",
    text: "Friends know each other. Following somebody online is different: Eli follows Dia, but Dia does not follow Eli. Then each edge is an arrow. Links between web pages and one-way streets work like this too.",
    scene: web({ places, links: follows, directed: true, tone: (name) => (name === "Eli" || name === "Dia" ? "active" : "base"), lineTone: ({ from }) => (from === "Eli" ? "active" : "base") }),
  },
  {
    title: "Lines can have a number",
    text: "Here it is the walk between two homes, in minutes. It could also be a price or a distance. From Ana to Cem there is a direct line of 9, but the walk by Ben takes only 7.",
    scene: web({ places, links: walks, tone: (name) => (loop.includes(name) ? "done" : "base"), lineTone: ({ from, to }) => (to === "Ben" || (from === "Ben" && to === "Cem") ? "done" : "base") }),
  },
  {
    title: "Store it: a list for each node",
    text: "A program can't look at a drawing. So keep a list of friends for each person. Ana's list has Ben, and Ben's has Ana, so each line is stored twice. All neighbours of a person are ready to read.",
    scene: drawLists(names, next),
    lines: [0, 1, 2, 3, 4],
  },
  {
    title: "Or a table with every pair",
    text: "Write 1 where two people are friends, and 0 where they are not. To see if two are friends, look at one square. But most of the squares are 0, and they all take up space.",
    scene: drawTable(names, next),
  },
  {
    title: "Most graphs need lists",
    text: `Take ${thousands(PEOPLE)} people with ${EACH} friends each. The lists hold ${thousands(PEOPLE * EACH)} entries, and the table ${thousands(PEOPLE * PEOPLE)} squares. A table only pays off when nearly everything is joined.`,
    callout: { kind: "cost", text: "Lists take O(V + E) memory and a table O(V²), for V nodes and E edges." },
    scene: {
      entities: bars([
        { name: "Lists", value: PEOPLE * EACH, label: thousands(PEOPLE * EACH) },
        { name: "Table", value: PEOPLE * PEOPLE, label: thousands(PEOPLE * PEOPLE) },
      ]),
    },
  },
  {
    title: "The whole idea",
    text: "A graph is nodes and the lines between them. Lines may have a direction or a number. Store a list of neighbours for each node. Then a route, a friendship or a plan of tasks all become the same kind of problem.",
    scene: web({ places, links: friends, tone: () => "done", lineTone: () => "done" }),
  },
];

export const build: BuildSteps = (values) => {
  const links = readLinks(values.links);
  if (typeof links === "string") return { error: links };
  const names = namesIn(links);
  const places = ring(names);
  const next = neighbours(names, links);
  const groups = groupsOf(names, links);
  const most = names.reduce((best, name) => (next[name].length > next[best].length ? name : best));
  const hasCycle = links.length > names.length - groups.length;
  return {
    steps: [
      {
        title: `${count(names.length, "node")} and ${count(links.length, "edge")}`,
        text: `The number in front of each node is its degree. ${most} has the highest, ${next[most].length}. Together they are ${links.length * 2}, twice the number of edges.`,
        scene: web({ places, links, tone: (name) => (name === most ? "active" : "base"), lineTone: (link) => (otherEnd(link, most) ? "active" : "base"), below: (name) => String(next[name].length) }),
        counters: counters({ Nodes: names.length, Edges: links.length }),
      },
      { title: "Its lists", text: "Each node with its neighbours in front of it. Every edge is there twice, once for each end.", scene: drawLists(names, next), lines: [0, 1, 2, 3, 4] },
      {
        title: groups.length === 1 ? "All in one piece" : `It has ${groups.length} parts`,
        text: `${groups.length === 1 ? "You can get from every node to every other." : `No line joins ${groups.map((group) => listing(group)).join(" to ")}.`} ${
          hasCycle ? "There is a cycle, because it has more edges than it needs to hold together." : "There is no cycle: take away any edge, and one more part falls off."
        }`,
        scene: web({ places, links, tone: (name) => (groups[0].includes(name) ? "done" : "base"), lineTone: ({ from }) => (groups[0].includes(from) ? "done" : "base") }),
        counters: counters({ Parts: groups.length, Cycle: hasCycle ? "yes" : "no" }),
      },
    ],
  };
};

export const python = `from collections import defaultdict

def make_graph(edges):
    graph = defaultdict(list)
    for a, b in edges:
        graph[a].append(b)
        graph[b].append(a)      # leave this out for one-way edges
    return graph

friends = make_graph([("Ana", "Ben"), ("Ana", "Cem"), ("Ben", "Cem")])
friends["Ana"]              # ["Ben", "Cem"]
"Cem" in friends["Ben"]     # True`;

export const javascript = `function makeGraph(edges) {
  const graph = new Map();
  const add = (from, to) => {
    if (!graph.has(from)) graph.set(from, []);
    graph.get(from).push(to);
  };
  for (const [a, b] of edges) {
    add(a, b);
    add(b, a); // leave this out for one-way edges
  }
  return graph;
}

const friends = makeGraph([["Ana", "Ben"], ["Ana", "Cem"], ["Ben", "Cem"]]);
friends.get("Ana"); // ["Ben", "Cem"]`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "graph-basics",
  title: "Graph Basics",
  seoTitle: "Graphs Explained Visually: Nodes, Edges, Paths",
  description:
    "What a graph is, shown with seven friends: nodes, edges, paths, cycles, directions and weights, and how a program stores it. Draw your own graph.",
  intro:
    "A graph is a set of points, called nodes, and lines between them, called edges. It describes anything where connections matter, such as friends, roads or web links. Programs usually store it as a list of neighbours for each node.",
  code: [
    "graph = an empty list for each node",
    "for each edge between a and b:",
    "  add b to the list of a",
    "  add a to the list of b",
    "neighbours of a: read its list",
  ],
  steps,
  input: [{ name: "links", label: "Your edges, with letters from A to H", value: "A-B, B-C, C-A, C-D, E-F" }],
  questions: [
    {
      after: "Count the lines at a node",
      ask: "Two people become friends, so there is one new line. By how much does the sum of all degrees grow?",
      options: ["By 1", "By 2", "It stays the same"],
      answer: 1,
      why: "The line has two ends, and it counts at both people.",
    },
    {
      after: "Or a table with every pair",
      ask: "A thousand people have ten friends each. What takes less memory?",
      options: ["The lists", "The table", "Both the same"],
      answer: 0,
      why: "The lists only hold friendships that exist. The table has a square for every pair, even for strangers.",
    },
  ],
  notes: [
    {
      title: "Graph code",
      paragraphs: ["Both versions turn a list of edges into lists of neighbours. This is the form that the search lessons use."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Lists or a table?",
      list: [
        "Memory: O(V + E) for lists, O(V²) for a table.",
        "All neighbours of a node: as many steps as it has neighbours with lists, V steps with a table.",
        "Are these two joined? One look with a table. With lists, look through one of them, or keep sets instead.",
      ],
    },
    {
      title: "The words you will meet",
      list: [
        "Node or vertex: a point. Edge: a line.",
        "Degree: the number of edges at a node.",
        "Directed: the edges are arrows. Weighted: the edges have numbers.",
        "Connected: there is a path between any two nodes.",
        "Tree: connected, and without a cycle. With n nodes it always has n − 1 edges.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Adding an edge in one direction only, when it should work both ways.",
        "Forgetting nodes that have no edges. They never show up in a list of edges.",
        "Taking it for granted that everything is connected.",
        "Walking through a graph without marking visited nodes.",
      ],
    },
  ],
  keywords: ["graph", "node", "vertex", "edge", "degree", "adjacency list", "adjacency matrix", "directed", "weighted", "cycle", "network"],
  related: [
    { path: "/algorithms/breadth-first-search", why: "The first question to ask a graph: what is the way with the fewest steps?" },
    { path: "/algorithms/dijkstra", why: "What to do when the lines have numbers." },
  ],
};
