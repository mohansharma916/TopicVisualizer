import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  peerA: [-8.5, 3.5],
  natA: [-3.5, 3.5],
  stun: [0, -1.5],
  natB: [3.5, 3.5],
  peerB: [8.5, 3.5],
};

type CandRow = { id: string; type: string; addr: string; prio: string; tone?: Tone };

function iceScene({
  toneA,
  toneB,
  natATone,
  natBTone,
  natBPulse,
  stunTone,
  directLink = { tone: "muted", dashed: true },
  stunLinkA = { tone: "base" },
  stunLinkB = { tone: "base" },
  rows,
  packets = [],
}: {
  toneA?: Tone;
  toneB?: Tone;
  natATone?: Tone;
  natBTone?: Tone;
  natBPulse?: boolean;
  stunTone?: Tone;
  directLink?: { tone?: Tone; flow?: number; dashed?: boolean };
  stunLinkA?: { tone?: Tone; flow?: number; dashed?: boolean };
  stunLinkB?: { tone?: Tone; flow?: number; dashed?: boolean };
  rows?: CandRow[];
  packets?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "peerA", piece: "phone", place: PLACES.peerA, name: "Peer A (10.0.0.5)", tone: toneA },
    { id: "natA", piece: "router", place: PLACES.natA, name: "NAT A", tone: natATone },
    { id: "stun", piece: "server", place: PLACES.stun, name: "STUN / TURN", tone: stunTone },
    { id: "natB", piece: "router", place: PLACES.natB, name: "NAT B", tone: natBTone, pulse: natBPulse },
    { id: "peerB", piece: "phone", place: PLACES.peerB, name: "Peer B (192.168.1.9)", tone: toneB },
  ];
  const links: LinkSpec[] = [
    ["peerA", "natA", { flow: 1 }],
    ["natA", "stun", stunLinkA],
    ["natB", "stun", stunLinkB],
    ["natB", "peerB", { flow: 1 }],
    ["natA", "natB", directLink],
  ];
  const props: Entity[] = [
    ...(rows
      ? ruleTable("ice", [-1, 11.5], [
          { id: "hdr", cells: ["Type", "Candidate IP:Port", "Priority"], tone: "muted" },
          ...rows.map((r) => ({ id: r.id, cells: [r.type, r.addr, r.prio], tone: r.tone })),
        ])
      : []),
    ...packets,
  ];
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "Peers sit behind private NAT routers",
    text: "Peer A (10.0.0.5) and Peer B (192.168.1.9) want a direct encrypted audio/video stream, but neither private IP is reachable across the internet and both NATs drop unsolicited inbound UDP.",
    scene: iceScene({
      toneA: "active",
      toneB: "active",
      packets: [packetAt("drop0", "natB", "peerA", leftOf(PLACES.natB), "192.168?", { lost: true })],
    }),
    counters: counters({ "Peer A": "10.0.0.5 (NAT)", "Peer B": "192.168.1.9 (NAT)" }),
  },
  {
    title: "Gather host candidates from local NICs",
    text: "First, ICE collects each local OS interface socket as a host candidate (10.0.0.5:54320). Host candidates have the highest priority and work immediately when both peers share the same LAN.",
    scene: iceScene({
      toneA: "done",
      rows: [{ id: "c1", type: "host", addr: "10.0.0.5:54320", prio: "2122260223", tone: "done" }],
    }),
    lines: [0],
    counters: counters({ Candidate: "host", Scope: "Same LAN only" }),
  },
  {
    title: "STUN reveals server-reflexive (srflx) IP",
    text: "Peer A sends a tiny UDP STUN Binding Request to 198.51.100.9:3478. STUN echoes back the public IP:port NAT A allocated (203.0.113.4:41002), producing a server-reflexive (srflx) candidate.",
    callout: { kind: "idea", text: "STUN only answers 'what IP:port do I look like to the outside world?'—it relays zero media." },
    scene: iceScene({
      toneA: "done",
      stunTone: "done",
      stunLinkA: { tone: "done", flow: 1 },
      rows: [
        { id: "c1", type: "host", addr: "10.0.0.5:54320", prio: "2122260223" },
        { id: "c2", type: "srflx", addr: "203.0.113.4:41002", prio: "1686052607", tone: "done" },
      ],
      packets: [packetAt("stun-r", "natA", "stun", rightOf(PLACES.natA), "203.0.113.4:41002", { tone: "done" })],
    }),
    lines: [1, 2],
    counters: counters({ "STUN reply": "203.0.113.4:41002", Type: "srflx" }),
  },
  {
    title: "Exchange candidates in SDP over signaling",
    text: "Both peers swap their gathered host, srflx, and TURN relay candidates via an external signaling server (WebSocket/HTTPS), bundled in an SDP offer/answer alongside DTLS security fingerprints.",
    scene: iceScene({
      toneA: "done",
      toneB: "done",
      rows: [
        { id: "c1", type: "host", addr: "10.0.0.5:54320", prio: "2122260223" },
        { id: "c2", type: "srflx", addr: "203.0.113.4:41002", prio: "1686052607" },
        { id: "c3", type: "relay", addr: "198.51.100.9:49152", prio: "41885439", tone: "active" },
      ],
    }),
    lines: [3],
    counters: counters({ Candidates: "host + srflx + relay", Signaling: "SDP offer/answer" }),
  },
  {
    title: "ICE connectivity checks punch UDP holes",
    text: "ICE pairs candidates by priority and sends simultaneous STUN checks between 203.0.113.4:41002 and NAT B (198.51.100.22:52010). Outbound packets open both NAT pinholes so direct DTLS-SRTP media flows P2P.",
    scene: iceScene({
      toneA: "done",
      toneB: "done",
      natATone: "done",
      natBTone: "done",
      directLink: { tone: "done", flow: 2, dashed: true },
      rows: [
        { id: "c2", type: "srflx", addr: "203.0.113.4:41002", prio: "SELECTED", tone: "done" },
        { id: "c3", type: "relay", addr: "198.51.100.9:49152", prio: "standby" },
      ],
      packets: [packetAt("p2p", "peerB", "peerA", leftOf(PLACES.peerB), "SRTP P2P", { tone: "done" })],
    }),
    lines: [4, 5],
    counters: counters({ Path: "Direct srflx P2P", Latency: "~24 ms" }),
  },
  {
    title: "Symmetric NAT breaks direct hole punching",
    text: "If NAT B is symmetric, it allocates a brand-new external port (:59901) for Peer A instead of the :52010 port STUN saw. Peer A's connectivity checks miss and drop at NAT B.",
    callout: { kind: "watch-out", text: "Enterprise firewalls and strict carrier NATs often use symmetric mapping, blocking ~15% of direct P2P calls." },
    scene: iceScene({
      natBTone: "active",
      natBPulse: true,
      directLink: { tone: "active", dashed: true },
      rows: [
        { id: "c2", type: "srflx", addr: "198.51.100.22:52010", prio: "FAILED", tone: "active" },
        { id: "c3", type: "relay", addr: "198.51.100.9:49152", prio: "41885439" },
      ],
      packets: [packetAt("sym-drop", "natB", "natA", leftOf(PLACES.natB), ":52010?", { lost: true })],
    }),
    lines: [6],
    counters: counters({ "STUN port": ":52010", "Peer port": ":59901 (mismatch)" }),
  },
  {
    title: "TURN relay fallback guarantees media flow",
    text: "When host and srflx pairs fail, ICE promotes the relay candidate: both peers send encrypted DTLS-SRTP packets through the TURN server (198.51.100.9), guaranteeing delivery at the cost of extra server bandwidth and latency.",
    callout: { kind: "cost", text: "TURN relays every megabit of video through your server, making it the costliest fallback." },
    scene: iceScene({
      toneA: "done",
      toneB: "done",
      stunTone: "done",
      stunLinkA: { tone: "done", flow: 1.5, dashed: true },
      stunLinkB: { tone: "done", flow: 1.5, dashed: true },
      directLink: { tone: "muted", dashed: true },
      rows: [
        { id: "c2", type: "srflx", addr: "203.0.113.4:41002", prio: "FAILED", tone: "muted" },
        { id: "c3", type: "relay", addr: "198.51.100.9:49152", prio: "SELECTED", tone: "done" },
      ],
      packets: [packetAt("relay-pkt", "peerB", "stun", leftOf(PLACES.peerB), "Via TURN", { tone: "done" })],
    }),
    lines: [7],
    counters: counters({ Path: "TURN relay", Reliability: "100%", Cost: "Server egress" }),
  },
  {
    title: "The whole idea",
    text: "ICE gathers host, STUN srflx, and TURN relay candidates, exchanges them over SDP, and races connectivity checks in priority order—choosing fast direct P2P whenever NATs allow, and TURN relay when they block.",
    scene: iceScene({
      toneA: "done",
      toneB: "done",
      stunTone: "done",
      directLink: { tone: "done", flow: 1.5, dashed: true },
      rows: [
        { id: "c1", type: "1. host", addr: "Local LAN IP", prio: "Highest" },
        { id: "c2", type: "2. srflx", addr: "STUN public IP", prio: "Medium" },
        { id: "c3", type: "3. relay", addr: "TURN server IP", prio: "Fallback" },
      ],
    }),
    lines: [0, 4, 7],
    counters: counters({ Order: "host -> srflx -> relay", Media: "DTLS-SRTP" }),
  },
];

