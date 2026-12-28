import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, windowSlots, type Place } from "../networking";

const NODES: Record<string, Place> = {
  client: [-8, 1],
  server: [8, 1],
};

const STATES = ["CLOSED", "SYN_SENT", "ESTAB", "FIN_W1", "FIN_W2", "TIME_W"] as const;

type Pkt = {
  id: string;
  host: "client" | "server";
  from: "client" | "server";
  place: Place;
  text: string;
  tone?: "active" | "done" | "muted";
};

function draw({
  clientState,
  serverState,
  activeSlot,
  slotTone = "done",
  pulseSlot,
  pkt,
  extra = [],
}: {
  clientState: string;
  serverState: string;
  activeSlot: number;
  slotTone?: "active" | "done";
  pulseSlot?: number;
  pkt?: Pkt;
  extra?: Entity[];
}): Scene {
  return topology(
    [
      { id: "client", piece: "phone", place: NODES.client, name: `client: ${clientState}`, tone: activeSlot === 2 ? "done" : undefined },
      { id: "server", piece: "server", place: NODES.server, name: `server: ${serverState}`, tone: serverState === "CLOSE_WAIT" ? "active" : activeSlot === 2 ? "done" : undefined },
    ],
    [["client", "server", { tone: activeSlot === 2 ? "done" : "base", flow: activeSlot === 2 ? 1 : undefined }]],
    [
      ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, pkt.place, pkt.text, { tone: pkt.tone, size: 0.72 })] : []),
      ...windowSlots(
        "state",
        [-3.8, 11.5],
        STATES.map((text, i) => ({
          text,
          tone: i === activeSlot ? slotTone : i < activeSlot ? "muted" : "base",
          height: i === activeSlot ? 0.8 : 0.42,
          pulse: i === pulseSlot,
        })),
      ),
      ...extra,
    ],
  );
}

