import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, type Place } from "../networking";

const NODES: Record<string, Place> = {
  phone: [-8.5, 4],
  wifi: [-0.6, 1.4],
  cell: [0.6, 8.2],
  server: [8.5, 4],
};

type PathPkt = {
  id: string;
  host: keyof typeof NODES;
  from: keyof typeof NODES;
  place: Place;
  text: string;
  tone?: Tone;
  lost?: boolean;
};

type DrawOpts = {
  wifiDown?: boolean;
  cellDown?: boolean;
  wifiTone?: Tone;
  cellTone?: Tone;
  wifiFlow?: number;
  cellFlow?: number;
  bonded?: boolean;
  pulse?: ("wifi" | "cell" | "phone")[];
  packets?: PathPkt[];
};

function draw({
  wifiDown = false,
  cellDown = false,
  wifiTone,
  cellTone,
  wifiFlow,
  cellFlow,
  bonded = true,
  pulse = [],
  packets = [],
}: DrawOpts = {}): Scene {
  const wTone: Tone = wifiDown ? "muted" : wifiTone ?? (wifiFlow ? "done" : "base");
  const cTone: Tone = cellDown ? "muted" : cellTone ?? (cellFlow ? "done" : "base");

  return topology(
    [
      { id: "phone", piece: "phone", place: NODES.phone, name: "phone", pulse: pulse.includes("phone") },
      {
        id: "wifi",
        piece: "router",
        place: NODES.wifi,
        name: wifiDown ? "Wi-Fi lost" : "Wi-Fi AP",
        down: wifiDown,
        pulse: pulse.includes("wifi"),
        tone: wTone === "active" ? "active" : undefined,
      },
      {
        id: "cell",
        piece: "gate",
        place: NODES.cell,
        name: cellDown ? "5G lost" : "5G tower",
        down: cellDown,
        pulse: pulse.includes("cell"),
        tone: cTone === "active" ? "active" : undefined,
      },
      { id: "server", piece: "server", place: NODES.server, name: "call server" },
    ],
    [
      ["phone", "wifi", { tone: wTone, flow: wifiDown ? undefined : wifiFlow }],
      ["wifi", "server", { tone: wTone, flow: wifiDown ? undefined : wifiFlow }],
      ["phone", "cell", { tone: cTone, flow: cellDown ? undefined : cellFlow }],
      ["cell", "server", { tone: cTone, flow: cellDown ? undefined : cellFlow }],
      ...(bonded
        ? [
            [
              "phone",
              "server",
              { dashed: true, tone: (wifiDown && cellDown ? "active" : "done") as Tone },
            ] as ["phone", "server", { dashed: true; tone: Tone }],
          ]
        : []),
    ],
    packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, lost: p.lost, size: 0.72 })),
  );
}

