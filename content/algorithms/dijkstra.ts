import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { count, counters, listing, namesIn, otherEnd, readLinks, ring, spot, web, type Link, type Places } from "../kit";

type Change = { name: string; before?: number; now: number };
type Event = { place: string; best: Record<string, number>; from: Record<string, string>; settled: string[]; changes: Change[]; kept: string[] };

/** The real algorithm. It records each place it settles, and stops at the target. */
export function dijkstra(links: Link[], start: string, target?: string) {
  const best: Record<string, number> = { [start]: 0 };
  const from: Record<string, string> = {};
  const settled: string[] = [];
  const events: Event[] = [];
  for (;;) {
    const waiting = Object.keys(best).filter((name) => !settled.includes(name));
    if (waiting.length === 0) break;
    const place = waiting.reduce((nearest, name) => (best[name] < best[nearest] ? name : nearest));
    settled.push(place);
    const changes: Change[] = [];
    const kept: string[] = [];
    for (const link of place === target ? [] : links) {
      const other = otherEnd(link, place);
      if (!other || settled.includes(other)) continue;
      const now = best[place] + link.cost!;
      if (now < (best[other] ?? Infinity)) {
        changes.push({ name: other, before: best[other], now });
        best[other] = now;
        from[other] = place;
      } else kept.push(other);
    }
    events.push({ place, best: { ...best }, from: { ...from }, settled: [...settled], changes, kept });
    if (place === target) break;
  }
  return events;
}

/** The way to a place, by going back from it. */
function wayTo(target: string, from: Record<string, string>): string[] {
  return from[target] ? [...wayTo(from[target], from), target] : [target];
}

export const roads: Link[] = [
  { from: "A", to: "B", cost: 6 },
  { from: "A", to: "C", cost: 2 },
  { from: "B", to: "C", cost: 3 },
  { from: "B", to: "D", cost: 5 },
  { from: "C", to: "D", cost: 9 },
  { from: "C", to: "E", cost: 7 },
  { from: "B", to: "F", cost: 12 },
  { from: "D", to: "F", cost: 8 },
  { from: "E", to: "F", cost: 4 },
];
export const map: Places = {
  A: spot(-7.6, 6),
  B: spot(-3.4, 0),
  C: spot(-3.4, 11.6),
  D: spot(0.6, 7.2),
  E: spot(3.4, 13),
  F: spot(7.2, 5.4),
};
const joins = ({ from, to }: Link, a: string, b: string) => (from === a && to === b) || (from === b && to === a);
export const isOn = (way: string[], link: Link) => way.some((name, i) => i > 0 && joins(link, way[i - 1], name));
export const costOf = (way: string[], links: Link[]) => way.slice(1).reduce((sum, name, i) => sum + links.find((link) => joins(link, way[i], name))!.cost!, 0);

/** Green: settled for good, with the road that leads there. Red: the place we look from now. */
function draw(places: Places, links: Link[], { place, best, from, settled }: Event, pointer = "nearest"): Scene {
  const tone = (name: string): Tone => (name === place ? "active" : settled.includes(name) ? "done" : name in best ? "base" : "muted");
  const isKnown = (link: Link) => settled.some((name) => from[name] && joins(link, name, from[name]));
  return web({
    places,
    links,
    tone,
    lineTone: (link) => (isKnown(link) ? "done" : otherEnd(link, place) && !settled.includes(otherEnd(link, place)!) ? "active" : "base"),
    below: (name) => (name in best ? `${best[name]} min` : "?"),
    pointer: { name: place, text: pointer },
  });
}

const drawWay = (places: Places, links: Link[], way: string[], tone: Tone = "done"): Scene =>
  // No words here, but room for them, so the costs stay where they are in the other steps.
  web({ places, links, tone: (name) => (way.includes(name) ? tone : "muted"), lineTone: (link) => (isOn(way, link) ? tone : "muted"), below: () => undefined });

/** What we learn at one place, in a sentence or two. */
function news({ place, best, changes, kept }: Event) {
  const better = changes.filter(({ before }) => before !== undefined);
  const first = changes.filter(({ before }) => before === undefined);
  return [
    ...better.map(({ name, before, now }) => `${name} gets better: ${best[place]} + ${now - best[place]} = ${now} minutes instead of ${before}.`),
    first.length > 0 ? `New on the map: ${listing(first.map(({ name, now }) => `${name} in ${now}`))}.` : "",
    kept.length > 0 ? `The way over ${place} is no faster for ${listing(kept)}, so nothing changes there.` : "",
    changes.length + kept.length === 0 ? "It leads to no new place." : "",
  ].filter(Boolean).join(" ");
}

