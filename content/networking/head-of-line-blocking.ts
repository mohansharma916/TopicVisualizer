import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, windowSlots, type Place } from "../networking";

const CLIENT: Place = [-8, 3];
const ROUTER: Place = [0, 3];
const SERVER: Place = [8, 3];
const SLOTS_ORIGIN: [number, number] = [-3.6, 11.5];

const STREAM_LABELS = ["A1", "B1", "A2", "C1", "C2", "B2"];

type PacketState = "delivered" | "lost" | "blocked" | "ready";

const packetLook: Record<PacketState, { tone: Tone; height: number }> = {
  delivered: { tone: "done", height: 0.44 },
  lost: { tone: "active", height: 0.2 },
  blocked: { tone: "active", height: 0.58 },
  ready: { tone: "base", height: 0.36 },
};

function drawScene(
  states: PacketState[],
  packets: Entity[] = [],
  { routerPulse = false, linkTone = "base" as Tone } = {},
): Scene {
  const slots = states.map((s, i) => ({
    text: STREAM_LABELS[i] ?? `P${i + 1}`,
    ...packetLook[s],
    pulse: s === "lost",
  }));
  return topology(
    [
      { id: "server", piece: "server", place: CLIENT, name: "server" },
      { id: "router", piece: "router", place: ROUTER, name: "network", pulse: routerPulse, tone: routerPulse ? "active" : undefined },
      { id: "client", piece: "phone", place: SERVER, name: "browser" },
    ],
    [
      ["server", "router", { tone: linkTone, flow: 1 }],
      ["router", "client", { tone: linkTone, flow: 1 }],
    ],
    [...windowSlots("hol", SLOTS_ORIGIN, slots), ...packets],
  );
}

const steps: Step[] = [
  {
    title: "HTTP/1.1 serialized requests per socket",
    text: "In HTTP/1.1, one slow database query on request A1 blocks request B1 and C1 behind it on the same connection—forcing browsers to open 6 parallel TCP sockets.",
    scene: drawScene(
      ["blocked", "ready", "ready", "ready", "ready", "ready"],
      [packetAt("h1-slow", "client", "router", leftOf(SERVER, 0, 1.3), "A1 slow", { tone: "active" })],
    ),
    counters: counters({ Protocol: "HTTP/1.1", "Blocked": "B1, C1", Workaround: "6 TCP conns" }),
  },
  {
    title: "HTTP/2 multiplexes streams on 1 TCP socket",
    text: "HTTP/2 fixes application-layer blocking by slicing streams A (HTML), B (CSS), and C (image) into interleaved frames over one TCP connection: A1, B1, A2, C1, C2, B2.",
    callout: { kind: "idea", text: "Multiplexing shares one congestion window and TLS session across all assets." },
    scene: drawScene(
      ["delivered", "delivered", "delivered", "delivered", "delivered", "delivered"],
      [packetAt("h2-mix", "client", "server", leftOf(SERVER, 0, 1.3), "A+B+C", { tone: "done" })],
    ),
    counters: counters({ Protocol: "HTTP/2", Streams: "A, B, C", TCP: "1 connection" }),
    lines: [0, 1],
  },
  {
    title: "One lost packet (B1) hits the wire",
    text: "Packet 2 carrying frame B1 (CSS) drops at a busy router. Packets 3–6 carrying A2, C1, C2, and B2 all arrive safely at the browser's OS kernel!",
    scene: drawScene(
      ["delivered", "lost", "blocked", "blocked", "blocked", "blocked"],
      [
        packetAt("drop-b1", "router", "server", leftOf(ROUTER, 0, 1.3), "B1", { lost: true }),
        packetAt("arr-later", "client", "router", leftOf(SERVER, 0, 1.3), "A2,C1,C2", { tone: "base" }),
      ],
      { routerPulse: true, linkTone: "active" },
    ),
    counters: counters({ Lost: "B1 (pkt 2)", Arrived: "A1, A2, C1, C2, B2" }),
    lines: [2],
  },
  {
    title: "TCP Head-of-Line Blocking stalls A and C",
    text: "TCP sees only an opaque byte stream—it cannot know A2 and C1 belong to unrelated HTTP/2 streams. The kernel freezes A2, C1, C2, and B2 in its buffer until B1 arrives.",
    callout: { kind: "watch-out", text: "A 1% packet loss on one TCP stream stalls 100% of multiplexed HTTP/2 streams." },
    scene: drawScene(
      ["delivered", "lost", "blocked", "blocked", "blocked", "blocked"],
      [packetAt("dup-b1", "server", "client", rightOf(CLIENT, 0, 1.3), "3x ACK B1", { tone: "active" })],
      { linkTone: "active" },
    ),
    counters: counters({ "Streams stalled": "A, B, and C (all 3)", "Wait time": "1+ RTT" }),
    lines: [2, 3],
  },
  {
    title: "QUIC moves streams into the transport layer",
    text: "QUIC runs over UDP and knows which stream ID lives in each packet. When packet 2 (B1) drops, QUIC buffers only Stream B while delivering A2, C1, and C2 immediately!",
    callout: { kind: "idea", text: "In QUIC, each stream has its own independent sequence space inside encrypted UDP packets." },
    scene: drawScene(
      ["delivered", "lost", "delivered", "delivered", "delivered", "blocked"],
      [
        packetAt("q-drop", "router", "server", leftOf(ROUTER, 0, 1.3), "B1", { lost: true }),
        packetAt("q-ok", "client", "router", leftOf(SERVER, 0, 1.3), "A2,C1,C2 ok", { tone: "done" }),
      ],
      { linkTone: "done" },
    ),
    counters: counters({ Protocol: "HTTP/3 + QUIC", "Streams ok": "A and C!", "Only stalled": "Stream B" }),
    lines: [4, 5],
  },
  {
    title: "Stream B recovers alone without hurting A or C",
    text: "While Stream B waits 1 RTT for B1's retransmission, HTML (A2) and the image (C1, C2) have already rendered in the browser. Once B1 arrives, B2 unblocks too.",
    scene: drawScene(
      ["delivered", "delivered", "delivered", "delivered", "delivered", "delivered"],
      [packetAt("q-heal", "client", "server", leftOf(SERVER, 0, 1.3), "B1 heal", { tone: "done" })],
      { linkTone: "done" },
    ),
    counters: counters({ "TCP stalled": "4 packets", "QUIC stalled": "2 (B1, B2 only)" }),
    lines: [5, 6],
  },
  {
    title: "When QUIC can still wait",
    text: "Each individual QUIC stream is still strictly ordered: losing B1 still stalls B2 within Stream B. And on lossy links (>2–3%), congestion control backoff still slows all streams.",
    callout: { kind: "cost", text: "QUIC eliminates cross-stream HoL blocking, not intra-stream ordering or congestion backoff." },
    scene: drawScene(["delivered", "lost", "delivered", "delivered", "delivered", "blocked"]),
    counters: counters({ "Within Stream B": "Ordered", "Across A, B, C": "Independent" }),
  },
  {
    title: "The whole idea",
    text: "HTTP/2 over TCP forces every multiplexed stream through one ordered byte pipe, so one lost packet stalls all streams. QUIC gives each stream independent delivery over UDP so only the affected stream waits.",
    scene: drawScene(["delivered", "delivered", "delivered", "delivered", "delivered", "delivered"]),
    counters: counters({ "HTTP/2 + TCP": "All streams pause", "HTTP/3 + QUIC": "Only lost stream" }),
  },
];

