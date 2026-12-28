import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  peerA: [-9.5, 3.5],
  natA: [-3.5, 3.5],
  rv: [0, -1.5],
  natB: [3.5, 3.5],
  peerB: [9.5, 3.5],
};

type PinholeRow = { id: string; nat: string; inside: string; outside: string; allow: string; tone?: Tone };

function punchScene({
  toneA,
  toneB,
  natATone,
  natBTone,
  natBPulse,
  rvTone,
  tunnelOpt = { tone: "muted", dashed: true },
  rvLinkA = { tone: "base" },
  rvLinkB = { tone: "base" },
  rows,
  packets = [],
}: {
  toneA?: Tone;
  toneB?: Tone;
  natATone?: Tone;
  natBTone?: Tone;
  natBPulse?: boolean;
  rvTone?: Tone;
  tunnelOpt?: { tone?: Tone; flow?: number; dashed?: boolean };
  rvLinkA?: { tone?: Tone; flow?: number; dashed?: boolean };
  rvLinkB?: { tone?: Tone; flow?: number; dashed?: boolean };
  rows?: PinholeRow[];
  packets?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "peerA", piece: "phone", place: PLACES.peerA, name: "Peer A (.1.10:50000)", tone: toneA },
    { id: "natA", piece: "router", place: PLACES.natA, name: "NAT A (203.0.113.10)", tone: natATone },
    { id: "rv", piece: "server", place: PLACES.rv, name: "Rendezvous :3478", tone: rvTone },
    { id: "natB", piece: "router", place: PLACES.natB, name: "NAT B (198.51.100.20)", tone: natBTone, pulse: natBPulse },
    { id: "peerB", piece: "phone", place: PLACES.peerB, name: "Peer B (.0.20:50000)", tone: toneB },
  ];
  const links: LinkSpec[] = [
    ["peerA", "natA", { flow: 1 }],
    ["natA", "rv", rvLinkA],
    ["natB", "rv", rvLinkB],
    ["natB", "peerB", { flow: 1 }],
    ["natA", "natB", tunnelOpt],
  ];
  const props: Entity[] = [
    ...(rows
      ? ruleTable("pinholes", [-3.5, 11.5], [
          { id: "hdr", cells: ["NAT", "Internal", "Mapped Port", "Allowed Peer"], tone: "muted" },
          ...rows.map((r) => ({ id: r.id, cells: [r.nat, r.inside, r.outside, r.allow], tone: r.tone })),
        ])
      : []),
    ...packets,
  ];
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "Stateful NATs block unsolicited inbound UDP",
    text: "Peer A (192.168.1.10) and Peer B (10.0.0.20) want direct low-latency UDP, but both home NATs drop any incoming packet that lacks an existing outbound session.",
    scene: punchScene({
      toneA: "active",
      toneB: "active",
      rows: [{ id: "empty", nat: "NAT B", inside: "(none)", outside: ":52002", allow: "DROP ALL", tone: "active" }],
      packets: [packetAt("drop0", "natB", "natA", leftOf(PLACES.natB), "Blocked!", { lost: true })],
    }),
    counters: counters({ "NAT A": "203.0.113.10", "NAT B": "198.51.100.20", Pinholes: 0 }),
  },
  {
    title: "Peers register with Rendezvous over UDP",
    text: "Both peers send a tiny UDP hello to a public Rendezvous server (:3478). That outbound packet opens each peer's initial NAT pinhole and reveals their public IP:port mappings.",
    scene: punchScene({
      toneA: "done",
      toneB: "done",
      rvTone: "done",
      rvLinkA: { tone: "done", flow: 1 },
      rvLinkB: { tone: "done", flow: 1 },
      rows: [
        { id: "a", nat: "NAT A", inside: "1.10:50000", outside: "113.10:41001", allow: "RV :3478", tone: "done" },
        { id: "b", nat: "NAT B", inside: "0.20:50000", outside: "100.20:52002", allow: "RV :3478", tone: "done" },
      ],
      packets: [
        packetAt("regA", "rv", "natA", leftOf(PLACES.rv), "A=:41001", { tone: "done" }),
        packetAt("regB", "rv", "natB", rightOf(PLACES.rv), "B=:52002", { tone: "done" }),
      ],
    }),
    lines: [0, 1],
    counters: counters({ "A public": "203.0.113.10:41001", "B public": "198.51.100.20:52002" }),
  },
  {
    title: "Cone NAT reuses the same mapped port",
    text: "Under Endpoint-Independent (Cone) NAT, sending from local socket :50000 keeps external port :41001 even when talking to a new destination. Rendezvous swaps both peers' public endpoints.",
    callout: { kind: "idea", text: "Because Cone NAT preserves :41001 and :52002 across destinations, each peer knows where to aim." },
    scene: punchScene({
      rvTone: "done",
      natATone: "done",
      natBTone: "done",
      rows: [
        { id: "a", nat: "NAT A", inside: "1.10:50000", outside: "113.10:41001", allow: "Cone (same port)", tone: "done" },
        { id: "b", nat: "NAT B", inside: "0.20:50000", outside: "100.20:52002", allow: "Cone (same port)", tone: "done" },
      ],
      packets: [
        packetAt("swapA", "peerA", "rv", rightOf(PLACES.peerA), "Try B:52002", { tone: "done" }),
        packetAt("swapB", "peerB", "rv", leftOf(PLACES.peerB), "Try A:41001", { tone: "done" }),
      ],
    }),
    lines: [2],
    counters: counters({ "NAT A type": "Cone", "NAT B type": "Cone" }),
  },
  {
    title: "First punch opens the local pinhole",
    text: "At t = 0 ms, Peer A sends UDP toward 198.51.100.20:52002. NAT A creates an outbound pinhole allowing replies from B, but NAT B drops A's early packet because B hasn't punched yet.",
    scene: punchScene({
      toneA: "done",
      natATone: "done",
      natBTone: "active",
      tunnelOpt: { tone: "active", dashed: true },
      rows: [
        { id: "a", nat: "NAT A", inside: "1.10:50000", outside: "113.10:41001", allow: "100.20:52002", tone: "done" },
        { id: "b", nat: "NAT B", inside: "0.20:50000", outside: "100.20:52002", allow: "RV only (drop A)", tone: "active" },
      ],
      packets: [packetAt("punch1", "natB", "natA", leftOf(PLACES.natB), "Early drop", { lost: true })],
    }),
    lines: [3],
    counters: counters({ "NAT A pinhole": "OPEN", "NAT B pinhole": "Closed (dropped 1st)" }),
  },
  {
    title: "Simultaneous outbound punch opens NAT B",
    text: "Milliseconds later, Peer B sends its outbound punch to 203.0.113.10:41001. NAT B immediately opens its pinhole for A, so B's punch enters NAT A and A's retry enters NAT B.",
    callout: { kind: "idea", text: "Even if the very first packet is dropped at the far NAT, its outbound twin unlocks the return path." },
    scene: punchScene({
      toneA: "done",
      toneB: "done",
      natATone: "done",
      natBTone: "done",
      tunnelOpt: { tone: "done", flow: 2, dashed: true },
      rows: [
        { id: "a", nat: "NAT A", inside: "1.10:50000", outside: "113.10:41001", allow: "100.20:52002", tone: "done" },
        { id: "b", nat: "NAT B", inside: "0.20:50000", outside: "100.20:52002", allow: "113.10:41001", tone: "done" },
      ],
      packets: [
        packetAt("okB", "peerA", "natB", rightOf(PLACES.peerA), "Punch OK!", { tone: "done" }),
        packetAt("okA", "peerB", "natA", leftOf(PLACES.peerB), "Retry OK!", { tone: "done" }),
      ],
    }),
    lines: [4, 5],
    counters: counters({ "NAT A": "OPEN", "NAT B": "OPEN", Path: "Direct P2P" }),
  },
  {
    title: "Keepalives prevent NAT pinhole expiry",
    text: "Direct UDP data now bypasses Rendezvous completely at 18 ms RTT. Because home routers expire idle UDP pinholes in 30 to 180 seconds, peers send tiny keepalives every ~25 seconds.",
    scene: punchScene({
      toneA: "done",
      toneB: "done",
      natATone: "done",
      natBTone: "done",
      tunnelOpt: { tone: "done", flow: 1.5, dashed: true },
      rows: [
        { id: "a", nat: "NAT A", inside: "1.10:50000", outside: "113.10:41001", allow: "TTL 120s (keepalive)", tone: "done" },
        { id: "b", nat: "NAT B", inside: "0.20:50000", outside: "100.20:52002", allow: "TTL 120s (keepalive)", tone: "done" },
      ],
      packets: [packetAt("ka", "peerB", "peerA", leftOf(PLACES.peerB), "Direct 18ms", { tone: "done" })],
    }),
    lines: [5],
    counters: counters({ "Direct RTT": "18 ms", "Keepalive": "Every 25 s" }),
  },
  {
    title: "Symmetric NAT breaks predicted ports",
    text: "If NAT B is Symmetric, it allocates a brand-new external port (:60114) for Peer A instead of :52002. Peer A punches the wrong port and misses. Port-spray guesses can fail on random allocators, forcing a relay.",
    callout: { kind: "watch-out", text: "Double symmetric NATs almost never punch directly; production apps keep a relay fallback ready." },
    scene: punchScene({
      natBTone: "active",
      natBPulse: true,
      tunnelOpt: { tone: "active", dashed: true },
      rows: [
        { id: "b1", nat: "NAT B (RV)", inside: "0.20:50000", outside: ":52002", allow: "RV only" },
        { id: "b2", nat: "NAT B (A)", inside: "0.20:50000", outside: ":60114", allow: "113.10:41001", tone: "active" },
      ],
      packets: [packetAt("miss", "natB", "natA", leftOf(PLACES.natB), ":52002 != :60114", { lost: true })],
    }),
    lines: [6, 7],
    counters: counters({ "STUN port": ":52002", "Actual port": ":60114", Status: "Relay fallback" }),
  },
  {
    title: "The whole idea",
    text: "Coordinated outbound UDP packets trick both stateful NATs into opening matching pinholes. Cone NATs reuse their mapped port so peers meet directly; symmetric NATs rotate ports per target and fall back to relays.",
    scene: punchScene({
      toneA: "done",
      toneB: "done",
      natATone: "done",
      natBTone: "done",
      tunnelOpt: { tone: "done", flow: 2, dashed: true },
      rows: [
        { id: "a", nat: "NAT A", inside: "1.10:50000", outside: "113.10:41001", allow: "Cone -> Direct", tone: "done" },
        { id: "b", nat: "NAT B", inside: "0.20:50000", outside: "100.20:52002", allow: "Keepalive 25s", tone: "done" },
      ],
    }),
    counters: counters({ Technique: "Simultaneous punch", Prerequisite: "At least 1 Cone NAT" }),
  },
];

