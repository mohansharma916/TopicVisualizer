import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  leaf1: [-11, 5],
  s1: [0, -1],
  s2: [0, 5],
  s3: [0, 11],
  leaf2: [11, 5],
};

/** Deterministic 5-tuple hash spreading flows evenly across active spines. */
export function ecmpHash(srcPort: number, dstPort: number, active: number[]): number {
  const h = (srcPort * 2654435761 + dstPort * 40503) >>> 0;
  return active[h % active.length];
}

type FlowPkt = {
  id: string;
  host: string;
  from: string;
  place: Place;
  text: string;
  tone?: "active" | "done" | "muted";
  lost?: boolean;
};

type DrawOpts = {
  down?: number[];
  pulse?: number[];
  loads?: number[];
  flows?: [number, number, number];
  packets?: FlowPkt[];
  extra?: Entity[];
};

function draw({ down = [], pulse = [], loads, flows = [0, 0, 0], packets = [], extra = [] }: DrawOpts = {}): Scene {
  const spines = [1, 2, 3];
  return topology(
    [
      { id: "leaf1", piece: "router", place: NODES.leaf1, name: "leaf 1" },
      ...spines.map((i) => ({
        id: `s${i}`,
        piece: "router" as const,
        place: NODES[`s${i}`],
        name: down.includes(i) ? `spine ${i} down` : `spine ${i}`,
        down: down.includes(i),
        pulse: pulse.includes(i),
        tone: (down.includes(i) ? "muted" : loads && loads[i - 1] > 1 ? "active" : undefined) as
          | "muted"
          | "active"
          | undefined,
      })),
      { id: "leaf2", piece: "router", place: NODES.leaf2, name: "leaf 2" },
    ],
    spines.flatMap((i) => {
      const dead = down.includes(i);
      const tone = dead ? "muted" : loads && loads[i - 1] > 1 ? "active" : flows[i - 1] > 0 ? "done" : "base";
      const flow = dead ? undefined : flows[i - 1] > 0 ? flows[i - 1] : undefined;
      return [
        ["leaf1", `s${i}`, { tone, flow }],
        [`s${i}`, "leaf2", { tone, flow }],
      ];
    }),
    [
      ...packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, lost: p.lost, size: 0.72 })),
      ...extra,
    ],
  );
}

const tupleRow = (srcPort: number, dstPort: number, spine?: number) =>
  wordRow("tuple", [-2.5, 11.5], [
    { text: "TCP" },
    { text: "10.0.1.2" },
    { text: `:${srcPort}`, tone: "active" },
    { text: "10.0.2.5" },
    { text: `:${dstPort}` },
    ...(spine !== undefined ? [{ text: `-> s${spine}`, tone: "done" as const }] : []),
  ]);

