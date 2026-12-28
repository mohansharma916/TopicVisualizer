import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, wordRow, type LinkSpec, type NodeSpec, type Place } from "../networking";

const TREE_NODES: Record<string, Place> = {
  core: [0, -1],
  agg1: [-5, 3],
  agg2: [5, 3],
  tor1: [-9, 7],
  tor2: [-1, 7],
  tor3: [9, 7],
};

const CLOS_NODES: Record<string, Place> = {
  s1: [-6, 0],
  s2: [0, 0],
  s3: [6, 0],
  s4: [12, 0],
  l1: [-8, 6.5],
  l2: [0, 6.5],
  l3: [8, 6.5],
};

function drawTree(packets: Entity[] = []): Scene {
  const nodes: NodeSpec[] = [
    { id: "core", piece: "router", place: TREE_NODES.core, name: "Core (oversub 4:1)", tone: "active" },
    { id: "agg1", piece: "router", place: TREE_NODES.agg1, name: "Agg 1" },
    { id: "agg2", piece: "router", place: TREE_NODES.agg2, name: "Agg 2" },
    { id: "tor1", piece: "router", place: TREE_NODES.tor1, name: "Rack 1", tone: "done" },
    { id: "tor2", piece: "router", place: TREE_NODES.tor2, name: "Rack 2" },
    { id: "tor3", piece: "router", place: TREE_NODES.tor3, name: "Rack 3", tone: "done" },
  ];
  const links: LinkSpec[] = [
    ["core", "agg1", { tone: "active", flow: 2 }],
    ["core", "agg2", { tone: "active", flow: 2 }],
    ["agg1", "tor1", { tone: "done", flow: 1 }],
    ["agg1", "tor2", { tone: "base" }],
    ["agg2", "tor2", { tone: "muted", dashed: true }],
    ["agg2", "tor3", { tone: "done", flow: 1 }],
  ];
  return topology(nodes, links, [
    ...wordRow("stp", [-3.2, 11.5], [
      { text: "STP blocked:", tone: "muted" },
      { text: "Agg2-Rack2", tone: "active" },
      { text: "4 hops East-West", tone: "active" },
    ]),
    ...packets,
  ]);
}

type ClosOpts = {
  spines?: number[];
  leaves?: number[];
  down?: number[];
  pulse?: number[];
  flowBySpine?: Record<number, number>;
  packets?: Entity[];
  extra?: Entity[];
};

function drawClos({
  spines = [1, 2, 3],
  leaves = [1, 2, 3],
  down = [],
  pulse = [],
  flowBySpine = {},
  packets = [],
  extra = [],
}: ClosOpts = {}): Scene {
  const nodes: NodeSpec[] = [
    ...spines.map((s) => ({
      id: `s${s}`,
      piece: "router" as const,
      place: CLOS_NODES[`s${s}`],
      name: down.includes(s) ? `Spine ${s} down` : `Spine ${s}`,
      down: down.includes(s),
      pulse: pulse.includes(s),
      tone: (down.includes(s) ? "muted" : (flowBySpine[s] ?? 0) > 1 ? "active" : (flowBySpine[s] ?? 0) > 0 ? "done" : undefined) as
        | Tone
        | undefined,
    })),
    ...leaves.map((l) => ({
      id: `l${l}`,
      piece: "router" as const,
      place: CLOS_NODES[`l${l}`],
      name: `Leaf ${l} (ToR)`,
    })),
  ];

  const links: LinkSpec[] = leaves.flatMap((l) =>
    spines.map((s): LinkSpec => {
      const dead = down.includes(s);
      const f = flowBySpine[s] ?? 0;
      const tone: Tone = dead ? "muted" : f > 1 ? "active" : f > 0 ? "done" : "base";
      return [`l${l}`, `s${s}`, { tone, ...(dead || f === 0 ? {} : { flow: f }) }];
    }),
  );

  return topology(nodes, links, [...packets, ...extra]);
}

