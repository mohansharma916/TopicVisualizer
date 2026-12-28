import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places = {
  r1: [-9, 3.5],
  r2: [0, 1],
  r3: [0, 6],
  r4: [9, 3.5],
} satisfies Record<string, Place>;

const links: LinkSpec[] = [
  ["r1", "r2"],
  ["r2", "r4"],
  ["r1", "r3"],
  ["r3", "r4"],
  ["r2", "r3"],
];

function draw(
  {
    r2Down = false,
    r1Tone,
    r2Tone,
    r3Tone,
    r4Tone,
    r2Pulse,
    props = [],
  }: {
    r2Down?: boolean;
    r1Tone?: Tone;
    r2Tone?: Tone;
    r3Tone?: Tone;
    r4Tone?: Tone;
    r2Pulse?: boolean;
    props?: Entity[];
  } = {},
): Scene {
  const nodes: NodeSpec[] = [
    { id: "r1", piece: "router", place: places.r1, name: "R1 (root)", tone: r1Tone },
    { id: "r2", piece: "router", place: places.r2, name: r2Down ? "R2 (down)" : "R2 (10G)", tone: r2Tone, down: r2Down, pulse: r2Pulse },
    { id: "r3", piece: "router", place: places.r3, name: "R3 (1G)", tone: r3Tone },
    { id: "r4", piece: "router", place: places.r4, name: "R4 (dest)", tone: r4Tone },
  ];
  return topology(nodes, links, props);
}

const lsdbTable = (topCost: number, botCost: number, winner: "top" | "bot" | "both" | "none") =>
  ruleTable("lsdb", [-3.5, 11.5], [
    { id: "hdr", cells: ["Path from R1", "Link costs", "Total"], tone: "base" },
    {
      id: "top",
      cells: ["R1 -> R2 -> R4", `${topCost} + ${topCost}`, String(topCost * 2)],
      tone: winner === "top" || winner === "both" ? "done" : winner === "bot" ? "muted" : "base",
    },
    {
      id: "bot",
      cells: ["R1 -> R3 -> R4", `${botCost} + ${botCost}`, String(botCost * 2)],
      tone: winner === "bot" || winner === "both" ? "done" : winner === "top" ? "muted" : "base",
    },
  ]);

