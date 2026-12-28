import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters, FLAT, readNumber } from "../kit";
import { packetAt, ruleTable, topology, windowSlots, type NodeSpec } from "../networking";

const NODES: NodeSpec[] = [
  { id: "swA", piece: "router", place: [-6.5, 4], name: "Switch A (Po1)" },
  { id: "swB", piece: "router", place: [6.5, 4], name: "Switch B (Po1)" },
];

function bundleSlots(heights: number[], tones: Tone[], labels?: string[]): Entity[] {
  return windowSlots(
    "links",
    [-2.7, 11.5],
    heights.map((height, i) => ({
      text: labels?.[i] ?? `L${i + 1}`,
      tone: tones[i],
      height,
    })),
  );
}

const steps: Step[] = [
  {
    title: "One cable caps throughput and risks outages",
    text: "Switch A and Switch B share a 1 Gbps uplink. Adding a second cable alone makes Spanning Tree block it to stop loops—leaving you stuck at 1 Gbps while the backup wire sits idle.",
    scene: topology(
      NODES,
      [
        ["swA", "swB", { flow: 2, tone: "active" }],
      ],
      bundleSlots([0.9, FLAT], ["active", "muted"], ["L1 1G", "L2 BLK"]),
    ),
    counters: counters({ "Active links": 1, "Max speed": "1 Gbps", "STP state": "L2 blocked" }),
  },
  {
    title: "Bundling links into one logical Port-Channel",
    text: "Link Aggregation (802.1AX) groups 4 physical ports into one logical interface (Port-Channel 1). STP treats Po1 as a single 4 Gbps link, keeping every cable active with zero loops.",
    callout: { kind: "idea", text: "Both switches route and run STP on Po1 instead of individual physical member ports." },
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      [["swA", "swB", { flow: 2, tone: "done" }]],
      bundleSlots([0.75, 0.75, 0.75, 0.75], ["done", "done", "done", "done"], ["L1", "L2", "L3", "L4"]),
    ),
    counters: counters({ Bundle: "Po1 (4x1G)", Aggregate: "4 Gbps", "STP view": "1 port" }),
    lines: [0, 1],
  },
  {
    title: "LACP negotiates bundle membership",
    text: "Switches exchange LACPDU frames every 1s (fast) or 30s (slow) carrying System Priority, Operational Key, and Port Status. Both sides must match speed and duplex before joining Po1.",
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      [["swA", "swB", { flow: 1, tone: "done" }]],
      [
        packetAt("lacp1", "swB", "swA", [0, 3.2], "LACPDU", { tone: "done" }),
        packetAt("lacp2", "swA", "swB", [0, 5.2], "LACPDU", { tone: "done" }),
        ...bundleSlots([0.65, 0.65, 0.65, 0.65], ["done", "done", "done", "done"], ["L1 OK", "L2 OK", "L3 OK", "L4 OK"]),
      ],
    ),
    counters: counters({ Protocol: "LACP 802.1AX", "Check": "Speed+Duplex" }),
    lines: [1],
  },
  {
    title: "Active vs Passive mode mismatch",
    text: "An Active port initiates LACPDUs; a Passive port only replies. Active + Active or Active + Passive forms a bundle, but Passive + Passive stays silent and never aggregates.",
    callout: { kind: "watch-out", text: "One side Active + one Passive works, yet setting both sides Active avoids human config mistakes." },
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "active", pulse: true })),
      [["swA", "swB", { dashed: true, tone: "active" }]],
      ruleTable("modes", [-3.8, 11.5], [
        { id: "h", cells: ["Switch A", "Switch B", "Bundle Po1?"] },
        { id: "m1", cells: ["Active", "Active", "Up"], tone: "done" },
        { id: "m2", cells: ["Active", "Passive", "Up"], tone: "done" },
        { id: "m3", cells: ["Passive", "Passive", "Down!"], tone: "active" },
      ]),
    ),
    counters: counters({ "Passive+Passive": "No bundle!" }),
  },
  {
    title: "Flow hashing prevents out-of-order packets",
    text: "Spraying packets round-robin across 4 wires would scramble TCP packet order. Instead, switches compute hash(Src/Dst IP & Port) % 4 so every packet of one flow rides the same cable.",
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      [["swA", "swB", { flow: 1.5, tone: "done" }]],
      bundleSlots([0.85, 0.55, 0.85, 0.55], ["done", "base", "done", "base"], ["Flow A", "Flow B", "Flow C", "Flow D"]),
    ),
    counters: counters({ Distribution: "Per-flow hash", Reordering: "None" }),
    lines: [2, 3],
  },
  {
    title: "The single-flow speed limit",
    text: "Four 1 Gbps links give 4 Gbps across many connections, yet one massive TCP backup hashes onto just Link 2—capping that single transfer at 1 Gbps while other links sit quieter.",
    callout: { kind: "cost", text: "LACP scales aggregate multi-user capacity, not the top speed of a single TCP socket." },
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      [["swA", "swB", { flow: 1.5, tone: "active" }]],
      bundleSlots([0.45, 0.9, 0.45, 0.45], ["base", "active", "base", "base"], ["L1 0%", "L2 1G!", "L3 0%", "L4 0%"]),
    ),
    counters: counters({ "Bundle total": "4 Gbps", "1 TCP flow max": "1 Gbps" }),
    lines: [2, 3],
  },
  {
    title: "Seamless failover when a member snaps",
    text: "Link 3 goes dark. LACP removes Link 3 from Po1 in under a second and re-hashes flows across Links 1, 2, and 4—dropping capacity to 3 Gbps with zero Spanning Tree disruption.",
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      [["swA", "swB", { flow: 1.2, tone: "done" }]],
      bundleSlots([0.75, 0.75, 0.32, 0.75], ["done", "done", "active", "done"], ["L1 +", "L2 +", "L3 Cut", "L4 +"]),
    ),
    counters: counters({ "Active links": "3 of 4", Capacity: "3 Gbps", "STP reconverge": "0 s" }),
    lines: [4, 5],
  },
  {
    title: "The whole idea",
    text: "LACP bundles parallel physical links into one logical Port-Channel. Switches use per-flow hashing to scale multi-stream throughput without reordering TCP, and automatically re-hash flows if a member cable fails.",
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      [["swA", "swB", { flow: 1.5, tone: "done" }]],
      bundleSlots([0.75, 0.75, 0.75, 0.75], ["done", "done", "done", "done"], ["L1 1G", "L2 1G", "L3 1G", "L4 1G"]),
    ),
  },
];