const steps: Step[] = [
  {
    title: "One uplink fills while two sit idle",
    text: "Leaf 1 has three 10 Gbps links to Spine 1, 2, and 3. Standard single-path routing picks one winner, so a 14 Gbps burst saturates Spine 1 while Spines 2 and 3 sit at 0%.",
    scene: draw({
      loads: [1.4, 0, 0],
      flows: [1.4, 0, 0],
      packets: [
        { id: "p1", host: "s1", from: "leaf1", place: leftOf(NODES.s1), text: "14G", tone: "active" },
        { id: "p-drop", host: "s1", from: "leaf1", place: rightOf(NODES.s1), text: "drop", lost: true },
      ],
    }),
    counters: counters({ "Spine 1": "14 / 10 Gbps", "Spine 2": "0 Gbps", "Spine 3": "0 Gbps" }),
  },
  {
    title: "Three equal-cost routes in the RIB",
    text: "All three paths to Leaf 2 have OSPF cost 20. With ECMP enabled, Leaf 1 installs all three next-hops in its forwarding table instead of breaking ties arbitrarily.",
    scene: draw({
      extra: wordRow("rib", [-2.2, 11.5], [
        { text: "10.0.2.0/24" },
        { text: "cost 20", tone: "done" },
        { text: "via s1", tone: "done" },
        { text: "via s2", tone: "done" },
        { text: "via s3", tone: "done" },
      ]),
    }),
    counters: counters({ "ECMP paths": "3 x 10 Gbps", "Total capacity": "30 Gbps" }),
    lines: [0],
  },
  {
    title: "Why per-packet round robin fails",
    text: "If Leaf 1 alternates packet 1 via Spine 1 and packet 2 via Spine 2, tiny queue differences let packet 2 arrive first. TCP mistakes out-of-order packets for loss and cuts throughput.",
    callout: { kind: "watch-out", text: "Per-packet spraying triggers triple duplicate ACKs and false congestion slowdowns." },
    scene: draw({
      flows: [1, 1, 0],
      packets: [
        { id: "pkt1", host: "s1", from: "leaf1", place: leftOf(NODES.s1), text: "pkt 1 (slow)", tone: "active" },
        { id: "pkt2", host: "leaf2", from: "s2", place: leftOf(NODES.leaf2), text: "pkt 2 first!", tone: "active" },
      ],
    }),
    counters: counters({ "Arrival order": "pkt 2, pkt 1", Reordered: "yes" }),
  },
  {
    title: "5-tuple hashing locks a flow to one spine",
    text: "Leaf 1 hashes the packet's 5-tuple (protocol, source IP, source port, destination IP, destination port) modulo 3. Every packet of that TCP stream always takes the exact same spine.",
    callout: { kind: "idea", text: "Same 5-tuple -> same hash -> same spine -> zero intra-flow reordering." },
    scene: draw({
      flows: [1, 0, 0],
      packets: [{ id: "flowA", host: "s1", from: "leaf1", place: leftOf(NODES.s1), text: "Flow A", tone: "done" }],
      extra: tupleRow(49152, 443, 1),
    }),
    counters: counters({ "5-tuple hash": "0x7a9c % 3 = 0", Chosen: "Spine 1" }),
    lines: [1, 2, 3],
  },
  {
    title: "Multiple flows share all 30 Gbps",
    text: "Three 4 Gbps flows with different ports hash to Spines 1, 2, and 3. Each spine carries 4 Gbps smoothly with in-order delivery inside every individual flow.",
    scene: draw({
      flows: [1, 1, 1],
      packets: [
        { id: "fa", host: "s1", from: "leaf1", place: leftOf(NODES.s1), text: "A: 4G", tone: "done" },
        { id: "fb", host: "s2", from: "leaf1", place: leftOf(NODES.s2), text: "B: 4G", tone: "done" },
        { id: "fc", host: "s3", from: "leaf1", place: leftOf(NODES.s3), text: "C: 4G", tone: "done" },
      ],
    }),
    counters: counters({ "Spine 1": "4 Gbps", "Spine 2": "4 Gbps", "Spine 3": "4 Gbps" }),
    lines: [1, 2, 3],
  },
  {
    title: "Elephant flow collision on one spine",
    text: "Hashing spreads flows statistically, not by byte rate. Two 6 Gbps elephant flows can collide onto Spine 1 (12 Gbps > 10 Gbps), dropping packets while Spine 2 sits empty.",
    callout: { kind: "cost", text: "Hash polarization happens when upstream and downstream tiers use the exact same hash seed." },
    scene: draw({
      loads: [1.2, 0, 0.4],
      flows: [1.6, 0, 0.8],
      packets: [
        { id: "e1", host: "s1", from: "leaf1", place: leftOf(NODES.s1, 0), text: "E1: 6G", tone: "active" },
        { id: "e2", host: "s1", from: "leaf1", place: leftOf(NODES.s1, 1), text: "E2: 6G", tone: "active" },
        { id: "fc2", host: "s3", from: "leaf1", place: leftOf(NODES.s3), text: "C: 4G", tone: "done" },
      ],
    }),
    counters: counters({ "Spine 1": "12 / 10 Gbps (drop)", "Spine 2": "0 Gbps" }),
  },
  {
    title: "Spine 2 fails: resilient re-hashing",
    text: "Spine 2 goes down. Leaf 1 removes it from the ECMP group and re-hashes Flow B onto Spine 3. Resilient hashing keeps Flows A and C untouched on Spines 1 and 3.",
    scene: draw({
      down: [2],
      pulse: [2],
      flows: [1, 0, 1.4],
      packets: [
        { id: "fa3", host: "s1", from: "leaf1", place: leftOf(NODES.s1), text: "A stays", tone: "done" },
        { id: "fb3", host: "s3", from: "leaf1", place: leftOf(NODES.s3, 0), text: "B moved", tone: "active" },
        { id: "fc3", host: "s3", from: "leaf1", place: leftOf(NODES.s3, 1), text: "C stays", tone: "done" },
      ],
    }),
    counters: counters({ "Healthy spines": "2", Disrupted: "Flow B only" }),
    lines: [4, 5],
  },
  {
    title: "The whole idea",
    text: "ECMP installs multiple equal-cost paths and hashes each packet's 5-tuple so flows spread across links while packets inside one flow stay in order. Try Live to fail a spine.",
    scene: draw({
      flows: [1, 1, 1],
      packets: [
        { id: "f1", host: "leaf2", from: "s1", place: rightOf(NODES.s1), text: "A", tone: "done" },
        { id: "f2", host: "leaf2", from: "s2", place: rightOf(NODES.s2), text: "B", tone: "done" },
        { id: "f3", host: "leaf2", from: "s3", place: rightOf(NODES.s3), text: "C", tone: "done" },
      ],
    }),
  },
];

