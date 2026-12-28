import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places: Record<string, Place> = {
  p1: [-9, 1],
  p2: [-3, 1],
  p3: [3, 1],
  p4: [9, 1],
  p5: [12, 4.5],
  r1: [0, 5],
};

type Candidate = {
  id: string;
  peer: string;
  wt: number;
  lp: number;
  asLen: number;
  origin: "i" | "?";
  med: number;
  igp: number;
};

const candidates: Candidate[] = [
  { id: "p1", peer: "P1", wt: 0, lp: 200, asLen: 2, origin: "i", med: 50, igp: 2 },
  { id: "p2", peer: "P2", wt: 0, lp: 200, asLen: 2, origin: "i", med: 20, igp: 4 },
  { id: "p3", peer: "P3", wt: 0, lp: 200, asLen: 2, origin: "?", med: 10, igp: 1 },
  { id: "p4", peer: "P4", wt: 0, lp: 200, asLen: 3, origin: "i", med: 5, igp: 1 },
  { id: "p5", peer: "P5", wt: 0, lp: 100, asLen: 1, origin: "i", med: 5, igp: 1 },
];

const HEADER = ["Path", "Wt", "LP", "AS", "Org", "MED", "IGP"];

function pathScene({
  activeIds = [],
  droppedIds = [],
  winnerId,
  highlightCol,
  rows = candidates,
  props = [],
}: {
  activeIds?: string[];
  droppedIds?: string[];
  winnerId?: string;
  highlightCol?: number;
  rows?: Candidate[];
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    ...rows.map((c): NodeSpec => {
      const id = c.id;
      const isWinner = id === winnerId;
      const isDrop = droppedIds.includes(id);
      const tone: Tone = isWinner ? "done" : isDrop ? "muted" : activeIds.includes(id) ? "active" : "base";
      return { id, piece: "router", place: places[id] ?? places.p5, name: c.peer, tone, ...(isWinner ? { pulse: true } : {}) };
    }),
    { id: "r1", piece: "router", place: places.r1, name: "R1 (BGP)", tone: winnerId ? "done" : "base" },
  ];
  const links: LinkSpec[] = rows.map((c) => [
    c.id,
    "r1",
    {
      tone: c.id === winnerId ? "done" : droppedIds.includes(c.id) ? "muted" : "base",
      flow: c.id === winnerId ? 1 : 0,
    },
  ]);

  const tableRows = [
    {
      id: "hdr",
      cells: HEADER,
      tone: "muted" as const,
      ...(highlightCol !== undefined ? { tones: HEADER.map((_, i) => (i === highlightCol ? ("active" as const) : ("muted" as const))) } : {}),
    },
    ...rows.map((c) => {
      const isWinner = c.id === winnerId;
      const isDrop = droppedIds.includes(c.id);
      const rowTone: Tone | undefined = isWinner ? "done" : isDrop ? "muted" : activeIds.includes(c.id) ? "active" : undefined;
      const cells = [c.peer, String(c.wt), String(c.lp), String(c.asLen), c.origin, String(c.med), String(c.igp)];
      return {
        id: c.id,
        cells,
        tone: rowTone,
        ...(highlightCol !== undefined && !isDrop && !isWinner
          ? { tones: cells.map((_, i) => (i === highlightCol ? ("active" as const) : rowTone)) }
          : {}),
      };
    }),
  ];

  return topology(nodes, links, [...ruleTable("paths", [-2, 11.5], tableRows), ...props]);
}