export const build: BuildSteps = (values) => {
  const natA = values.natA.trim().toLowerCase();
  const natB = values.natB.trim().toLowerCase();
  if (natA !== "cone" && natA !== "symmetric") return { error: "Enter 'cone' or 'symmetric' for NAT A." };
  if (natB !== "cone" && natB !== "symmetric") return { error: "Enter 'cone' or 'symmetric' for NAT B." };

  const bothSym = natA === "symmetric" && natB === "symmetric";
  const oneSym = (natA === "symmetric") !== (natB === "symmetric");
  const portA = natA === "cone" ? ":41001" : ":61904";
  const portB = natB === "cone" ? ":52002" : ":60114";

  return {
    steps: [
      {
        title: `Register NAT A (${natA}) and NAT B (${natB})`,
        text: `Both peers register with Rendezvous, which observes NAT A at :41001 and NAT B at :52002. ${natA === "symmetric" ? "NAT A rotates ports per destination." : "NAT A keeps :41001."} ${natB === "symmetric" ? "NAT B rotates ports per destination." : "NAT B keeps :52002."}`,
        scene: punchScene({
          toneA: "done",
          toneB: "done",
          rvTone: "done",
          rvLinkA: { tone: "done", flow: 1 },
          rvLinkB: { tone: "done", flow: 1 },
          rows: [
            { id: "ba", nat: `NAT A (${natA})`, inside: "1.10:50000", outside: `113.10:41001`, allow: "RV :3478", tone: "done" },
            { id: "bb", nat: `NAT B (${natB})`, inside: "0.20:50000", outside: `100.20:52002`, allow: "RV :3478", tone: "done" },
          ],
        }),
        lines: [0, 1, 2],
        counters: counters({ "NAT A": natA, "NAT B": natB }),
      },
      {
        title: bothSym ? "Double symmetric NAT blocks hole punch" : oneSym ? "One symmetric NAT requires port probing" : "Simultaneous punch opens direct P2P",
        text: bothSym
          ? `NAT A moves to ${portA} and NAT B moves to ${portB}. Neither peer knows the other's new random port, so punches drop and traffic must use a relay.`
          : oneSym
            ? `One side keeps its STUN port while the symmetric side shifts to ${portB === ":52002" ? portA : portB}. The cone peer can spray probes to hit the new port, or fall back to relay.`
            : "Both Cone NATs preserve :41001 and :52002. Simultaneous outbound UDP packets create matching pinholes and unlock direct 18 ms P2P traffic.",
        scene: punchScene({
          toneA: bothSym ? "active" : "done",
          toneB: bothSym ? "active" : "done",
          natATone: natA === "symmetric" ? "active" : "done",
          natBTone: natB === "symmetric" ? "active" : "done",
          natBPulse: bothSym || oneSym,
          tunnelOpt: { tone: bothSym ? "active" : "done", ...(bothSym ? {} : { flow: 2 }), dashed: true },
          rows: [
            { id: "ba2", nat: "NAT A (Peer)", inside: "1.10:50000", outside: `113.10${portA}`, allow: natA === "cone" ? "Match :41001" : "Port shifted!", tone: natA === "cone" ? "done" : "active" },
            { id: "bb2", nat: "NAT B (Peer)", inside: "0.20:50000", outside: `100.20${portB}`, allow: natB === "cone" ? "Match :52002" : "Port shifted!", tone: natB === "cone" ? "done" : "active" },
          ],
          packets: [
            bothSym
              ? packetAt("b-drop", "natB", "natA", leftOf(PLACES.natB), "Port mismatch", { lost: true })
              : packetAt("b-ok", "peerB", "peerA", leftOf(PLACES.peerB), oneSym ? "Probe/Relay" : "Direct P2P", { tone: oneSym ? "active" : "done" }),
          ],
        }),
        lines: bothSym ? [6, 7] : [4, 5],
        counters: counters({ Result: bothSym ? "Relay required" : oneSym ? "Probe or relay" : "Direct P2P" }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "nat-traversal-hole-punching",
  title: "UDP Hole Punching Across NATs",
  seoTitle: "UDP Hole Punching Across Cone & Symmetric NATs",
  description:
    "See how simultaneous outbound UDP packets open stateful NAT pinholes for direct P2P links, and why symmetric NAT breaks port prediction.",
  intro:
    "Two devices behind home routers cannot accept unsolicited incoming packets, yet gaming, VoIP, and WireGuard routinely connect them peer-to-peer. By coordinating simultaneous outbound UDP packets via a public rendezvous server, each peer tricks its own NAT into opening a pinhole for the other.",
  code: [
    "peerA -> rv: UDP hello -> rv sees 113.10:41001",
    "peerB -> rv: UDP hello -> rv sees 100.20:52002",
    "rv tells A (100.20:52002) and B (113.10:41001)",
    "A sends punch -> opens NAT A (drops at NAT B)",
    "B sends punch -> opens NAT B -> enters NAT A",
    "A retries -> enters open NAT B -> P2P ready",
    "if symmetric NAT: new dst allocates random port",
    "port prediction fails -> fall back to relay",
  ],
  steps,
  input: [
    { name: "natA", label: "NAT A type (cone or symmetric)", value: "cone" },
    { name: "natB", label: "NAT B type (cone or symmetric)", value: "cone" },
  ],
  questions: [
    {
      after: "First punch opens the local pinhole",
      ask: "Why does it not matter if Peer A's very first UDP packet is dropped by NAT B?",
      options: [
        "Peer A's packet still opened NAT A's outbound pinhole, so Peer B's outbound punch opens NAT B and reaches Peer A",
        "NAT B buffers dropped UDP packets for 30 seconds until Peer B punches",
        "Rendezvous automatically logs into NAT B via UPnP",
      ],
      answer: 0,
      why: "Each peer's outbound packet opens its own NAT's pinhole; once both have sent at least one packet, subsequent retries pass straight through.",
    },
    {
      after: "Symmetric NAT breaks predicted ports",
      ask: "Why does Symmetric NAT break simple UDP hole punching?",
      options: [
        "It strips all UDP checksums to zero",
        "It assigns a different external port for the peer than the port the Rendezvous server observed",
        "It blocks all outbound UDP traffic on ports above 1024",
      ],
      answer: 1,
      why: "Symmetric NAT maps (internal IP:port, destination IP:port) to a fresh external port per destination, invalidating the port learned from Rendezvous.",
    },
  ],
  notes: [
    {
      title: "The four classic NAT behaviors (RFC 4787)",
      list: [
        "Full Cone (Endpoint-Independent Mapping & Filtering): any external host can send to the mapped port once opened.",
        "Restricted Cone: external packets enter only from IP addresses the internal peer has already sent to.",
        "Port-Restricted Cone: external packets must match both the exact IP and exact port the peer sent to.",
        "Symmetric (Endpoint-Dependent Mapping): changes the mapped external port for every new destination IP:port.",
      ],
    },
    {
      title: "Why TCP hole punching is much harder",
      paragraphs: [
        "TCP requires a strict SYN / SYN-ACK / ACK state machine. If a NAT drops an early incoming SYN or sends an ICMP/TCP RST, the OS kernel immediately aborts the socket unless applications coordinate simultaneous TCP open (SO_REUSEADDR) with exact timing.",
      ],
    },
    {
      title: "Birthday-paradox port probing",
      paragraphs: [
        "When one peer is behind a Cone NAT and the other behind a random Symmetric NAT, sending ~256 UDP probes from the Cone peer to random destination ports has a ~63% chance of colliding with one of ~256 sockets opened by the Symmetric peer—though strict firewalls treat this as a port scan.",
      ],
    },
  ],
  keywords: ["udp hole punching", "nat traversal", "cone nat", "symmetric nat", "pinhole", "p2p", "rendezvous", "keepalive"],
  related: [
    { path: "/networking/nat-and-pat", why: "Review how NAT routers build and expire outbound IP:port translation tables." },
    { path: "/networking/webrtc-and-ice", why: "See how WebRTC ICE combines STUN hole punching with TURN relay fallback." },
    { path: "/networking/cgnat-carrier-grade-nat", why: "Learn why ISP-level CGNAT layers add port-range limits and double NAT." },
  ],
};
