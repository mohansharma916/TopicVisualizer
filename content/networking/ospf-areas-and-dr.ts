import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const lanSpots: Place[] = [
  [-7, 1],
  [0, 0.5],
  [7, 1],
  [-4.5, 6.5],
  [4.5, 6.5],
];

const areaSpots: Record<string, Place> = {
  r1: [-10, 4],
  abr1: [-4, 4],
  core: [2, 1.5],
  abr2: [8, 4],
  r2: [13, 4],
  stub: [2, 7.5],
};

function lanScene({
  drDown = false,
  bdrDown = false,
  fullMesh = false,
  props = [],
}: {
  drDown?: boolean;
  bdrDown?: boolean;
  fullMesh?: boolean;
  props?: Entity[];
} = {}): Scene {
  const drId = drDown ? (bdrDown ? "r3" : "r2") : "r1";
  const bdrId = drDown ? (bdrDown ? "r4" : "r3") : bdrDown ? "r3" : "r2";
  const labels = (i: number) => {
    const id = `r${i + 1}`;
    if (id === "r1" && drDown) return "R1 (down)";
    if (id === "r2" && bdrDown) return "R2 (down)";
    if (fullMesh) return `R${i + 1}`;
    if (id === drId) return `R${i + 1} (DR)`;
    if (id === bdrId) return `R${i + 1} (BDR)`;
    return `R${i + 1}`;
  };
  const nodes: NodeSpec[] = lanSpots.map((place, i) => {
    const id = `r${i + 1}`;
    const down = (id === "r1" && drDown) || (id === "r2" && bdrDown);
    const tone = down ? "muted" : fullMesh ? "active" : id === drId ? "done" : id === bdrId ? "base" : "muted";
    return { id, piece: "router", place, name: labels(i), tone, ...(id === drId && !fullMesh ? { pulse: true } : {}), ...(down ? { down: true } : {}) };
  });
  const links: LinkSpec[] = [];
  if (fullMesh) {
    for (let i = 0; i < 5; i++) {
      for (let j = i + 1; j < 5; j++) links.push([`r${i + 1}`, `r${j + 1}`, { tone: "active" }]);
    }
  } else {
    for (let i = 0; i < 5; i++) {
      const id = `r${i + 1}`;
      if (id !== drId) links.push([id, drId, { tone: id === "r1" && drDown ? "muted" : "done", flow: id === "r1" && drDown ? 0 : 1 }]);
      if (id !== bdrId && id !== drId) links.push([id, bdrId, { tone: id === "r2" && bdrDown ? "muted" : "base" }]);
    }
  }
  return topology(nodes, links, props);
}

