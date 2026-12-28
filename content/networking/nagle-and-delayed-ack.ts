import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, wordRow, type Place } from "../networking";

const CLIENT: Place = [-8, 3.5];
const ROUTER: Place = [0, 3.5];
const SERVER: Place = [8, 3.5];
const ROW_ORIGIN: [number, number] = [-4.2, 11.5];

function drawScene(
  nodes: { clientTone?: Tone; routerPulse?: boolean; serverPulse?: boolean; linkTone?: Tone; flow?: number } = {},
  packets: Entity[] = [],
  rowCells: { text: string; tone?: Tone }[] = [],
): Scene {
  const { clientTone, routerPulse = false, serverPulse = false, linkTone = "base", flow = 1 } = nodes;
  return topology(
    [
      { id: "client", piece: "phone", place: CLIENT, name: "client", tone: clientTone },
      { id: "router", piece: "router", place: ROUTER, name: "network", pulse: routerPulse, tone: routerPulse ? "active" : undefined },
      { id: "server", piece: "server", place: SERVER, name: "server", pulse: serverPulse, tone: serverPulse ? "active" : undefined },
    ],
    [
      ["client", "router", { tone: linkTone, flow }],
      ["router", "server", { tone: linkTone, flow }],
    ],
    [
      ...(rowCells.length ? wordRow("hdr", ROW_ORIGIN, rowCells) : []),
      ...packets,
    ],
  );
}