const steps: Step[] = [
  {
    title: "Standard TCP ties a call to one IP",
    text: "A regular TCP socket is locked to a single 4-tuple: client IP, client port, server IP, server port. Stepping out of Wi-Fi range drops the socket and kills your live call.",
    scene: draw({
      bonded: false,
      wifiDown: true,
      cellTone: "muted",
      pulse: ["wifi"],
      packets: [{ id: "drop", host: "wifi", from: "phone", place: leftOf(NODES.wifi), text: "RST", lost: true }],
    }),
    counters: counters({ Socket: "1 IP (Wi-Fi)", "On roam": "ECONNRESET" }),
  },
  {
    title: "MPTCP opens a meta-socket with MP_CAPABLE",
    text: "Multipath TCP (MPTCP) negotiates the MP_CAPABLE option during the Wi-Fi SYN handshake, exchanging a 64-bit key that generates a connection token for extra subflows.",
    callout: { kind: "idea", text: "The application still sees one normal file descriptor; MPTCP manages subflows in the kernel." },
    scene: draw({
      wifiFlow: 1,
      cellTone: "muted",
      packets: [{ id: "syn", host: "server", from: "wifi", place: leftOf(NODES.server), text: "MP_CAPABLE", tone: "done" }],
    }),
    counters: counters({ "Subflow 1": "Wi-Fi active", Token: "0x4f91a2" }),
    lines: [0, 1],
  },
  {
    title: "5G subflow joins via ADD_ADDR and MP_JOIN",
    text: "While Wi-Fi carries audio, the phone opens a second TCP subflow over 5G using MP_JOIN and the matching token. Both paths now bond into one logical MPTCP stream.",
    scene: draw({
      wifiFlow: 1,
      cellFlow: 1,
      packets: [
        { id: "join", host: "cell", from: "phone", place: leftOf(NODES.cell), text: "MP_JOIN", tone: "done" },
        { id: "ack-j", host: "server", from: "cell", place: leftOf(NODES.server), text: "token ok", tone: "done" },
      ],
    }),
    counters: counters({ Subflows: "2 (Wi-Fi + 5G)", "Socket drops": 0 }),
    lines: [2, 3],
  },
  {
    title: "DSN reassembles packets across subflows",
    text: "Each subflow keeps its own Subflow Sequence Number (SSN) so middleboxes see valid TCP, while a shared Data Sequence Number (DSN) lets the server reorder bytes sent across Wi-Fi and 5G.",
    scene: draw({
      wifiFlow: 1,
      cellFlow: 1,
      packets: [
        { id: "w-pkt", host: "wifi", from: "phone", place: leftOf(NODES.wifi), text: "DSN 100", tone: "done" },
        { id: "c-pkt", host: "cell", from: "phone", place: leftOf(NODES.cell), text: "DSN 200", tone: "active" },
      ],
    }),
    counters: counters({ "Wi-Fi chunk": "DSN 100", "5G chunk": "DSN 200", "Bonded rate": "Wi-Fi + 5G" }),
    lines: [4],
  },
  {
    title: "Wi-Fi drops mid-call with zero interruption",
    text: "You walk into the street and Wi-Fi dies. MPTCP flags REMOVE_ADDR, retransmits any unacknowledged Wi-Fi DSN chunks over 5G, and keeps your voice call uninterrupted.",
    callout: { kind: "idea", text: "Apple Siri and iOS Wi-Fi Assist rely on MPTCP for seamless handoff between Wi-Fi and cellular." },
    scene: draw({
      wifiDown: true,
      cellFlow: 2,
      pulse: ["wifi"],
      packets: [{ id: "failover", host: "cell", from: "phone", place: leftOf(NODES.cell), text: "DSN 100+", tone: "done" }],
    }),
    counters: counters({ "Wi-Fi": "DOWN", "5G": "Carrying 100%", "Call state": "Connected" }),
    lines: [5],
  },
  {
    title: "SCTP uses multi-homing and message streams",
    text: "SCTP takes a different road: one association lists multiple IPs in its INIT handshake, sends heartbeats to the backup path, and preserves message boundaries with independent streams.",
    scene: draw({
      wifiFlow: 1,
      cellTone: "base",
      packets: [
        { id: "sctp-d", host: "wifi", from: "phone", place: leftOf(NODES.wifi), text: "DATA str1", tone: "done" },
        { id: "sctp-hb", host: "cell", from: "phone", place: leftOf(NODES.cell), text: "HEARTBEAT", tone: "base" },
      ],
    }),
    counters: counters({ SCTP: "Primary + standby", Framing: "Message-based" }),
    lines: [6],
  },
  {
    title: "Middleboxes and NATs block new options",
    text: "Aggressive firewalls often strip unknown TCP options (breaking MPTCP) or drop non-TCP/UDP IP protocol 132 (blocking SCTP over consumer NATs). That pushed modern apps toward Multipath QUIC.",
    callout: { kind: "cost", text: "MPTCP needs OS support on both ends; SCTP thrives mostly in telecom cores (5G NGAP, WebRTC DataChannels)." },
    scene: draw({
      wifiTone: "active",
      cellTone: "active",
      pulse: ["wifi"],
      packets: [{ id: "strip", host: "wifi", from: "phone", place: leftOf(NODES.wifi), text: "opt stripped", tone: "active" }],
    }),
    counters: counters({ "SCTP IP proto": "132", "NAT friendly": "MPTCP > SCTP" }),
  },
  {
    title: "The whole idea",
    text: "Multi-homed transports decouple a connection from one IP address. MPTCP bonds Wi-Fi and 5G TCP subflows with Data Sequence Numbers; SCTP lists backup IPs with heartbeats inside telecom cores.",
    scene: draw({ wifiFlow: 1, cellFlow: 1 }),
    counters: counters({ Goal: "Zero drop on roam", Paths: "Wi-Fi + 5G" }),
  },
];