const steps: Step[] = [
  {
    title: "Five BGP paths for one IP prefix",
    text: "Router R1 learns five paths to 198.51.100.0/24. BGP installs one best path by walking a strict tie-breaker pipeline from top priority to bottom.",
    scene: pathScene({ activeIds: ["p1", "p2", "p3", "p4", "p5"] }),
    counters: counters({ Candidates: 5, Prefix: "198.51.100.0/24" }),
  },
  {
    title: "1. Highest Weight (router-local only)",
    text: "Weight (0–65535) is local to R1 and never sent in UPDATEs. All five paths default to 0, so Weight ties and the pipeline moves on.",
    callout: { kind: "idea", text: "Setting Weight=500 on P5 locally would pick P5 immediately, even over shorter paths." },
    scene: pathScene({ highlightCol: 1 }),
    counters: counters({ Attribute: "Weight", Result: "Tie at 0" }),
    lines: [0],
  },
  {
    title: "2. Highest Local Preference (AS-wide)",
    text: "LOCAL_PREF steers outbound traffic across the entire AS. P5 has LP 100 while P1–P4 carry LP 200, so P5 loses despite having a 1-hop AS_PATH.",
    scene: pathScene({ highlightCol: 2, droppedIds: ["p5"] }),
    counters: counters({ Attribute: "LOCAL_PREF", Winner: "200 (P1–P4)", Eliminated: "P5 (100)" }),
    lines: [1],
  },
  {
    title: "3. Shortest AS_PATH length",
    text: "Next, BGP counts AS hops. P1, P2, and P3 have 2 hops while P4 has 3 hops, so P4 drops out.",
    callout: { kind: "watch-out", text: "Operators prepend their own ASN multiple times to make inbound paths look longer and less preferred." },
    scene: pathScene({ highlightCol: 3, droppedIds: ["p4", "p5"] }),
    counters: counters({ Attribute: "AS_PATH", Remaining: "2 hops (P1–P3)", Eliminated: "P4 (3)" }),
    lines: [2],
  },
  {
    title: "4. Lowest Origin code (IGP < EGP < ?)",
    text: "Origin records how the route entered BGP: IGP (i) beats EGP (e), which beats Incomplete (?). P3 came from redistribution (?), so P1 and P2 beat it.",
    scene: pathScene({ highlightCol: 4, droppedIds: ["p3", "p4", "p5"] }),
    counters: counters({ Attribute: "Origin", Remaining: "i (P1, P2)", Eliminated: "P3 (?)" }),
    lines: [3],
  },
  {
    title: "5. Lowest MED between neighbor exits",
    text: "MED hints to a neighbor AS which entry link to prefer (lower wins). P2 advertises MED 20 vs P1's MED 50, so P2 wins!",
    scene: pathScene({
      highlightCol: 5,
      droppedIds: ["p1", "p3", "p4", "p5"],
      winnerId: "p2",
      props: [packetAt("win", "r1", "p2", leftOf(places.r1), "Best: P2", { tone: "done" })],
    }),
    counters: counters({ Attribute: "MED", Winner: "P2 (MED 20)", Eliminated: "P1 (MED 50)" }),
    lines: [4],
  },
  {
    title: "6. Tie-break on lowest IGP cost",
    text: "If P1 and P2 had tied at MED 20, R1 picks the closest internal exit using OSPF/IS-IS cost (P1 IGP 2 vs P2 IGP 4) — called hot-potato routing.",
    callout: { kind: "idea", text: "Hot-potato routing pushes traffic out of your own AS as fast as possible when external metrics tie." },
    scene: pathScene({
      highlightCol: 6,
      droppedIds: ["p2", "p3", "p4", "p5"],
      winnerId: "p1",
      rows: candidates.map((c) => (c.id === "p1" ? { ...c, med: 20 } : c)),
    }),
    counters: counters({ "If MED tied": "20 vs 20", "IGP winner": "P1 (cost 2)" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "BGP evaluates one attribute at a time: Weight, LocalPref, AS_PATH, Origin, MED, then IGP cost. The first step that separates candidates picks the single best path.",
    scene: pathScene({
      droppedIds: ["p1", "p3", "p4", "p5"],
      winnerId: "p2",
      props: [packetAt("best", "r1", "p2", leftOf(places.r1), "Installed P2", { tone: "done" })],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const lpA = readNumber(values.lpA, "Path A LocalPref", 50, 300);
  if (typeof lpA === "string") return { error: lpA };
  const asA = readNumber(values.asA, "Path A AS_PATH", 1, 8);
  if (typeof asA === "string") return { error: asA };
  const medA = readNumber(values.medA, "Path A MED", 0, 200);
  if (typeof medA === "string") return { error: medA };

  const pathA: Candidate = { id: "p1", peer: "Path A", wt: 0, lp: lpA, asLen: asA, origin: "i", med: medA, igp: 10 };
  const pathB: Candidate = { id: "p2", peer: "Path B", wt: 0, lp: 200, asLen: 2, origin: "i", med: 20, igp: 5 };
  const pair = [pathA, pathB];

  const decideStep = (): Step => {
    if (pathA.lp !== pathB.lp) {
      const winner = pathA.lp > pathB.lp ? "p1" : "p2";
      const loser = winner === "p1" ? "p2" : "p1";
      return {
        title: `LocalPref picks ${winner === "p1" ? "Path A" : "Path B"}`,
        text: `Path A has LP ${pathA.lp} vs Path B's LP ${pathB.lp}. Higher LocalPref wins immediately before checking AS_PATH.`,
        scene: pathScene({ rows: pair, highlightCol: 2, winnerId: winner, droppedIds: [loser] }),
        counters: counters({ Winner: winner === "p1" ? "Path A" : "Path B", Reason: `LP ${Math.max(pathA.lp, pathB.lp)}` }),
        lines: [1],
      };
    }
    if (pathA.asLen !== pathB.asLen) {
      const winner = pathA.asLen < pathB.asLen ? "p1" : "p2";
      const loser = winner === "p1" ? "p2" : "p1";
      return {
        title: `AS_PATH picks ${winner === "p1" ? "Path A" : "Path B"}`,
        text: `LocalPref tied at ${pathA.lp}. Path A has ${pathA.asLen} AS hops vs Path B's ${pathB.asLen}; shorter AS_PATH wins.`,
        scene: pathScene({ rows: pair, highlightCol: 3, winnerId: winner, droppedIds: [loser] }),
        counters: counters({ Winner: winner === "p1" ? "Path A" : "Path B", Reason: `${Math.min(pathA.asLen, pathB.asLen)} hops` }),
        lines: [2],
      };
    }
    if (pathA.med !== pathB.med) {
      const winner = pathA.med < pathB.med ? "p1" : "p2";
      const loser = winner === "p1" ? "p2" : "p1";
      return {
        title: `MED picks ${winner === "p1" ? "Path A" : "Path B"}`,
        text: `LP (${pathA.lp}), AS_PATH (${pathA.asLen}), and Origin (i) all tied. Lower MED wins (${Math.min(pathA.med, pathB.med)} < ${Math.max(pathA.med, pathB.med)}).`,
        scene: pathScene({ rows: pair, highlightCol: 5, winnerId: winner, droppedIds: [loser] }),
        counters: counters({ Winner: winner === "p1" ? "Path A" : "Path B", Reason: `MED ${Math.min(pathA.med, pathB.med)}` }),
        lines: [4],
      };
    }
    return {
      title: "IGP cost breaks final tie for Path B",
      text: "Weight, LocalPref, AS_PATH, Origin, and MED all tied. Path B's lower IGP exit cost (5 < 10) wins.",
      scene: pathScene({ rows: pair, highlightCol: 6, winnerId: "p2", droppedIds: ["p1"] }),
      counters: counters({ Winner: "Path B", Reason: "IGP 5 < 10" }),
      lines: [5],
    };
  };

  return {
    steps: [
      {
        title: "Compare Path A against Path B",
        text: `Path A (LP ${lpA}, AS ${asA}, MED ${medA}) competes against Path B (LP 200, AS 2, MED 20) from top to bottom.`,
        scene: pathScene({ rows: pair, activeIds: ["p1", "p2"] }),
        counters: counters({ "Path A": `LP ${lpA}, AS ${asA}`, "Path B": "LP 200, AS 2" }),
      },
      decideStep(),
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "bgp-path-selection",
  title: "BGP Best-Path Attributes",
  seoTitle: "BGP Best-Path Selection: Weight, LocalPref & MED",
  description:
    "Step through BGP's ordered tie-breaker pipeline from Weight and Local Preference to AS_PATH length, Origin, MED, and IGP hot-potato cost.",
  intro:
    "When a BGP router hears multiple routes to the same prefix, it does not simply pick the shortest path. It runs an ordered attribute pipeline—Weight, Local Preference, AS_PATH length, Origin, MED, and IGP cost—stopping at the first rule that breaks the tie.",
  code: [
    "1. highest Weight (router-local only)",
    "2. highest LOCAL_PREF (shared across AS)",
    "3. shortest AS_PATH (fewest AS hops)",
    "4. lowest Origin (IGP < EGP < Incomplete)",
    "5. lowest MED (prefer exit from neighbor)",
    "6. lowest IGP cost to NEXT_HOP (hot-potato)",
  ],
  steps,
  input: [
    { name: "lpA", label: "Path A LocalPref (50–300)", value: "200" },
    { name: "asA", label: "Path A AS_PATH hops (1–8)", value: "3" },
    { name: "medA", label: "Path A MED (0–200)", value: "50" },
  ],
  questions: [
    {
      after: "2. Highest Local Preference (AS-wide)",
      ask: "Path X has AS_PATH length 1 and LOCAL_PREF 100. Path Y has AS_PATH length 4 and LOCAL_PREF 200. Which wins?",
      options: [
        "Path X because its AS_PATH is much shorter",
        "Path Y because LOCAL_PREF is checked before AS_PATH",
        "BGP splits traffic 50/50 between them",
      ],
      answer: 1,
      why: "LOCAL_PREF sits above AS_PATH in the BGP decision pipeline, so Path Y wins before hop count is even compared.",
    },
    {
      after: "6. Tie-break on lowest IGP cost",
      ask: "Why is choosing the lowest IGP cost to NEXT_HOP called hot-potato routing?",
      options: [
        "Routers drop packets whose TTL reaches zero",
        "Your AS hands traffic off to the neighbor AS at the closest internal exit",
        "It encrypts traffic with rotating keys",
      ],
      answer: 1,
      why: "Instead of carrying packets across your own backbone, you pass them to the external peer as soon as possible.",
    },
  ],
  notes: [
    {
      title: "Outbound vs inbound influence",
      list: [
        "Weight and LOCAL_PREF control outbound traffic (where your AS sends packets); neither leaves your AS in eBGP UPDATEs.",
        "AS_PATH prepending and MED try to influence inbound traffic (how neighbor ASes enter your network).",
      ],
    },
    {
      title: "Well-known vs optional attributes",
      list: [
        "LOCAL_PREF, AS_PATH, Origin, and NEXT_HOP are well-known attributes understood by every BGP speaker.",
        "MED is optional non-transitive: neighbors read it, but do not forward it to a third AS.",
      ],
    },
    {
      title: "What comes after IGP cost?",
      paragraphs: [
        "If eBGP and iBGP paths still tie after IGP cost, BGP prefers eBGP over iBGP, then the oldest stable eBGP route (to avoid flapping), and finally the lowest BGP Router ID.",
      ],
    },
  ],
  keywords: ["BGP best path", "LOCAL_PREF", "AS_PATH", "MED", "BGP Weight", "hot-potato routing", "BGP Origin", "tie-breaker"],
  related: [
    { path: "/networking/bgp-autonomous-systems", why: "See how BGP carries prefixes and AS_PATH across TCP/179." },
    { path: "/networking/ebgp-vs-ibgp", why: "Learn how LOCAL_PREF propagates inside your AS via iBGP and Route Reflectors." },
    { path: "/networking/ecmp-multipath", why: "See how BGP multipath can install multiple equal-cost best paths." },
  ],
};
