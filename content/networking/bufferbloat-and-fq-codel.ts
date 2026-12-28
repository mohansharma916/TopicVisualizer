import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, windowSlots, type Place } from "../networking";

const SENDER: Place = [-8, 3];
const ROUTER: Place = [0, 3];
const RECEIVER: Place = [8, 3];
const SLOTS_ORIGIN: [number, number] = [-4.8, 11.5];
const MAX_SLOTS = 8;

type SlotSpec = { text: string; tone: Tone; height: number; pulse?: boolean };

function drawScene(
  slots: SlotSpec[],
  packets: Entity[] = [],
  { routerPulse = false, routerDown = false, bulkDown = false, linkTone = "base" as Tone } = {},
): Scene {
  return topology(
    [
      { id: "sender", piece: "server", place: SENDER, name: bulkDown ? "bulk idle" : "bulk + VoIP", down: bulkDown },
      {
        id: "router",
        piece: "router",
        place: ROUTER,
        name: routerDown ? "link down" : "edge queue",
        down: routerDown,
        pulse: routerPulse,
        tone: routerPulse ? "active" : undefined,
      },
      { id: "receiver", piece: "phone", place: RECEIVER, name: "receiver" },
    ],
    [
      ["sender", "router", { tone: bulkDown ? "muted" : linkTone, flow: bulkDown || routerDown ? 0 : 1 }],
      ["router", "receiver", { tone: routerDown ? "muted" : linkTone, flow: routerDown ? 0 : 1 }],
    ],
    [...windowSlots("q", SLOTS_ORIGIN, slots), ...packets],
  );
}

const fullTailSlots: SlotSpec[] = [
  { text: "B1", tone: "active", height: 0.72 },
  { text: "B2", tone: "active", height: 0.72 },
  { text: "B3", tone: "active", height: 0.72 },
  { text: "B4", tone: "active", height: 0.72 },
  { text: "B5", tone: "active", height: 0.72 },
  { text: "B6", tone: "active", height: 0.72 },
  { text: "B7", tone: "active", height: 0.72 },
  { text: "V1!", tone: "active", height: 0.2, pulse: true },
];

