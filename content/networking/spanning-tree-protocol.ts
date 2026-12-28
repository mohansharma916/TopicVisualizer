import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { packetAt, ruleTable, topology, type LinkSpec, type NodeSpec } from "../networking";

const BASE_NODES: NodeSpec[] = [
  { id: "sw1", piece: "router", place: [0, 1], name: "SW1 (Pri 4096)" },
  { id: "sw2", piece: "router", place: [-6, 6.5], name: "SW2 (Pri 32768)" },
  { id: "sw3", piece: "router", place: [6, 6.5], name: "SW3 (Pri 32768)" },
];

const RING_LINKS: LinkSpec[] = [
  ["sw1", "sw2"],
  ["sw1", "sw3"],
  ["sw2", "sw3"],
];

const steps: Step[] = [
  {
    title: "Redundant links create a deadly loop",
    text: "To survive a cut cable, we wire SW1, SW2, and SW3 in a triangle. Without loop control, one ARP request from a host circles the ring forever—there is no safety valve at Layer 2.",
    scene: topology(
      BASE_NODES,
      RING_LINKS.map(([a, b]) => [a, b, { flow: 1 }]),
      [packetAt("arp", "sw2", "sw1", [-3, 3.7], "ARP?", { tone: "base" })],
    ),
    counters: counters({ Topology: "Triangle ring", "Loop guard": "Off" }),
  },
  {
    title: "Broadcast storms eat 100% bandwidth",
    text: "Unlike IP packets, Ethernet frames have no TTL counter! Every switch floods the unknown broadcast out both other ports, doubling frames on every lap until CPU and links hit 100%.",
    callout: { kind: "watch-out", text: "A single Layer-2 loop can melt an entire office network in less than a second." },
    scene: topology(
      BASE_NODES.map((n) => ({ ...n, tone: "active", pulse: true })),
      RING_LINKS.map(([a, b]) => [a, b, { flow: 3, tone: "active" }]),
      [
        packetAt("b1", "sw2", "sw1", [-3, 3.7], "FLOOD!", { tone: "active" }),
        packetAt("b2", "sw3", "sw1", [3, 3.7], "FLOOD!", { tone: "active" }),
        packetAt("b3", "sw2", "sw3", [0, 6.5], "FLOOD!", { tone: "active" }),
      ],
    ),
    counters: counters({ "Frame TTL": "None", "Link load": "100% storm" }),
    lines: [0],
  },
  {
    title: "Electing one Root Bridge via BPDUs",
    text: "Spanning Tree (802.1D) sends Hello BPDUs every 2 seconds containing each switch's Bridge ID (Priority + MAC). Lower wins: SW1 (4096) beats SW2 and SW3 (32768) to become Root Bridge.",
    scene: topology(
      BASE_NODES.map((n) => (n.id === "sw1" ? { ...n, tone: "done", name: "SW1 (ROOT 4096)" } : n)),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3"],
      ],
      [
        packetAt("bpdu1", "sw2", "sw1", [-3, 3.7], "Root=SW1", { tone: "done" }),
        packetAt("bpdu2", "sw3", "sw1", [3, 3.7], "Root=SW1", { tone: "done" }),
      ],
    ),
    counters: counters({ "Root Bridge": "SW1", "SW1 Priority": 4096, "Hello timer": "2 s" }),
    lines: [1, 2],
  },
  {
    title: "Picking Root Ports (shortest path)",
    text: "Every non-root switch picks one Root Port (RP)—the single port with the lowest cumulative path cost back to SW1. On 1 Gbps links (cost 4), SW2 and SW3 pick their direct uplinks.",
    scene: topology(
      BASE_NODES.map((n) => ({ ...n, tone: n.id === "sw1" ? "done" : "base", name: n.id === "sw1" ? "SW1 (ROOT)" : `${n.id.toUpperCase()} (Cost 4)` })),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3"],
      ],
      ruleTable("stp", [-3.5, 11.5], [
        { id: "h", cells: ["Switch", "Root Port", "Cost to SW1"] },
        { id: "s2", cells: ["SW2", "-> SW1", "4 (1G)"], tone: "done" },
        { id: "s3", cells: ["SW3", "-> SW1", "4 (1G)"], tone: "done" },
      ]),
    ),
    counters: counters({ "1 Gbps cost": 4, "10 Gbps cost": 2 }),
    lines: [3],
  },
  {
    title: "Designated Ports and the Blocked link",
    text: "Each cable needs one Designated Port (DP). On SW2–SW3, both tie on cost 4, so SW2's lower MAC wins DP and SW3 puts its port into Blocking (BLK)—breaking the loop.",
    callout: { kind: "idea", text: "A blocked port drops all user frames, but keeps listening for BPDUs so it knows if the topology breaks." },
    scene: topology(
      BASE_NODES.map((n) => (n.id === "sw1" ? { ...n, tone: "done", name: "SW1 (ROOT)" } : n)),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3", { dashed: true, tone: "muted" }],
      ],
      ruleTable("ports", [-3.5, 11.5], [
        { id: "h", cells: ["Link", "SW2 Role", "SW3 Role"] },
        { id: "r", cells: ["SW2 <-> SW3", "DP (Fwd)", "BLK (Drop)"], tones: ["base", "done", "active"] },
      ]),
    ),
    counters: counters({ "Active links": 2, "Blocked ports": 1 }),
    lines: [4],
  },
  {
    title: "Normal traffic flows loop-free",
    text: "Now SW1, SW2, and SW3 form a spanning tree. Broadcasts from SW2 reach SW1 and SW3 exactly once without bouncing back across the blocked SW2–SW3 link.",
    scene: topology(
      BASE_NODES.map((n) => ({ ...n, tone: "done", name: n.id === "sw1" ? "SW1 (ROOT)" : n.name })),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3", { dashed: true, tone: "muted" }],
      ],
      [packetAt("ok", "sw3", "sw1", [3, 3.7], "Clean", { tone: "done" })],
    ),
    counters: counters({ Loops: 0, Reachability: "100%" }),
    lines: [5],
  },
  {
    title: "Link failure and the 50-second wait",
    text: "When SW1–SW3 breaks, SW3 stops hearing Root BPDUs. Classic 802.1D waits Max Age (20s) + Listening (15s) + Learning (15s) = 50 seconds before unblocking SW2–SW3!",
    callout: { kind: "cost", text: "Fifty seconds of silence drops calls and TCP sessions—why RSTP was invented." },
    scene: topology(
      BASE_NODES.map((n) =>
        n.id === "sw3"
          ? { ...n, tone: "active", pulse: true, name: "SW3 (Wait 50s)" }
          : n.id === "sw1"
            ? { ...n, tone: "done", name: "SW1 (ROOT)" }
            : n,
      ),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { dashed: true, tone: "active" }],
        ["sw2", "sw3", { flow: 1, tone: "active" }],
      ],
    ),
    counters: counters({ "Max Age": "20 s", "Listen+Learn": "30 s", Outage: "50 s" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "STP lets you wire redundant backup cables without Layer-2 broadcast storms. Switches elect one Root Bridge, pick shortest paths, and block leftover loop ports until a primary link fails.",
    scene: topology(
      BASE_NODES.map((n) => ({ ...n, tone: "done", name: n.id === "sw1" ? "SW1 (ROOT)" : n.name })),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3", { dashed: true, tone: "muted" }],
      ],
    ),
  },
];

