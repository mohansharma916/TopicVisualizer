import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { packetAt, ruleTable, topology, type NodeSpec } from "../networking";

const NODES: NodeSpec[] = [
  { id: "sw1", piece: "router", place: [-5, 1.5], name: "Core-1 (Root)" },
  { id: "sw2", piece: "router", place: [5, 1.5], name: "Core-2 (Backup)" },
  { id: "sw3", piece: "router", place: [0, 7], name: "Access SW3" },
];

const statesTable = (highlight?: number) =>
  ruleTable("rstp", [-4, 11.5], [
    { id: "h", cells: ["802.1D (STP)", "802.1w (RSTP)", "Forwards?"] },
    { id: "r1", cells: ["Disabled/BLK/LIS", "Discarding", "No"], tone: highlight === 1 ? "active" : undefined },
    { id: "r2", cells: ["Learning", "Learning", "MACs only"], tone: highlight === 2 ? "base" : undefined },
    { id: "r3", cells: ["Forwarding", "Forwarding", "Yes"], tone: highlight === 3 ? "done" : undefined },
  ]);

const steps: Step[] = [
  {
    title: "Why 50 seconds breaks modern apps",
    text: "Classic 802.1D STP takes up to 50 seconds to fail over (20s Max Age + 15s Listening + 15s Learning). Voice calls drop, iSCSI storage stalls, and BGP/OSPF peers flap before links recover.",
    scene: topology(
      NODES.map((n) => (n.id === "sw3" ? { ...n, tone: "active", pulse: true, name: "Access SW3 (Stalled)" } : n)),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { dashed: true, tone: "active" }],
        ["sw2", "sw3", { dashed: true, tone: "active" }],
      ],
    ),
    counters: counters({ "802.1D outage": "30–50 s", "802.1w outage": "< 50 ms" }),
  },
  {
    title: "RSTP simplifies to three port states",
    text: "IEEE 802.1w (RSTP) merges Disabled, Blocking, and Listening into one Discarding state. Ports now have just three states: Discarding, Learning, and Forwarding—cutting passive timer stages.",
    scene: topology(
      NODES.map((n) => (n.id === "sw1" ? { ...n, tone: "done" } : n)),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3", { dashed: true, tone: "muted" }],
      ],
      statesTable(1),
    ),
    counters: counters({ "802.1D states": 5, "802.1w states": 3 }),
    lines: [0],
  },
  {
    title: "New roles: Alternate and Backup ports",
    text: "RSTP separates port state from role. SW3's uplink to Core-1 is Root Port (Forwarding); its link to Core-2 is marked Alternate Port (Discarding)—a pre-computed warm standby path to Root.",
    callout: { kind: "idea", text: "Because the Alternate port is already chosen, SW3 knows its exact backup path before failure strikes." },
    scene: topology(
      NODES.map((n) => ({
        ...n,
        tone: n.id === "sw1" ? "done" : undefined,
        name: n.id === "sw3" ? "SW3 (RP=Core1, ALT=Core2)" : n.name,
      })),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3", { dashed: true, tone: "muted" }],
      ],
      ruleTable("roles", [-4, 11.5], [
        { id: "h", cells: ["Port", "Role", "State"] },
        { id: "p1", cells: ["SW3 -> Core-1", "Root", "Forwarding"], tone: "done" },
        { id: "p2", cells: ["SW3 -> Core-2", "Alternate", "Discarding"], tone: "base" },
      ]),
    ),
    counters: counters({ "Root Port": "Core-1", "Alternate Port": "Core-2" }),
    lines: [1],
  },
  {
    title: "3x Hello missed replaces 20s Max Age",
    text: "Every RSTP switch sends its own BPDUs every 2 seconds instead of waiting for Root relays. Three missed Hellos (6 seconds) or instant physical link-down declare a neighbor dead.",
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3", { dashed: true, tone: "muted" }],
      ],
      [
        packetAt("h1", "sw3", "sw1", [-2.5, 4.2], "Hello 2s", { tone: "done" }),
        packetAt("h2", "sw2", "sw1", [0, 1.5], "Hello 2s", { tone: "done" }),
      ],
    ),
    counters: counters({ "Hello interval": "2 s", "Dead time": "3 x 2s = 6 s" }),
    lines: [2],
  },
  {
    title: "Proposal-Agreement handshake in ms",
    text: "Instead of waiting 30 seconds of timers, RSTP uses an active handshake on point-to-point links. Core-2 sends a Proposal; SW3 syncs by blocking non-edge ports, replies Agreement, and both go Forwarding in milliseconds.",
    callout: { kind: "idea", text: "Blocking non-edge ports during Sync guarantees zero transient loops while unblocking rapidly." },
    scene: topology(
      NODES.map((n) => ({ ...n, tone: n.id === "sw2" || n.id === "sw3" ? "done" : "muted", down: n.id === "sw1" })),
      [
        ["sw1", "sw2", { dashed: true, tone: "muted" }],
        ["sw1", "sw3", { dashed: true, tone: "active" }],
        ["sw2", "sw3", { flow: 2, tone: "done" }],
      ],
      [
        packetAt("prop", "sw3", "sw2", [2.5, 4.2], "Proposal!", { tone: "active" }),
        packetAt("agr", "sw2", "sw3", [3.8, 3.2], "Agreement!", { tone: "done" }),
      ],
    ),
    counters: counters({ Handshake: "Proposal + Agree", Convergence: "~5 ms" }),
    lines: [3, 4],
  },
  {
    title: "Edge ports (PortFast) skip waiting",
    text: "Ports facing end hosts (servers, PCs) are marked Edge ports. They transition straight to Forwarding the instant a cable plugs in—never waiting on Proposal/Agreement unless a rogue BPDU arrives.",
    callout: { kind: "watch-out", text: "If an Edge port ever receives a BPDU, RSTP strips Edge status immediately to prevent loops." },
    scene: topology(
      [
        ...NODES.map((n) => (n.id === "sw1" ? { ...n, tone: "done" as const } : n)),
        { id: "host", piece: "server", place: [0, 11.5], name: "App Server (Edge)", tone: "done" },
      ],
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3", { dashed: true, tone: "muted" }],
        ["sw3", "host", { flow: 1.5, tone: "done" }],
      ],
    ),
    counters: counters({ "Edge port": "Immediate FWD", "Delay": "0 ms" }),
    lines: [5],
  },
  {
    title: "Failover in action: Alternate promotes",
    text: "When SW3's primary link to Core-1 snaps, SW3 immediately promotes its Alternate port toward Core-2 to Root Port, swaps MAC entries, and restores forwarding in milliseconds.",
    scene: topology(
      NODES.map((n) => (n.id === "sw1" ? { ...n, down: true, name: "Core-1 (Link Lost)" } : { ...n, tone: "done" })),
      [
        ["sw1", "sw2", { dashed: true, tone: "muted" }],
        ["sw1", "sw3", { dashed: true, tone: "active" }],
        ["sw2", "sw3", { flow: 2, tone: "done" }],
      ],
      statesTable(3),
    ),
    counters: counters({ "New Root Port": "Core-2", "Packet loss": "< 50 ms" }),
    lines: [3, 4],
  },
  {
    title: "The whole idea",
    text: "RSTP (802.1w) turns 50-second timer-based STP convergence into millisecond failover. Pre-computed Alternate ports, immediate Edge ports, and active Proposal-Agreement handshakes eliminate loops without waiting.",
    scene: topology(
      NODES.map((n) => (n.id === "sw1" ? { ...n, tone: "done" } : n)),
      [
        ["sw1", "sw2", { flow: 1, tone: "done" }],
        ["sw1", "sw3", { flow: 1, tone: "done" }],
        ["sw2", "sw3", { dashed: true, tone: "muted" }],
      ],
    ),
  },
];