type EcmpState = { tick: number; lostFlows: number };
const LIVE_FLOWS = [
  { port: 49152, gbps: 3 },
  { port: 50210, gbps: 3 },
  { port: 51440, gbps: 3 },
  { port: 52880, gbps: 3 },
  { port: 53910, gbps: 3 },
  { port: 54120, gbps: 3 },
];

export const live: Live<EcmpState> = {
  machines: [
    { id: "s1", name: "Spine 1" },
    { id: "s2", name: "Spine 2" },
    { id: "s3", name: "Spine 3" },
  ],
  every: 1.5,
  start: { tick: 0, lostFlows: 0 },
  next: (state, up) => ({
    tick: state.tick + 1,
    lostFlows: up.some(Boolean) ? 0 : LIVE_FLOWS.length,
  }),
  show: (_state, up) => {
    const active = [1, 2, 3].filter((_, i) => up[i]);
    const down = [1, 2, 3].filter((_, i) => !up[i]);
    const perSpine = [0, 0, 0];
    if (active.length > 0) {
      for (const f of LIVE_FLOWS) {
        const chosen = ecmpHash(f.port, 443, active);
        perSpine[chosen - 1] += f.gbps;
      }
    }
    const loads = perSpine.map((g) => g / 10);
    const total = perSpine.reduce((a, b) => a + b, 0);
    const title =
      active.length === 0
        ? "All spines are down"
        : active.length === 3
          ? "6 flows balanced across 3 spines"
          : `Re-hashed across ${active.length} ${active.length === 1 ? "spine" : "spines"}`;
    const text =
      active.length === 0
        ? "No equal-cost paths remain in the RIB. All 18 Gbps of leaf-to-leaf traffic drops until a spine recovers."
        : active.length === 1
          ? `Only Spine ${active[0]} is up, so all 18 Gbps funnel onto one 10G link (${perSpine[active[0] - 1]} Gbps, causing queue drops).`
          : `5-tuple hashing spreads the 6 active flows across ${active.map((s) => `Spine ${s}`).join(" and ")} with zero intra-flow reordering.`;
    return {
      title,
      text,
      scene: draw({
        down,
        loads,
        flows: [perSpine[0] > 0 ? 1 : 0, perSpine[1] > 0 ? 1 : 0, perSpine[2] > 0 ? 1 : 0],
      }),
      counters: counters({
        "Active spines": `${active.length} / 3`,
        "Total offered": "18 Gbps",
        Delivered: active.length === 0 ? "0 Gbps" : `${Math.min(18, active.length * 10)} Gbps`,
        "Max spine load": active.length === 0 ? "0%" : `${Math.round(Math.max(...loads) * 100)}%`,
      }),
    };
  },
};

