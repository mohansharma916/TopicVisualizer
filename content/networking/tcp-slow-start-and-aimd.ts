import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, windowSlots, type Place } from "../networking";

const SENDER: Place = [-8, 3];
const ROUTER: Place = [0, 3];
const RECEIVER: Place = [8, 3];
const SLOTS_ORIGIN: [number, number] = [-6.8, 11.5];
const MAX_SLOTS = 12;

export type Phase = "slow-start" | "aimd" | "loss";

export type CongestionState = {
  rtt: number;
  cwnd: number;
  ssthresh: number;
  phase: Phase;
  capacity: number;
};

function makeCwndSlots(cwnd: number, ssthresh: number, phase: Phase) {
  return Array.from({ length: MAX_SLOTS }, (_, i) => {
    const idx = i + 1;
    const active = idx <= cwnd;
    const isThresh = idx === ssthresh;
    const tone: Tone = !active
      ? "muted"
      : phase === "loss" && idx === cwnd
        ? "active"
        : phase === "slow-start"
          ? "active"
          : "done";
    const height = active ? (isThresh ? 0.58 : 0.5) : isThresh ? 0.32 : 0.2;
    return { text: isThresh ? `${idx}*` : String(idx), tone, height, pulse: phase === "loss" && idx === cwnd };
  });
}

function drawScene(
  cwnd: number,
  ssthresh: number,
  phase: Phase,
  packets: Entity[] = [],
  { routerDown = false, receiverDown = false }: { routerDown?: boolean; receiverDown?: boolean } = {},
): Scene {
  const jammed = phase === "loss" || routerDown || receiverDown;
  return topology(
    [
      { id: "sender", piece: "server", place: SENDER, name: "sender" },
      { id: "router", piece: "router", place: ROUTER, name: "bottleneck", down: routerDown, pulse: jammed && !routerDown, tone: jammed ? "active" : undefined },
      { id: "receiver", piece: "server", place: RECEIVER, name: "receiver", down: receiverDown },
    ],
    [
      ["sender", "router", { tone: jammed ? "active" : "done", flow: jammed ? 0.4 : Math.min(2, cwnd / 4) }],
      ["router", "receiver", { tone: jammed ? "active" : "base", flow: jammed ? 0 : Math.min(2, cwnd / 4) }],
    ],
    [...windowSlots("cwnd", SLOTS_ORIGIN, makeCwndSlots(cwnd, ssthresh, phase)), ...packets],
  );
}