export const build: BuildSteps = (values) => {
  const wifiMbps = readNumber(values.wifiMbps, "Wi-Fi Mbps", 10, 1000);
  const cellMbps = readNumber(values.cellMbps, "5G Mbps", 10, 1000);
  const wifiUp = readNumber(values.wifiUp, "Wi-Fi status (1 = up, 0 = down)", 0, 1);
  if (typeof wifiMbps === "string") return { error: wifiMbps };
  if (typeof cellMbps === "string") return { error: cellMbps };
  if (typeof wifiUp === "string") return { error: wifiUp };

  const bothUp = wifiUp === 1;
  const total = (bothUp ? wifiMbps : 0) + cellMbps;

  return {
    steps: [
      {
        title: `Bonded capacity: ${wifiMbps + cellMbps} Mbps across 2 paths`,
        text: `With both links healthy, MPTCP schedules packets across Wi-Fi (${wifiMbps} Mbps) and 5G (${cellMbps} Mbps), combining up to ${wifiMbps + cellMbps} Mbps under one socket.`,
        scene: draw({
          wifiFlow: 1,
          cellFlow: 1,
          packets: [
            { id: "bw", host: "wifi", from: "phone", place: leftOf(NODES.wifi), text: `${wifiMbps}M`, tone: "done" },
            { id: "bc", host: "cell", from: "phone", place: leftOf(NODES.cell), text: `${cellMbps}M`, tone: "done" },
          ],
        }),
        counters: counters({ "Wi-Fi": `${wifiMbps} Mbps`, "5G": `${cellMbps} Mbps`, Combined: `${wifiMbps + cellMbps} Mbps` }),
        lines: [3, 4],
      },
      {
        title: bothUp ? "Wi-Fi + 5G stay active together" : `Wi-Fi down: 5G sustains ${cellMbps} Mbps alone`,
        text: bothUp
          ? `Your Wi-Fi link remains up, so MPTCP keeps balancing DSN segments across both subflows (${total} Mbps total).`
          : `Wi-Fi dropped, but the MPTCP meta-socket stays intact. All unacked traffic shifts onto the ${cellMbps} Mbps 5G subflow with zero socket error.`,
        scene: draw({
          wifiDown: !bothUp,
          wifiFlow: bothUp ? 1 : undefined,
          cellFlow: bothUp ? 1 : 2,
          pulse: bothUp ? [] : ["wifi"],
          packets: [{ id: "act", host: "cell", from: "phone", place: leftOf(NODES.cell), text: `${total}M live`, tone: "done" }],
        }),
        counters: counters({ "Active rate": `${total} Mbps`, "Call dropped": "No" }),
        lines: bothUp ? [4] : [5],
      },
    ],
  };
};

type MpState = { tick: number; dsn: number };

