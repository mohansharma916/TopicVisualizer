import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber, thousands } from "../kit";
import { leftOf, packetAt, topology, windowSlots, type Place } from "../networking";

const SENDER: Place = [-8, 3];
const ROUTER: Place = [0, 3];
const RECEIVER: Place = [8, 3];
const SLOTS_ORIGIN: [number, number] = [-6, 11.5];
const TOTAL_SLOTS = 10; // 0..4 = pipe (BDP), 5..9 = router buffer queue

export type BbrPhase = "cubic-fill" | "cubic-drop" | "bbr-startup" | "bbr-drain" | "bbr-probebw" | "bbr-probertt";

export type BbrState = {
  tick: number;
  inflight: number; // in 100 KB units, up to 10
  phase: BbrPhase;
};

function makePipeSlots(inflight: number, bdpUnits: number) {
  return Array.from({ length: TOTAL_SLOTS }, (_, i) => {
    const isQueue = i >= bdpUnits;
    const filled = i < inflight;
    const tone: Tone = !filled ? "muted" : isQueue ? "active" : "done";
    const height = !filled ? 0.2 : isQueue ? 0.58 : 0.44;
    const text = isQueue ? `Q${i - bdpUnits + 1}` : `P${i + 1}`;
    return { text, tone, height, pulse: filled && isQueue && i === TOTAL_SLOTS - 1 };
  });
}

function drawScene(
  inflight: number,
  bdpUnits: number,
  phase: BbrPhase,
  packets: Entity[] = [],
  { routerDown = false, receiverDown = false }: { routerDown?: boolean; receiverDown?: boolean } = {},
): Scene {
  const queueDepth = Math.max(0, inflight - bdpUnits);
  const congested = queueDepth >= 4 || routerDown || receiverDown;
  return topology(
    [
      { id: "sender", piece: "server", place: SENDER, name: "sender" },
      {
        id: "router",
        piece: "router",
        place: ROUTER,
        name: routerDown ? "bottleneck (down)" : `router queue: ${queueDepth * 100}K`,
        down: routerDown,
        pulse: congested && !routerDown,
        tone: congested ? "active" : queueDepth === 0 ? "done" : undefined,
      },
      { id: "receiver", piece: "server", place: RECEIVER, name: "receiver", down: receiverDown },
    ],
    [
      ["sender", "router", { tone: congested ? "active" : "done", flow: routerDown || receiverDown ? 0 : Math.min(2, inflight / 4) }],
      ["router", "receiver", { tone: congested ? "active" : "done", flow: routerDown || receiverDown ? 0 : Math.min(2, Math.min(inflight, bdpUnits) / 3) }],
    ],
    [...windowSlots("pipe", SLOTS_ORIGIN, makePipeSlots(inflight, bdpUnits)), ...packets],
  );
}