export const build: BuildSteps = (values) => {
  const natType = (values.natType ?? "").trim().toLowerCase();
  if (natType !== "cone" && natType !== "symmetric") {
    return { error: "NAT B type must be cone or symmetric." };
  }
  const rtt = readNumber(values.rtt, "Direct RTT (ms)", 10, 120);
  if (typeof rtt === "string") return { error: rtt };

  const isSym = natType === "symmetric";
  const finalRtt = isSym ? rtt + 35 : rtt;

  return {
    steps: [
      {
        title: "Gather host, srflx & relay candidates",
        text: `STUN discovers NAT A's srflx mapping and TURN allocates a fallback relay port. NAT B is configured as ${natType}.`,
        scene: iceScene({
          toneA: "done",
          stunTone: "done",
          stunLinkA: { tone: "done", flow: 1 },
          rows: [
            { id: "c1", type: "host", addr: "10.0.0.5:54320", prio: "2122260223" },
            { id: "c2", type: "srflx", addr: "203.0.113.4:41002", prio: "1686052607", tone: "done" },
            { id: "c3", type: "relay", addr: "198.51.100.9:49152", prio: "41885439" },
          ],
        }),
        lines: [0, 1, 2],
        counters: counters({ "NAT B": natType, "Direct RTT": `${rtt} ms` }),
      },
      {
        title: isSym ? "Symmetric NAT blocks direct check -> TURN" : `Cone NAT punches hole -> Direct P2P (${rtt} ms)`,
        text: isSym
          ? `NAT B rewrites the peer port, failing srflx checks. ICE switches to the TURN relay candidate, delivering media at ${finalRtt} ms RTT.`
          : `Both NATs preserve the STUN-mapped ports, so ICE selects the srflx pair and streams encrypted DTLS-SRTP directly at ${rtt} ms RTT.`,
        scene: isSym
          ? iceScene({
              toneA: "done",
              toneB: "done",
              stunTone: "done",
              natBTone: "active",
              natBPulse: true,
              stunLinkA: { tone: "done", flow: 1.5, dashed: true },
              stunLinkB: { tone: "done", flow: 1.5, dashed: true },
              directLink: { tone: "active", dashed: true },
              rows: [
                { id: "c2", type: "srflx", addr: "203.0.113.4:41002", prio: "FAILED", tone: "active" },
                { id: "c3", type: "relay", addr: "198.51.100.9:49152", prio: "SELECTED", tone: "done" },
              ],
              packets: [packetAt("sel", "peerB", "stun", leftOf(PLACES.peerB), `${finalRtt}ms TURN`, { tone: "done" })],
            })
          : iceScene({
              toneA: "done",
              toneB: "done",
              natATone: "done",
              natBTone: "done",
              directLink: { tone: "done", flow: 2, dashed: true },
              rows: [
                { id: "c2", type: "srflx", addr: "203.0.113.4:41002", prio: "SELECTED", tone: "done" },
                { id: "c3", type: "relay", addr: "198.51.100.9:49152", prio: "standby" },
              ],
              packets: [packetAt("sel", "peerB", "peerA", leftOf(PLACES.peerB), `${rtt}ms P2P`, { tone: "done" })],
            }),
        lines: isSym ? [6, 7] : [4, 5],
        counters: counters({ Selected: isSym ? "TURN relay" : "Direct srflx", RTT: `${finalRtt} ms` }),
      },
    ],
  };
};