const steps: Step[] = [
  {
    title: "Why fast internet freezes during uploads",
    text: "Your 10 Mbps uplink feels crisp at 20 ms RTT—until someone starts a cloud backup. Suddenly your voice call lags by 400+ ms even though the link is not broken.",
    scene: drawScene(
      [
        { text: "V1", tone: "done", height: 0.42 },
        { text: "empty", tone: "muted", height: 0.16 },
        { text: "empty", tone: "muted", height: 0.16 },
        { text: "empty", tone: "muted", height: 0.16 },
      ],
      [packetAt("voip-fast", "receiver", "router", leftOf(RECEIVER, 0, 1.3), "20 ms", { tone: "done" })],
      { linkTone: "done" },
    ),
    counters: counters({ "Base RTT": "20 ms", "Queue depth": "1 pkt", Voice: "Crisp" }),
  },
  {
    title: "Oversized router buffers create bufferbloat",
    text: "Home routers often ship with 512 KB+ FIFO buffers. Loss-based TCP pushes packets until that buffer overflows, leaving 340+ packets queued in memory—adding 410 ms of delay.",
    callout: { kind: "watch-out", text: "TCP CUBIC needs a drop to slow down; giant buffers hide congestion and turn into latency." },
    scene: drawScene(
      fullTailSlots.slice(0, 7).concat([{ text: "B8", tone: "active", height: 0.72 }]),
      [packetAt("bloat", "router", "sender", leftOf(ROUTER, 0, 1.3), "512 KB!", { tone: "active" })],
      { routerPulse: true, linkTone: "active" },
    ),
    counters: counters({ Buffer: "512 KB full", "Queue delay": "+410 ms", "Total RTT": "430 ms" }),
    lines: [0, 1],
  },
  {
    title: "Tail drop punishes late interactive packets",
    text: "When the FIFO queue is 100% full, a fresh voice packet (V1) hits the tail and gets dropped—or waits behind 8 giant bulk packets. Either way, the call breaks up.",
    scene: drawScene(
      fullTailSlots,
      [packetAt("tail-v1", "router", "sender", leftOf(ROUTER, 0, 1.3), "V1 drop", { lost: true })],
      { routerPulse: true, linkTone: "active" },
    ),
    counters: counters({ Policy: "Tail Drop", Dropped: "V1 (newest)", "Old bulk": "Still stuck" }),
    lines: [1],
  },
  {
    title: "CoDel tracks sojourn time, not byte count",
    text: "CoDel (Controlled Delay) ignores fixed queue lengths and stamps each packet's arrival time. If minimum sojourn time stays above 5 ms for a 100 ms interval, congestion is real.",
    callout: { kind: "idea", text: "Using time (5 ms target) instead of packet count works automatically from 2 Mbps to 10 Gbps." },
    scene: drawScene(
      [
        { text: "B1 42ms", tone: "active", height: 0.65, pulse: true },
        { text: "B2 36ms", tone: "active", height: 0.56 },
        { text: "B3 21ms", tone: "base", height: 0.44 },
        { text: "V1 2ms", tone: "done", height: 0.36 },
      ],
      [packetAt("codel-chk", "router", "sender", leftOf(ROUTER, 0, 1.3), "sojourn", { tone: "base" })],
    ),
    counters: counters({ Target: "5 ms", Interval: "100 ms", "B1 wait": "42 ms (stale)" }),
    lines: [2, 3],
  },
  {
    title: "Head drop signals TCP in one round trip",
    text: "Instead of dropping at the tail, CoDel drops stale packet B1 right at the head of the queue. The receiver spots the gap immediately and tells TCP to cut cwnd.",
    scene: drawScene(
      [
        { text: "B1 drop", tone: "active", height: 0.18, pulse: true },
        { text: "B2", tone: "base", height: 0.42 },
        { text: "B3", tone: "base", height: 0.42 },
        { text: "V1", tone: "done", height: 0.42 },
      ],
      [
        packetAt("head-drop", "router", "sender", leftOf(ROUTER, 0, 1.3), "B1 drop", { lost: true }),
        packetAt("ack-cut", "sender", "router", rightOf(SENDER, 0, 1.3), "slow!", { tone: "active" }),
      ],
    ),
    counters: counters({ Action: "Head drop B1", "Signal speed": "Immediate", "Queue drain": "Fast" }),
    lines: [4],
  },
  {
    title: "FQ-CoDel isolates elephant and mouse flows",
    text: "Flow-Queue CoDel hashes each 5-tuple into 1,024 queues with Deficit Round Robin. Sparse mouse flows (VoIP, DNS, TCP ACKs) go into fresh queues and transmit before bulk uploads!",
    callout: { kind: "idea", text: "FQ-CoDel + CAKE is standard in Linux, OpenWrt, and modern Wi-Fi routers to kill bufferbloat." },
    scene: drawScene(
      [
        { text: "V1 (Q9)", tone: "done", height: 0.56 },
        { text: "ACK(Q4)", tone: "done", height: 0.48 },
        { text: "B2 (Q1)", tone: "base", height: 0.36 },
        { text: "B3 (Q1)", tone: "base", height: 0.36 },
      ],
      [packetAt("voip-fly", "receiver", "router", leftOf(RECEIVER, 0, 1.3), "V1 4ms", { tone: "done" })],
      { linkTone: "done" },
    ),
    counters: counters({ Queues: "1,024 hash buckets", "VoIP RTT": "24 ms", Bulk: "Full throughput" }),
    lines: [5, 6],
  },
  {
    title: "Costs: ECN alternative and slow links",
    text: "On ECN-capable flows, FQ-CoDel marks the IP CE bit instead of dropping packets, avoiding retransmissions. Below ~3 Mbps, 1,500 B packets serialize slowly (>4 ms), requiring a higher target.",
    callout: { kind: "cost", text: "Your router only controls the bottleneck if you shape slightly below ISP line rate (e.g., 95%)." },
    scene: drawScene(
      [
        { text: "V1 ok", tone: "done", height: 0.44 },
        { text: "B2 ECN", tone: "base", height: 0.44 },
        { text: "B3 ok", tone: "done", height: 0.44 },
      ],
      [packetAt("ecn-ce", "receiver", "router", leftOf(RECEIVER, 0, 1.3), "ECN CE", { tone: "base" })],
    ),
    counters: counters({ ECN: "Mark, no drop", "Shaper cap": "~95% ISP rate" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Bufferbloat happens when huge FIFO queues let loss-based TCP hoard megabytes of delay. FQ-CoDel separates flows into independent queues and head-drops stale packets so latency stays near 5 ms.",
    scene: drawScene(
      [
        { text: "V1 3ms", tone: "done", height: 0.44 },
        { text: "B2 5ms", tone: "done", height: 0.44 },
        { text: "B3 5ms", tone: "done", height: 0.44 },
      ],
      [packetAt("end-ok", "receiver", "router", leftOf(RECEIVER, 0, 1.3), "25 ms", { tone: "done" })],
      { linkTone: "done" },
    ),
    counters: counters({ "Tail Drop RTT": "430 ms", "FQ-CoDel RTT": "25 ms" }),
  },
];

export const build: BuildSteps = (values) => {
  const bufferKb = readNumber(values.bufferKb, "Buffer size in KB", 32, 2048);
  const linkMbps = readNumber(values.linkMbps, "Uplink speed in Mbps", 2, 1000);
  const mode = values.mode.trim().toLowerCase();
  if (typeof bufferKb === "string") return { error: bufferKb };
  if (typeof linkMbps === "string") return { error: linkMbps };
  if (mode !== "fifo" && mode !== "fq-codel") {
    return { error: "Queue mode must be fifo or fq-codel." };
  }

  const baseRtt = 20;
  const fifoQueueMs = Math.round((bufferKb * 8) / (linkMbps * 1000) * 1000);
  const isFifo = mode === "fifo";
  const addedMs = isFifo ? fifoQueueMs : 5;
  const slots: SlotSpec[] = Array.from({ length: 6 }, (_, i) => {
    if (isFifo) {
      return i < 5
        ? { text: `B${i + 1}`, tone: "active", height: 0.72 }
        : { text: "V1", tone: "active", height: 0.22, pulse: true };
    }
    return i === 0
      ? { text: "V1", tone: "done", height: 0.5 }
      : i < 4
        ? { text: `B${i}`, tone: "base", height: 0.36 }
        : { text: "free", tone: "muted", height: 0.16 };
  });

  return {
    steps: [
      {
        title: `${bufferKb} KB buffer on a ${linkMbps} Mbps link`,
        text: `At ${linkMbps} Mbps, draining ${bufferKb} KB of queued packets takes ${fifoQueueMs} ms—on top of the ${baseRtt} ms physical propagation RTT.`,
        scene: drawScene(slots.slice(0, 4)),
        counters: counters({ "Max queue": `${fifoQueueMs} ms`, "Base RTT": `${baseRtt} ms` }),
        lines: [0, 1],
      },
      {
        title: isFifo ? `FIFO inflates RTT to ${baseRtt + addedMs} ms` : `FQ-CoDel holds RTT near ${baseRtt + addedMs} ms`,
        text: isFifo
          ? `Tail-drop FIFO lets bulk TCP fill all ${bufferKb} KB, pushing VoIP latency to ${baseRtt + addedMs} ms before dropping new packets.`
          : `FQ-CoDel isolates voice in a sparse queue and caps bulk sojourn near 5 ms, keeping VoIP latency around ${baseRtt + addedMs} ms.`,
        scene: drawScene(
          slots,
          [
            packetAt("b-res", "receiver", "router", leftOf(RECEIVER, 0, 1.3), `${baseRtt + addedMs}ms`, {
              tone: isFifo ? "active" : "done",
            }),
          ],
          { routerPulse: isFifo, linkTone: isFifo ? "active" : "done" },
        ),
        counters: counters({ Mode: mode.toUpperCase(), "Total RTT": `${baseRtt + addedMs} ms` }),
        lines: isFifo ? [1] : [4, 5],
      },
    ],
  };
};

type QueueState = { tick: number; depth: number; dropped: number };

export const live: Live<QueueState> = {
  machines: [
    { id: "sender", name: "bulk upload" },
    { id: "router", name: "FQ-CoDel router" },
  ],
  every: 1,
  start: { tick: 0, depth: 2, dropped: 0 },
  next(state, [bulkUp, routerUp]) {
    const tick = state.tick + 1;
    if (!routerUp) return { tick, depth: 0, dropped: state.dropped };
    if (!bulkUp) return { tick, depth: 1, dropped: state.dropped };
    // FQ-CoDel keeps bulk queue bounded around 3 slots while head-dropping excess
    const nextDepth = state.depth >= 4 ? 3 : state.depth + 1;
    const dropped = state.depth >= 4 ? state.dropped + 1 : state.dropped;
    return { tick, depth: nextDepth, dropped };
  },
  show(state, [bulkUp, routerUp]) {
    if (!routerUp) {
      return {
        title: "Router offline: queue drained",
        text: "The bottleneck router is down, so packets cannot forward across the link.",
        scene: drawScene(
          [{ text: "idle", tone: "muted", height: 0.16 }],
          [],
          { routerDown: true, bulkDown: !bulkUp },
        ),
        counters: counters({ Queue: "0 pkts", Status: "Link down" }),
        lines: [0],
      };
    }
    const slots: SlotSpec[] = Array.from({ length: MAX_SLOTS }, (_, i) => {
      if (i === 0) return { text: "V1", tone: "done", height: 0.48 };
      if (bulkUp && i <= state.depth) return { text: `B${i}`, tone: state.depth >= 4 && i === 1 ? "active" : "base", height: 0.44 };
      return { text: "free", tone: "muted", height: 0.16 };
    });
    if (!bulkUp) {
      return {
        title: "No bulk upload: VoIP glides at 20 ms",
        text: "Only sparse voice packets enter the queue, so sojourn time stays under 1 ms.",
        scene: drawScene(slots, [packetAt("lv", "receiver", "router", leftOf(RECEIVER, 0, 1.3), "20 ms", { tone: "done" })], {
          bulkDown: true,
          linkTone: "done",
        }),
        counters: counters({ Queue: "1 pkt", Sojourn: "1 ms", Drops: state.dropped }),
        lines: [5],
      };
    }
    return {
      title: `FQ-CoDel bounds queue (${state.depth} bulk + VoIP)`,
      text: "Bulk upload competes, but FQ-CoDel prioritizes V1 in a sparse bucket and trims stale bulk heads.",
      scene: drawScene(slots, [packetAt("lv", "receiver", "router", leftOf(RECEIVER, 0, 1.3), "24 ms", { tone: "done" })], {
        linkTone: "done",
      }),
      counters: counters({ "Bulk slots": state.depth, "VoIP RTT": "24 ms", "Head drops": state.dropped }),
      lines: [3, 4, 5],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "bufferbloat-and-fq-codel",
  title: "Bufferbloat, Tail Drop & FQ-CoDel",
  seoTitle: "Bufferbloat Explained: Tail Drop vs CoDel & FQ-CoDel",
  description:
    "See how oversized router buffers inflate latency into hundreds of milliseconds, and how FQ-CoDel isolates flows and head-drops stale packets.",
  intro:
    "Adding megabytes of RAM to a router sounds harmless until loss-based TCP fills every byte of it, turning a 20 ms link into a 400 ms swamp. Active Queue Management like CoDel and FQ-CoDel replaces blind tail-drop FIFOs with sojourn-time control and per-flow fairness.",
  code: [
    "// Naive Tail Drop FIFO",
    "if queue.bytes >= max_bytes: drop(newest)",
    "// CoDel: measure packet sojourn time",
    "sojourn = now - pkt.enqueue_time",
    "if min_sojourn > 5ms for 100ms: drop_head()",
    "// FQ-CoDel: separate 5-tuple hash buckets",
    "bucket = hash(src_ip, dst_ip, ports) % 1024",
  ],
  steps,
  live: true,
  input: [
    { name: "bufferKb", label: "Router buffer in KB (32 to 2048)", value: "512" },
    { name: "linkMbps", label: "Uplink speed in Mbps (2 to 1000)", value: "10" },
    { name: "mode", label: "Queue discipline (fifo or fq-codel)", value: "fq-codel" },
  ],
  questions: [
    {
      after: "Tail drop punishes late interactive packets",
      ask: "Why does increasing a router's FIFO buffer size worsen latency under TCP load?",
      options: [
        "Loss-based TCP keeps growing cwnd until the buffer is 100% full, adding queue drain time to every packet",
        "Larger buffers reduce the link's physical speed of light",
        "Routers encrypt packets more slowly when buffers are large",
      ],
      answer: 0,
      why: "TCP CUBIC or Reno uses packet loss as its backoff signal, so a larger buffer simply means a longer queue before loss occurs.",
    },
    {
      after: "FQ-CoDel isolates elephant and mouse flows",
      ask: "How does FQ-CoDel protect VoIP and DNS packets during a heavy upload?",
      options: [
        "It hashes flows into separate queues and lets sparse queues transmit ahead of full bulk queues",
        "It blocks all TCP connections until the VoIP call ends",
        "It doubles the router's FIFO memory limit automatically",
      ],
      answer: 0,
      why: "Sparse flows empty before their Deficit Round Robin quantum expires, giving them immediate priority without deep-packet inspection.",
    },
  ],
  notes: [
    {
      title: "Why head drop beats tail drop",
      paragraphs: [
        "In a full FIFO queue, dropping a newly arrived packet at the tail forces the sender to wait until every packet already in front of it drains before noticing the gap. Dropping at the head signals the receiver and sender immediately.",
      ],
    },
    {
      title: "FQ-CoDel vs CAKE",
      list: [
        "FQ-CoDel (RFC 8290) pairs 1,024 DRR flow queues with per-queue CoDel AQM.",
        "CAKE builds on FQ-CoDel with an integrated token-bucket shaper, per-host fairness (so BitTorrent on one PC cannot starve another PC), and DiffServ tins.",
      ],
    },
    {
      title: "Why shaping at the home edge matters",
      paragraphs: [
        "ISP modems often hold huge unconfigurable buffers. Running SQM (FQ-CoDel or CAKE) on your own router at ~90–95% of line rate moves the bottleneck onto your router, keeping the ISP's bloated buffer empty.",
      ],
    },
  ],
  keywords: ["bufferbloat", "fq-codel", "codel", "tail drop", "active queue management", "aqm", "sojourn time", "cake"],
  related: [
    { path: "/networking/tcp-cubic-and-bbr", why: "See how BBR avoids filling router queues in the first place." },
    { path: "/networking/qos-and-dscp", why: "Combine FQ-CoDel with DSCP priority marking and token buckets." },
    { path: "/networking/tcp-slow-start-and-aimd", why: "Understand why loss-based congestion control fills buffers." },
  ],
};