const steps: Step[] = [
  {
    title: "Every router shares its own neighborhood",
    text: "Instead of trading second-hand hop counts, OSPF routers describe only their own direct links and bandwidth costs—and flood those descriptions to everyone.",
    scene: draw({
      r1Tone: "base",
      props: lsdbTable(10, 100, "none"),
    }),
    counters: counters({ Protocol: "OSPFv2", "IP Proto": 89, "Admin Dist": 110 }),
  },
  {
    title: "Hello packets build neighbor adjacencies",
    text: "Every 10 seconds routers send Hello packets (multicast 224.0.0.5) to confirm neighbors are alive and share the same Area ID and timers before syncing maps.",
    scene: draw({
      r1Tone: "done",
      r2Tone: "done",
      r3Tone: "done",
      props: [
        packetAt("h1", "r2", "r1", leftOf(places.r2), "Hello", { tone: "done" }),
        packetAt("h2", "r3", "r1", leftOf(places.r3), "Hello", { tone: "done" }),
      ],
    }),
    counters: counters({ "Hello timer": "10 s", "Dead timer": "40 s", State: "2-Way / Full" }),
    lines: [0],
  },
  {
    title: "Flooding LSAs across the entire area",
    text: "Each router builds a Link-State Advertisement (LSA) listing its interfaces and costs, and floods it out every link. Sequence numbers ensure each LSA spreads once without looping.",
    scene: draw({
      r1Tone: "done",
      r2Tone: "done",
      r3Tone: "done",
      r4Tone: "done",
      props: [
        packetAt("lsa1", "r2", "r1", leftOf(places.r2), "LSA#1", { tone: "base" }),
        packetAt("lsa2", "r4", "r2", leftOf(places.r4), "LSA#1", { tone: "base" }),
        ...lsdbTable(10, 100, "none"),
      ],
    }),
    counters: counters({ "Flooded": "Router LSAs", "Seq check": "Once per node" }),
    lines: [1, 2],
  },
  {
    title: "Every router builds an identical LSDB",
    text: "Once flooding settles, R1, R2, R3, and R4 hold byte-for-byte identical Link-State Databases (LSDBs)—a complete graph of all routers and link costs in the area.",
    callout: { kind: "idea", text: "Because every router sees the exact same graph, independent calculations never disagree or form persistent loops." },
    scene: draw({
      r1Tone: "done",
      r2Tone: "done",
      r3Tone: "done",
      r4Tone: "done",
      props: lsdbTable(10, 100, "none"),
    }),
    counters: counters({ "LSDB sync": "Identical", Nodes: 4, Links: 5 }),
    lines: [3],
  },
  {
    title: "Run Dijkstra's SPF algorithm locally",
    text: "R1 puts itself as root and runs Dijkstra's Shortest Path First (SPF) over its LSDB. Top path R1 -> R2 -> R4 costs 10 + 10 = 20, beating R1 -> R3 -> R4 at 200.",
    scene: draw({
      r1Tone: "done",
      r2Tone: "done",
      r4Tone: "done",
      props: [
        packetAt("spf", "r4", "r2", leftOf(places.r4), "Cost 20", { tone: "done" }),
        ...lsdbTable(10, 100, "top"),
      ],
    }),
    counters: counters({ "SPF winner": "R1 -> R2 -> R4", "Total cost": 20 }),
    lines: [4, 5],
  },
  {
    title: "Cost measures bandwidth, not hop count",
    text: "OSPF derives cost from reference bandwidth divided by interface speed. Two 10 Gbps links (cost 10 each = 20) easily beat a single slow 1 Gbps link (cost 100).",
    scene: draw({
      r1Tone: "done",
      r2Tone: "done",
      r4Tone: "done",
      props: lsdbTable(10, 100, "top"),
    }),
    counters: counters({ "10G link": "Cost 10", "1G link": "Cost 100" }),
    lines: [4],
  },
  {
    title: "R2 fails: immediate LSA flood and SPF rerun",
    text: "R2 goes down! R1 and R4 immediately flood new LSAs removing R2's links. Every router updates its LSDB and re-runs SPF, rerouting cleanly via R1 -> R3 -> R4 (cost 200).",
    callout: { kind: "cost", text: "Sub-second convergence beats distance-vector timers, though large topologies increase SPF CPU and LSDB size." },
    scene: draw({
      r2Down: true,
      r1Tone: "done",
      r3Tone: "done",
      r4Tone: "done",
      props: [
        packetAt("reroute", "r4", "r3", leftOf(places.r4), "Cost 200", { tone: "done" }),
        ...lsdbTable(10, 100, "bot"),
      ],
    }),
    counters: counters({ Failed: "R2", "New SPF path": "R1 -> R3 -> R4 (200)" }),
    lines: [2, 4, 6],
  },
  {
    title: "The whole idea",
    text: "OSPF routers verify neighbors with Hello, flood LSAs so every node holds an identical LSDB graph, and run Dijkstra's SPF locally to compute loop-free, bandwidth-aware shortest paths. Toggle R2 in Live mode to watch convergence.",
    scene: draw({
      r1Tone: "done",
      r2Tone: "done",
      r4Tone: "done",
      props: lsdbTable(10, 100, "top"),
    }),
    counters: counters({ Convergence: "Event-driven", Algorithm: "Dijkstra SPF" }),
  },
];