const steps: Step[] = [
  {
    title: "Legacy 3-tier trees waste half the links",
    text: "In a traditional 3-tier tree, Spanning Tree blocks redundant uplinks to stop L2 loops. Rack 1 to Rack 3 traffic climbs 4 hops through a single oversubscribed Core.",
    callout: { kind: "cost", text: "Blocking half of your uplinks leaves 50% of expensive fiber idle until a failure." },
    scene: drawTree([
      packetAt("tree-1", "core", "agg1", leftOf(TREE_NODES.core), "4 hops", { tone: "active" }),
      packetAt("tree-2", "tor3", "agg2", rightOf(TREE_NODES.tor3), "Rack 3", { tone: "done" }),
    ]),
    counters: counters({ Hops: "4 (up+down)", "Blocked links": "STP active", Oversub: "4:1 at Core" }),
  },
  {
    title: "Every leaf connects to every spine",
    text: "A 2-stage Clos fabric wires every Leaf switch directly to every Spine switch at Layer 3. Because every link is routed with IP, zero links are blocked by STP.",
    scene: drawClos({
      extra: wordRow("clos", [-3.2, 11.5], [
        { text: "Leaves: 3", tone: "done" },
        { text: "Spines: 3", tone: "done" },
        { text: "STP blocks: 0", tone: "done" },
      ]),
    }),
    counters: counters({ "Leaf-Spine links": "3 x 3 = 9", "Blocked links": "0", Routing: "L3 BGP/OSPF" }),
    lines: [0, 1],
  },
  {
    title: "Predictable 2-hop east-west latency",
    text: "Traffic from Leaf 1 to Leaf 3 always crosses exactly two switch hops: Leaf 1 -> Spine -> Leaf 3. Every rack pair in the data center sees uniform latency.",
    callout: { kind: "idea", text: "Whether racks sit side by side or across the hall, east-west latency stays fixed at 2 hops." },
    scene: drawClos({
      flowBySpine: { 2: 1 },
      packets: [
        packetAt("hop1", "s2", "l1", leftOf(CLOS_NODES.s2), "Hop 1", { tone: "done" }),
        packetAt("hop2", "l3", "s2", leftOf(CLOS_NODES.l3), "Hop 2", { tone: "done" }),
      ],
    }),
    counters: counters({ "East-West hops": "2", Jitter: "Predictable", Path: "L1 -> S2 -> L3" }),
    lines: [1, 2],
  },
  {
    title: "Non-blocking 1:1 bisection bandwidth",
    text: "Give Leaf 1 three 100G server downlinks and three 100G uplinks (one per spine). Uplink bandwidth matches downlink bandwidth 1:1, eliminating bottlenecks during all-to-all bursts.",
    scene: drawClos({
      flowBySpine: { 1: 1, 2: 1, 3: 1 },
      extra: wordRow("bw", [-3.4, 11.5], [
        { text: "Server ports: 300G" },
        { text: "Uplinks: 3x100G", tone: "done" },
        { text: "Ratio 1:1", tone: "done" },
      ]),
    }),
    counters: counters({ "Leaf downlink": "300 Gbps", "Leaf uplink": "300 Gbps", Oversub: "1:1 (non-blocking)" }),
    lines: [2, 3],
  },
  {
    title: "ECMP spreads flows across all spines",
    text: "Leaf 1 installs all 3 spines as equal-cost next hops. Three 80 Gbps flows from Leaf 1 hash onto Spines 1, 2, and 3 concurrently without saturating any single link.",
    scene: drawClos({
      flowBySpine: { 1: 1, 2: 1, 3: 1 },
      packets: [
        packetAt("f1", "s1", "l1", leftOf(CLOS_NODES.s1), "80G", { tone: "done" }),
        packetAt("f2", "s2", "l1", leftOf(CLOS_NODES.s2), "80G", { tone: "done" }),
        packetAt("f3", "s3", "l1", leftOf(CLOS_NODES.s3), "80G", { tone: "done" }),
      ],
    }),
    counters: counters({ "Offered load": "240 Gbps", "Per spine": "80 / 100 Gbps", Drops: 0 }),
    lines: [3, 4],
  },
  {
    title: "Scale horizontally by adding a spine",
    text: "Need 33% more east-west capacity? Plug in Spine 4 and run one new fiber to each leaf. Clos fabrics scale out with identical fixed-form-factor switches—no forklift core upgrade.",
    scene: drawClos({
      spines: [1, 2, 3, 4],
      flowBySpine: { 1: 1, 2: 1, 3: 1, 4: 1 },
      packets: [packetAt("s4p", "s4", "l3", rightOf(CLOS_NODES.s4), "+100G", { tone: "done" })],
    }),
    counters: counters({ Spines: "4", "Leaf uplink": "400 Gbps", Gain: "+33% scale-out" }),
    lines: [4],
  },
  {
    title: "Spine failure loses only 1/N capacity",
    text: "If Spine 2 fails, BGP/BFD withdraws it in milliseconds. ECMP shifts traffic onto Spines 1 and 3: 240 Gbps across 200G causes brief 120% oversubscription instead of a full outage.",
    callout: { kind: "watch-out", text: "Each spine holds 1/N of fabric bandwidth; N+1 spines ensure 100% capacity during maintenance." },
    scene: drawClos({
      down: [2],
      pulse: [2],
      flowBySpine: { 1: 1.5, 3: 1.5 },
      packets: [
        packetAt("r1", "s1", "l1", leftOf(CLOS_NODES.s1), "120G!", { tone: "active" }),
        packetAt("r3", "s3", "l1", leftOf(CLOS_NODES.s3), "120G!", { tone: "active" }),
      ],
    }),
    counters: counters({ "Healthy spines": "2 / 3", Capacity: "200 / 240 Gbps", Outage: "0s (graceful)" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Spine-and-leaf Clos fabrics replace loop-blocked trees with full-mesh L3 leaf-spine links: predictable 2-hop latency, horizontal ECMP scaling, and graceful N-1 failover.",
    scene: drawClos({
      flowBySpine: { 1: 1, 2: 1, 3: 1 },
      extra: wordRow("sum", [-3.4, 11.5], [
        { text: "2-hop Clos", tone: "done" },
        { text: "ECMP 1:1", tone: "done" },
        { text: "N-1 resilient", tone: "done" },
      ]),
    }),
    counters: counters({ Latency: "2 hops fixed", Scaling: "Add spines", Failover: "Lose 1/N only" }),
  },
];

type LiveState = { tick: number };

export const live: Live<LiveState> = {
  machines: [
    { id: "s1", name: "Spine 1 (100G)" },
    { id: "s2", name: "Spine 2 (100G)" },
    { id: "s3", name: "Spine 3 (100G)" },
  ],
  every: 1.2,
  start: { tick: 0 },
  next: ({ tick }) => ({ tick: tick + 1 }),
  show: ({ tick }, up) => {
    const spines = [1, 2, 3];
    const down = spines.filter((_, i) => !up[i]);
    const activeCount = 3 - down.length;
    const offeredGbps = 180;
    const perSpine = activeCount > 0 ? Math.round(offeredGbps / activeCount) : 0;
    const flowLevel = activeCount === 0 ? 0 : perSpine > 100 ? 1.6 : 1;
    const flowBySpine = Object.fromEntries(spines.map((s, i) => [s, up[i] ? flowLevel : 0]));
    const firstUp = spines.find((_, i) => up[i]);
    const title =
      activeCount === 3
        ? "All 3 spines share 180 Gbps cleanly"
        : activeCount === 0
          ? "All spines down: east-west traffic halted"
          : `Spine failover: ${activeCount}/3 active (${perSpine}G each)`;
    const text =
      activeCount === 3
        ? "All three 100G spines are healthy. Leaf ECMP hashes 180 Gbps into 60 Gbps per spine with zero congestion."
        : activeCount === 0
          ? "Every spine is offline, isolating Leaf 1, Leaf 2, and Leaf 3 until at least one spine returns."
          : perSpine > 100
            ? `Only ${activeCount} spine remains for 180 Gbps, saturating the 100G uplink at ${perSpine}% load.`
            : `ECMP withdraws failed spines and splits 180 Gbps across ${activeCount} healthy spines (${perSpine} Gbps each).`;
    const pulse = activeCount === 1 && firstUp ? [firstUp] : [];
    const activeIdx = spines.filter((_, i) => up[i]);
    const movingIdx = activeIdx.length ? activeIdx[tick % activeIdx.length] : undefined;
    return {
      title,
      text,
      scene: drawClos({
        down,
        pulse,
        flowBySpine,
        packets: movingIdx
          ? [packetAt("live-pkt", `s${movingIdx}`, "l1", leftOf(CLOS_NODES[`s${movingIdx}`]), `${perSpine}G`, { tone: perSpine > 100 ? "active" : "done" })]
          : [],
      }),
      counters: counters({
        "Active spines": `${activeCount} / 3`,
        "Offered load": `${offeredGbps} Gbps`,
        "Load / spine": activeCount ? `${perSpine} / 100 Gbps` : "0 Gbps",
      }),
    };
  },
};

export const build: BuildSteps = (values) => {
  const spines = readNumber(values.spines, "Spine switches", 2, 4);
  if (typeof spines === "string") return { error: spines };
  const linkGbps = readNumber(values.linkGbps, "Link speed (Gbps)", 10, 400);
  if (typeof linkGbps === "string") return { error: linkGbps };

  const spineIds = Array.from({ length: spines }, (_, i) => i + 1);
  const totalUplink = spines * linkGbps;
  const surviving = (spines - 1) * linkGbps;
  const flowAll = Object.fromEntries(spineIds.map((s) => [s, 1]));
  const flowSurviving = Object.fromEntries(spineIds.map((s) => [s, s === 1 ? 0 : spines === 2 ? 1.5 : 1]));

  return {
    steps: [
      {
        title: `Full-mesh ${spines} spines x 3 leaves`,
        text: `With ${spines} spines at ${linkGbps} Gbps each, every leaf gets ${totalUplink} Gbps of non-blocking uplink bandwidth in exactly 2 hops.`,
        scene: drawClos({
          spines: spineIds,
          flowBySpine: flowAll,
          extra: wordRow("b-bw", [-3.4, 11.5], [
            { text: `${spines} spines`, tone: "done" },
            { text: `${linkGbps}G links` },
            { text: `${totalUplink}G/leaf`, tone: "done" },
          ]),
        }),
        counters: counters({ Spines: spines, "Link speed": `${linkGbps} Gbps`, "Leaf uplink": `${totalUplink} Gbps` }),
        lines: [0, 1, 2, 3],
      },
      {
        title: `1 spine fails: ${surviving} Gbps survives`,
        text: `Losing Spine 1 removes 1/${spines} of capacity. ECMP re-hashes flows onto the remaining ${spines - 1} spines, leaving ${surviving} Gbps active.`,
        scene: drawClos({
          spines: spineIds,
          down: [1],
          pulse: [1],
          flowBySpine: flowSurviving,
          packets: [packetAt("b-fail", "s2", "l1", leftOf(CLOS_NODES.s2), `${surviving}G ok`, { tone: "done" })],
        }),
        counters: counters({ Failed: "Spine 1", Surviving: `${surviving} Gbps`, "Loss ratio": `1/${spines}` }),
        lines: [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "spine-and-leaf-fabric",
  title: "Spine-and-Leaf Clos Fabrics",
  seoTitle: "Spine-and-Leaf Clos Fabrics: 2-Hop Latency & ECMP Scaling",
  description:
    "Compare spine-and-leaf Clos networks to legacy 3-tier trees: 2-hop east-west latency, non-blocking ECMP scaling, and N-1 spine failover.",
  intro:
    "Modern data centers run mostly east-west traffic between servers rather than north-south traffic to the internet. Spine-and-leaf Clos fabrics give every rack a predictable 2-hop path and scale bandwidth horizontally by adding spines.",
  code: [
    "for each leaf in fabric:",
    "  connect(leaf, every_spine) // L3 only",
    "  install_ecmp_routes(all_spines)",
    "on east_west_packet(src_leaf, dst_leaf):",
    "  spine = ecmp_hash(5_tuple) % num_spines",
    "on spine_failure(dead_spine):",
    "  withdraw(dead_spine) // lose 1/N only",
  ],
  steps,
  live: true,
  input: [
    { name: "spines", label: "Spine switches (2-4)", value: "3" },
    { name: "linkGbps", label: "Link speed in Gbps (10-400)", value: "100" },
  ],
  questions: [
    {
      after: "Predictable 2-hop east-west latency",
      ask: "How many switch hops does traffic take between two different leaves in a 2-stage spine-and-leaf fabric?",
      options: [
        "Always 2 switch hops (Leaf -> Spine -> Leaf) regardless of rack",
        "1 to 4 hops depending on Spanning Tree root bridge placement",
        "Equal to the total number of spines in the cluster",
      ],
      answer: 0,
      why: "Every leaf connects directly to every spine, so any leaf-to-leaf path traverses the ingress leaf, one spine, and the egress leaf (two inter-switch hops).",
    },
    {
      after: "Spine failure loses only 1/N capacity",
      ask: "In a 4-spine fabric with 100G links per leaf, how much leaf uplink bandwidth remains if 1 spine fails?",
      options: [
        "0 Gbps until STP reconverges",
        "300 Gbps (losing 1/4 of capacity)",
        "200 Gbps (losing 50% of capacity)",
      ],
      answer: 1,
      why: "ECMP withdraws only the failed spine's next-hop, keeping the other 3 x 100G = 300 Gbps active with no STP reconvergence.",
    },
  ],
  notes: [
    {
      title: "Why Clos replaced 3-tier trees",
      list: [
        "East-west dominance: distributed storage, microservices, and AI clusters talk server-to-server across racks.",
        "Zero STP waste: Layer 3 routed leaf-spine links use 100% of cables simultaneously via ECMP.",
        "Predictable tail latency: every rack pair is equidistant (2 switch hops apart).",
      ],
    },
    {
      title: "Oversubscription vs 1:1 non-blocking",
      paragraphs: [
        "If a leaf has 48 x 25G server ports (1,200 Gbps) and 6 x 100G uplinks (600 Gbps), its oversubscription ratio is 2:1. AI training and storage clusters often deploy 1:1 non-blocking fabrics where total uplink equals total downlink.",
      ],
    },
    {
      title: "Scaling beyond 2 stages",
      paragraphs: [
        "When leaf ports run out of spine radix, data centers add a third tier of Super-Spines connecting multiple 2-stage Pods—the same Clos principle repeated recursively.",
      ],
    },
  ],
  keywords: ["spine and leaf", "clos fabric", "east-west traffic", "ecmp", "bisection bandwidth", "non-blocking", "data center networking"],
  related: [
    { path: "/networking/ecmp-multipath", why: "The 5-tuple hashing that spreads flows across every spine link." },
    { path: "/networking/spanning-tree-protocol", why: "Why legacy L2 trees had to block redundant links in the first place." },
    { path: "/networking/vxlan-overlay-networks", why: "How L2 tenant segments ride over a routed L3 spine-leaf underlay." },
  ],
};