const steps: Step[] = [
  {
    title: "The Bandwidth-Delay Product (BDP)",
    text: "A 100 Mbps link with 40 ms minimum RTT holds 100 Mbps × 40 ms = 500 KB in flight (slots P1–P5). That is the exact pipe capacity—no router queue needed.",
    scene: drawScene(5, 5, "bbr-probebw"),
    counters: counters({ BtlBw: "100 Mbps", RTprop: "40 ms", BDP: "500 KB" }),
    lines: [4, 5],
  },
  {
    title: "CUBIC climbs with a cubic curve",
    text: "Linux's default CUBIC replaces AIMD's slow +1 crawl with a cubic curve W(t) = C(t - K)^3 + Wmax. It rises fast toward Wmax, flattens to linger near capacity, then probes aggressively past it.",
    callout: { kind: "idea", text: "CUBIC's window depends on time since loss, not RTT—keeping fast long-haul pipes busy." },
    scene: drawScene(7, 5, "cubic-fill", [
      packetAt("c1", "router", "sender", leftOf(ROUTER, 0, 1.3), "700K", { tone: "active" }),
    ]),
    counters: counters({ Inflight: "700 KB", Pipe: "500 KB", "Queue delay": "+16 ms" }),
    lines: [0, 1],
  },
  {
    title: "Loss-based TCP fills the router buffer",
    text: "Because CUBIC only slows down on packet loss, it keeps filling queue slots Q1–Q5 until the router drops a packet at 1,000 KB—adding 40 ms of extra bufferbloat delay!",
    callout: { kind: "watch-out", text: "Full throughput with CUBIC often means 100% full bottleneck queues and doubled RTT." },
    scene: drawScene(10, 5, "cubic-drop", [
      packetAt("drop-q", "router", "sender", leftOf(ROUTER, 0, 1.3), "drop", { lost: true }),
    ]),
    counters: counters({ Inflight: "1,000 KB", "Queue delay": "+40 ms", Event: "Drop!" }),
    lines: [2],
  },
  {
    title: "CUBIC cuts by 30% on loss (β = 0.7)",
    text: "When loss hits at Wmax = 1,000 KB, CUBIC cuts cwnd by 30% to 700 KB (gentler than Reno's 50% cut) and climbs along the cubic curve back toward 1,000 KB.",
    scene: drawScene(7, 5, "cubic-fill"),
    counters: counters({ Wmax: "1,000 KB", "After cut": "700 KB", "Queue delay": "+16 ms" }),
    lines: [2],
  },
  {
    title: "BBR models BtlBw and RTprop instead",
    text: "Google's BBR ignores packet loss as a queue signal. It tracks the highest recent delivery rate (BtlBw = 100 Mbps) and lowest RTT (RTprop = 40 ms) to compute the true BDP.",
    callout: { kind: "idea", text: "BBR operates at Kleinrock's optimal point: max bandwidth with minimum queue delay." },
    scene: drawScene(5, 5, "bbr-startup", [
      packetAt("bbr-s", "receiver", "router", leftOf(RECEIVER, 0, 1.3), "100M", { tone: "done" }),
    ]),
    counters: counters({ BtlBw: "100 Mbps", RTprop: "40 ms", "Target BDP": "500 KB" }),
    lines: [3, 4],
  },
  {
    title: "Startup, Drain, and ProbeBW pacing",
    text: "BBR Startup doubles pacing rate to find BtlBw, Drain clears the temporary queue it created, and ProbeBW paces smoothly at 1.0× BtlBw with brief 1.25×/0.75× probes.",
    scene: drawScene(5, 5, "bbr-probebw", [
      packetAt("bbr-p", "router", "sender", leftOf(ROUTER, 0, 1.3), "paced", { tone: "done" }),
    ]),
    counters: counters({ Inflight: "500 KB", "Router queue": "0 KB", RTT: "40 ms" }),
    lines: [5, 6],
  },
  {
    title: "ProbeRTT refreshes the baseline RTT",
    text: "Every 10 seconds, BBR briefly drops inflight to 4 packets for ~200 ms so any leftover queue drains completely and it can re-measure true RTprop.",
    callout: { kind: "cost", text: "BBR vs CUBIC on shared shallow buffers can starve CUBIC if BBR overestimates BtlBw." },
    scene: drawScene(2, 5, "bbr-probertt"),
    counters: counters({ Phase: "ProbeRTT", Inflight: "200 KB", "Measured RTT": "40 ms" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "CUBIC accelerates window recovery with a cubic curve, but still fills buffers until loss. BBR estimates BtlBw and RTprop to pace at the exact BDP—maximizing throughput while keeping queues near zero.",
    scene: drawScene(5, 5, "bbr-probebw"),
    counters: counters({ CUBIC: "Loss-based", BBR: "BDP pacing", Gain: "Low RTT" }),
  },
];

export const bdpKb = (btlbwMbps: number, rtpropMs: number) => Math.round((btlbwMbps * rtpropMs) / 8);

export const build: BuildSteps = (values) => {
  const btlbw = readNumber(values.btlbw, "Bottleneck bandwidth (Mbps)", 10, 1000);
  const rtprop = readNumber(values.rtprop, "Minimum RTT (ms)", 10, 200);
  const buffer = readNumber(values.buffer, "Router buffer (KB)", 100, 2000);
  if (typeof btlbw === "string") return { error: btlbw };
  if (typeof rtprop === "string") return { error: rtprop };
  if (typeof buffer === "string") return { error: buffer };

  const bdp = bdpKb(btlbw, rtprop);
  const queueDelayMs = Math.round((buffer * 8) / btlbw);
  const pipeUnits = Math.max(2, Math.min(6, Math.round(bdp / 100)));
  const fullQueueUnits = TOTAL_SLOTS;

  return {
    steps: [
      {
        title: `Pipe BDP = ${thousands(bdp)} KB`,
        text: `At ${btlbw} Mbps and ${rtprop} ms RTprop, the network pipe holds ${thousands(bdp)} KB in flight. Filling beyond this queues in router memory.`,
        scene: drawScene(pipeUnits, pipeUnits, "bbr-probebw"),
        counters: counters({ BtlBw: `${btlbw} Mbps`, RTprop: `${rtprop} ms`, BDP: `${thousands(bdp)} KB` }),
        lines: [3, 4],
      },
      {
        title: `CUBIC fills ${thousands(buffer)} KB buffer (+${queueDelayMs} ms)`,
        text: `CUBIC pushes inflight to ${thousands(bdp + buffer)} KB until loss, inflating RTT from ${rtprop} ms to ${rtprop + queueDelayMs} ms.`,
        scene: drawScene(fullQueueUnits, pipeUnits, "cubic-drop", [
          packetAt("b-drop", "router", "sender", leftOf(ROUTER, 0, 1.3), "drop", { lost: true }),
        ]),
        counters: counters({ "CUBIC inflight": `${thousands(bdp + buffer)} KB`, "Total RTT": `${rtprop + queueDelayMs} ms` }),
        lines: [0, 1, 2],
      },
      {
        title: `BBR paces at ${thousands(bdp)} KB (${rtprop} ms)`,
        text: `BBR paces at ${btlbw} Mbps and targets ~${thousands(bdp)} KB in flight, delivering full bandwidth with ~0 ms queuing delay.`,
        scene: drawScene(pipeUnits, pipeUnits, "bbr-probebw", [
          packetAt("b-pace", "receiver", "router", leftOf(RECEIVER, 0, 1.3), `${btlbw}M`, { tone: "done" }),
        ]),
        counters: counters({ "BBR inflight": `${thousands(bdp)} KB`, "Total RTT": `${rtprop} ms` }),
        lines: [5, 6],
      },
    ],
  };
};

const cycle: { phase: BbrPhase; inflight: number }[] = [
  { phase: "bbr-startup", inflight: 2 },
  { phase: "bbr-startup", inflight: 4 },
  { phase: "bbr-startup", inflight: 8 },
  { phase: "bbr-drain", inflight: 6 },
  { phase: "bbr-probebw", inflight: 5 },
  { phase: "bbr-probebw", inflight: 6 },
  { phase: "bbr-probebw", inflight: 4 },
  { phase: "bbr-probertt", inflight: 2 },
];

export const live: Live<BbrState> = {
  machines: [
    { id: "router", name: "bottleneck queue" },
    { id: "receiver", name: "receiver" },
  ],
  every: 1,
  start: { tick: 0, inflight: 2, phase: "bbr-startup" },
  next(state, [routerUp, receiverUp]) {
    const tick = state.tick + 1;
    if (!routerUp || !receiverUp) {
      return { tick, inflight: 1, phase: "cubic-drop" };
    }
    const entry = cycle[tick % cycle.length];
    return { tick, inflight: entry.inflight, phase: entry.phase };
  },
  show(state, [routerUp, receiverUp]) {
    const down = !routerUp || !receiverUp;
    const labels: Record<BbrPhase, { title: string; text: string; lines: number[] }> = {
      "bbr-startup": {
        title: `BBR Startup: probing (${state.inflight * 100} KB)`,
        text: "Startup doubles sending pace to discover bottleneck bandwidth BtlBw quickly.",
        lines: [3, 4, 5],
      },
      "bbr-drain": {
        title: "BBR Drain: clearing excess queue",
        text: "After Startup overshoots into the router buffer, Drain slows pacing to empty the queue back down to BDP.",
        lines: [5],
      },
      "bbr-probebw": {
        title: `BBR ProbeBW: pacing at BDP (${state.inflight * 100} KB)`,
        text: "ProbeBW paces smoothly near 1.0x BtlBw with small 1.25x/0.75x ripples to track capacity changes.",
        lines: [5, 6],
      },
      "bbr-probertt": {
        title: "BBR ProbeRTT: checking baseline RTT",
        text: "Inflight dips briefly so any hidden queue drains and BBR confirms true RTprop.",
        lines: [7],
      },
      "cubic-fill": {
        title: "Queue filling above BDP",
        text: "Packets above slot P5 sit in router memory waiting to be transmitted.",
        lines: [0, 1],
      },
      "cubic-drop": {
        title: "Path interrupted: pacing paused",
        text: "With the link or receiver down, delivery rate drops to zero and inflight drains.",
        lines: [2],
      },
    };
    const info = down ? labels["cubic-drop"] : labels[state.phase];
    return {
      title: info.title,
      text: info.text,
      scene: drawScene(state.inflight, 5, state.phase, [], { routerDown: !routerUp, receiverDown: !receiverUp }),
      counters: counters({ Inflight: `${state.inflight * 100} KB`, BDP: "500 KB", Queue: `${Math.max(0, state.inflight - 5) * 100} KB` }),
      lines: info.lines,
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "tcp-cubic-and-bbr",
  title: "TCP CUBIC vs BBR Bottleneck BDP",
  seoTitle: "TCP CUBIC vs BBR: Loss Curves vs BDP Pacing",
  description:
    "Compare loss-based TCP CUBIC's cubic window and bufferbloat against BBR's BtlBw and RTprop pacing at the exact Bandwidth-Delay Product.",
  intro:
    "TCP CUBIC scales to fast networks using a cubic growth curve, but because it reacts only to packet loss, it still fills router buffers and inflates latency. BBR models bottleneck bandwidth (BtlBw) and minimum RTT (RTprop) to pace packets right at the Bandwidth-Delay Product.",
  code: [
    "t = now - last_loss_time",
    "cwnd = C * (t - K)^3 + Wmax   // CUBIC curve",
    "on loss: Wmax = cwnd; cwnd *= 0.7",
    "BtlBw = max(delivery_rate, last_10_rtts)",
    "RTprop = min(rtt, last_10_sec)",
    "BDP = BtlBw * RTprop",
    "ProbeBW: pace at gain * BtlBw  // gain ~ 1.0",
    "ProbeRTT: cap inflight = 4 pkts for 200 ms",
  ],
  steps,
  live: true,
  input: [
    { name: "btlbw", label: "Bottleneck Mbps (10 to 1000)", value: "100" },
    { name: "rtprop", label: "Minimum RTT in ms (10 to 200)", value: "40" },
    { name: "buffer", label: "Router buffer in KB (100 to 2000)", value: "500" },
  ],
  questions: [
    {
      after: "Loss-based TCP fills the router buffer",
      ask: "Why does CUBIC keep pushing packets after the physical pipe (BDP) is already full?",
      options: [
        "It uses packet loss as its stop signal, so it fills the router queue until a drop happens",
        "It cannot read ACK numbers",
        "It ignores the receiver's RWND",
      ],
      answer: 0,
      why: "Any loss-based congestion controller must overflow the bottleneck buffer to learn that capacity was exceeded.",
    },
    {
      after: "ProbeRTT refreshes the baseline RTT",
      ask: "Why does BBR briefly reduce inflight packets during ProbeRTT?",
      options: [
        "To let any standing queue drain so it can measure true propagation RTprop",
        "To renegotiate TLS keys",
        "To reset sequence numbers to zero",
      ],
      answer: 0,
      why: "Measured RTT equals propagation delay plus queuing delay; draining the queue reveals the true minimum RTprop.",
    },
  ],
  notes: [
    {
      title: "Why CUBIC replaced TCP Reno",
      paragraphs: [
        "Reno's +1 MSS per RTT increase stalls on high-BDP paths (such as 10 Gbps across an ocean). CUBIC computes cwnd from elapsed time since the last loss event, staying fair across mixed RTTs while recovering much faster.",
      ],
    },
    {
      title: "BBR's four state-machine phases",
      list: [
        "Startup: exponential pacing increase (gain 2.89×) until delivery rate stops growing.",
        "Drain: slow pacing to drain the queue created during Startup down to 1× BDP.",
        "ProbeBW: steady state cycling pacing gain (e.g. 1.25×, 0.75×, then 1.0×) to detect new bandwidth.",
        "ProbeRTT: periodic 200 ms dip to 4 packets every ~10 seconds to update RTprop.",
      ],
    },
    {
      title: "BBRv1 vs BBRv2/v3",
      paragraphs: [
        "Early BBRv1 ignored packet loss completely, causing high retransmission rates on shallow buffers. BBRv2 and BBRv3 added loss and ECN awareness so BBR coexists fairly with CUBIC without starving competing flows.",
      ],
    },
  ],
  keywords: ["tcp cubic", "bbr", "bandwidth delay product", "bdp", "btlbw", "rtprop", "pacing", "bufferbloat"],
  related: [
    { path: "/networking/tcp-slow-start-and-aimd", why: "Compare AIMD's linear sawtooth against CUBIC's curve and BBR pacing." },
    { path: "/networking/bufferbloat-and-fq-codel", why: "Learn how active queue management fixes bufferbloat in routers." },
    { path: "/networking/quic-protocol", why: "See how QUIC implements BBR and CUBIC cleanly in user space." },
  ],
};