function record(places: Places, links: Link[], start: string, target: string): Step[] {
  const total = Object.keys(places).length;
  return dijkstra(links, start, target).map((event, i): Step => {
    const { place, best, settled } = event;
    const isFound = place === target;
    return {
      title: isFound ? `${place} is the nearest: we are done` : i === 0 ? `Start at ${place}, with 0 minutes` : `${place} is the nearest, at ${best[place]}`,
      text: isFound
        ? `No open place is nearer, so no other way can still beat this one. ${place} is ${best[place]} minutes away.`
        : `${i === 0 ? "" : `Nobody can reach ${place} faster, so ${best[place]} is final. `}${news(event)}`,
      scene: draw(places, links, event, isFound ? "found" : i === 0 ? "start" : "nearest"),
      counters: counters({ Final: `${settled.length} of ${total}`, [`Best to ${target}`]: best[target] === undefined ? "?" : `${best[target]} min` }),
      lines: isFound ? [2, 3] : i === 0 ? [0, 1, 2, 4, 5] : event.changes.length > 0 ? [2, 4, 5] : [2, 4],
    };
  });
}

const [start, target] = ["A", "F"];
const recorded = record(map, roads, start, target);
const final = dijkstra(roads, start, target).at(-1)!;
const best = wayTo(target, final.from);
const fewest = ["A", "B", "F"];

const steps: Step[] = [
  {
    title: "What is the fastest way from A to F?",
    text: `The numbers are minutes. The way with the fewest roads goes over B, and it takes ${costOf(fewest, roads)} minutes. Is there a faster one? Trying every way works here, but not on the map of a country.`,
    scene: drawWay(map, roads, fewest, "active"),
  },
  {
    ...recorded[0],
    text: "In front of each place stands the best time we know so far. A question mark means that we know no way yet. From A we see two roads: B in 6 minutes and C in 2.",
    callout: { kind: "idea", text: "Always go on from the nearest place that is not final yet." },
  },
  {
    ...recorded[1],
    text: `C is final: any other way there starts with 6 minutes to B, which is longer already. Now look from C. ${news(dijkstra(roads, start, target)[1])}`,
  },
  ...recorded.slice(2),
  {
    title: `Go back to find the way: ${best.join(", ")}`,
    text: `Each place remembers from where its best time came: F from E, E from C, C from A. It is one road more than over B, but ${costOf(fewest, roads) - costOf(best, roads)} minutes faster.`,
    scene: drawWay(map, roads, best),
    counters: counters({ Roads: best.length - 1, Minutes: costOf(best, roads) }),
    lines: [3],
  },
  {
    title: "No number may be below zero",
    text: "C was final at 2, because every other way was longer already. But say the numbers are money, and the one-way road from B to C pays you 5. Then the way over B costs 6 − 5 = 1. The promise is broken, and the answers are wrong.",
    callout: { kind: "watch-out", text: "With negative costs, use the Bellman-Ford algorithm instead." },
    scene: web({ places: { A: map.A, B: map.B, C: map.C }, links: roads.slice(0, 3).map((road) => (road.from === "B" ? { ...road, cost: -5 } : road)), directed: true, tone: (name) => (name === "C" ? "active" : "base"), lineTone: ({ to, from }) => (to === "B" || from === "B" ? "active" : "base"), below: (name) => (name === "C" ? "2, or 1?" : undefined) }),
  },
  {
    title: "A heap finds the nearest quickly",
    text: "In each round we need the nearest open place. Searching through all of them is slow on a big map. A heap has it on top, and needs only a few swaps to take it out.",
    callout: { kind: "cost", text: "V places and E roads take O((V + E) log V) time with a heap." },
    scene: draw(map, roads, dijkstra(roads, start, target)[2]),
    lines: [2],
  },
  {
    title: "The whole idea",
    text: "Start with 0 at the start. Take the nearest place that is not final, and see if the ways over it are faster. Repeat until the target is taken. The search grows like a puddle, always at its nearest edge.",
    scene: draw(map, roads, final, "found"),
  },
];

export const build: BuildSteps = (values) => {
  const links = readLinks(values.roads, "cost");
  if (typeof links === "string") return { error: links };
  const names = namesIn(links);
  const [start, target] = [values.start, values.target].map((text) => text.trim().toUpperCase());
  for (const name of [start, target]) if (!names.includes(name)) return { error: `Start and target must be on your roads: ${listing(names)}.` };
  if (start === target) return { error: "Choose two different places." };
  const places = ring(names);
  const last = dijkstra(links, start, target).at(-1)!;
  const way = wayTo(target, last.from);
  return {
    steps: [
      { title: `The fastest way from ${start} to ${target}`, text: "Your own map. Watch which place is final next.", scene: web({ places, links, tone: (name) => (name === start || name === target ? "active" : "base") }) },
      ...record(places, links, start, target),
      last.place === target
        ? { title: `The way: ${way.join(", ")}`, text: `It has ${count(way.length - 1, "road")} and takes ${costOf(way, links)} minutes. No other way is faster.`, scene: drawWay(places, links, way), counters: counters({ Roads: way.length - 1, Minutes: costOf(way, links) }), lines: [3] }
        : { title: `There is no way to ${target}`, text: `Every place that can be reached from ${start} is final, and ${target} is not among them.`, scene: draw(places, links, last), lines: [2] },
    ],
  };
};