export const build: BuildSteps = (values) => {
  const lostIdx = readNumber(values.lostPacket, "Lost packet (1 to 6)", 1, STREAM_LABELS.length);
  if (typeof lostIdx === "string") return { error: lostIdx };
  const proto = values.protocol.trim().toLowerCase();
  if (proto !== "tcp" && proto !== "quic") {
    return { error: "Protocol must be tcp or quic." };
  }

  const lostLabel = STREAM_LABELS[lostIdx - 1];
  const lostStream = lostLabel[0];
  const isTcp = proto === "tcp";

  const states: PacketState[] = STREAM_LABELS.map((label, i) => {
    const pos = i + 1;
    if (pos === lostIdx) return "lost";
    if (pos < lostIdx) return "delivered";
    if (isTcp) return "blocked";
    return label[0] === lostStream ? "blocked" : "delivered";
  });

  const stalledCount = states.filter((s) => s === "blocked").length;
  const deliveredLater = states.filter((s, i) => i + 1 > lostIdx && s === "delivered").length;

  return {
    steps: [
      {
        title: `Packet ${lostIdx} (${lostLabel}) lost on ${proto.toUpperCase()}`,
        text: `Six packets (${STREAM_LABELS.join(", ")}) are sent across streams A, B, and C. Packet ${lostIdx} (${lostLabel}) drops in transit.`,
        scene: drawScene(
          states,
          [packetAt("b-drop", "router", "server", leftOf(ROUTER, 0, 1.3), lostLabel, { lost: true })],
          { routerPulse: true, linkTone: isTcp ? "active" : "done" },
        ),
        counters: counters({ Protocol: proto.toUpperCase(), Lost: lostLabel, "Later packets": STREAM_LABELS.length - lostIdx }),
        lines: isTcp ? [1, 2] : [4, 5],
      },
      {
        title: isTcp ? `TCP stalls ${stalledCount} later packet(s)` : `QUIC delivers ${deliveredLater} packet(s) immediately`,
        text: isTcp
          ? `Because TCP enforces one global byte order, all ${stalledCount} later packet(s) wait in the OS buffer until ${lostLabel} is retransmitted.`
          : `QUIC isolates Stream ${lostStream}: ${deliveredLater} packet(s) on other streams deliver at once, leaving only ${stalledCount} later packet(s) on Stream ${lostStream} waiting.`,
        scene: drawScene(states, [], { linkTone: isTcp ? "active" : "done" }),
        counters: counters({
          "Stalled behind loss": stalledCount,
          "Delivered early": deliveredLater,
        }),
        lines: isTcp ? [2, 3] : [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "head-of-line-blocking",
  title: "Head-of-Line Blocking: TCP vs QUIC",
  seoTitle: "Head-of-Line Blocking: TCP vs QUIC Streams",
  description:
    "See why one lost packet freezes every multiplexed HTTP/2 stream on TCP, and how QUIC's independent streams prevent cross-stream stalls.",
  intro:
    "HTTP/2 multiplexes dozens of requests onto a single TCP connection, but TCP still guarantees one strict byte order for the entire socket. When a single packet drops, every unrelated stream stalls until recovery—a bottleneck QUIC removes by moving stream framing into the transport layer.",
  code: [
    "// HTTP/2 over TCP: one global byte stream",
    "tcp.send(frame_A1, frame_B1, frame_A2, frame_C1)",
    "if packet_lost(B1):",
    "  stall_kernel_delivery(A2, C1) // HoL!",
    "// HTTP/3 over QUIC: per-stream framing in UDP",
    "if packet_lost(B1):",
    "  deliver(A2, C1); buffer_only(stream_B)",
  ],
  steps,
  input: [
    { name: "lostPacket", label: "Lost packet (1 to 6)", value: "2" },
    { name: "protocol", label: "Transport (tcp or quic)", value: "tcp" },
  ],
  questions: [
    {
      after: "TCP Head-of-Line Blocking stalls A and C",
      ask: "Why can't the browser read HTTP/2 frame A2 while TCP waits for lost frame B1?",
      options: [
        "TCP delivers a single ordered byte stream and hides HTTP/2 stream boundaries from the kernel",
        "HTTP/2 forbids out-of-order frames at the server",
        "TLS cannot decrypt A2 without B1",
      ],
      answer: 0,
      why: "TCP has no knowledge of HTTP/2 streams; it withholds all bytes after the first missing sequence number.",
    },
    {
      after: "QUIC moves streams into the transport layer",
      ask: "If packet B1 is lost in QUIC, what happens to frames A2 and C1?",
      options: [
        "They are delivered to Streams A and C immediately; only Stream B waits",
        "All streams stall just like TCP",
        "Streams A and C are dropped and restarted",
      ],
      answer: 0,
      why: "QUIC encrypts and tracks each stream independently inside UDP packets, avoiding cross-stream HoL blocking.",
    },
  ],
  notes: [
    {
      title: "Three layers of Head-of-Line blocking",
      list: [
        "HTTP/1.1 application HoL: one slow server response blocks later requests on that connection.",
        "HTTP/2 TCP transport HoL: one dropped packet pauses every multiplexed stream in the OS receive buffer.",
        "HTTP/3 QUIC intra-stream HoL: packets within the same stream (like B2 after B1) still wait in order.",
      ],
    },
    {
      title: "Why HTTP/2 needed 1 connection anyway",
      paragraphs: [
        "Opening 6 TCP connections (as in HTTP/1.1) hurt congestion control fairness, duplicated TLS handshakes, and blocked prioritization across assets. Moving to QUIC kept single-connection multiplexing while fixing TCP's HoL flaw.",
      ],
    },
    {
      title: "Unreliable Datagrams (RFC 9221)",
      paragraphs: [
        "For real-time gaming audio or live video where stale packets are useless, QUIC also supports the DATAGRAM extension—delivering unacknowledged frames immediately alongside reliable streams.",
      ],
    },
  ],
  keywords: ["head of line blocking", "hol blocking", "http 2", "http 3", "quic", "multiplexing", "tcp streams", "udp"],
  related: [
    { path: "/networking/quic-protocol", why: "Dive deeper into QUIC's UDP framing, 0-RTT handshakes, and connection migration." },
    { path: "/networking/http-2-multiplexing", why: "See how HTTP/2 frames multiplex over a single connection." },
    { path: "/networking/tcp-sack-and-fast-retransmit", why: "Learn how SACK speeds up the TCP loss recovery that causes HoL stalls." },
  ],
};