const steps: Step[] = [
  {
    title: "Tiny writes carry huge header overhead",
    text: "An SSH terminal sends 1 byte per keystroke. Wrapping 1 byte of data in 20 bytes of IP and 20 bytes of TCP headers creates a 41-byte packet—97.5% overhead!",
    scene: drawScene(
      { flow: 2 },
      [packetAt("key", "router", "client", leftOf(ROUTER, 0, 1.3), "1B", { tone: "active" })],
      [
        { text: "IP 20B", tone: "muted" },
        { text: "TCP 20B", tone: "muted" },
        { text: "1B", tone: "active" },
      ],
    ),
    counters: counters({ Payload: "1 B", Headers: "40 B", Overhead: "4,000%" }),
  },
  {
    title: "Nagle's Algorithm batches small writes",
    text: "John Nagle's rule (RFC 896): if unacknowledged bytes are in flight, hold new tiny writes (< MSS) in the send buffer until either an ACK returns or a full MSS builds up.",
    callout: { kind: "idea", text: "Nagle turns a storm of 1-byte packets into one clean batch per RTT." },
    scene: drawScene(
      { clientTone: "active", flow: 1 },
      [packetAt("h1", "server", "router", leftOf(SERVER, 0, 1.3), "hdr", { tone: "base" })],
      [
        { text: "inflight: hdr", tone: "base" },
        { text: "buffered: body", tone: "active" },
      ],
    ),
    counters: counters({ "In flight": "1 small seg", Buffered: "Queued", Rule: "Wait for ACK" }),
    lines: [0, 1, 2],
  },
  {
    title: "Delayed ACK waits to piggyback",
    text: "Meanwhile, the receiver tries to avoid sending empty ACKs. RFC 1122 Delayed ACK waits 40 ms (Linux) up to 200 ms (Windows/BSD), hoping to piggyback the ACK on a reply.",
    scene: drawScene(
      { serverPulse: true, flow: 0 },
      [packetAt("hold", "server", "router", leftOf(SERVER, 0, 1.3), "timer 40-200ms", { tone: "active" })],
      [
        { text: "ACK timer", tone: "active" },
        { text: "40-200 ms", tone: "muted" },
      ],
    ),
    counters: counters({ "Delayed ACK": "40-200 ms", "Piggyback": "Hoping for reply" }),
    lines: [3],
  },
  {
    title: "The write-write-read collision",
    text: "An RPC client calls write(header) then write(body) and calls read() for the response. Header (< MSS) leaves immediately; Nagle holds body because header is unacked.",
    scene: drawScene(
      { clientTone: "active", serverPulse: true, linkTone: "active", flow: 0 },
      [
        packetAt("hdr-at", "server", "client", leftOf(SERVER, 0, 1.3), "hdr", { tone: "base" }),
        packetAt("wait-body", "client", "client", rightOf(CLIENT, 0, 1.3), "body?", { tone: "active" }),
      ],
      [
        { text: "client: wait ACK", tone: "active" },
        { text: "server: wait body", tone: "active" },
      ],
    ),
    counters: counters({ Client: "Holds body", Server: "Holds ACK", State: "Stalled!" }),
    lines: [1, 2, 3],
  },
  {
    title: "Both sides wait 40–200 ms in silence",
    text: "The server won't reply until body arrives, and won't ACK header until its Delayed ACK timer expires! Every single request freezes for 40–200 ms on a 0.5 ms LAN.",
    callout: { kind: "watch-out", text: "Neither side is broken individually—together, Nagle + Delayed ACK create a 200 ms pause." },
    scene: drawScene(
      { routerPulse: true, serverPulse: true, linkTone: "active", flow: 0 },
      [packetAt("dack", "client", "server", rightOf(CLIENT, 0, 1.3), "+200ms ACK", { tone: "active" })],
      [
        { text: "LAN RTT: 0.5ms", tone: "done" },
        { text: "Stall: 40-200ms", tone: "active" },
      ],
    ),
    counters: counters({ "Stall / req": "40-200 ms", "Max RPS": "5-25 / s", CPU: "~0%" }),
    lines: [3, 4],
  },
  {
    title: "Fix 1: Disable Nagle with TCP_NODELAY",
    text: "Setting setsockopt(TCP_NODELAY = 1) turns off Nagle's hold rule. Write(body) leaves immediately behind write(header), cutting request latency from 200 ms back to < 1 ms.",
    callout: { kind: "idea", text: "Almost every low-latency RPC, HTTP, database, and game socket enables TCP_NODELAY." },
    scene: drawScene(
      { linkTone: "done", flow: 2 },
      [
        packetAt("fast-h", "router", "client", leftOf(ROUTER, 0, 1.3), "hdr", { tone: "done" }),
        packetAt("fast-b", "server", "router", leftOf(SERVER, 0, 1.3), "body", { tone: "done" }),
      ],
      [
        { text: "TCP_NODELAY=1", tone: "done" },
        { text: "Latency: 0.5ms", tone: "done" },
      ],
    ),
    counters: counters({ TCP_NODELAY: "ON", Stall: "0 ms", "Max RPS": "2,000+" }),
    lines: [5],
  },
  {
    title: "Fix 2: Coalesce writes with writev()",
    text: "Even better than TCP_NODELAY alone: combine header and body into a single writev() or user-space buffer before writing to the socket—one packet, zero stalls, low overhead.",
    callout: { kind: "cost", text: "TCP_NODELAY without user-space batching can still flood the wire if your app loops 1-byte writes." },
    scene: drawScene(
      { linkTone: "done", flow: 2 },
      [packetAt("merged", "server", "client", leftOf(SERVER, 0, 1.3), "hdr+body", { tone: "done" })],
      [
        { text: "IP 20B", tone: "muted" },
        { text: "TCP 20B", tone: "muted" },
        { text: "hdr + body", tone: "done" },
      ],
    ),
    counters: counters({ Packets: "1 merged", Stall: "0 ms", Overhead: "Minimal" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Nagle buffers small writes waiting for an ACK; Delayed ACK waits to send that ACK. Together they stall request-response protocols—use TCP_NODELAY or batch writes with writev().",
    scene: drawScene({ linkTone: "done", flow: 1 }, [], [
      { text: "Nagle + DelACK", tone: "active" },
      { text: "TCP_NODELAY / writev", tone: "done" },
    ]),
    counters: counters({ Collision: "40-200 ms", Fix: "TCP_NODELAY + writev" }),
  },
];

export const build: BuildSteps = (values) => {
  const writes = readNumber(values.writes, "Small writes per request", 1, 5);
  const delayMs = readNumber(values.delayMs, "Delayed ACK timer (ms)", 10, 200);
  const nodelay = readNumber(values.nodelay, "TCP_NODELAY (0 or 1)", 0, 1);
  if (typeof writes === "string") return { error: writes };
  if (typeof delayMs === "string") return { error: delayMs };
  if (typeof nodelay === "string") return { error: nodelay };

  const stalled = nodelay === 0 && writes >= 2;
  const totalStall = stalled ? delayMs : 0;
  const rps = Math.round(1000 / Math.max(1, totalStall + 1));

  return {
    steps: [
      {
        title: `${writes} small write(s), Nagle ${nodelay ? "OFF" : "ON"}`,
        text: `The app performs ${writes} consecutive small write() calls before reading a response, with receiver Delayed ACK set to ${delayMs} ms.`,
        scene: drawScene(
          { clientTone: stalled ? "active" : "done", flow: stalled ? 0 : 2 },
          [packetAt("b-w1", "server", "client", leftOf(SERVER, 0, 1.3), `w1`, { tone: stalled ? "active" : "done" })],
          [
            { text: `writes: ${writes}`, tone: "base" },
            { text: `NODELAY: ${nodelay}`, tone: nodelay ? "done" : "active" },
          ],
        ),
        counters: counters({ Writes: writes, "Delayed ACK": `${delayMs} ms`, TCP_NODELAY: nodelay }),
        lines: nodelay ? [5] : [0, 1, 2],
      },
      {
        title: stalled ? `Stalled ${delayMs} ms (~${rps} RPS)` : `Sent immediately (~${rps} RPS)`,
        text: stalled
          ? `Write 1 leaves; Nagle holds writes 2..${writes} waiting for an ACK while the server waits ${delayMs} ms to reply—capping throughput near ${rps} RPS.`
          : writes === 1
            ? "A single write leaves in one packet with zero Nagle wait, avoiding any Delayed ACK collision."
            : `TCP_NODELAY=1 flushes all ${writes} writes without waiting for ACKs, eliminating the ${delayMs} ms stall.`,
        scene: drawScene(
          { serverPulse: stalled, linkTone: stalled ? "active" : "done", flow: stalled ? 0 : 2 },
          [packetAt("b-res", "client", "server", rightOf(CLIENT, 0, 1.3), stalled ? `+${delayMs}ms` : "1ms", { tone: stalled ? "active" : "done" })],
          [
            { text: `Stall: ${totalStall}ms`, tone: stalled ? "active" : "done" },
            { text: `Max: ${rps} RPS`, tone: stalled ? "active" : "done" },
          ],
        ),
        counters: counters({ "Stall time": `${totalStall} ms`, "Est. throughput": `${rps} RPS` }),
        lines: stalled ? [3, 4] : [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "nagle-and-delayed-ack",
  title: "Nagle's Algorithm & Delayed ACK",
  seoTitle: "Nagle's Algorithm & Delayed ACK: The 200ms Stall",
  description:
    "See how Nagle's small-write coalescing collides with 40-200 ms Delayed ACKs to stall requests, and how TCP_NODELAY and writev() fix it.",
  intro:
    "Two well-meaning TCP optimizations—Nagle's algorithm on the sender and Delayed ACK on the receiver—can deadlock for 40 to 200 milliseconds on every request. Knowing why they collide explains why almost every interactive service enables TCP_NODELAY.",
  code: [
    "// Nagle's Algorithm (sender)",
    "if len(chunk) < MSS and unacked > 0:",
    "  buffer_until_ack_or_full_mss()",
    "// Delayed ACK (receiver)",
    "wait_40_to_200ms_for_reply_before_ack()",
    "setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, 1)",
    "writev(fd, [header, body], 2) // 1 syscall",
  ],
  steps,
  input: [
    { name: "writes", label: "Small writes per request (1 to 5)", value: "2" },
    { name: "delayMs", label: "Delayed ACK timer in ms (10 to 200)", value: "40" },
    { name: "nodelay", label: "TCP_NODELAY (0 = off, 1 = on)", value: "0" },
  ],
  questions: [
    {
      after: "The write-write-read collision",
      ask: "Why does write(header), write(body), read() trigger a stall under Nagle + Delayed ACK?",
      options: [
        "Nagle holds body waiting for header's ACK, while the server holds header's ACK waiting for body",
        "TCP drops packets smaller than 40 bytes",
        "Delayed ACK deletes unacknowledged headers",
      ],
      answer: 0,
      why: "Each side waits for the other until the receiver's 40–200 ms Delayed ACK timer breaks the deadlock.",
    },
    {
      after: "Fix 1: Disable Nagle with TCP_NODELAY",
      ask: "Why is writev([header, body]) even better than TCP_NODELAY alone?",
      options: [
        "It sends header and body together in a single packet with zero stall and half the header overhead",
        "It disables TCP checksums",
        "It increases the Delayed ACK timer to 1 second",
      ],
      answer: 0,
      why: "Coalescing in user space sends one combined segment right away instead of two separate small packets.",
    },
  ],
  notes: [
    {
      title: "Why 40 ms on Linux vs 200 ms on Windows?",
      paragraphs: [
        "RFC 1122 allows Delayed ACK up to 500 ms and recommends <= 200 ms. Linux defaults to ~40 ms (and uses TCP_QUICKACK in certain states), whereas Windows and BSD traditionally use 200 ms—making cross-OS stalls up to 5 requests/sec.",
      ],
    },
    {
      title: "TCP_CORK vs TCP_NODELAY",
      paragraphs: [
        "When sending an HTTP response header followed by a large file via sendfile(), Linux offers TCP_CORK (or MSG_MORE) to explicitly pack headers and body into full MSS frames without triggering an ACK wait once uncorked.",
      ],
    },
    {
      title: "When Nagle is harmless",
      list: [
        "Bulk one-way file uploads where writes are already >= MSS (1,460 B).",
        "Single-write request-response where the entire request fits in one write() call.",
      ],
    },
  ],
  keywords: ["nagle algorithm", "delayed ack", "tcp_nodelay", "writev", "200ms latency", "rfc 896", "tcp_cork", "small packet"],
  related: [
    { path: "/networking/tcp", why: "Understand the TCP ACK mechanics Nagle and Delayed ACK modify." },
    { path: "/networking/tcp-sliding-window", why: "Compare flow-control window blocking with Nagle's small-write hold." },
    { path: "/networking/http-2-multiplexing", why: "See why multiplexed HTTP/2 frames almost always set TCP_NODELAY." },
  ],
};