function multiAreaScene({
  virtualLink = false,
  flap = false,
  props = [],
}: {
  virtualLink?: boolean;
  flap?: boolean;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "r1", piece: "router", place: areaSpots.r1, name: "R1 (Area 1)", tone: flap ? "active" : "base", ...(flap ? { pulse: true } : {}) },
    { id: "abr1", piece: "router", place: areaSpots.abr1, name: "ABR 1", tone: "done" },
    { id: "core", piece: "router", place: areaSpots.core, name: "Backbone (Area 0)", tone: "done" },
    { id: "abr2", piece: "router", place: areaSpots.abr2, name: "ABR 2", tone: virtualLink ? "active" : "done" },
    { id: "r2", piece: "router", place: areaSpots.r2, name: "R2 (Area 2)", tone: virtualLink ? "active" : "base" },
    { id: "stub", piece: "router", place: areaSpots.stub, name: "Area 3 (R3)", tone: "base" },
  ];
  const links: LinkSpec[] = [
    ["r1", "abr1", { tone: flap ? "active" : "base" }],
    ["abr1", "core", { tone: "done", flow: 1 }],
    ["core", "abr2", virtualLink ? { tone: "muted", dashed: true } : { tone: "done", flow: 1 }],
    ["abr2", "r2", { tone: virtualLink ? "active" : "base" }],
    ["core", "stub", { tone: "done" }],
    ...(virtualLink ? ([["abr1", "abr2", { dashed: true, tone: "active", flow: 1 }]] as LinkSpec[]) : []),
  ];
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "Broadcast LANs create N^2 adjacencies",
    text: "On a shared Ethernet segment, 5 routers form a full mesh of neighbor relationships. Each router peers with every other, creating 10 adjacencies and duplicate LSA floods.",
    scene: lanScene({ fullMesh: true }),
    counters: counters({ Routers: 5, "Full-mesh links": 10 }),
  },
  {
    title: "Elect a DR and BDR on the LAN",
    text: "Routers elect one Designated Router (R1) and one Backup (R2) by highest priority, then router ID. Other routers only form full adjacencies with the DR and BDR.",
    callout: { kind: "idea", text: "Adjacencies drop from N*(N-1)/2 to 2*N-3. At 20 routers, that is 37 instead of 190." },
    scene: lanScene(),
    counters: counters({ DR: "R1", BDR: "R2", Adjacencies: 7 }),
    lines: [0, 1],
  },
  {
    title: "All updates flow through the DR",
    text: "When a link changes, R4 sends its LSA once to multicast 224.0.0.6 (all DRs). The DR floods it to every router on 224.0.0.5.",
    scene: lanScene({
      props: [
        packetAt("lsa-up", "r1", "r4", leftOf(lanSpots[0]), "224.0.0.6", { tone: "active" }),
        packetAt("lsa-bdr", "r2", "r1", rightOf(lanSpots[1]), "224.0.0.5", { tone: "done" }),
      ],
    }),
    counters: counters({ "To DR": "224.0.0.6", "To all": "224.0.0.5" }),
    lines: [1, 2],
  },
  {
    title: "When the DR fails, BDR takes over",
    text: "If R1 stops sending Hellos, R2 already holds identical link-state databases and promotes straight to DR. No full re-election pause is needed.",
    scene: lanScene({ drDown: true }),
    counters: counters({ DR: "R2 (promoted)", BDR: "R3", "R1 state": "Down" }),
    lines: [3],
  },
  {
    title: "Large OSPF needs areas around Area 0",
    text: "One flat area of 80 routers forces all 80 to re-run Dijkstra on any link flap. Multi-area OSPF connects every edge area to one central Backbone, Area 0.",
    scene: multiAreaScene({ flap: true }),
    counters: counters({ Backbone: "Area 0", "Edge areas": "Area 1, 2, 3" }),
    lines: [4],
  },
  {
    title: "ABRs summarize routes at borders",
    text: "ABR 1 keeps Area 1's four /24 networks local and injects one Type-3 summary route (10.1.0.0/22) into Area 0. A link flap in Area 1 stays inside Area 1.",
    callout: { kind: "idea", text: "Area Border Routers isolate topology changes so backbone routers store tiny routing tables." },
    scene: multiAreaScene({
      props: [packetAt("sum", "core", "abr1", leftOf(areaSpots.core), "10.1.0.0/22", { tone: "done" })],
    }),
    counters: counters({ "Area 1 prefixes": "4 x /24", "Injected to Area 0": "1 x /22" }),
    lines: [5, 6],
  },
  {
    title: "Disconnected areas need a virtual link",
    text: "If Area 2 loses its physical link to Area 0, its routes cannot cross via Area 1 alone. A temporary virtual-link tunnel stitches ABR 2 back to Area 0.",
    callout: { kind: "watch-out", text: "Virtual links are emergency bridges. Never rely on one permanently instead of physical cabling." },
    scene: multiAreaScene({ virtualLink: true }),
    counters: counters({ "Core link": "Broken", "Virtual link": "Tunnel up" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "On broadcast LANs, DR and BDR turn N^2 peerings into a hub-and-spoke star. Across campuses, Area 0 and ABR route summaries stop small flaps from shaking the whole network.",
    scene: multiAreaScene({
      props: [packetAt("ok1", "core", "abr1", leftOf(areaSpots.core), "Sum /22", { tone: "done" })],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const routers = readNumber(values.routers, "LAN routers", 3, 8);
  if (typeof routers === "string") return { error: routers };
  const subnets = readNumber(values.subnets, "Subnets per area", 2, 16);
  if (typeof subnets === "string") return { error: subnets };

  const fullLinks = (routers * (routers - 1)) / 2;
  const drLinks = 2 * routers - 3;
  const ringSpots: Place[] = Array.from({ length: routers }, (_, i) => {
    const angle = (i / routers) * Math.PI * 2 - Math.PI / 2;
    return [Math.cos(angle) * 6.5, 4.5 + Math.sin(angle) * 4.5] as Place;
  });

  const makeNodes = (withDr: boolean): NodeSpec[] =>
    ringSpots.map((place, i) => ({
      id: `n${i}`,
      piece: "router",
      place,
      name: withDr ? (i === 0 ? "R1 (DR)" : i === 1 ? "R2 (BDR)" : `R${i + 1}`) : `R${i + 1}`,
      tone: withDr ? (i === 0 ? "done" : i === 1 ? "base" : "muted") : "active",
      ...(withDr && i === 0 ? { pulse: true } : {}),
    }));

  const fullMeshLinks: LinkSpec[] = [];
  for (let i = 0; i < routers; i++) {
    for (let j = i + 1; j < routers; j++) fullMeshLinks.push([`n${i}`, `n${j}`, { tone: "active" }]);
  }
  const drStarLinks: LinkSpec[] = [];
  for (let i = 1; i < routers; i++) drStarLinks.push([`n${i}`, "n0", { tone: "done", flow: 1 }]);
  for (let i = 2; i < routers; i++) drStarLinks.push([`n${i}`, "n1", { tone: "base" }]);

  return {
    steps: [
      {
        title: `Full mesh on ${routers} LAN routers`,
        text: `Without a DR, ${routers} routers form ${fullLinks} adjacencies. Every link-state update is flooded across all ${fullLinks} pairs.`,
        scene: topology(makeNodes(false), fullMeshLinks),
        counters: counters({ Routers: routers, Adjacencies: fullLinks }),
      },
      {
        title: `DR and BDR cut to ${drLinks} links`,
        text: `Electing R1 as DR and R2 as BDR reduces ${fullLinks} links down to ${drLinks}. Only R1 floods updates to everyone else.`,
        scene: topology(makeNodes(true), drStarLinks),
        counters: counters({ "Full mesh": fullLinks, "With DR/BDR": drLinks, Saved: fullLinks - drLinks }),
        lines: [0, 1],
      },
      {
        title: `ABR summarizes ${count(subnets, "subnet")}`,
        text: `An ABR folds all ${subnets} local prefixes inside Area 1 into 1 summary LSA in Area 0, shielding the backbone from local flaps.`,
        scene: multiAreaScene({
          props: [packetAt("s", "core", "abr1", leftOf(areaSpots.core), `${subnets} -> 1`, { tone: "done" })],
        }),
        counters: counters({ "Area 1 routes": subnets, "Backbone LSAs": 1 }),
        lines: [5, 6],
      },
    ],
  };
};

type ElectionState = { dr: number; bdr: number; ticksSinceChange: number };

export const live: Live<ElectionState> = {
  machines: [
    { id: "r1", name: "R1 (Pri 100)" },
    { id: "r2", name: "R2 (Pri 90)" },
    { id: "r3", name: "R3 (Pri 80)" },
  ],
  every: 1.5,
  start: { dr: 0, bdr: 1, ticksSinceChange: 0 },
  next: (state, up) => {
    const alive = [0, 1, 2, 3, 4].filter((i) => i >= 3 || up[i]);
    if (alive.length === 0) return state;
    const drAlive = alive.includes(state.dr);
    const bdrAlive = alive.includes(state.bdr);
    if (drAlive && bdrAlive) return { ...state, ticksSinceChange: state.ticksSinceChange + 1 };
    const nextDr = drAlive ? state.dr : bdrAlive ? state.bdr : alive[0];
    const nextBdr = alive.find((i) => i !== nextDr) ?? nextDr;
    return { dr: nextDr, bdr: nextBdr, ticksSinceChange: 0 };
  },
  show: (state, up) => {
    const nodes: NodeSpec[] = lanSpots.map((place, i) => {
      const isUp = i >= 3 || up[i];
      const role = i === state.dr ? " (DR)" : i === state.bdr ? " (BDR)" : "";
      return {
        id: `r${i + 1}`,
        piece: "router",
        place,
        name: isUp ? `R${i + 1}${role}` : `R${i + 1} (down)`,
        tone: !isUp ? "muted" : i === state.dr ? "done" : i === state.bdr ? "base" : "muted",
        ...(isUp && i === state.dr ? { pulse: true } : {}),
        ...(!isUp ? { down: true } : {}),
      };
    });
    const drId = `r${state.dr + 1}`;
    const bdrId = `r${state.bdr + 1}`;
    const links: LinkSpec[] = [];
    for (let i = 0; i < 5; i++) {
      const id = `r${i + 1}`;
      const isUp = i >= 3 || up[i];
      if (id !== drId) links.push([id, drId, { tone: isUp ? "done" : "muted", flow: isUp ? 1 : 0 }]);
      if (id !== bdrId && id !== drId) links.push([id, bdrId, { tone: isUp ? "base" : "muted" }]);
    }
    const allTopUp = up.every(Boolean);
    return {
      title: allTopUp ? "DR and BDR keep LAN adjacencies small" : `Failover: R${state.dr + 1} is now DR`,
      text: allTopUp
        ? `R${state.dr + 1} is DR and R${state.bdr + 1} is BDR. Stop R1 or R2 to watch the backup promote immediately without re-meshing.`
        : `Dead timer expired on the stopped router. R${state.dr + 1} leads flooding as DR while R${state.bdr + 1} steps up as BDR.`,
      scene: topology(nodes, links),
      counters: counters({ DR: `R${state.dr + 1}`, BDR: `R${state.bdr + 1}`, "Top 3 up": up.filter(Boolean).length }),
      lines: allTopUp ? [0, 1] : [3],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ospf-areas-and-dr",
  title: "Multi-Area OSPF & DR Election",
  seoTitle: "Multi-Area OSPF, Area 0 & DR/BDR Election Explained",
  description:
    "See how DR/BDR election trims OSPF broadcast adjacencies from N^2 and how Area 0 and ABR route summaries keep large networks stable.",
  intro:
    "OSPF routers on a shared broadcast network elect a Designated Router (DR) and Backup (BDR) so they do not form an N-squared full mesh. Across larger networks, splitting routers into areas tied to Backbone Area 0 lets Area Border Routers summarize prefixes and contain link flaps.",
  code: [
    "on broadcast LAN: elect highest priority as DR",
    "  second highest becomes BDR; others peer both",
    "send updates to 224.0.0.6; DR floods 224.0.0.5",
    "if DR stops: BDR promotes to DR immediately",
    "connect every non-backbone area to Area 0",
    "at ABR: summarize local /24s into one /22",
    "  inject Type-3 Summary LSA into Area 0",
    "if area is isolated: bridge via virtual link",
  ],
  steps,
  input: [
    { name: "routers", label: "LAN routers, 3 to 8", value: "6" },
    { name: "subnets", label: "Subnets in Area 1, 2 to 16", value: "4" },
  ],
  live: true,
  questions: [
    {
      after: "Elect a DR and BDR on the LAN",
      ask: "On an Ethernet segment with 10 OSPF routers, why do routers elect a DR and BDR?",
      options: [
        "To encrypt every LSA with IPsec",
        "To avoid N*(N-1)/2 full-mesh adjacencies and duplicate flooding",
        "To replace IP addresses with MAC addresses",
      ],
      answer: 1,
      why: "Instead of 45 peerings among 10 routers, each router only forms full adjacencies with the DR and BDR.",
    },
    {
      after: "ABRs summarize routes at borders",
      ask: "A /24 link inside Area 1 flaps down and up. What does a properly summarized Area 0 router do?",
      options: [
        "Runs full SPF for Area 1 and drops all sessions",
        "Ignores the flap because the /22 summary stays valid",
        "Elects a new DR inside Area 0",
      ],
      answer: 1,
      why: "Because the ABR summarizes Area 1 into a single Type-3 prefix, Area 0 never sees individual link flaps inside Area 1.",
    },
  ],
  notes: [
    {
      title: "Multicast addresses used on broadcast LANs",
      list: [
        "224.0.0.5 (AllSPFRouters): used for Hellos and by the DR when flooding LSAs to all neighbors.",
        "224.0.0.6 (AllDRouters): used by DROthers to send their LSAs exclusively to the DR and BDR.",
        "Point-to-point links skip DR/BDR election altogether because there are only two routers.",
      ],
    },
    {
      title: "LSA types across areas",
      list: [
        "Type 1 (Router) and Type 2 (Network) LSAs stay strictly inside their own area.",
        "Type 3 (Summary) LSAs are generated by ABRs to advertise prefixes across Area 0 boundaries.",
        "Stub and Totally Stubby areas block external Type 5 LSAs (and even Type 3s), using a single default route instead.",
      ],
    },
    {
      title: "Design pitfalls",
      paragraphs: [
        "Never leave an area disconnected from Area 0 long term; virtual links depend on the transit area staying healthy and complicate troubleshooting.",
        "Wait to summarize until subnets are cleanly grouped by area, or traffic for a misplaced /24 will black-hole at the wrong ABR.",
      ],
    },
  ],
  keywords: ["OSPF", "Area 0", "ABR", "DR BDR election", "LSA summarization", "multi-area OSPF", "224.0.0.5", "224.0.0.6"],
  related: [
    { path: "/networking/ospf-link-state", why: "See how OSPF builds its LSDB and runs Dijkstra inside a single area." },
    { path: "/networking/longest-prefix-match", why: "Understand why /22 summaries and /24 specifics behave differently in forwarding." },
    { path: "/networking/bgp-autonomous-systems", why: "See how routing scales past one organization to independent Autonomous Systems." },
  ],
};