export const build: BuildSteps = ({ topCost, botCost }) => {
  const top = readNumber(topCost, "Top link cost", 1, 1000);
  if (typeof top === "string") return { error: top };
  const bot = readNumber(botCost, "Bottom link cost", 1, 1000);
  if (typeof bot === "string") return { error: bot };

  const winner = top < bot ? "top" : bot < top ? "bot" : "both";
  return {
    steps: [
      {
        title: "Flood LSAs into shared LSDB",
        text: `R1 floods top link cost ${top} (total ${top * 2}) and bottom link cost ${bot} (total ${bot * 2}) to every router.`,
        scene: draw({
          r1Tone: "base",
          r2Tone: "base",
          r3Tone: "base",
          r4Tone: "base",
          props: [
            packetAt("b-lsa", "r4", "r2", leftOf(places.r4), "LSA", { tone: "base" }),
            ...lsdbTable(top, bot, "none"),
          ],
        }),
        counters: counters({ "Top total": top * 2, "Bottom total": bot * 2 }),
        lines: [1, 2, 3],
      },
      {
        title: winner === "both" ? "Equal-cost tie: ECMP load shares" : `SPF selects ${winner === "top" ? "R1 -> R2 -> R4" : "R1 -> R3 -> R4"}`,
        text:
          winner === "both"
            ? `Both paths sum to ${top * 2}, so Dijkstra installs both in the forwarding table for Equal-Cost Multi-Path (ECMP) forwarding.`
            : `Dijkstra picks the lower total cost (${Math.min(top, bot) * 2} vs ${Math.max(top, bot) * 2}), forwarding via ${winner === "top" ? "R2" : "R3"}.`,
        scene: draw({
          r1Tone: "done",
          r2Tone: winner !== "bot" ? "done" : undefined,
          r3Tone: winner !== "top" ? "done" : undefined,
          r4Tone: "done",
          props: [
            packetAt("b-win", "r4", winner === "bot" ? "r3" : "r2", leftOf(places.r4), `Cost ${Math.min(top, bot) * 2}`, { tone: "done" }),
            ...lsdbTable(top, bot, winner),
          ],
        }),
        counters: counters({ Winner: winner === "both" ? "ECMP (both)" : winner === "top" ? "Top (R2)" : "Bottom (R3)", Cost: Math.min(top, bot) * 2 }),
        lines: [4, 5],
      },
    ],
  };
};

type OspfState = {
  phase: "steady-top" | "flooding" | "steady-bot" | "restoring";
  activePath: "top" | "bot";
};

