import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { count, counters, listing, namesIn, readLinks, ring, tray, web, type Link, type Places } from "../kit";
import { costOf, isOn, map, roads } from "./dijkstra";
import { alone, headOf, headsIn, join, type Groups } from "./union-find";

type Event = { link: Link; joined: boolean; before: Groups; groups: Groups; chosen: Link[] };

const byCost = (links: Link[]) => [...links].sort((a, b) => a.cost! - b.cost!);
const total = (links: Link[]) => links.reduce((sum, link) => sum + link.cost!, 0);
const named = ({ from, to }: Link) => `${from} and ${to}`;

/** The real algorithm: the cheapest line first, unless its ends are joined already. Stops when everything is one group. */
export function kruskal(names: string[], links: Link[]): Event[] {
  const events: Event[] = [];
  let groups = alone(names);
  let chosen: Link[] = [];
  for (const link of byCost(links)) {
    if (headsIn(groups).length === 1) break;
    const before = groups;
    const { groups: after, joined } = join(groups, link.from, link.to);
    groups = after;
    if (joined) chosen = [...chosen, link];
    events.push({ link, joined, before, groups, chosen });
  }
  return events;
}

type Picture = { links: Link[]; places: Places; chosen?: Link[]; current?: Link; skipped?: Link[]; tone?: (name: string) => Tone; lineTone?: (link: Link) => Tone };

/** The map, and in front of it the costs in order. Green lines are built, red is the one we look at. */
function draw({ links, places, chosen = [], current, skipped = [], tone, lineTone }: Picture): Scene {
  const linked = new Set(namesIn(chosen));
  const toneOf = (link: Link): Tone => (link === current ? "active" : chosen.includes(link) ? "done" : skipped.includes(link) ? "muted" : "base");
  return web({
    places,
    links,
    tone: tone ?? ((name) => (current && (name === current.from || name === current.to) ? "active" : linked.has(name) ? "done" : "base")),
    lineTone: lineTone ?? toneOf,
    extra: tray("costs", byCost(links).map((link) => ({ id: `${link.from}${link.to}`, text: String(link.cost), tone: toneOf(link) })), links.length, places),
  });
}

function record(places: Places, links: Link[]): Step[] {
  const names = Object.keys(places);
  const skipped: Link[] = [];
  return kruskal(names, links).map(({ link, joined, before, groups, chosen }, i): Step => {
    const parts = headsIn(groups).length;
    const group = (name: string) => names.filter((other) => headOf(before, other) === headOf(before, name));
    const [one, two] = [group(link.from), group(link.to)];
    const step: Step = {
      title: joined ? `${link.cost}: join ${named(link)}` : `${link.cost}: skip ${named(link)}`,
      text: joined
        ? `${i === 0 ? "This is the cheapest line of all." : "This is the cheapest line left."} ${one.length + two.length === 2 ? `${named(link)} were not connected, so build it.` : `It joins ${listing(one)} to ${listing(two)}, so build it.`} ${parts === 1 ? "Now everything is connected." : `${parts} groups are left.`}`
        : `${named(link)} are connected already: ${listing(one)} form one group. This line would only close a loop and cost ${link.cost}. Leave it out.`,
      scene: draw({ places, links, chosen, current: link, skipped }),
      counters: counters({ Built: `${chosen.length} of ${names.length - 1}`, Cost: total(chosen), Groups: parts }),
      lines: joined ? [2, 3] : [2],
    };
    if (!joined) skipped.push(link);
    return step;
  });
}

const names = Object.keys(map);
const events = kruskal(names, roads);
const { chosen } = events.at(-1)!;
const recorded = record(map, roads);
const overNetwork = ["B", "C", "E", "F"];
const direct = roads.find(({ from, to }) => from === "B" && to === "F")!;
const cheap = roads.find(({ cost }) => cost === 7)!;
const left = ["A", "B", "C", "D"];

