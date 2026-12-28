import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber, thousands } from "../kit";
import { leftOf, packetAt, rightOf, topology, windowSlots, type Place } from "../networking";

const SENDER: Place = [-7.5, 3];
const RECEIVER: Place = [7.5, 3];
const SLOTS_ORIGIN: [number, number] = [-4.8, 11.5];
const MSS = 1000;
const TOTAL_SLOTS = 8;

type SlotState = "acked" | "inflight" | "usable" | "blocked";

const slotLook: Record<SlotState, { tone: Tone; height: number }> = {
  acked: { tone: "done", height: 0.24 },
  inflight: { tone: "active", height: 0.58 },
  usable: { tone: "base", height: 0.42 },
  blocked: { tone: "muted", height: 0.2 },
};

function makeSlots(acked: number, sent: number, rwnd: number) {
  const usableEnd = Math.min(TOTAL_SLOTS, acked + rwnd);
  return Array.from({ length: TOTAL_SLOTS }, (_, i) => {
    const state: SlotState =
      i < acked ? "acked" : i < sent ? "inflight" : i < usableEnd ? "usable" : "blocked";
    const { tone, height } = slotLook[state];
    return { text: `${i + 1}K`, tone, height };
  });
}

function drawScene(
  acked: number,
  sent: number,
  rwnd: number,
  packets: Entity[] = [],
  { receiverPulse = false, linkTone = "base" as Tone } = {},
): Scene {
  return topology(
    [
      { id: "sender", piece: "server", place: SENDER, name: "sender" },
      { id: "receiver", piece: "server", place: RECEIVER, name: "receiver", pulse: receiverPulse },
    ],
    [["sender", "receiver", { tone: linkTone, flow: sent > acked ? 1 : 0 }]],
    [...windowSlots("win", SLOTS_ORIGIN, makeSlots(acked, sent, rwnd)), ...packets],
  );
}

const seg = (id: string, text: string, tone: Tone = "active") =>
  packetAt(id, "receiver", "sender", leftOf(RECEIVER, 0, 1.4), text, { tone });

const ack = (id: string, text: string, tone: Tone = "done") =>
  packetAt(id, "sender", "receiver", rightOf(SENDER, 0, 1.4), text, { tone });