export const build: BuildSteps = (values) => {
  const timer = readNumber(values.timer, "Hello time", 1, 10);
  if (typeof timer === "string") return { error: timer };
  const cost = readNumber(values.cost, "Primary link cost", 1, 200);
  if (typeof cost === "string") return { error: cost };
  const altCost = cost + 4;
  const maxWait = timer * 3;

  return {
    steps: [
      {
        title: `Steady state (Root cost ${cost}, Hello ${timer}s)`,
        text: `SW3 forwards through Core-1 (cost ${cost}) and keeps Core-2 (cost ${altCost}) as a pre-computed Alternate port while exchanging Hellos every ${timer}s.`,
        scene: topology(
          NODES.map((n) => (n.id === "sw1" ? { ...n, tone: "done" } : n)),
          [
            ["sw1", "sw2", { flow: 1, tone: "done" }],
            ["sw1", "sw3", { flow: 1, tone: "done" }],
            ["sw2", "sw3", { dashed: true, tone: "muted" }],
          ],
        ),
        counters: counters({ "Primary cost": cost, "Alt cost": altCost, "Max Hello wait": `${maxWait} s` }),
        lines: [1, 2],
      },
      {
        title: `Core-1 fails: Alternate promotes in ms`,
        text: `At physical link down (or ${maxWait}s max if silent), SW3 promotes its Alternate port (cost ${altCost}) and runs Proposal-Agreement with Core-2—far faster than STP's 50s.`,
        scene: topology(
          NODES.map((n) => (n.id === "sw1" ? { ...n, down: true, name: "Core-1 (Down)" } : { ...n, tone: "done" })),
          [
            ["sw1", "sw2", { dashed: true, tone: "muted" }],
            ["sw1", "sw3", { dashed: true, tone: "active" }],
            ["sw2", "sw3", { flow: 2, tone: "done" }],
          ],
          [packetAt("agr", "sw2", "sw3", [2.5, 4.2], "Agree!", { tone: "done" })],
        ),
        counters: counters({ "Active path": `Core-2 (cost ${altCost})`, "Timer saved": `${50 - maxWait}s+` }),
        lines: [3, 4],
      },
    ],
  };
};

