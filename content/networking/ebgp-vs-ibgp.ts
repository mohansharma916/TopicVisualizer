import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places: Record<string, Place> = {
  isp: [-11, 4],
  r1: [-4, 4],
  r2: [3, 0.5],
  rr: [3, 4],
  r3: [3, 7.5],
  r4: [10, 4],
};

function asScene({
  mode,
  rrDown = false,
  dualRr = false,
  props = [],
}: {
  mode: "simple" | "mesh" | "rr";
  rrDown?: boolean;
  dualRr?: boolean;
  props?: Entity[];
}): Scene {
  const nodes: NodeSpec[] = [
    { id: "isp", piece: "router", place: places.isp, name: "ISP (AS65100)", tone: "done" },
    { id: "r1", piece: "router", place: places.r1, name: "R1 (Border)", tone: "done" },
    { id: "r2", piece: "router", place: places.r2, name: "R2 (AS65000)", tone: "base" },
    ...(mode === "rr"
      ? ([
          {
            id: "rr",
            piece: "balancer",
            place: places.rr,
            name: rrDown ? "RR1 (Down)" : "RR1 (Reflector)",
            tone: rrDown ? "muted" : "done",
            ...(rrDown ? { down: true } : { pulse: true }),
          },
        ] as NodeSpec[])
      : []),
    { id: "r3", piece: "router", place: places.r3, name: dualRr ? "RR2 (Backup RR)" : "R3 (AS65000)", tone: dualRr ? "done" : "base" },
    { id: "r4", piece: "router", place: places.r4, name: "R4 (Egress)", tone: "base" },
  ];

  const links: LinkSpec[] = [["isp", "r1", { tone: "done", flow: 1 }]];
  if (mode === "simple") {
    links.push(
      ["r1", "r2", { tone: "base" }],
      ["r2", "r3", { tone: "active" }],
      ["r3", "r4", { tone: "base" }],
    );
  } else if (mode === "mesh") {
    const internal = ["r1", "r2", "r3", "r4"];
    for (let i = 0; i < internal.length; i++) {
      for (let j = i + 1; j < internal.length; j++) {
        links.push([internal[i], internal[j], { dashed: true, tone: "active" }]);
      }
    }
  } else {
    links.push(
      ["r1", "rr", { dashed: true, tone: rrDown ? "muted" : "done", flow: rrDown ? 0 : 1 }],
      ["rr", "r2", { dashed: true, tone: rrDown ? "muted" : "done", flow: rrDown ? 0 : 1 }],
      ["rr", "r3", { dashed: true, tone: rrDown ? "muted" : "base" }],
      ["rr", "r4", { dashed: true, tone: rrDown ? "muted" : "done", flow: rrDown ? 0 : 1 }],
    );
    if (dualRr) {
      links.push(
        ["r1", "r3", { dashed: true, tone: "done", flow: 1 }],
        ["r3", "r2", { dashed: true, tone: "done", flow: 1 }],
        ["r3", "r4", { dashed: true, tone: "done", flow: 1 }],
      );
    }
  }
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "eBGP crosses an Autonomous System border",
    text: "ISP (AS65100) sends 203.0.113.0/24 over eBGP to border router R1 in AS65000. Crossing the boundary updates AS_PATH to [65100] and sets NEXT_HOP to the ISP link.",
    scene: asScene({
      mode: "simple",
      props: [packetAt("e1", "r1", "isp", leftOf(places.r1), "eBGP [65100]", { tone: "done" })],
    }),
    counters: counters({ Session: "eBGP", AS_PATH: "[65100]", NEXT_HOP: "ISP" }),
    lines: [0, 1],
  },
  {
    title: "iBGP keeps AS_PATH and NEXT_HOP fixed",
    text: "Inside AS65000, R1 shares the route with R2 over iBGP. Because both sit in AS65000, AS_PATH stays [65100] and NEXT_HOP stays ISP (unless next-hop-self is configured).",
    callout: { kind: "idea", text: "Internal routers must know how to reach NEXT_HOP via OSPF or next-hop-self on R1." },
    scene: asScene({
      mode: "simple",
      props: [packetAt("i1", "r2", "r1", leftOf(places.r2), "iBGP [65100]", { tone: "base" })],
    }),
    counters: counters({ Session: "iBGP (AS65000)", AS_PATH: "[65100]", NEXT_HOP: "ISP (unchanged)" }),
    lines: [2],
  },
  {
    title: "Split-horizon blocks iBGP re-advertisement",
    text: "R2 cannot check AS_PATH for loops because internal routers share AS65000. So iBGP forbids R2 from forwarding an iBGP-learned route to R3 or R4.",
    callout: { kind: "watch-out", text: "Without full mesh or a Route Reflector, R3 and R4 never learn external prefixes from R2." },
    scene: asScene({
      mode: "simple",
      props: [packetAt("blk", "r3", "r2", rightOf(places.r3), "split-horizon drop", { tone: "active", lost: true })],
    }),
    counters: counters({ "R2 -> R3": "Blocked", "R3 knows /24": "No" }),
    lines: [3],
  },
  {
    title: "iBGP full mesh works, until N grows",
    text: "To obey split-horizon, every router in AS65000 must peer directly with every other router. Four routers need 6 sessions; 100 routers need 4,950 sessions.",
    scene: asScene({ mode: "mesh" }),
    counters: counters({ "4 routers": "6 sessions", "100 routers": "4,950 sessions" }),
    lines: [4],
  },
  {
    title: "A Route Reflector replaces the mesh",
    text: "Designate RR1 as a Route Reflector. Clients R1, R2, R3, and R4 peer only with RR1 (4 sessions total instead of N*(N-1)/2).",
    scene: asScene({ mode: "rr" }),
    counters: counters({ "Mesh sessions": 6, "RR sessions": 4, Role: "RR1 hub" }),
    lines: [5],
  },
  {
    title: "Route Reflector reflects client updates",
    text: "RR1 is allowed to break iBGP split-horizon for its clients. R1 sends the prefix to RR1, which reflects it straight to R2, R3, and R4.",
    scene: asScene({
      mode: "rr",
      props: [
        packetAt("to-rr", "rr", "r1", leftOf(places.rr), "iBGP", { tone: "done" }),
        packetAt("to-r4", "r4", "rr", rightOf(places.r4), "reflected", { tone: "done" }),
      ],
    }),
    counters: counters({ "From client": "R1", "Reflected to": "R2, R3, R4" }),
    lines: [5, 6],
  },
  {
    title: "ORIGINATOR_ID and CLUSTER_LIST stop loops",
    text: "Since AS_PATH still does not change inside AS65000, RR1 stamps ORIGINATOR_ID (R1) and its CLUSTER_ID. Any router seeing its own ID discards the reflected update.",
    callout: { kind: "idea", text: "ORIGINATOR_ID stops client loops; CLUSTER_LIST stops loops between multiple Route Reflectors." },
    scene: asScene({
      mode: "rr",
      props: [packetAt("id", "r2", "rr", rightOf(places.r2), "Orig:R1 Clust:1", { tone: "done" })],
    }),
    counters: counters({ ORIGINATOR_ID: "R1", CLUSTER_LIST: "[1]" }),
    lines: [6, 7],
  },
  {
    title: "Always deploy dual Route Reflectors",
    text: "If RR1 fails in a single-reflector design, clients keep stale routes or lose new reachability. Production ASes run RR1 and RR2 in the same cluster for zero-downtime redundancy.",
    callout: { kind: "cost", text: "Dual RRs double client sessions from N to 2N, still tiny compared to N^2." },
    scene: asScene({
      mode: "rr",
      rrDown: true,
      dualRr: true,
      props: [packetAt("bk", "r4", "r3", rightOf(places.r4), "via RR2", { tone: "done" })],
    }),
    counters: counters({ RR1: "Down", RR2: "Active", Sessions: "2N" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "eBGP exchanges routes across AS boundaries and updates AS_PATH and NEXT_HOP. Inside one AS, iBGP split-horizon avoids loops, and redundant Route Reflectors tame N^2 sessions.",
    scene: asScene({
      mode: "rr",
      dualRr: true,
      props: [packetAt("fin", "r4", "rr", rightOf(places.r4), "203.0.113.0/24", { tone: "done" })],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const routers = readNumber(values.routers, "Internal routers", 3, 8);
  if (typeof routers === "string") return { error: routers };
  const rrs = readNumber(values.rrs, "Route Reflectors", 1, 2);
  if (typeof rrs === "string") return { error: rrs };

  const meshSessions = (routers * (routers - 1)) / 2;
  const clients = routers - rrs;
  const rrSessions = clients * rrs + (rrs === 2 ? 1 : 0);

  const ringSpots: Place[] = Array.from({ length: routers }, (_, i) => {
    const angle = (i / routers) * Math.PI * 2 - Math.PI / 2;
    return [Math.cos(angle) * 6.5, 4.5 + Math.sin(angle) * 4.5] as Place;
  });

  const makeNodes = (withRr: boolean): NodeSpec[] =>
    ringSpots.map((place, i) => {
      const isRr = withRr && i < rrs;
      return {
        id: `n${i}`,
        piece: isRr ? "balancer" : "router",
        place,
        name: isRr ? `RR${i + 1}` : `R${i + 1}`,
        tone: isRr ? "done" : "base",
        ...(isRr ? { pulse: true } : {}),
      };
    });

  const meshLinks: LinkSpec[] = [];
  for (let i = 0; i < routers; i++) {
    for (let j = i + 1; j < routers; j++) meshLinks.push([`n${i}`, `n${j}`, { dashed: true, tone: "active" }]);
  }
  const rrLinks: LinkSpec[] = [];
  for (let r = 0; r < rrs; r++) {
    for (let c = rrs; c < routers; c++) rrLinks.push([`n${r}`, `n${c}`, { dashed: true, tone: "done", flow: 1 }]);
  }
  if (rrs === 2) rrLinks.push(["n0", "n1", { dashed: true, tone: "base" }]);

  return {
    steps: [
      {
        title: `Full-mesh iBGP for ${routers} routers`,
        text: `Split-horizon forces every router in the AS to peer with every other router: ${routers} * (${routers} - 1) / 2 = ${count(meshSessions, "session")}.`,
        scene: topology(makeNodes(false), meshLinks),
        counters: counters({ Routers: routers, "Full-mesh iBGP": meshSessions }),
        lines: [3, 4],
      },
      {
        title: `${count(rrs, "Route Reflector")} cuts sessions to ${rrSessions}`,
        text: `With ${count(rrs, "Route Reflector")} serving ${count(clients, "client")}, iBGP drops from ${meshSessions} sessions down to ${rrSessions}.`,
        scene: topology(makeNodes(true), rrLinks),
        counters: counters({ "Full mesh": meshSessions, "With RR": rrSessions, Saved: meshSessions - rrSessions }),
        lines: [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ebgp-vs-ibgp",
  title: "eBGP vs iBGP & Route Reflectors",
  seoTitle: "eBGP vs iBGP, Split-Horizon & Route Reflectors",
  description:
    "Compare eBGP across AS boundaries with iBGP inside one AS, and see how Route Reflectors eliminate N^2 full-mesh peering.",
  intro:
    "BGP changes behavior depending on whether peers sit in different Autonomous Systems (eBGP) or the same one (iBGP). Because iBGP cannot rely on AS_PATH changes to stop loops, it enforces a split-horizon rule that historically demanded an N-squared full mesh—now solved by Route Reflectors.",
  code: [
    "on eBGP (different ASN):",
    "  prepend my_asn to AS_PATH; set NEXT_HOP = self",
    "on iBGP (same ASN): keep AS_PATH & NEXT_HOP",
    "  split-horizon: never forward iBGP -> iBGP",
    "full mesh needs N*(N-1)/2 iBGP sessions",
    "Route Reflector: reflect client routes to peers",
    "  tag ORIGINATOR_ID and prepend CLUSTER_ID",
    "if own ID in ORIGINATOR_ID/CLUSTER_ID: drop",
  ],
  steps,
  input: [
    { name: "routers", label: "Internal routers in AS, 3 to 8", value: "6" },
    { name: "rrs", label: "Route Reflectors, 1 to 2", value: "2" },
  ],
  questions: [
    {
      after: "Split-horizon blocks iBGP re-advertisement",
      ask: "Why does iBGP forbid a router from re-advertising an iBGP-learned route to another iBGP peer?",
      options: [
        "iBGP packets do not have TTL",
        "AS_PATH does not change inside an AS, so AS_PATH loop detection cannot catch internal loops",
        "iBGP only works over UDP",
      ],
      answer: 1,
      why: "Because AS_PATH stays untouched within the same ASN, forwarding iBGP routes arbitrarily could create routing loops.",
    },
    {
      after: "ORIGINATOR_ID and CLUSTER_LIST stop loops",
      ask: "What prevents a Route Reflector from accepting a route it previously reflected through another RR?",
      options: [
        "Seeing its own CLUSTER_ID inside CLUSTER_LIST",
        "An OSPF DR election",
        "TCP sequence numbers",
      ],
      answer: 0,
      why: "Each RR prepends its CLUSTER_ID to CLUSTER_LIST; detecting its own ID causes it to discard the update.",
    },
  ],
  notes: [
    {
      title: "eBGP vs iBGP at a glance",
      list: [
        "eBGP: peers have different ASNs, default TTL is 1, prepends AS_PATH, and rewrites NEXT_HOP to the peering interface.",
        "iBGP: peers share the same ASN, TTL allows multi-hop over your IGP, preserves AS_PATH, and keeps external NEXT_HOP unless next-hop-self is set.",
      ],
    },
    {
      title: "Confederations: the other alternative",
      paragraphs: [
        "Instead of Route Reflectors, massive backbones sometimes split one public AS into private sub-ASes (BGP Confederations). Between sub-ASes, routers behave like eBGP, while stripping the sub-AS list before leaving the public AS.",
      ],
    },
    {
      title: "Common iBGP misconfigurations",
      list: [
        "Forgetting next-hop-self on border routers when external transit links are not advertised into OSPF/IS-IS, leaving iBGP routes marked unreachable.",
        "Running a single Route Reflector without a backup in the same cluster, creating a control-plane single point of failure.",
      ],
    },
  ],
  keywords: ["eBGP", "iBGP", "Route Reflector", "split-horizon", "full mesh", "ORIGINATOR_ID", "CLUSTER_LIST", "next-hop-self"],
  related: [
    { path: "/networking/bgp-autonomous-systems", why: "Review how BGP peers over TCP/179 and builds AS_PATH across ASes." },
    { path: "/networking/bgp-path-selection", why: "See how Local Preference inside iBGP steers outbound traffic across the AS." },
    { path: "/networking/ospf-areas-and-dr", why: "Compare iBGP Route Reflectors with OSPF DR/BDR hub-and-spoke scaling." },
  ],
};