const steps: Step[] = [
  {
    title: "Connect all villages for the least money",
    text: `Six villages need fast internet. The numbers are the cost of a cable along each road. All ${roads.length} cables together would cost ${total(roads)}. But a village only needs one way to the others, not several.`,
    scene: draw({ places: map, links: roads }),
    counters: counters({ "All cables": total(roads) }),
  },
  {
    title: "Five cables are enough",
    text: "Each cable joins two groups into one. Six villages alone are six groups, so five cables make one. A sixth could only close a loop. The question is which five are the cheapest.",
    callout: { kind: "idea", text: "Go through the cables from cheap to expensive. Build each one that joins two groups." },
    scene: draw({ places: map, links: roads }),
    counters: counters({ Built: `0 of ${names.length - 1}`, Cost: 0, Groups: names.length }),
    lines: [0, 1],
  },
  ...recorded,
  {
    title: "Why the cheapest is never a mistake",
    text: `Before the last cable there were two groups: ${listing(left)}, and E and F. One cable has to cross the gap between them. There were three, for 7, 8 and 12. Any network must use one of them, so take the cheapest.`,
    scene: draw({ places: map, links: roads, tone: (name) => (left.includes(name) ? "done" : "base"), lineTone: (link) => (link !== cheap && chosen.includes(link) ? "done" : left.includes(link.from) !== left.includes(link.to) ? "active" : "muted") }),
    lines: [2, 3],
  },
  {
    title: "It is not the shortest way for everyone",
    text: `From B to F, a message now goes over C and E, and that way costs ${costOf(overNetwork, roads)}. The direct road costs ${direct.cost}. We asked for the cheapest network, not for the shortest ways.`,
    callout: { kind: "watch-out", text: "For the shortest way between two places, use Dijkstra's algorithm." },
    scene: draw({ places: map, links: roads, tone: (name) => (overNetwork.includes(name) ? "done" : "muted"), lineTone: (link) => (link === direct ? "active" : isOn(overNetwork, link) ? "done" : "muted") }),
  },
  {
    title: "The whole idea",
    text: `Sort the lines by cost. Take each one that joins two groups, and skip the ones that close a loop. After n − 1 lines all is connected, here for ${total(chosen)} instead of ${total(roads)}. The result is called a minimum spanning tree.`,
    callout: { kind: "cost", text: "Sorting the E lines takes the most time: O(E log E)." },
    scene: draw({ places: map, links: roads, chosen, skipped: roads.filter((road) => !chosen.includes(road)) }),
    counters: counters({ Built: `${chosen.length} of ${names.length - 1}`, Cost: total(chosen), Groups: 1 }),
  },
];

export const build: BuildSteps = (values) => {
  const links = readLinks(values.links, "cost");
  if (typeof links === "string") return { error: links };
  const names = namesIn(links);
  const places = ring(names);
  const { chosen, groups } = kruskal(names, links).at(-1)!;
  const parts = headsIn(groups).length;
  return {
    steps: [
      { title: `${count(names.length, "place")} and ${count(links.length, "line")}`, text: `All lines together cost ${total(links)}. Watch which ones are needed.`, scene: draw({ places, links }), counters: counters({ "All lines": total(links) }), lines: [0] },
      ...record(places, links),
      {
        title: `The cheapest network costs ${total(chosen)}`,
        text: `It has ${count(chosen.length, "line")} and saves ${total(links) - total(chosen)}. ${parts > 1 ? `But your lines leave ${parts} groups apart, so not everything can be connected.` : "Every place can reach every other."}`,
        scene: draw({ places, links, chosen, skipped: links.filter((link) => !chosen.includes(link)) }),
        counters: counters({ Lines: chosen.length, Cost: total(chosen), Groups: parts }),
      },
    ],
  };
};