const steps: Step[] = [
  {
    title: "RWND alone can flood the network",
    text: "Even if the receiver advertises a huge RWND of 64 segments, a shared router along the path might only hold 10 segments before its buffer overflows.",
    scene: drawScene(12, 8, "loss", [
      packetAt("drop-0", "router", "sender", leftOf(ROUTER, 0, 1.3), "drop", { lost: true }),
    ]),
    counters: counters({ RWND: "64 MSS", "Router cap": "10 MSS", Result: "Queue drop" }),
  },
  {
    title: "Slow Start begins cautiously",
    text: "Sender starts with cwnd = 1 MSS (or IW=10 in modern Linux, shown as 1 here) and ssthresh = 8 MSS. It sends 1 segment and waits to probe the path safely.",
    scene: drawScene(1, 8, "slow-start", [
      packetAt("p1", "receiver", "sender", leftOf(RECEIVER, 0, 1.3), "1 MSS", { tone: "active" }),
    ]),
    counters: counters({ cwnd: "1 MSS", ssthresh: "8 MSS", Phase: "Slow Start" }),
    lines: [0, 1],
  },
  {
    title: "Slow Start doubles every RTT",
    text: "Each ACK in Slow Start increments cwnd by 1 MSS. After 1 becomes 2, then 4, one more clean round trip doubles cwnd to 8 MSS—exponential growth.",
    callout: { kind: "idea", text: "Slow Start isn't slow—it doubles every RTT until hitting ssthresh." },
    scene: drawScene(4, 8, "slow-start", [
      packetAt("p4", "router", "sender", leftOf(ROUTER, 0, 1.3), "4 MSS", { tone: "active" }),
      packetAt("a4", "sender", "receiver", rightOf(SENDER, 0, 1.3), "4 ACK", { tone: "done" }),
    ]),
    counters: counters({ cwnd: "4 MSS", ssthresh: "8 MSS", "Next RTT": "8 MSS" }),
    lines: [1, 2],
  },
  {
    title: "Reaching ssthresh triggers AIMD",
    text: "Once cwnd reaches ssthresh = 8 MSS, doubling again to 16 would overwhelm the bottleneck. TCP exits Slow Start and enters Congestion Avoidance.",
    scene: drawScene(8, 8, "aimd", [
      packetAt("p8", "receiver", "router", leftOf(RECEIVER, 0, 1.3), "8 MSS", { tone: "done" }),
    ]),
    counters: counters({ cwnd: "8 MSS", ssthresh: "8 MSS", Phase: "AIMD" }),
    lines: [3],
  },
  {
    title: "Additive Increase (+1 MSS per RTT)",
    text: "In Congestion Avoidance, cwnd adds roughly 1/cwnd per ACK, growing by just +1 MSS per full round trip: 8 -> 9 -> 10. It probes gently for spare bandwidth.",
    scene: drawScene(10, 8, "aimd", [
      packetAt("p10", "receiver", "router", leftOf(ROUTER, 0, 1.3), "10 MSS", { tone: "done" }),
    ]),
    counters: counters({ cwnd: "10 MSS", ssthresh: "8 MSS", Growth: "+1 / RTT" }),
    lines: [3, 4],
  },
  {
    title: "Buffer overflow causes packet loss",
    text: "Probing reaches cwnd = 11 MSS, exceeding the bottleneck capacity of 10 MSS. The router drops a packet, and 3 duplicate ACKs alert the sender.",
    callout: { kind: "watch-out", text: "Loss-based TCP must cause packet loss to discover the bottleneck limit." },
    scene: drawScene(11, 8, "loss", [
      packetAt("drop-1", "router", "sender", leftOf(ROUTER, 0, 1.3), "drop", { lost: true }),
    ]),
    counters: counters({ cwnd: "11 MSS", "Router cap": "10 MSS", Event: "Loss!" }),
    lines: [5],
  },
  {
    title: "Multiplicative Decrease cuts cwnd in half",
    text: "On 3 duplicate ACKs, TCP sets ssthresh = cwnd / 2 (6 MSS) and cuts cwnd = 6 MSS, then resumes +1/RTT growth—forming the sawtooth. A timeout cuts cwnd all the way to 1.",
    callout: { kind: "cost", text: "Each sawtooth drop adds latency spikes and temporary throughput dips." },
    scene: drawScene(6, 6, "aimd", [
      packetAt("p6", "receiver", "router", leftOf(RECEIVER, 0, 1.3), "6 MSS", { tone: "done" }),
    ]),
    counters: counters({ cwnd: "6 MSS", ssthresh: "6 MSS", Phase: "AIMD cut" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "TCP uses Slow Start (×2 per RTT) to find capacity fast, then AIMD (+1 per RTT, ×0.5 on loss) to share bottlenecks fairly without collapsing the network.",
    scene: drawScene(8, 6, "aimd"),
    counters: counters({ "Slow Start": "×2 / RTT", AIMD: "+1 / ×0.5", Effective: "min(cwnd, rwnd)" }),
  },
];

export function simulateCongestion(ssthresh: number, capacity: number): CongestionState[] {
  const trace: CongestionState[] = [];
  let cwnd = 1;
  let thresh = ssthresh;
  for (let rtt = 0; rtt < 10; rtt++) {
    if (cwnd > capacity) {
      trace.push({ rtt, cwnd, ssthresh: thresh, phase: "loss", capacity });
      thresh = Math.max(2, Math.floor(cwnd / 2));
      cwnd = thresh;
      continue;
    }
    const phase: Phase = cwnd < thresh ? "slow-start" : "aimd";
    trace.push({ rtt, cwnd, ssthresh: thresh, phase, capacity });
    cwnd = phase === "slow-start" ? Math.min(cwnd * 2, thresh) : cwnd + 1;
  }
  return trace;
}

export const build: BuildSteps = (values) => {
  const ssthresh = readNumber(values.ssthresh, "Initial ssthresh (MSS)", 2, 10);
  const capacity = readNumber(values.cap, "Bottleneck capacity (MSS)", 4, 11);
  if (typeof ssthresh === "string") return { error: ssthresh };
  if (typeof capacity === "string") return { error: capacity };

  const trace = simulateCongestion(ssthresh, capacity);
  const firstLoss = trace.find((s) => s.phase === "loss");
  const afterLoss = firstLoss ? trace[trace.indexOf(firstLoss) + 1] : undefined;
  const aimdStart = trace.find((s) => s.phase === "aimd");

  const picked = [
    trace[0],
    ...(aimdStart ? [aimdStart] : []),
    ...(firstLoss ? [firstLoss] : []),
    ...(afterLoss ? [afterLoss] : [trace.at(-1)!]),
  ];

  return {
    steps: picked.map((s): Step => ({
      title:
        s.phase === "loss"
          ? `RTT ${s.rtt}: Loss at cwnd ${s.cwnd}`
          : s.phase === "slow-start"
            ? `RTT ${s.rtt}: Slow Start cwnd = ${s.cwnd}`
            : `RTT ${s.rtt}: AIMD cwnd = ${s.cwnd}`,
      text:
        s.phase === "loss"
          ? `cwnd = ${s.cwnd} exceeds bottleneck capacity ${s.capacity} MSS. A packet drops, cutting ssthresh and cwnd to ${Math.max(2, Math.floor(s.cwnd / 2))}.`
          : s.phase === "slow-start"
            ? `In Slow Start, cwnd = ${s.cwnd} is below ssthresh = ${s.ssthresh}, so it doubles toward ${Math.min(s.cwnd * 2, s.ssthresh)}.`
            : `In AIMD (cwnd = ${s.cwnd}, ssthresh = ${s.ssthresh}), cwnd grows linearly by +1 MSS per RTT.`,
      scene: drawScene(Math.min(MAX_SLOTS, s.cwnd), s.ssthresh, s.phase),
      counters: counters({ RTT: s.rtt, cwnd: `${s.cwnd} MSS`, ssthresh: `${s.ssthresh} MSS` }),
      lines: s.phase === "loss" ? [5, 6] : s.phase === "slow-start" ? [1, 2] : [3, 4],
    })),
  };
};

export const live: Live<CongestionState> = {
  machines: [
    { id: "router", name: "bottleneck link" },
    { id: "receiver", name: "receiver" },
  ],
  every: 1,
  start: { rtt: 0, cwnd: 1, ssthresh: 8, phase: "slow-start", capacity: 10 },
  next(state, [routerUp, receiverUp]) {
    const rtt = state.rtt + 1;
    if (!routerUp || !receiverUp) {
      return { rtt, cwnd: 1, ssthresh: Math.max(2, Math.floor(state.cwnd / 2)), phase: "loss", capacity: state.capacity };
    }
    if (state.cwnd > state.capacity) {
      const nextThresh = Math.max(2, Math.floor(state.cwnd / 2));
      return { rtt, cwnd: nextThresh, ssthresh: nextThresh, phase: "aimd", capacity: state.capacity };
    }
    if (state.cwnd < state.ssthresh) {
      const nextCwnd = Math.min(state.cwnd * 2, state.ssthresh);
      const nextPhase: Phase = nextCwnd > state.capacity ? "loss" : nextCwnd < state.ssthresh ? "slow-start" : "aimd";
      return { rtt, cwnd: nextCwnd, ssthresh: state.ssthresh, phase: nextPhase, capacity: state.capacity };
    }
    const nextCwnd = Math.min(MAX_SLOTS, state.cwnd + 1);
    return { rtt, cwnd: nextCwnd, ssthresh: state.ssthresh, phase: nextCwnd > state.capacity ? "loss" : "aimd", capacity: state.capacity };
  },
  show(state, [routerUp, receiverUp]) {
    const down = !routerUp || !receiverUp;
    const title = down
      ? "Link down: timeout drops cwnd to 1"
      : state.phase === "loss"
        ? `Overflow at ${state.cwnd} MSS: cut window`
        : state.phase === "slow-start"
          ? `Slow Start doubling (${state.cwnd} MSS)`
          : `AIMD linear probe (${state.cwnd} MSS)`;
    const text = down
      ? "With the link interrupted, ACKs stop arriving. Retransmission timeout resets cwnd to 1 MSS and halves ssthresh."
      : state.phase === "loss"
        ? `cwnd reached ${state.cwnd} MSS above bottleneck ${state.capacity}. Loss halves cwnd and sets a new ssthresh.`
        : state.phase === "slow-start"
          ? `cwnd is ${state.cwnd} MSS (< ssthresh ${state.ssthresh}). Every clean RTT doubles the window.`
          : `cwnd is ${state.cwnd} MSS (>= ssthresh ${state.ssthresh}). TCP adds +1 MSS per RTT until loss.`;
    return {
      title,
      text,
      scene: drawScene(Math.min(MAX_SLOTS, state.cwnd), state.ssthresh, state.phase, [], {
        routerDown: !routerUp,
        receiverDown: !receiverUp,
      }),
      counters: counters({ cwnd: `${state.cwnd} MSS`, ssthresh: `${state.ssthresh} MSS`, Phase: down ? "Timeout" : state.phase }),
      lines: down || state.phase === "loss" ? [5, 6] : state.phase === "slow-start" ? [1, 2] : [3, 4],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "tcp-slow-start-and-aimd",
  title: "TCP Slow Start & AIMD Congestion",
  seoTitle: "TCP Slow Start & AIMD Congestion Control Explained",
  description:
    "Watch TCP cwnd double in Slow Start until ssthresh, grow +1 per RTT in AIMD, and cut in half on packet loss to form the sawtooth.",
  intro:
    "TCP never knows the bottleneck bandwidth ahead of time. It starts with a small congestion window (cwnd), doubles exponentially in Slow Start until ssthresh, and then uses Additive Increase Multiplicative Decrease (AIMD) to probe safely and share links fairly.",
  code: [
    "cwnd = 1; ssthresh = 8",
    "if cwnd < ssthresh:         // Slow Start",
    "  on ack: cwnd += 1         // x2 per RTT",
    "else:                       // AIMD",
    "  on ack: cwnd += 1 / cwnd  // +1 per RTT",
    "on 3_dup_acks: cwnd = ssthresh = cwnd / 2",
    "on timeout:    ssthresh = cwnd / 2; cwnd = 1",
  ],
  steps,
  live: true,
  input: [
    { name: "ssthresh", label: "Initial ssthresh in MSS (2 to 10)", value: "8" },
    { name: "cap", label: "Bottleneck capacity in MSS (4 to 11)", value: "10" },
  ],
  questions: [
    {
      after: "Slow Start doubles every RTT",
      ask: "Why does Slow Start double cwnd every RTT?",
      options: ["Each delivered packet triggers an ACK that adds +1 MSS to cwnd", "Routers tell the sender to double", "The receiver doubles RWND each packet"],
      answer: 0,
      why: "Sending N segments yields N ACKs, and adding 1 MSS per ACK turns N into 2N in one RTT.",
    },
    {
      after: "Buffer overflow causes packet loss",
      ask: "How do 3 duplicate ACKs differ from a retransmission timeout in AIMD?",
      options: ["3 dup ACKs cut cwnd in half; timeout drops cwnd to 1 MSS", "Timeout doubles cwnd; 3 dup ACKs close the socket", "There is no difference"],
      answer: 0,
      why: "Duplicate ACKs prove packets are still flowing, so TCP halves cwnd; a timeout means silence, resetting cwnd to 1.",
    },
  ],
  notes: [
    {
      title: "Why AIMD converges to fairness",
      paragraphs: [
        "When two flows share one bottleneck, adding +1 increases both equally, while multiplying by 0.5 cuts the larger flow by more absolute bandwidth. Over repeated cycles, both flows converge to an equal 50/50 share.",
      ],
    },
    {
      title: "Initial Window (IW10)",
      paragraphs: [
        "Classic TCP started at cwnd = 1 MSS, costing extra round trips for small web pages. Modern stacks (RFC 6928) start at IW = 10 MSS (~14.6 KB) so short responses finish in a single round trip.",
      ],
    },
    {
      title: "The limit of loss-based AIMD",
      list: [
        "On fast long-distance links (e.g., 10 Gbps, 100 ms RTT), +1 MSS per RTT takes tens of thousands of RTTs to recover after one random loss.",
        "Waiting for packet loss forces router queues to fill first, causing bufferbloat latency spikes.",
      ],
    },
  ],
  keywords: ["tcp slow start", "aimd", "cwnd", "ssthresh", "congestion control", "congestion avoidance", "tcp sawtooth", "iw10"],
  related: [
    { path: "/networking/tcp-sliding-window", why: "Understand RWND flow control, which acts as the ceiling min(cwnd, rwnd)." },
    { path: "/networking/tcp-cubic-and-bbr", why: "See how CUBIC and BBR scale to high-BDP links without Reno's slow +1 climb." },
    { path: "/networking/bufferbloat-and-fq-codel", why: "Explore why filling router queues to trigger loss hurts latency." },
  ],
};