export const build: BuildSteps = (values) => {
  const linkCount = readNumber(values.links, "Bundle links", 2, 4);
  if (typeof linkCount === "string") return { error: linkCount };
  const speed = readNumber(values.speed, "Speed per link", 1, 100);
  if (typeof speed === "string") return { error: speed };
  const total = linkCount * speed;
  const degraded = (linkCount - 1) * speed;

  return {
    steps: [
      {
        title: `Bundle ${linkCount} x ${speed} Gbps = ${total} Gbps Po1`,
        text: `LACP combines ${linkCount} physical ${speed} Gbps ports into Port-Channel 1 (${total} Gbps aggregate). Flows hash modulo ${linkCount} across active members.`,
        scene: topology(
          NODES.map((n) => ({ ...n, tone: "done" })),
          [["swA", "swB", { flow: 1.5, tone: "done" }]],
          bundleSlots(
            Array.from({ length: linkCount }, () => 0.75),
            Array.from({ length: linkCount }, () => "done" as const),
            Array.from({ length: linkCount }, (_, i) => `L${i + 1} ${speed}G`),
          ),
        ),
        counters: counters({ "Active links": linkCount, "Aggregate": `${total} Gbps`, "1 flow max": `${speed} Gbps` }),
        lines: [0, 1, 2, 3],
      },
      {
        title: `1 link fails: ${degraded} Gbps stays online`,
        text: `When Link ${linkCount} fails, LACP withdraws it and hashes flows modulo ${linkCount - 1}. ${degraded} Gbps remains up with zero Spanning Tree outage.`,
        scene: topology(
          NODES.map((n) => ({ ...n, tone: "done" })),
          [["swA", "swB", { flow: 1.2, tone: "done" }]],
          bundleSlots(
            Array.from({ length: linkCount }, (_, i) => (i === linkCount - 1 ? 0.32 : 0.75)),
            Array.from({ length: linkCount }, (_, i) => (i === linkCount - 1 ? ("active" as const) : ("done" as const))),
            Array.from({ length: linkCount }, (_, i) => (i === linkCount - 1 ? `L${i + 1} Down` : `L${i + 1} ${speed}G`)),
          ),
        ),
        counters: counters({ "Active links": `${linkCount - 1} of ${linkCount}`, Aggregate: `${degraded} Gbps` }),
        lines: [4, 5],
      },
    ],
  };
};