function electRoot(p1: number, p2: number, p3: number) {
  const list = [
    { id: "sw1" as const, pri: p1, name: "SW1" },
    { id: "sw2" as const, pri: p2, name: "SW2" },
    { id: "sw3" as const, pri: p3, name: "SW3" },
  ];
  return list.reduce((best, cur) => (cur.pri < best.pri ? cur : best));
}

export const build: BuildSteps = (values) => {
  const p1 = readNumber(values.sw1Pri, "SW1 Priority", 0, 61440);
  if (typeof p1 === "string") return { error: p1 };
  const p2 = readNumber(values.sw2Pri, "SW2 Priority", 0, 61440);
  if (typeof p2 === "string") return { error: p2 };
  const p3 = readNumber(values.sw3Pri, "SW3 Priority", 0, 61440);
  if (typeof p3 === "string") return { error: p3 };

  const root = electRoot(p1, p2, p3);
  const nonRoots = (["sw1", "sw2", "sw3"] as const).filter((id) => id !== root.id);
  const [nA, nB] = nonRoots;
  const priOf: Record<string, number> = { sw1: p1, sw2: p2, sw3: p3 };
  const blockedEnd = priOf[nA] <= priOf[nB] ? nB : nA;

  const isBlockedLink = (a: string, b: string) => (a === nA && b === nB) || (a === nB && b === nA);

  return {
    steps: [
      {
        title: `Root Bridge elected: ${root.name}`,
        text: `Comparing priorities (SW1=${p1}, SW2=${p2}, SW3=${p3}), ${root.name} has the lowest Bridge ID and wins the Root Bridge election.`,
        scene: topology(
          BASE_NODES.map((n) => ({
            ...n,
            tone: n.id === root.id ? "done" : "base",
            name: `${n.id.toUpperCase()} (${priOf[n.id]}${n.id === root.id ? " ROOT" : ""})`,
          })),
          RING_LINKS.map(([a, b]) => [a, b, { flow: 1, tone: "base" }]),
        ),
        counters: counters({ Root: root.name, Priority: root.pri }),
        lines: [1, 2],
      },
      {
        title: `Block redundant link ${nA.toUpperCase()}–${nB.toUpperCase()}`,
        text: `Both ${nA.toUpperCase()} and ${nB.toUpperCase()} reach ${root.name} directly (cost 4). To break the ring, ${blockedEnd.toUpperCase()} blocks its port on ${nA.toUpperCase()}–${nB.toUpperCase()}.`,
        scene: topology(
          BASE_NODES.map((n) => ({
            ...n,
            tone: n.id === root.id ? "done" : n.id === blockedEnd ? "active" : "base",
            name: `${n.id.toUpperCase()} (${priOf[n.id]}${n.id === root.id ? " ROOT" : ""})`,
          })),
          RING_LINKS.map(([a, b]) => [
            a,
            b,
            isBlockedLink(a, b) ? { dashed: true, tone: "muted" } : { flow: 1, tone: "done" },
          ]),
        ),
        counters: counters({ "Blocked port on": blockedEnd.toUpperCase(), Loops: 0 }),
        lines: [3, 4, 5],
      },
    ],
  };
};