export const live: Live<MpState> = {
  machines: [
    { id: "wifi", name: "Wi-Fi path" },
    { id: "cell", name: "5G path" },
  ],
  every: 1,
  start: { tick: 0, dsn: 100 },
  next(state, [wifiUp, cellUp]) {
    const stepDsn = wifiUp && cellUp ? 200 : wifiUp || cellUp ? 100 : 0;
    return { tick: state.tick + 1, dsn: state.dsn + stepDsn };
  },
  show(state, [wifiUp, cellUp]) {
    if (!wifiUp && !cellUp) {
      return {
        title: "Both subflows down: buffering DSN chunks",
        text: "Neither Wi-Fi nor 5G is reachable. MPTCP pauses transmission and waits for either subflow to recover before resetting.",
        scene: draw({ wifiDown: true, cellDown: true, pulse: ["phone"] }),
        counters: counters({ "Wi-Fi": "DOWN", "5G": "DOWN", "Last DSN": state.dsn }),
        lines: [5],
      };
    }
    if (wifiUp && cellUp) {
      const pkts: PathPkt[] = [
        { id: "lw", host: "wifi", from: "phone", place: leftOf(NODES.wifi), text: `DSN ${state.dsn}`, tone: "done" },
        { id: "lc", host: "cell", from: "phone", place: leftOf(NODES.cell), text: `DSN ${state.dsn + 100}`, tone: "done" },
      ];
      return {
        title: `Bonded Wi-Fi + 5G carrying DSN ${state.dsn}+`,
        text: "Both subflows carry traffic simultaneously while the server merges Data Sequence Numbers in order.",
        scene: draw({ wifiFlow: 1, cellFlow: 1, packets: pkts }),
        counters: counters({ Active: "Wi-Fi + 5G", "Next DSN": state.dsn + 200 }),
        lines: [3, 4],
      };
    }
    const active = wifiUp ? "wifi" : "cell";
    const label = wifiUp ? "Wi-Fi" : "5G";
    const pkts: PathPkt[] = [
      {
        id: active === "wifi" ? "lw" : "lc",
        host: active,
        from: "phone",
        place: leftOf(NODES[active]),
        text: `DSN ${state.dsn}`,
        tone: "done",
      },
    ];
    return {
      title: `Failover: ${label} sustains call at DSN ${state.dsn}`,
      text: `One path failed, so MPTCP shifted all traffic onto ${label} with zero application reconnect.`,
      scene: draw({
        wifiDown: !wifiUp,
        cellDown: !cellUp,
        wifiFlow: wifiUp ? 2 : undefined,
        cellFlow: cellUp ? 2 : undefined,
        pulse: [wifiUp ? "cell" : "wifi"],
        packets: pkts,
      }),
      counters: counters({ Active: label, "Failed": wifiUp ? "5G" : "Wi-Fi", Socket: "Alive" }),
      lines: [5],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "sctp-and-mptcp",
  title: "MPTCP & Multi-Homed Connections",
  seoTitle: "MPTCP & SCTP: Bonding Wi-Fi and 5G Subflows",
  description:
    "Learn how Multipath TCP (MPTCP) and SCTP bond Wi-Fi and 5G paths into one resilient socket that survives link drops without breaking active calls.",
  intro:
    "Classic TCP binds a connection to one IP address, so stepping out of Wi-Fi range snaps active calls and streams. Multipath TCP (MPTCP) and SCTP decouple the logical socket from physical interfaces, bonding Wi-Fi and 5G subflows with seamless failover.",
  code: [
    "syn(MP_CAPABLE, key_A) // primary Wi-Fi",
    "syn_ack(MP_CAPABLE, key_B) -> token",
    "client.add_interface(5G_IP)",
    "send(MP_JOIN, token) // attach 5G subflow",
    "schedule(pkt, dsn=N) -> subflow(wifi | 5G)",
    "on_link_down(wifi): retransmit_dsn_on(5G)",
    "sctp_init(ips=[WiFi, 5G], streams=4)",
  ],
  steps,
  live: true,
  input: [
    { name: "wifiMbps", label: "Wi-Fi speed in Mbps (10 to 1000)", value: "100" },
    { name: "cellMbps", label: "5G speed in Mbps (10 to 1000)", value: "150" },
    { name: "wifiUp", label: "Wi-Fi status (1 = up, 0 = down)", value: "0" },
  ],
  questions: [
    {
      after: "DSN reassembles packets across subflows",
      ask: "Why does MPTCP need both a Data Sequence Number (DSN) and per-subflow SSNs?",
      options: [
        "SSNs keep each TCP subflow valid for middleboxes, while DSN reassembles bytes across both paths in order",
        "SSNs encrypt the payload while DSN routes DNS queries",
        "TCP headers only allow sequence numbers up to 255",
      ],
      answer: 0,
      why: "Each subflow looks like a standard contiguous TCP stream on the wire, while the DSN option lets the receiver merge both subflows.",
    },
    {
      after: "Wi-Fi drops mid-call with zero interruption",
      ask: "When Wi-Fi disconnects during an active MPTCP call, what happens to unacknowledged bytes?",
      options: [
        "MPTCP retransmits those DSN bytes over the surviving 5G subflow with no socket reset",
        "The application must catch ECONNRESET and reopen a new socket",
        "5G buffers are flushed and audio restarts from byte 0",
      ],
      answer: 0,
      why: "Data lives in the connection-level send buffer indexed by DSN, so any active subflow can retransmit unacked chunks.",
    },
  ],
  notes: [
    {
      title: "MPTCP vs SCTP design trade-offs",
      list: [
        "MPTCP runs over standard TCP ports (80/443) using TCP options, keeping backward compatibility with ordinary TCP servers.",
        "SCTP (IP protocol 132) supports native multi-homing and message-framed multi-streaming without TCP head-of-line blocking.",
        "Consumer NAT routers often drop SCTP packets, so SCTP is mainly used inside 5G signaling cores and tunneled over UDP for WebRTC.",
      ],
    },
    {
      title: "MPTCP packet scheduling modes",
      paragraphs: [
        "A smartphone can use MPTCP in redundant mode (sending small latency-sensitive frames on both Wi-Fi and 5G), aggregate mode (splitting bulk downloads across both links for max bandwidth), or backup mode (holding 5G idle via the MP_PRIO flag until Wi-Fi degrades).",
      ],
    },
    {
      title: "Linux MPTCP v1 (RFC 8684)",
      paragraphs: [
        "Modern Linux kernels include upstream MPTCP v1 support via IPPROTO_MPTCP sockets, allowing existing apps to gain Wi-Fi-to-cellular failover with minimal code changes.",
      ],
    },
  ],
  keywords: ["mptcp", "multipath tcp", "sctp", "multi-homed", "wifi to 5g", "subflow", "dsn", "failover"],
  related: [
    { path: "/networking/quic-protocol", why: "Compare MPTCP subflows against QUIC Connection ID migration." },
    { path: "/networking/sd-wan-architecture", why: "See how enterprise edges bond multiple WAN underlays." },
    { path: "/networking/ports-and-sockets", why: "Review the 4-tuple socket identity that MPTCP decouples." },
  ],
};