export const python = `import heapq

def fastest(graph, start, target):
    best = {start: 0}
    came_from = {}
    heap = [(0, start)]
    while heap:
        time, place = heapq.heappop(heap)
        if place == target:
            way = [place]
            while place in came_from:
                place = came_from[place]
                way.append(place)
            return time, way[::-1]
        if time > best[place]:
            continue        # an old entry, a faster way came later
        for other, cost in graph[place].items():
            total = time + cost
            if total < best.get(other, float("inf")):
                best[other] = total
                came_from[other] = place
                heapq.heappush(heap, (total, other))
    return None

graph = {
    "A": {"B": 6, "C": 2},
    "B": {"A": 6, "C": 3},
    "C": {"A": 2, "B": 3},
}
fastest(graph, "A", "B")    # (5, ["A", "C", "B"])`;

export const javascript = `// Looks through all open places for the nearest. Fine for small maps, use a heap for large ones.
function fastest(graph, start, target) {
  const best = new Map([[start, 0]]);
  const cameFrom = new Map();
  const open = new Set([start]);
  while (open.size > 0) {
    let place;
    for (const name of open) {
      if (place === undefined || best.get(name) < best.get(place)) place = name;
    }
    open.delete(place);
    const time = best.get(place);
    if (place === target) {
      const way = [place];
      while (cameFrom.has(way[0])) way.unshift(cameFrom.get(way[0]));
      return { time, way };
    }
    for (const [other, cost] of Object.entries(graph[place])) {
      if (time + cost < (best.get(other) ?? Infinity)) {
        best.set(other, time + cost);
        cameFrom.set(other, place);
        open.add(other);
      }
    }
  }
  return null;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "dijkstra",
  title: "Dijkstra's Algorithm",
  seoTitle: "Dijkstra's Algorithm Visualization, Step by Step",
  description:
    "Watch Dijkstra's algorithm find the fastest way on a road map, always going on from the nearest place. Enter your own roads and read the code.",
  intro:
    "Dijkstra's algorithm finds the cheapest way through a graph whose lines have costs, such as minutes or kilometres. It always goes on from the nearest place that is not final yet. This works as long as no cost is negative.",
  code: [
    "best[start] = 0, all others unknown",
    "while places are open:",
    "  take the nearest open place, it is final",
    "  if it is the target: follow the way back",
    "  for each road to an open place:",
    "    if this way is faster: note it",
  ],
  steps,
  input: [
    { name: "roads", label: "Roads and minutes, letters from A to H", value: "A-B 4, B-C 5, A-D 1, D-E 2, E-C 3, C-F 6, E-F 12" },
    { name: "start", label: "Start", value: "A" },
    { name: "target", label: "Target", value: "F" },
  ],
  questions: [
    {
      after: "Start at A, with 0 minutes",
      ask: "B is 6 minutes away and C is 2. Which place is final next?",
      options: ["B, it comes first in the alphabet", "C, it is the nearest", "Both, we have seen them"],
      answer: 1,
      why: "Any other way to C would first have to go to B, and that alone takes 6 minutes.",
    },
    {
      after: "C is the nearest, at 2",
      ask: "B stands at 5 minutes now. Its direct road takes 6. How can that be?",
      options: ["The way over C is faster: 2 + 3", "The road got faster", "It is a mistake"],
      answer: 0,
      why: "A longer list of roads can still take less time. That is why we look again from each place.",
    },
  ],
  notes: [
    {
      title: "Dijkstra code",
      paragraphs: ["The graph gives, for each place, its neighbours and the cost to get there. The Python version uses the heap that comes with the language."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is it?",
      list: [
        "With a heap: O((V + E) log V), for V places and E roads.",
        "Looking through all open places each time: O(V²). That is fine for small maps, and for maps where nearly everything is joined.",
        "Without a target it finds the fastest way to every place, in the same time.",
      ],
    },
    {
      title: "Which search for which graph?",
      list: [
        "All lines cost the same: breadth-first search. It is simpler and faster.",
        "Different costs, none negative: Dijkstra.",
        "Some costs are negative: Bellman-Ford.",
        "You can guess how far the target still is: A*. It is Dijkstra that prefers places in the right direction.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Calling a place final when you first see it. It is only final when it is taken as the nearest.",
        "Using it with negative costs.",
        "Not skipping old entries in the heap. A place can be in there several times, and only the smallest counts.",
      ],
    },
  ],
  keywords: ["dijkstra", "shortest path", "fastest route", "weighted graph", "navigation", "priority queue", "a*", "bellman-ford"],
  related: [
    { path: "/algorithms/heap", why: "The part that always knows the nearest place." },
    { path: "/algorithms/minimum-spanning-tree", why: "Same map, other question: how do you join all places most cheaply?" },
  ],
};