type StpState = { timer: number; phase: "fwd" | "maxage" | "listen" | "learn" };

export const live: Live<StpState> = {
  machines: [
    { id: "sw1", name: "SW1 (Root)" },
    { id: "sw2", name: "SW2 (Backup)" },
  ],
  every: 1.5,
  start: { timer: 0, phase: "fwd" },
  next: (state, up) => {
    const [sw1Up, sw2Up] = up;
    if (!sw1Up && !sw2Up) return { timer: 0, phase: "fwd" };
    if (sw1Up) return { timer: 0, phase: "fwd" };
    // SW1 is down: SW3 loses root path and runs STP timers (Max Age -> Listen -> Learn -> Fwd)
    const nextT = state.timer + 1;
    if (nextT <= 2) return { timer: nextT, phase: "maxage" };
    if (nextT <= 4) return { timer: nextT, phase: "listen" };
    if (nextT <= 6) return { timer: nextT, phase: "learn" };
    return { timer: nextT, phase: "fwd" };
  },
  show: (state, up) => {
    const [sw1Up, sw2Up] = up;
    const sw1Down = !sw1Up;
    const sw2Down = !sw2Up;
    const converged = sw1Up || state.phase === "fwd";
    const title =
      sw1Down && sw2Down
        ? "Both uplinks down: SW3 isolated"
        : sw1Down && !converged
          ? `Root lost: STP ${state.phase.toUpperCase()}`
          : sw1Down
            ? "SW2 elected new Root Bridge"
            : sw2Down
              ? "SW2 down: SW1–SW3 carries traffic"
              : "Tree converged (SW1 Root)";
    const text =
      sw1Down && sw2Down
        ? "Both SW1 and SW2 are offline. Bring one back up to rebuild the spanning tree."
        : sw1Down && !converged
          ? "SW1 is down. Classic STP steps through Max Age, Listening, and Learning timers before forwarding."
          : sw1Down
            ? "Timers finished! SW2 is now Root Bridge and SW3 forwards across the backup link."
            : "SW1 is Root Bridge and SW2–SW3 is blocked. Click SW1 to trigger a 50-second STP reconvergence.";

    return {
      title,
      text,
      scene: topology(
        [
          { id: "sw1", piece: "router", place: [0, 1], name: sw1Down ? "SW1 (DOWN)" : "SW1 (ROOT)", tone: sw1Down ? "muted" : "done", down: sw1Down },
          { id: "sw2", piece: "router", place: [-6, 6.5], name: sw2Down ? "SW2 (DOWN)" : sw1Down ? "SW2 (NEW ROOT)" : "SW2", tone: sw2Down ? "muted" : sw1Down ? "done" : "base", down: sw2Down },
          { id: "sw3", piece: "router", place: [6, 6.5], name: sw1Down && !converged ? `SW3 (${state.phase})` : "SW3", tone: sw1Down && !converged ? "active" : "done", pulse: sw1Down && !converged },
        ],
        [
          ["sw1", "sw2", sw1Down || sw2Down ? { dashed: true, tone: "muted" } : { flow: 1, tone: "done" }],
          ["sw1", "sw3", sw1Down ? { dashed: true, tone: "active" } : { flow: 1, tone: "done" }],
          ["sw2", "sw3", sw2Down ? { dashed: true, tone: "muted" } : sw1Down && converged ? { flow: 1, tone: "done" } : sw1Down ? { dashed: true, tone: "active" } : { dashed: true, tone: "muted" }],
        ],
      ),
      counters: counters({
        Root: sw1Up ? "SW1" : sw2Up ? "SW2" : "SW3",
        "SW2–SW3": sw2Down ? "DOWN" : sw1Down && converged ? "FWD" : sw1Down ? state.phase.toUpperCase() : "BLK",
      }),
      lines: sw1Down && !converged ? [6] : [4, 5],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "spanning-tree-protocol",
  title: "Spanning Tree Protocol (STP)",
  seoTitle: "How Spanning Tree Protocol (STP) Prevents Loops",
  description:
    "Watch IEEE 802.1D Spanning Tree elect a Root Bridge, pick shortest paths, and block redundant links to stop Ethernet broadcast storms.",
  intro:
    "Redundant switch cables prevent single points of failure, but Layer-2 Ethernet frames have no TTL and multiply forever in a loop. Spanning Tree Protocol (802.1D) elects one Root Bridge and blocks redundant links until a backup path is needed.",
  code: [
    "while loop_unblocked: flood(broadcast)",
    "exchange_bpdus(bridge_id = pri + mac)",
    "root = min(bridge_id)",
    "root_port = port_with_min_cost(root)",
    "if redundant_segment: block_higher_bid()",
    "forward_data_along_tree()",
    "on_link_loss: wait(20s + 15s + 15s)",
  ],
  steps,
  live: true,
  input: [
    { name: "sw1Pri", label: "SW1 Bridge Priority", value: "4096" },
    { name: "sw2Pri", label: "SW2 Bridge Priority", value: "32768" },
    { name: "sw3Pri", label: "SW3 Bridge Priority", value: "32768" },
  ],
  questions: [
    {
      after: "Broadcast storms eat 100% bandwidth",
      ask: "Why doesn't an Ethernet broadcast storm eventually expire after 64 or 255 hops?",
      options: [
        "Switches reset the hop counter at each trunk",
        "Ethernet frames have no TTL field",
        "BPDUs keep refreshing the frame timer",
      ],
      answer: 1,
      why: "Unlike IPv4/IPv6 headers, an Ethernet Layer-2 header has no TTL or hop limit, so loops repeat indefinitely.",
    },
    {
      after: "Designated Ports and the Blocked link",
      ask: "What does a switch do with user data frames arriving on an STP Blocking port?",
      options: [
        "Forwards only unicasts and drops broadcasts",
        "Drops all user data frames while still listening for BPDUs",
        "Buffers them for 15 seconds",
      ],
      answer: 1,
      why: "Blocking ports drop all user traffic to break the loop, but continue receiving BPDUs to detect upstream failures.",
    },
  ],
  notes: [
    {
      title: "Standard STP Port States (802.1D)",
      list: [
        "Blocking (20s Max Age): drops data, listens to BPDUs.",
        "Listening (15s): participates in STP election; still drops data and does not learn MACs.",
        "Learning (15s): builds MAC address table to prevent flooding once forwarding starts.",
        "Forwarding: normal operation—learns MACs and forwards Ethernet frames.",
      ],
    },
    {
      title: "Why you must set Root Bridge priority manually",
      paragraphs: [
        "By default every switch uses priority 32768, so the oldest switch (lowest MAC address) wins! An ancient 100 Mbps access closet switch could accidentally become Root Bridge and pull all campus traffic through itself.",
      ],
    },
    {
      title: "BPDU Guard and Root Guard",
      list: [
        "BPDU Guard: shuts down an access port immediately if someone plugs in a rogue switch sending BPDUs.",
        "Root Guard: ignores superior BPDUs on edge distribution ports so an external switch cannot hijack Root Bridge status.",
      ],
    },
  ],
  keywords: ["spanning tree protocol", "stp", "802.1d", "root bridge", "bpdu", "broadcast storm", "blocking port", "root port"],
  related: [
    { path: "/networking/rstp-fast-convergence", why: "How RSTP slashes STP's 50-second outage down to milliseconds." },
    { path: "/networking/link-aggregation-lacp", why: "How to bundle parallel cables so STP uses both instead of blocking one." },
    { path: "/networking/vlans-and-802-1q", why: "How Per-VLAN Spanning Tree runs separate trees over 802.1Q trunks." },
  ],
};