export const live: Live<OspfState> = {
  machines: [{ id: "r2", name: "R2 (10G)" }],
  every: 1.5,
  start: { phase: "steady-top", activePath: "top" },
  next: (s, [r2Up]) => {
    if (!r2Up) {
      if (s.phase === "steady-top" || s.phase === "restoring") return { phase: "flooding", activePath: "top" };
      return { phase: "steady-bot", activePath: "bot" };
    }
    if (s.phase === "steady-bot" || s.phase === "flooding") return { phase: "restoring", activePath: "bot" };
    return { phase: "steady-top", activePath: "top" };
  },
  show: (s, [r2Up]) => {
    const down = !r2Up;
    const title =
      s.phase === "flooding"
        ? "R2 down: flooding new LSAs..."
        : s.phase === "steady-bot"
          ? "SPF converged onto R1 -> R3 -> R4"
          : s.phase === "restoring"
            ? "R2 back up: flooding LSA & rerunning SPF"
            : "SPF active on fastest path R1 -> R2 -> R4";
    const text =
      s.phase === "flooding"
        ? "R1 detects R2 outage and floods updated LSAs to rebuild the shared LSDB."
        : s.phase === "steady-bot"
          ? "Every router's SPF tree now routes over R3 (cost 200). Turn R2 back on to restore 10G."
          : s.phase === "restoring"
            ? "R2 formed Hello adjacency and flooded its Router LSA; SPF shifts back to cost 20."
            : "All LSDBs agree on the 20-cost 10G path through R2.";
    return {
      title,
      text,
      scene: draw({
        r2Down: down,
        r1Tone: "done",
        r2Tone: s.activePath === "top" && !down ? "done" : undefined,
        r3Tone: s.activePath === "bot" ? "done" : undefined,
        r4Tone: "done",
        props: [
          s.phase === "flooding" || s.phase === "restoring"
            ? packetAt("live-lsa", "r3", "r1", leftOf(places.r3), "LSA", { tone: "active" })
            : packetAt("live-flow", "r4", s.activePath === "top" ? "r2" : "r3", rightOf(places.r1), s.activePath === "top" ? "20" : "200", { tone: "done" }),
          ...lsdbTable(10, 100, s.activePath),
        ],
      }),
      counters: counters({
        Phase: s.phase,
        "Active path": s.activePath === "top" ? "R1->R2->R4 (20)" : "R1->R3->R4 (200)",
      }),
      lines: s.phase === "flooding" || s.phase === "restoring" ? [1, 2, 6] : [4, 5],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ospf-link-state",
  title: "OSPF Link-State & Dijkstra SPF",
  seoTitle: "OSPF Link-State Routing: LSAs, LSDB & Dijkstra SPF",
  description:
    "Watch OSPF routers exchange Hellos, flood Link-State Advertisements into identical LSDB maps, and run Dijkstra's SPF algorithm.",
  intro:
    "Unlike distance-vector protocols that share second-hand hop counts, OSPF routers flood Link-State Advertisements (LSAs) so every router builds the exact same network map (LSDB). Each node then runs Dijkstra's Shortest Path First algorithm locally to pick loop-free, bandwidth-weighted paths.",
  code: [
    "send Hello (224.0.0.5) every 10s to peers",
    "build Router LSA: list active links and costs",
    "flood new LSAs across area (dedup by seq)",
    "all routers hold identical LSDB graph",
    "run Dijkstra SPF(self) using bandwidth cost",
    "install shortest-path next hops into FIB",
    "on link change: flood LSA at once, rerun SPF",
  ],
  steps,
  live: true,
  input: [
    { name: "topCost", label: "Top path link cost (R1-R2-R4)", value: "10" },
    { name: "botCost", label: "Bottom path link cost (R1-R3-R4)", value: "100" },
  ],
  questions: [
    {
      after: "Every router builds an identical LSDB",
      ask: "What do OSPF routers store in their Link-State Database (LSDB)?",
      options: [
        "Only the next-hop router for each destination subnet",
        "The full topology graph of routers, links, and costs inside the area",
        "A cache of recently forwarded TCP payloads",
      ],
      answer: 1,
      why: "Flooding LSAs gives every OSPF router in an area an identical map of the entire graph.",
    },
    {
      after: "Cost measures bandwidth, not hop count",
      ask: "With default 100 Mbps reference bandwidth (or 10G-scaled reference), why might OSPF pick a 3-hop 10G route over a 1-hop 100 Mbps route?",
      options: [
        "OSPF chooses paths based on lowest total bandwidth cost, not fewest hops",
        "OSPF always chooses paths with more routers",
        "100 Mbps links cannot carry IP protocol 89",
      ],
      answer: 0,
      why: "Dijkstra minimizes cumulative link cost, which is inversely proportional to link bandwidth.",
    },
  ],
  notes: [
    {
      title: "OSPF packet and LSA basics",
      list: [
        "Runs directly over IP protocol 89 (not TCP or UDP), Administrative Distance 110.",
        "Hello (Type 1) discovers neighbors; DBD/LSR/LSU/LSAck synchronize the LSDB reliably.",
        "Each LSA carries a sequence number, age, and advertising router ID.",
      ],
    },
    {
      title: "Bandwidth-based OSPF cost",
      list: [
        "Cost = Reference Bandwidth / Interface Bandwidth (minimum 1).",
        "Default 100 Mbps reference gives cost 1 for 100 Mbps, 1G, and 10G alike—modern networks raise reference bandwidth to 100G+.",
      ],
    },
    {
      title: "Scaling with areas",
      paragraphs: [
        "Running Dijkstra SPF on thousands of routers in one flat area consumes CPU and floods too many LSAs. Multi-area OSPF splits networks around backbone Area 0 and summarizes routes at Area Border Routers.",
      ],
    },
  ],
  keywords: ["ospf", "link state", "lsa", "lsdb", "dijkstra spf", "shortest path first", "hello packet", "routing protocol"],
  related: [
    { path: "/networking/ospf-areas-and-dr", why: "How Area 0 and Designated Routers keep large OSPF topologies scalable." },
    { path: "/networking/distance-vector-and-rip", why: "Contrast OSPF's full-map LSDB against RIP's neighbor rumors." },
    { path: "/networking/ecmp-multipath", why: "How OSPF uses multiple equal-cost shortest paths simultaneously." },
  ],
};