type IceState = { route: "direct" | "turn" | "none"; probing: boolean };

export const live: Live<IceState> = {
  machines: [
    { id: "natA", name: "Direct P2P Path" },
    { id: "stun", name: "TURN Relay Server" },
  ],
  every: 1.5,
  start: { route: "direct", probing: false },
  next: (state, up) => {
    const [directUp, turnUp] = up;
    const target: IceState["route"] = directUp ? "direct" : turnUp ? "turn" : "none";
    if (state.route !== target) return { route: target, probing: target !== "none" };
    return { route: target, probing: false };
  },
  show: (state, up) => {
    const [directUp, turnUp] = up;
    const title =
      state.route === "none"
        ? "No ICE candidate reachable"
        : state.probing
          ? `ICE switching to ${state.route === "direct" ? "Direct P2P" : "TURN Relay"}`
          : state.route === "direct"
            ? "Direct P2P active via srflx (24 ms)"
            : "Failed over to TURN Relay (59 ms)";
    const text =
      state.route === "none"
        ? "Both the direct NAT path and TURN relay are blocked. Re-enable either path to restore WebRTC media."
        : state.probing
          ? "Running ICE STUN connectivity checks to promote the highest-priority working candidate pair."
          : state.route === "direct"
            ? "Direct hole-punched path carries DTLS-SRTP media without relay cost. Disable Direct P2P to trigger TURN fallback."
            : "Direct P2P failed (symmetric NAT or firewall), so ICE routes media via TURN relay.";

    return {
      title,
      text,
      scene: topology(
        [
          { id: "peerA", piece: "phone", place: PLACES.peerA, name: "Peer A", tone: state.route === "none" ? "active" : "done" },
          { id: "natA", piece: "router", place: PLACES.natA, name: directUp ? "Direct P2P" : "Direct (BLOCKED)", tone: !directUp ? "muted" : state.route === "direct" ? "done" : "base", down: !directUp },
          { id: "stun", piece: "server", place: PLACES.stun, name: turnUp ? "TURN Relay" : "TURN (DOWN)", tone: !turnUp ? "muted" : state.route === "turn" ? "done" : "base", down: !turnUp },
          { id: "natB", piece: "router", place: PLACES.natB, name: "NAT B", tone: state.route === "none" ? "active" : "base", pulse: state.probing },
          { id: "peerB", piece: "phone", place: PLACES.peerB, name: "Peer B", tone: state.route === "none" ? "active" : "done" },
        ],
        [
          ["peerA", "natA", { flow: state.route === "direct" ? 1.5 : 0.4 }],
          ["natA", "stun", turnUp && state.route === "turn" ? { flow: 1.5, tone: "done", dashed: true } : { dashed: true, tone: "muted" }],
          ["natB", "stun", turnUp && state.route === "turn" ? { flow: 1.5, tone: "done", dashed: true } : { dashed: true, tone: "muted" }],
          ["natB", "peerB", { flow: state.route !== "none" ? 1.5 : 0 }],
          ["natA", "natB", !directUp ? { dashed: true, tone: "active" } : state.route === "direct" ? { flow: 2, tone: "done", dashed: true } : { dashed: true, tone: "muted" }],
        ],
      ),
      counters: counters({
        Candidate: state.route === "direct" ? "srflx (P2P)" : state.route === "turn" ? "relay (TURN)" : "none",
        RTT: state.route === "direct" ? "24 ms" : state.route === "turn" ? "59 ms" : "--",
      }),
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "webrtc-and-ice",
  title: "WebRTC Peer-to-Peer, STUN, TURN & ICE",
  seoTitle: "WebRTC ICE Explained: STUN Discovery & TURN Relay Fallback",
  description:
    "See how WebRTC ICE gathers host, STUN srflx, and TURN relay candidates, punches NAT holes for direct P2P media, and falls back on symmetric NATs.",
  intro:
    "WebRTC streams real-time audio, video, and data directly between browsers even when both sit behind private NAT routers. The ICE framework gathers local, STUN-discovered, and TURN-relayed addresses, then tests pairs to pick the fastest path that works.",
  code: [
    "gather host candidate (local NIC IP:port)",
    "query STUN server -> learn public srflx IP:port",
    "allocate TURN relay candidate as fallback",
    "exchange SDP offer/answer + candidates via signaler",
    "sort candidate pairs: host > srflx > relay",
    "send simultaneous STUN checks to punch NATs",
    "if symmetric NAT breaks srflx: check fails",
    "promote TURN relay pair for 100% media reachability",
  ],
  steps,
  live: true,
  input: [
    { name: "natType", label: "NAT B type (cone or symmetric)", value: "cone" },
    { name: "rtt", label: "Direct RTT in ms (10-120)", value: "24" },
  ],
  questions: [
    {
      after: "STUN reveals server-reflexive (srflx) IP",
      ask: "What job does a STUN server perform during WebRTC connection setup?",
      options: [
        "It proxies all audio and video frames for the entire call",
        "It tells the peer which public IP:port its NAT mapped, then steps out",
        "It assigns static private IPv4 addresses via DHCP",
      ],
      answer: 1,
      why: "STUN is lightweight: it simply reflects back the peer's public NAT-mapped IP:port so the peer can advertise a srflx candidate.",
    },
    {
      after: "Symmetric NAT breaks direct hole punching",
      ask: "Why does ICE still need TURN servers if STUN already discovers public IP addresses?",
      options: [
        "Symmetric NATs and strict firewalls assign different ports per destination, blocking direct hole punching",
        "STUN only works over IPv6",
        "TURN compresses H.264 video frames",
      ],
      answer: 0,
      why: "When symmetric NATs or UDP-blocking firewalls prevent direct peer-to-peer packets, TURN acts as a guaranteed relay.",
    },
  ],
  notes: [
    {
      title: "ICE Candidate Types in Priority Order",
      list: [
        "host: local network interface IP (fastest, zero NAT hops, works on same LAN)",
        "srflx (server reflexive): public IP:port seen by a STUN server after passing through NAT",
        "prflx (peer reflexive): discovered dynamically when a peer's check arrives from an unexpected mapped port",
        "relay: public address allocated on a TURN server (highest cost, always works if TCP/443 or UDP reaches TURN)",
      ],
    },
    {
      title: "Security: DTLS-SRTP End-to-End",
      paragraphs: [
        "Even when media passes through a TURN relay, WebRTC encrypts packets end-to-end using DTLS-SRTP keys negotiated directly between peers and verified against SDP fingerprints—the TURN server cannot read the audio or video.",
      ],
    },
    {
      title: "Trickle ICE Speeds Up Calls",
      paragraphs: [
        "Rather than waiting for every STUN and TURN timeout before sending the SDP offer, Trickle ICE dispatches candidates incrementally over the signaling channel as each arrives, shaving seconds off call setup time.",
      ],
    },
  ],
  keywords: ["WebRTC", "ICE", "STUN", "TURN", "srflx", "NAT traversal", "symmetric NAT", "SDP"],
  related: [
    { path: "/networking/nat-and-pat", why: "Review how NAT routers translate private IP:port pairs into public mappings." },
    { path: "/networking/nat-traversal-hole-punching", why: "Dive deeper into cone vs symmetric NAT behaviors during UDP hole punching." },
    { path: "/networking/udp", why: "Understand why real-time media prefers connectionless UDP over TCP retransmissions." },
  ],
};