export const build: BuildSteps = (values) => {
  const srcPort = readNumber(values.srcPort, "Source port", 1024, 65535);
  if (typeof srcPort === "string") return { error: srcPort };
  const spineCount = readNumber(values.spines, "Active spines", 2, 3);
  if (typeof spineCount === "string") return { error: spineCount };

  const active = Array.from({ length: spineCount }, (_, i) => i + 1);
  const downAll = [1, 2, 3].filter((i) => !active.includes(i));
  const chosen = ecmpHash(srcPort, 443, active);
  const surviving = active.filter((i) => i !== chosen);
  const fallback = ecmpHash(srcPort, 443, surviving);
  const flowArr = (pick: number): [number, number, number] => [pick === 1 ? 1 : 0, pick === 2 ? 1 : 0, pick === 3 ? 1 : 0];

  return {
    steps: [
      {
        title: `Hash 5-tuple with src port ${srcPort}`,
        text: `Leaf 1 extracts (TCP, 10.0.1.2:${srcPort}, 10.0.2.5:443) and computes the 32-bit hash modulo ${spineCount}, selecting Spine ${chosen}.`,
        scene: draw({ down: downAll, flows: flowArr(chosen), extra: tupleRow(srcPort, 443, chosen) }),
        counters: counters({ "Source port": srcPort, "Active spines": spineCount, Selected: `Spine ${chosen}` }),
        lines: [1, 2],
      },
      {
        title: `Keep packets in order on Spine ${chosen}`,
        text: `Packets 1, 2, and 3 share the exact same 5-tuple, so every packet rides Spine ${chosen} to Leaf 2 without reordering.`,
        scene: draw({
          down: downAll,
          flows: flowArr(chosen),
          packets: [
            { id: "u1", host: `s${chosen}`, from: "leaf1", place: leftOf(NODES[`s${chosen}`]), text: "1,2,3", tone: "done" },
          ],
          extra: tupleRow(srcPort, 443, chosen),
        }),
        lines: [3],
      },
      {
        title: `Spine ${chosen} fails: re-hash to Spine ${fallback}`,
        text: `Spine ${chosen} goes down. Leaf 1 removes it from the ECMP group and re-hashes the flow onto Spine ${fallback}.`,
        scene: draw({
          down: [...downAll, chosen],
          pulse: [chosen],
          flows: flowArr(fallback),
          packets: [
            { id: "u2", host: `s${fallback}`, from: "leaf1", place: leftOf(NODES[`s${fallback}`]), text: "re-hashed", tone: "active" },
          ],
          extra: tupleRow(srcPort, 443, fallback),
        }),
        counters: counters({ Failed: `Spine ${chosen}`, "New path": `Spine ${fallback}` }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ecmp-multipath",
  title: "ECMP Equal-Cost Multi-Path Hashing",
  seoTitle: "ECMP Multipath Routing: 5-Tuple Hashing & Flow Distribution",
  description:
    "See how ECMP spreads flows across equal-cost spines using 5-tuple hashing without packet reordering, and how it re-hashes on spine failure.",
  intro:
    "Equal-Cost Multi-Path (ECMP) routing lets a router use multiple parallel links of identical cost at the same time. By hashing each packet's 5-tuple to choose an uplink, ECMP multiplies aggregate bandwidth while keeping every packet of a single TCP flow in order.",
  code: [
    "ecmp_group = next_hops_with_min_cost()",
    "key = hash(proto, src_ip, src_port,",
    "           dst_ip, dst_port, seed)",
    "forward(pkt, ecmp_group[key % len])",
    "on link_down(hop):",
    "  remove hop and rehash affected flows",
  ],
  steps,
  live: true,
  input: [
    { name: "srcPort", label: "Client source port (1024-65535)", value: "49152" },
    { name: "spines", label: "Active spines (2 or 3)", value: "3" },
  ],
  questions: [
    {
      after: "Why per-packet round robin fails",
      ask: "Why do data centers avoid per-packet round-robin ECMP for TCP flows?",
      options: [
        "Packets arrive out of order, causing false duplicate ACKs",
        "Switches cannot count packets",
        "TCP headers forbid multiple links",
      ],
      answer: 0,
      why: "Different queue delays across paths reorder packets inside one stream, tricking TCP into assuming loss and cutting its window.",
    },
    {
      after: "Spine 2 fails: resilient re-hashing",
      ask: "With naive `hash % N`, what happens when 1 of 3 spines goes down?",
      options: [
        "Only flows on the failed spine move",
        "Flows on healthy spines also move, risking disruption",
        "All traffic stops permanently",
      ],
      answer: 1,
      why: "Changing the modulus from 3 to 2 shifts `hash % N` for many flows that were already on healthy spines; resilient hashing avoids this.",
    },
  ],
  notes: [
    {
      title: "What goes into the ECMP hash",
      list: [
        "IPv4/IPv6 5-tuple: source IP, destination IP, protocol, source port, destination port.",
        "Per-router hash seed: prevents hash polarization, where every tier picks the same link index.",
        "IPv6 Flow Label: lets core routers hash encrypted or fragmented packets without inspecting L4 headers.",
      ],
    },
    {
      title: "ECMP vs LACP",
      paragraphs: [
        "LACP bundles parallel Layer 2 links between two directly connected switches. ECMP operates at Layer 3 across routed paths to distinct next-hop routers, such as leaf-to-spine Clos fabrics.",
      ],
    },
    {
      title: "Handling elephant flows",
      paragraphs: [
        "Because 5-tuple hashing pins an entire flow to one uplink, a single 40 Gbps elephant flow cannot exceed one member link's speed, and two large flows can collide. Flowlet switching and adaptive routing solve this by moving bursts during natural micro-gaps.",
      ],
    },
  ],
  keywords: ["ecmp", "equal-cost multi-path", "5-tuple hashing", "spine-leaf", "hash polarization", "resilient hashing", "flowlet", "multipath routing"],
  related: [
    { path: "/networking/spine-and-leaf-fabric", why: "The Clos topology where ECMP unlocks full bisection bandwidth." },
    { path: "/networking/link-aggregation-lacp", why: "The Layer 2 sibling of ECMP for parallel switch-to-switch links." },
    { path: "/networking/ospf-link-state", why: "How routers compute equal-cost paths in the first place." },
  ],
};