const steps: Step[] = [
  {
    title: "TCP connections are stateful lifecycles",
    text: "Before any byte moves, both endpoints allocate a socket state machine. The server sits in LISTEN waiting for requests while the client starts in CLOSED.",
    scene: draw({ clientState: "CLOSED", serverState: "LISTEN", activeSlot: 0 }),
    counters: counters({ Client: "CLOSED", Server: "LISTEN" }),
  },
  {
    title: "SYN_SENT and SYN_RCVD during handshake",
    text: "The client sends SYN and immediately enters SYN_SENT. When the server receives SYN, it enters SYN_RCVD and answers SYN-ACK while waiting for the final handshake ACK.",
    scene: draw({
      clientState: "SYN_SENT",
      serverState: "SYN_RCVD",
      activeSlot: 1,
      pkt: { id: "syn", host: "server", from: "client", place: leftOf(NODES.server), text: "SYN", tone: "done" },
    }),
    counters: counters({ Client: "SYN_SENT", Server: "SYN_RCVD" }),
    lines: [0, 1],
  },
  {
    title: "ESTABLISHED: full-duplex stream open",
    text: "Once the client sends the third ACK, both endpoints enter ESTABLISHED. Now both client and server can read and write bytes simultaneously in full duplex.",
    scene: draw({
      clientState: "ESTABLISHED",
      serverState: "ESTABLISHED",
      activeSlot: 2,
      pkt: { id: "ack", host: "server", from: "client", place: leftOf(NODES.server), text: "ACK + data", tone: "done" },
    }),
    counters: counters({ Client: "ESTABLISHED", Server: "ESTABLISHED" }),
    lines: [2],
  },
  {
    title: "Active close: FIN_WAIT_1 to FIN_WAIT_2",
    text: "The client finishes writing and calls close(), sending FIN and entering FIN_WAIT_1. The server ACKs it, moving the client to FIN_WAIT_2—half-closed, so the client can still read server replies.",
    callout: { kind: "idea", text: "TCP closes each direction independently; FIN only ends one side's writes." },
    scene: draw({
      clientState: "FIN_WAIT_2",
      serverState: "CLOSE_WAIT",
      activeSlot: 4,
      pkt: { id: "fin1", host: "client", from: "server", place: rightOf(NODES.client), text: "ACK(FIN)", tone: "done" },
    }),
    counters: counters({ Client: "FIN_WAIT_2", Server: "CLOSE_WAIT" }),
    lines: [3, 4],
  },
  {
    title: "Passive close: CLOSE_WAIT socket leaks",
    text: "On receiving FIN, the server enters CLOSE_WAIT until its own application calls close(). Buggy servers that forget close() pile up thousands of stuck CLOSE_WAIT sockets.",
    callout: { kind: "watch-out", text: "Many CLOSE_WAIT sockets almost always point to a missing close() in your own application." },
    scene: draw({
      clientState: "FIN_WAIT_2",
      serverState: "CLOSE_WAIT",
      activeSlot: 4,
      slotTone: "active",
      pulseSlot: 4,
      pkt: { id: "wait", host: "server", from: "client", place: leftOf(NODES.server), text: "app forgot close!", tone: "active" },
    }),
    counters: counters({ Server: "CLOSE_WAIT (stuck)", Cause: "Local app bug" }),
    lines: [4],
  },
  {
    title: "LAST_ACK and entering TIME_WAIT",
    text: "When the server finally calls close(), it sends FIN and enters LAST_ACK. The client ACKs that FIN and moves to TIME_WAIT; the server reaches CLOSED as soon as that ACK arrives.",
    scene: draw({
      clientState: "TIME_WAIT",
      serverState: "CLOSED",
      activeSlot: 5,
      pkt: { id: "fin2", host: "server", from: "client", place: leftOf(NODES.server), text: "final ACK", tone: "done" },
    }),
    counters: counters({ Client: "TIME_WAIT", Server: "CLOSED" }),
    lines: [5, 6],
  },
  {
    title: "Why TIME_WAIT lasts 2 * MSL",
    text: "The active closer holds TIME_WAIT for 2 * MSL (60-120 s). Reason 1: if the final ACK drops, the client is still there to re-ACK the server's retried FIN. Reason 2: stray old packets expire before port reuse.",
    callout: { kind: "cost", text: "TIME_WAIT sits on whichever side sent the first FIN—usually clients, or proxies." },
    scene: draw({
      clientState: "TIME_WAIT (120s)",
      serverState: "CLOSED",
      activeSlot: 5,
      slotTone: "active",
      pulseSlot: 5,
      pkt: { id: "old", host: "client", from: "server", place: rightOf(NODES.client), text: "stray pkt", tone: "active" },
    }),
    counters: counters({ Timer: "2 * MSL (120 s)", "MSL default": "60 s" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "TCP walks each side through SYN_SENT, ESTABLISHED, half-close states (FIN_WAIT_1/2 vs CLOSE_WAIT), and TIME_WAIT. CLOSE_WAIT means a local close() bug; TIME_WAIT protects 2 * MSL against lost ACKs and stale packets.",
    scene: draw({ clientState: "CLOSED", serverState: "CLOSED", activeSlot: 0 }),
  },
];

export const build: BuildSteps = (values) => {
  const msl = readNumber(values.msl, "MSL (seconds)", 1, 120);
  if (typeof msl === "string") return { error: msl };
  const ackLost = values.ackLost.trim().toLowerCase();
  if (ackLost !== "yes" && ackLost !== "no") return { error: "Final ACK lost must be yes or no." };

  const lost = ackLost === "yes";
  const tw = 2 * msl;
  return {
    steps: [
      {
        title: "Setup: SYN_SENT -> ESTABLISHED",
        text: "Client sends SYN (entering SYN_SENT), server replies SYN-ACK (SYN_RCVD), and client ACKs so both reach ESTABLISHED.",
        scene: draw({
          clientState: "ESTABLISHED",
          serverState: "ESTABLISHED",
          activeSlot: 2,
          pkt: { id: "bs1", host: "server", from: "client", place: leftOf(NODES.server), text: "ESTAB", tone: "done" },
        }),
        lines: [0, 1, 2],
      },
      {
        title: "Half-close: FIN_WAIT_2 and CLOSE_WAIT",
        text: "Client sends FIN (FIN_WAIT_1) and receives ACK (FIN_WAIT_2). Server waits in CLOSE_WAIT until its app finishes and sends FIN (LAST_ACK).",
        scene: draw({
          clientState: "FIN_WAIT_2",
          serverState: "CLOSE_WAIT",
          activeSlot: 4,
          pkt: { id: "bs2", host: "client", from: "server", place: rightOf(NODES.client), text: "ACK(FIN)", tone: "done" },
        }),
        lines: [3, 4],
      },
      {
        title: lost ? "Final ACK lost: TIME_WAIT saves the day" : `TIME_WAIT holds for ${tw} s (2 * ${msl})`,
        text: lost
          ? `Client enters TIME_WAIT for ${tw} s, but its final ACK drops. Server resends FIN from LAST_ACK; TIME_WAIT lets the client re-ACK cleanly.`
          : `Client enters TIME_WAIT for 2 * ${msl} = ${tw} s so delayed segments expire before the 5-tuple is reused.`,
        scene: draw({
          clientState: `TIME_WAIT (${tw}s)`,
          serverState: lost ? "LAST_ACK" : "CLOSED",
          activeSlot: 5,
          slotTone: lost ? "active" : "done",
          pulseSlot: 5,
          pkt: {
            id: "bs3",
            host: lost ? "client" : "server",
            from: lost ? "server" : "client",
            place: lost ? rightOf(NODES.client) : leftOf(NODES.server),
            text: lost ? "retry FIN!" : "final ACK",
            tone: lost ? "active" : "done",
          },
        }),
        counters: counters({ MSL: `${msl} s`, "2 * MSL": `${tw} s`, "Final ACK": lost ? "lost -> retried" : "delivered" }),
        lines: [5, 6],
      },
      {
        title: `After ${tw} s: safe to reuse port`,
        text: `All old in-flight packets have expired after ${tw} s. Client transitions from TIME_WAIT to CLOSED.`,
        scene: draw({ clientState: "CLOSED", serverState: "CLOSED", activeSlot: 0 }),
        counters: counters({ Client: "CLOSED", Server: "CLOSED" }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "tcp-state-machine",
  title: "TCP State Machine & TIME_WAIT",
  seoTitle: "TCP State Machine: SYN_SENT, CLOSE_WAIT & TIME_WAIT (2*MSL)",
  description:
    "Trace every TCP connection state from LISTEN and SYN_SENT through ESTABLISHED, FIN_WAIT_1/2, CLOSE_WAIT, and why TIME_WAIT lasts 2*MSL.",
  intro:
    "Every TCP socket walks through a strict state machine from initial handshake to graceful teardown. Understanding states like FIN_WAIT_2, CLOSE_WAIT, and TIME_WAIT (2 * MSL) lets you diagnose leaked file descriptors and ephemeral port exhaustion in seconds.",
  code: [
    "client: send(SYN) -> SYN_SENT",
    "server: LISTEN + SYN -> SYN_RCVD",
    "client: send(ACK) -> ESTABLISHED",
    "active close: send(FIN) -> FIN_WAIT_1",
    "passive close: recv(FIN) -> CLOSE_WAIT",
    "passive close: send(FIN) -> LAST_ACK",
    "active close: send(final ACK) -> TIME_WAIT",
  ],
  steps,
  input: [
    { name: "msl", label: "MSL in seconds (1-120)", value: "60" },
    { name: "ackLost", label: "Final ACK lost (yes or no)", value: "yes" },
  ],
  questions: [
    {
      after: "Passive close: CLOSE_WAIT socket leaks",
      ask: "Your server shows 4,000 sockets stuck in CLOSE_WAIT. What is the root cause?",
      options: [
        "The remote peer closed, and your local app never called close() on its sockets",
        "The remote peer forgot to send the final ACK",
        "TIME_WAIT is set too high",
      ],
      answer: 0,
      why: "CLOSE_WAIT means the kernel already received the peer's FIN and is waiting for your application process to call close().",
    },
    {
      after: "Why TIME_WAIT lasts 2 * MSL",
      ask: "Why does the active closer wait 2 * MSL in TIME_WAIT instead of going straight to CLOSED?",
      options: [
        "To wait for the application to finish flushing buffers",
        "To re-ACK a retransmitted FIN if the last ACK dropped, and let stale packets drain",
        "To give DNS caches time to expire",
      ],
      answer: 1,
      why: "2 * MSL guarantees enough time to catch a peer's retried FIN and ensures old packets die before the same 5-tuple opens again.",
    },
  ],
  notes: [
    {
      title: "Quick diagnostic cheat sheet (`ss -tan`)",
      list: [
        "Many SYN_RECV: possible SYN flood or dropped return path.",
        "Many CLOSE_WAIT: bug in your local service leaking socket file descriptors.",
        "Many TIME_WAIT: normal when initiating lots of short-lived outbound connections; fix with HTTP keep-alive or connection pooling.",
      ],
    },
    {
      title: "Half-open vs half-closed",
      paragraphs: [
        "Half-closed (FIN_WAIT_2 / CLOSE_WAIT) is valid TCP: one side stopped writing via shutdown(SHUT_WR) while still reading. Half-open means one host crashed silently while the other still thinks the socket is ESTABLISHED.",
      ],
    },
    {
      title: "Never blindly enable tcp_tw_recycle",
      paragraphs: [
        "Linux removed net.ipv4.tcp_tw_recycle in kernel 4.12 because it broke clients behind shared NATs. Prefer keep-alive pooling over hacking TIME_WAIT timers.",
      ],
    },
  ],
  keywords: ["tcp state machine", "time_wait", "close_wait", "fin_wait_1", "fin_wait_2", "syn_sent", "2*msl", "graceful close"],
  related: [
    { path: "/networking/tcp", why: "The 3-way handshake, sequence numbers, and FIN exchange behind these states." },
    { path: "/networking/ports-and-sockets", why: "How TIME_WAIT interacts with ephemeral port exhaustion on proxies." },
    { path: "/networking/tcp-sliding-window", why: "How bytes flow efficiently once both sides reach ESTABLISHED." },
  ],
};