export const python = `def cheapest_network(places, lines):
    above = {place: place for place in places}

    def head(place):
        while above[place] != place:
            above[place] = above[above[place]]      # tidy up on the way
            place = above[place]
        return place

    chosen = []
    for cost, a, b in sorted(lines):
        if head(a) != head(b):
            above[head(a)] = head(b)
            chosen.append((cost, a, b))
    return chosen

cheapest_network("ABC", [(6, "A", "B"), (2, "A", "C"), (3, "B", "C")])
# [(2, "A", "C"), (3, "B", "C")]`;

export const javascript = `function cheapestNetwork(places, lines) {
  const above = new Map(places.map((place) => [place, place]));
  const head = (place) => {
    while (above.get(place) !== place) {
      above.set(place, above.get(above.get(place))); // tidy up on the way
      place = above.get(place);
    }
    return place;
  };

  const chosen = [];
  for (const line of [...lines].sort((a, b) => a.cost - b.cost)) {
    const [a, b] = [head(line.from), head(line.to)];
    if (a === b) continue;
    above.set(a, b);
    chosen.push(line);
  }
  return chosen;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "minimum-spanning-tree",
  title: "Minimum Spanning Tree",
  seoTitle: "Minimum Spanning Tree: Kruskal's Algorithm Visualized",
  description:
    "Connect six villages with the cheapest cables. Watch Kruskal's algorithm build a minimum spanning tree, then enter your own map and costs.",
  intro:
    "A minimum spanning tree connects all points of a graph for the lowest total cost, without a single loop. Kruskal's algorithm finds it by taking the cheapest line again and again, and skipping each one whose ends are connected already.",
  code: [
    "sort the lines by cost, put each place alone",
    "for each line, the cheapest first:",
    "  if its ends are in different groups:",
    "    build it, and join the two groups",
  ],
  steps,
  input: [{ name: "links", label: "Lines and costs, letters from A to H", value: "A-B 3, B-C 5, C-D 2, D-A 9, A-C 4, D-E 7, E-B 8" }],
  questions: [
    {
      after: "5: join B and D",
      ask: "The next cable costs 6 and joins A and B. Should it be built?",
      options: ["Yes, it is the cheapest one left", "No, A and B are connected already", "Yes, A has only one cable"],
      answer: 1,
      why: "A reaches B over C. The new cable would close a loop.",
    },
    {
      after: "Why the cheapest is never a mistake",
      ask: "Does everybody now have the shortest way to everybody else?",
      options: ["Yes, that is the point", "No, some ways are longer than a direct road"],
      answer: 1,
      why: "The network as a whole is the cheapest. A single way may be longer than it could be.",
    },
  ],
  notes: [
    {
      title: "Minimum spanning tree code",
      paragraphs: ["Both versions contain a small union-find, which knows the groups. The lines need a cost and their two ends."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Kruskal or Prim?",
      list: [
        "Kruskal takes the cheapest line anywhere, so several pieces grow together. It needs the lines sorted, and union-find.",
        "Prim starts at one place and always adds the cheapest line that leads out of its piece. It needs a heap, like Dijkstra.",
        "Both give a network with the same total cost.",
      ],
    },
    {
      title: "Where it is used",
      list: [
        "Planning networks of cables, pipes or roads.",
        "Finding groups in data: leave out the longest lines of the tree, and it falls into clusters.",
        "Quick estimates for round trips that visit every place.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Taking the n − 1 cheapest lines without looking for loops. Some places may then stay alone.",
        "Using it to find a route. It says nothing about the shortest way.",
        "Expecting a single right answer. If several lines cost the same, there can be several trees with the same total.",
      ],
    },
  ],
  keywords: ["minimum spanning tree", "mst", "kruskal", "prim", "greedy", "network", "cheapest", "weighted graph"],
  related: [
    { path: "/algorithms/union-find", why: "How it knows that two places are connected already." },
    { path: "/algorithms/dijkstra", why: "Same map, other question: the fastest way from one place to another." },
  ],
};