type RstpState = { activePath: "core1" | "core2" | "none"; handshaking: boolean };

export const live: Live<RstpState> = {
  machines: [
    { id: "sw1", name: "Core-1 (Root)" },
    { id: "sw2", name: "Core-2 (Backup)" },
  ],
  every: 1.5,
  start: { activePath: "core1", handshaking: false },
  next: (state, up) => {
    const [c1Up, c2Up] = up;
    if (!c1Up && !c2Up) return { activePath: "none", handshaking: false };
    const target = c1Up ? "core1" : "core2";
    if (state.activePath !== target) return { activePath: target, handshaking: true };
    return { activePath: target, handshaking: false };
  },
  show: (state, up) => {
    const [c1Up, c2Up] = up;
    const title =
      state.activePath === "none"
        ? "All cores offline: SW3 isolated"
        : state.handshaking
          ? `RSTP Proposal-Agreement -> ${state.activePath === "core1" ? "Core-1" : "Core-2"}`
          : state.activePath === "core1"
            ? "Forwarding via Core-1 (Core-2 Alternate)"
            : "Failed over to Core-2 in milliseconds";
    const text =
      state.activePath === "none"
        ? "Both Core-1 and Core-2 are down. Bring either core up to watch RSTP converge immediately."
        : state.handshaking
          ? "Syncing non-edge ports and exchanging Proposal/Agreement BPDUs to unblock the new path safely."
          : state.activePath === "core1"
            ? "Core-1 is Root; SW3 holds Core-2 as Alternate. Click Core-1 to watch instant RSTP failover."
            : "Traffic runs over Core-2 while Core-1 is offline. Re-enable Core-1 to watch seamless failback.";

    return {
      title,
      text,
      scene: topology(
        [
          { id: "sw1", piece: "router", place: [-5, 1.5], name: c1Up ? "Core-1 (Root)" : "Core-1 (DOWN)", tone: !c1Up ? "muted" : state.activePath === "core1" ? "done" : "base", down: !c1Up },
          { id: "sw2", piece: "router", place: [5, 1.5], name: c2Up ? (state.activePath === "core2" ? "Core-2 (Root)" : "Core-2 (Backup)") : "Core-2 (DOWN)", tone: !c2Up ? "muted" : state.activePath === "core2" ? "done" : "base", down: !c2Up },
          { id: "sw3", piece: "router", place: [0, 7], name: "Access SW3", tone: state.activePath === "none" ? "active" : state.handshaking ? "active" : "done", pulse: state.handshaking },
        ],
        [
          ["sw1", "sw2", c1Up && c2Up ? { flow: 0.5, tone: "base" } : { dashed: true, tone: "muted" }],
          ["sw1", "sw3", !c1Up ? { dashed: true, tone: "active" } : state.activePath === "core1" ? { flow: 1.5, tone: "done" } : { dashed: true, tone: "muted" }],
          ["sw2", "sw3", !c2Up ? { dashed: true, tone: "muted" } : state.activePath === "core2" ? { flow: 1.5, tone: "done" } : { dashed: true, tone: "muted" }],
        ],
      ),
      counters: counters({
        "Active Uplink": state.activePath === "none" ? "None" : state.activePath === "core1" ? "Core-1 (RP)" : "Core-2 (RP)",
        Handshake: state.handshaking ? "Proposal/Agree" : "Converged",
      }),
      lines: state.handshaking ? [3, 4] : [1, 2],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "rstp-fast-convergence",
  title: "Rapid Spanning Tree (RSTP)",
  seoTitle: "Rapid Spanning Tree (RSTP) Fast Convergence Explained",
  description:
    "See how RSTP (802.1w) achieves millisecond failover using Alternate ports, Edge ports, and Proposal-Agreement handshakes instead of 50s timers.",
  intro:
    "Classic Spanning Tree (802.1D) takes 30 to 50 seconds to recover from a cut cable, breaking voice and storage traffic. Rapid Spanning Tree (802.1w) keeps the same loop-free guarantee while converging in milliseconds through active handshakes.",
  code: [
    "states = [Discarding, Learning, Forwarding]",
    "alt_port = best_backup_path_to_root()",
    "if missed_hellos == 3 or link_down:",
    "  promote(alt_port); sync_non_edge_ports()",
    "  send_proposal() -> recv_agreement() -> FWD",
    "if edge_port and no_bpdu: jump_to_forwarding()",
  ],
  steps,
  live: true,
  input: [
    { name: "timer", label: "Hello time (1–10 s)", value: "2" },
    { name: "cost", label: "Primary link cost (1–200)", value: "4" },
  ],
  questions: [
    {
      after: "New roles: Alternate and Backup ports",
      ask: "How does an RSTP Alternate port accelerate failover when the Root Port fails?",
      options: [
        "It forwards duplicate copies of traffic at all times",
        "It is a pre-computed standby path to Root ready to promote immediately",
        "It disables BPDU checking on the link",
      ],
      answer: 1,
      why: "SW3 already validated Core-2's path as its Alternate port, so it promotes that port immediately without re-running a 20-second Max Age wait.",
    },
    {
      after: "Proposal-Agreement handshake in ms",
      ask: "How does RSTP prevent a temporary loop during its fast Proposal-Agreement handshake?",
      options: [
        "It briefly discards traffic on non-edge ports (Sync) before sending Agreement",
        "It increases Ethernet TTL to 1",
        "It pauses all Edge host ports for 15 seconds",
      ],
      answer: 0,
      why: "The Sync step blocks all other non-edge ports while unblocking the new Root link, ensuring no loop can exist before Agreement returns.",
    },
  ],
  notes: [
    {
      title: "RSTP Port Roles at a Glance",
      list: [
        "Root Port: single best path toward the Root Bridge (Forwarding).",
        "Designated Port: forwarding port for a downstream segment (Forwarding).",
        "Alternate Port: standby path to Root received from another switch (Discarding).",
        "Backup Port: standby port connected to the same shared segment via a hub (Discarding).",
      ],
    },
    {
      title: "Backward compatibility with 802.1D",
      paragraphs: [
        "If an RSTP switch hears legacy 802.1D BPDUs on a port, it automatically falls back to slow 802.1D timers on that specific port while keeping fast RSTP on all other ports.",
      ],
    },
    {
      title: "Enabling RSTP in switch configs",
      code: [
        {
          language: "Cisco IOS",
          source: "spanning-tree mode rapid-pvst\ninterface Gi0/1\n  spanning-tree portfast\n  spanning-tree bpduguard enable",
        },
      ],
    },
  ],
  keywords: ["rstp", "802.1w", "rapid spanning tree", "proposal agreement", "alternate port", "edge port", "portfast", "fast convergence"],
  related: [
    { path: "/networking/spanning-tree-protocol", why: "The original 802.1D STP algorithm and why it took 50 seconds." },
    { path: "/networking/link-aggregation-lacp", why: "How LACP bundles links so both cables stay active instead of one sitting Alternate." },
    { path: "/networking/vrrp-and-hsrp", why: "How first-hop Layer-3 gateways fail over alongside RSTP at Layer 2." },
  ],
};