const steps: Step[] = [
  {
    title: "Stop-and-wait leaves the wire idle",
    text: "Sending 1,000 bytes and waiting 50 ms for an ACK limits throughput to 20 KB/s. Even on a gigabit fiber link, the wire sits empty 99% of the time.",
    scene: drawScene(0, 1, 1, [seg("seg-1", "1K")]),
    counters: counters({ "Window (RWND)": "1,000 B", "In flight": "1,000 B", Throughput: "20 KB/s" }),
  },
  {
    title: "Receiver advertises RWND in bytes",
    text: "Every TCP header carries a 16-bit Window field (RWND): how many unacknowledged bytes the receiver's buffer can hold right now. Here the receiver advertises RWND = 4,000 bytes.",
    callout: { kind: "idea", text: "Flow control protects the receiver's memory, not the network links in between." },
    scene: drawScene(0, 0, 4, [ack("ack-init", "RWND 4K")]),
    counters: counters({ RWND: "4,000 B", Usable: "4,000 B", Blocked: "4,000 B" }),
    lines: [0, 1],
  },
  {
    title: "Blast a full window without waiting",
    text: "With RWND = 4,000 B, the sender transmits bytes 1 to 4,000 back-to-back without pausing for ACKs. Bytes 4,001 to 8,000 remain outside the window and cannot leave yet.",
    scene: drawScene(0, 4, 4, [seg("seg-burst", "1K-4K")]),
    counters: counters({ Sent: "4,000 B", "In flight": "4,000 B", Usable: "0 B" }),
    lines: [1, 2],
  },
  {
    title: "ACK slides the window forward",
    text: "The receiver's app reads 2,000 bytes and replies ACK 2001, RWND = 4,000 B. Bytes 1–2,000 turn green (acked), while bytes 4,001–6,000 slide into the usable window.",
    scene: drawScene(2, 4, 4, [ack("ack-2k", "ACK 2K")]),
    counters: counters({ Acked: "2,000 B", "In flight": "2,000 B", Usable: "2,000 B" }),
    lines: [3, 4],
  },
  {
    title: "A busy app shrinks RWND",
    text: "Now the receiving app stalls on disk I/O. It ACKs byte 4,001, but only 2,000 bytes of free buffer remain, so it advertises RWND = 2,000 B. Only 5K–6K are usable.",
    scene: drawScene(4, 4, 2, [ack("ack-shrink", "RWND 2K", "active")]),
    counters: counters({ Acked: "4,000 B", RWND: "2,000 B", Usable: "2,000 B" }),
    lines: [4],
  },
  {
    title: "Zero window halts the sender",
    text: "The sender transmits 5K and 6K, filling the buffer completely. The receiver replies ACK 6001, RWND = 0. The sender freezes bytes 7K–8K so the buffer never overflows.",
    callout: { kind: "watch-out", text: "A zero window pauses sending, but the connection stays open." },
    scene: drawScene(6, 6, 0, [ack("ack-zero", "RWND 0", "active")], { receiverPulse: true, linkTone: "active" }),
    counters: counters({ Acked: "6,000 B", RWND: "0 B", Usable: "0 B" }),
    lines: [5],
  },
  {
    title: "Zero Window Probes prevent deadlock",
    text: "What if the later Window Update packet gets lost? The sender's persist timer fires and sends a 1-byte Zero Window Probe (ZWP) to ask for the latest RWND, resuming when space opens.",
    callout: { kind: "cost", text: "High-BDP links need RFC 7323 Window Scaling because 16 bits max out at 65,535 B." },
    scene: drawScene(6, 6, 2, [seg("zwp", "ZWP 1B", "base"), ack("win-up", "RWND 2K", "done")]),
    counters: counters({ Probe: "1 byte", "New RWND": "2,000 B", Usable: "2,000 B" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "TCP flow control uses the receiver's advertised RWND to bound unacknowledged bytes in flight. Usable bytes equal RWND minus bytes in flight, sliding forward on every ACK.",
    scene: drawScene(6, 8, 2, [seg("seg-end", "7K-8K", "done")]),
    counters: counters({ "Window rule": "inFlight <= RWND", Status: "Sliding" }),
  },
];

export const build: BuildSteps = (values) => {
  const rwnd = readNumber(values.rwnd, "Receiver window (KB)", 1, 6);
  const sent = readNumber(values.sent, "Sent KB", 1, TOTAL_SLOTS);
  const acked = readNumber(values.acked, "Acked KB", 0, TOTAL_SLOTS - 1);
  if (typeof rwnd === "string") return { error: rwnd };
  if (typeof sent === "string") return { error: sent };
  if (typeof acked === "string") return { error: acked };
  if (acked > sent) return { error: "Acked KB cannot exceed Sent KB." };

  const inFlight = sent - acked;
  const clampedSent = Math.min(sent, acked + rwnd);
  const usable = Math.max(0, acked + rwnd - clampedSent);

  return {
    steps: [
      {
        title: `Receiver advertises ${thousands(rwnd * MSS)} B`,
        text: `The receiver starts with RWND = ${rwnd} KB (${thousands(rwnd * MSS)} bytes). Up to ${rwnd} slots can be sent before waiting for an ACK.`,
        scene: drawScene(0, 0, rwnd, [ack("b-init", `RWND ${rwnd}K`)]),
        counters: counters({ RWND: `${thousands(rwnd * MSS)} B`, Usable: `${thousands(rwnd * MSS)} B` }),
        lines: [0, 1],
      },
      {
        title: `Send up to ${clampedSent} KB, ACK ${acked} KB`,
        text:
          inFlight > rwnd
            ? `Sending ${sent} KB exceeds RWND ${rwnd} KB after ${acked} KB acked, so TCP caps transmission at ${clampedSent} KB.`
            : `With ${acked} KB acked and ${clampedSent - acked} KB in flight, ${usable} KB remain usable inside the ${rwnd} KB window.`,
        scene: drawScene(acked, clampedSent, rwnd, [
          ack("b-ack", `ACK ${acked + 1}K`),
          ...(usable === 0 ? [] : [seg("b-seg", `${clampedSent}K`)]),
        ]),
        counters: counters({
          Acked: `${thousands(acked * MSS)} B`,
          "In flight": `${thousands((clampedSent - acked) * MSS)} B`,
          Usable: `${thousands(usable * MSS)} B`,
        }),
        lines: [2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "tcp-sliding-window",
  title: "TCP Sliding Window Flow Control",
  seoTitle: "TCP Sliding Window Flow Control: RWND Explained",
  description:
    "See how TCP's advertised RWND bounds bytes in flight, slides forward on ACKs, handles zero-window stalls, and probes with ZWP.",
  intro:
    "Sending one packet per round trip wastes almost all link capacity. TCP's sliding window lets the sender keep a full receiver-advertised window (RWND) of unacknowledged bytes in flight while never overflowing the receiver's buffer.",
  code: [
    "rwnd = receiver.free_buffer_bytes",
    "usable = rwnd - (next_seq - unacked)",
    "while usable >= mss and has_data():",
    "  send(next_seq, mss); next_seq += mss",
    "on ack(n, w): unacked = n; rwnd = w",
    "if rwnd == 0: pause(); start_persist_timer()",
    "on persist_timeout: send_1byte_zwp()",
  ],
  steps,
  input: [
    { name: "rwnd", label: "RWND in KB (1 to 6)", value: "4" },
    { name: "sent", label: "Total KB sent (1 to 8)", value: "5" },
    { name: "acked", label: "Acked KB (0 to 7)", value: "2" },
  ],
  questions: [
    {
      after: "Blast a full window without waiting",
      ask: "With RWND = 4,000 B and 4,000 B already unacknowledged, what can the sender transmit next?",
      options: ["Nothing until an ACK or larger RWND arrives", "4,000 more bytes right away", "Only FIN packets"],
      answer: 0,
      why: "Usable window is RWND minus bytes in flight (4,000 - 4,000 = 0), so the sender must wait.",
    },
    {
      after: "Zero window halts the sender",
      ask: "How does TCP recover from RWND = 0 if the receiver's Window Update packet is dropped?",
      options: ["The connection closes after 10 ms", "The sender sends periodic 1-byte Zero Window Probes", "The router increases RWND automatically"],
      answer: 1,
      why: "The sender's persist timer fires and sends a Zero Window Probe so the receiver responds with its current RWND.",
    },
  ],
  notes: [
    {
      title: "The four byte regions in a send buffer",
      list: [
        "Bytes already sent and acknowledged (safe to free from the send buffer).",
        "Bytes sent but not yet acknowledged (in flight, kept for possible retransmission).",
        "Usable window: bytes ready to send immediately within RWND.",
        "Bytes beyond SND.UNA + RWND: blocked until the receiver frees space.",
      ],
    },
    {
      title: "Window Scaling (RFC 7323)",
      paragraphs: [
        "The original TCP header allocates 16 bits for Window Size, capping RWND at 65,535 bytes. On high-speed links this is far too small, so SYN packets negotiate a Window Scale shift factor (0 to 14), multiplying RWND by up to 16,384 (over 1 GB).",
      ],
    },
    {
      title: "Flow control vs congestion control",
      paragraphs: [
        "Flow control (RWND) protects the receiving host's buffer, while congestion control (CWND) protects intermediate routers. The sender's effective window is always min(RWND, CWND).",
      ],
    },
  ],
  keywords: ["tcp sliding window", "flow control", "rwnd", "receive window", "zero window probe", "window scaling", "snd.una", "tcp buffer"],
  related: [
    { path: "/networking/tcp", why: "Review sequence numbers, ACKs, and the three-way handshake." },
    { path: "/networking/tcp-slow-start-and-aimd", why: "See how CWND limits sending rate alongside RWND." },
    { path: "/networking/tcp-sack-and-fast-retransmit", why: "Learn how selective ACKs recover gaps inside the sliding window." },
  ],
};