type LacpState = { activeCount: number; flows: number[] };

const LINK_IDS = [
  { id: "link1", name: "Member Link 1 (1G)" },
  { id: "link2", name: "Member Link 2 (1G)" },
  { id: "link3", name: "Member Link 3 (1G)" },
];

export const live: Live<LacpState> = {
  machines: LINK_IDS,
  every: 1.5,
  start: { activeCount: 3, flows: [2, 2, 2] },
  next: (_, up) => {
    const activeCount = up.filter(Boolean).length;
    if (activeCount === 0) return { activeCount: 0, flows: [0, 0, 0] };
    // Distribute 6 flows evenly across active member links
    const base = Math.floor(6 / activeCount);
    let rem = 6 % activeCount;
    const flows = up.map((isUp) => {
      if (!isUp) return 0;
      const extra = rem > 0 ? 1 : 0;
      rem = Math.max(0, rem - 1);
      return base + extra;
    });
    return { activeCount, flows };
  },
  show: (state, up) => {
    const downCount = 3 - state.activeCount;
    const title =
      state.activeCount === 0
        ? "Port-Channel 1 DOWN (0 of 3 links)"
        : downCount === 0
          ? "Po1 healthy: 3 Gbps across 3 links"
          : `Failover: ${state.activeCount} Gbps (${downCount} link down)`;
    const text =
      state.activeCount === 0
        ? "All physical member cables are cut. Restore any member link to bring Port-Channel 1 back up."
        : downCount === 0
          ? "Six flows hash across all 3 active cables. Click any member link below to simulate a fiber cut."
          : `LACP withdrew the failed cable and re-hashed all 6 flows across the ${state.activeCount} surviving link(s).`;

    // Keep height delta <= 0.45 between adjacent slots so taller right-hand slots never occlude left labels.
    const slotHeights = state.flows.map((f) => (f === 0 ? 0.32 : Math.min(0.77, 0.42 + f * 0.055)));

    return {
      title,
      text,
      scene: topology(
        [
          { id: "swA", piece: "router", place: [-6.5, 4], name: "Switch A", tone: state.activeCount > 0 ? "done" : "active" },
          { id: "link1", piece: "gate", place: [0, 1.5], name: up[0] ? `L1 (${state.flows[0]} flows)` : "L1 (DOWN)", tone: up[0] ? "done" : "muted", down: !up[0] },
          { id: "link2", piece: "gate", place: [0, 4.5], name: up[1] ? `L2 (${state.flows[1]} flows)` : "L2 (DOWN)", tone: up[1] ? "done" : "muted", down: !up[1] },
          { id: "link3", piece: "gate", place: [0, 7.5], name: up[2] ? `L3 (${state.flows[2]} flows)` : "L3 (DOWN)", tone: up[2] ? "done" : "muted", down: !up[2] },
          { id: "swB", piece: "router", place: [6.5, 4], name: "Switch B", tone: state.activeCount > 0 ? "done" : "active" },
        ],
        [
          ["swA", "link1", up[0] ? { flow: 1, tone: "done" } : { dashed: true, tone: "muted" }],
          ["link1", "swB", up[0] ? { flow: 1, tone: "done" } : { dashed: true, tone: "muted" }],
          ["swA", "link2", up[1] ? { flow: 1, tone: "done" } : { dashed: true, tone: "muted" }],
          ["link2", "swB", up[1] ? { flow: 1, tone: "done" } : { dashed: true, tone: "muted" }],
          ["swA", "link3", up[2] ? { flow: 1, tone: "done" } : { dashed: true, tone: "muted" }],
          ["link3", "swB", up[2] ? { flow: 1, tone: "done" } : { dashed: true, tone: "muted" }],
        ],
        bundleSlots(
          slotHeights,
          up.map((isUp) => (isUp ? "done" : "active")),
          state.flows.map((f, i) => (up[i] ? `L${i + 1}:${f}` : `L${i + 1}:0`)),
        ),
      ),
      counters: counters({
        "Po1 status": state.activeCount > 0 ? "UP" : "DOWN",
        "Capacity": `${state.activeCount} Gbps`,
        "Flows/link": state.flows.join(" / "),
      }),
      lines: downCount > 0 ? [4, 5] : [2, 3],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "link-aggregation-lacp",
  title: "Link Aggregation & LACP",
  seoTitle: "Link Aggregation & LACP (802.1AX) Explained",
  description:
    "Learn how LACP bundles parallel switch links into one logical Port-Channel, balances traffic via flow hashing, and fails over in under a second.",
  intro:
    "Plugging two cables between two switches normally forces Spanning Tree to block one link. Link Aggregation (IEEE 802.1AX / LACP) combines multiple physical cables into one logical Port-Channel to multiply bandwidth and add sub-second failover.",
  code: [
    "po1 = bundle_active_ports(lacp_members)",
    "stp_treats(po1, as_single_logical_link)",
    "on tx_frame(pkt):",
    "  idx = hash(src_ip, dst_ip, ports) % len(po1)",
    "  send(po1[idx], pkt)",
    "on member_loss(p): po1.remove(p); rehash()",
  ],
  steps,
  live: true,
  input: [
    { name: "links", label: "Bundle links (2–4)", value: "4" },
    { name: "speed", label: "Speed per link (Gbps)", value: "10" },
  ],
  questions: [
    {
      after: "Active vs Passive mode mismatch",
      ask: "What happens if Switch A and Switch B are both configured in LACP Passive mode?",
      options: [
        "They form a static Port-Channel at half speed",
        "Neither switch initiates LACPDUs, so the bundle never forms",
        "They fall back to active negotiation automatically",
      ],
      answer: 1,
      why: "Passive ports only reply to incoming LACPDUs; at least one side must be Active to initiate negotiation.",
    },
    {
      after: "The single-flow speed limit",
      ask: "You bundle four 1 Gbps links with LACP. What is the peak speed of one single TCP connection?",
      options: ["4 Gbps", "2 Gbps", "1 Gbps"],
      answer: 2,
      why: "Per-flow hashing keeps every packet of one TCP flow on the same physical link to prevent packet reordering.",
    },
  ],
  notes: [
    {
      title: "LACP Active vs. Passive vs. Static On",
      list: [
        "Active: sends LACPDUs unconditionally; recommended on both ends.",
        "Passive: waits for an LACPDU before replying; useful only when one side is Active.",
        "Static (mode on): bundles ports without LACP handshakes—dangerous if miswired because black-holed traffic goes undetected.",
      ],
    },
    {
      title: "What fields go into the hash?",
      paragraphs: [
        "Most switches default to src-dst-ip or src-dst-ip-port (5-tuple) hashing. If two servers talk over one tunnel or one NAT IP, MAC-only or IP-only hashing pins everything to a single cable—switching to L4 port hashing spreads flows better.",
      ],
    },
    {
      title: "LACP configuration snippet",
      code: [
        {
          language: "Cisco IOS",
          source: "interface range Gi0/1 - 4\n  channel-group 1 mode active\ninterface Port-channel 1\n  switchport mode trunk",
        },
      ],
    },
  ],
  keywords: ["lacp", "link aggregation", "802.3ad", "802.1ax", "port channel", "etherchannel", "flow hashing", "active passive"],
  related: [
    { path: "/networking/spanning-tree-protocol", why: "Why STP blocks parallel cables unless they are bundled into a Port-Channel." },
    { path: "/networking/ecmp-multipath", why: "Layer-3 equal-cost multipath hashing—the routed cousin of LACP." },
    { path: "/networking/rstp-fast-convergence", why: "Fast Layer-2 failover when switches sit in a triangle rather than parallel links." },
  ],
};
