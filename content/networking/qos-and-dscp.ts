import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, ruleTable, topology, windowSlots, type Place } from "../networking";

const VOICE: Place = [-8, 1.8];
const BULK: Place = [-8, 7.6];
const ROUTER: Place = [0, 4.5];
const WAN: Place = [8, 4.5];
const FG_ORIGIN: [number, number] = [-4.8, 11.5];

type SlotSpec = { text: string; tone: Tone; height: number; pulse?: boolean };

type DrawOpts = {
  voiceDown?: boolean;
  bulkDown?: boolean;
  routerPulse?: boolean;
  voiceTone?: Tone;
  bulkTone?: Tone;
  wanTone?: Tone;
};

function drawScene(
  foreground: Entity[],
  packets: Entity[] = [],
  {
    voiceDown = false,
    bulkDown = false,
    routerPulse = false,
    voiceTone,
    bulkTone,
    wanTone = "base",
  }: DrawOpts = {},
): Scene {
  return topology(
    [
      { id: "voice", piece: "phone", place: VOICE, name: voiceDown ? "voice idle" : "voice (EF)", down: voiceDown },
      { id: "bulk", piece: "server", place: BULK, name: bulkDown ? "bulk idle" : "bulk (BE)", down: bulkDown },
      {
        id: "router",
        piece: "router",
        place: ROUTER,
        name: "QoS scheduler",
        pulse: routerPulse,
        tone: routerPulse ? "active" : undefined,
      },
      { id: "wan", piece: "gate", place: WAN, name: "WAN uplink" },
    ],
    [
      ["voice", "router", { tone: voiceDown ? "muted" : voiceTone ?? "done", flow: voiceDown ? 0 : 1 }],
      ["bulk", "router", { tone: bulkDown ? "muted" : bulkTone ?? "base", flow: bulkDown ? 0 : 1 }],
      ["router", "wan", { tone: wanTone, flow: voiceDown && bulkDown ? 0 : 1 }],
    ],
    [...foreground, ...packets],
  );
}

const slots = (items: SlotSpec[]) => windowSlots("qos", FG_ORIGIN, items);

const dscpTable = ruleTable("dscp", [-3.8, 11.5], [
  { id: "hdr", cells: ["Class", "DSCP", "Use Case", "Queue"], tone: "muted" },
  { id: "ef", cells: ["EF", "46", "VoIP / Audio", "Strict LLQ"], tone: "done" },
  { id: "af", cells: ["AF41", "34", "Video Call", "WFQ 50%"], tone: "base" },
  { id: "be", cells: ["BE", "0", "Bulk / Web", "Best Effort"], tone: "active" },
]);

const steps: Step[] = [
  {
    title: "FIFO treats tiny voice calls like backups",
    text: "Without Quality of Service (QoS), a router puts 80-byte VoIP audio behind 1,500-byte cloud backup packets in one FIFO line—causing jitter spikes and robotic audio.",
    scene: drawScene(
      slots([
        { text: "BE1", tone: "active", height: 0.7 },
        { text: "BE2", tone: "active", height: 0.7 },
        { text: "BE3", tone: "active", height: 0.7 },
        { text: "EF!", tone: "active", height: 0.3, pulse: true },
      ]),
      [packetAt("fifo-j", "wan", "router", leftOf(WAN, 0, 1.3), "45ms jitter", { tone: "active" })],
      { routerPulse: true, bulkTone: "active", wanTone: "active" },
    ),
    counters: counters({ Mode: "Plain FIFO", "Voice wait": "45 ms+", Call: "Choppy" }),
  },
  {
    title: "IP headers carry a 6-bit DSCP mark",
    text: "The upper 6 bits of the IPv4 Type-of-Service byte (or IPv6 Traffic Class) store a Differentiated Services Code Point (DSCP, 0–63), telling routers each packet's priority class.",
    callout: { kind: "idea", text: "The remaining 2 bits of the byte carry Explicit Congestion Notification (ECN)." },
    scene: drawScene(
      slots([
        { text: "DSCP 46", tone: "done", height: 0.65 },
        { text: "DSCP 34", tone: "base", height: 0.5 },
        { text: "DSCP 18", tone: "base", height: 0.42 },
        { text: "DSCP 0", tone: "muted", height: 0.28 },
      ]),
      [packetAt("mark", "router", "voice", leftOf(ROUTER, 0, 1.3), "EF 46", { tone: "done" })],
      { wanTone: "done" },
    ),
    counters: counters({ Field: "6-bit DSCP", Range: "0 to 63", ECN: "2 bits" }),
    lines: [0],
  },
  {
    title: "EF and AF classes separate traffic tiers",
    text: "Expedited Forwarding (EF = 46) marks low-jitter voice. Assured Forwarding (AF41 = 34, AF21 = 18) marks video and business apps, while Default Best Effort (BE = 0) carries bulk traffic.",
    scene: drawScene(dscpTable, [
      packetAt("ef-in", "router", "voice", leftOf(ROUTER, 0, 1.3), "EF 46", { tone: "done" }),
      packetAt("be-in", "router", "bulk", leftOf(ROUTER, 0, 1.3), "BE 0", { tone: "active" }),
    ]),
    counters: counters({ Voice: "EF (46)", Video: "AF41 (34)", Bulk: "BE (0)" }),
    lines: [1],
  },
  {
    title: "Strict priority LLQ serves EF voice first",
    text: "Low Latency Queuing (LLQ) checks the EF queue before anything else. Even if BE is full, the next voice packet jumps straight to the wire with < 2 ms delay.",
    callout: { kind: "idea", text: "Cap strict priority (e.g., max 20% of link) so runaway EF floods cannot starve routing protocols." },
    scene: drawScene(
      slots([
        { text: "EF1", tone: "done", height: 0.72 },
        { text: "EF2", tone: "done", height: 0.72 },
        { text: "BE1", tone: "base", height: 0.36 },
        { text: "BE2", tone: "base", height: 0.36 },
      ]),
      [packetAt("llq-go", "wan", "router", leftOf(WAN, 0, 1.3), "EF first!", { tone: "done" })],
      { wanTone: "done" },
    ),
    counters: counters({ "EF queue": "Strict #1", "Voice jitter": "< 2 ms" }),
    lines: [2, 3],
  },
  {
    title: "WFQ shares remaining link fairly",
    text: "After EF empties, Weighted Fair Queuing (WFQ) rotates across AF and BE queues by weight—say 50% AF41, 30% AF21, 20% BE—so backups keep moving without starving video.",
    scene: drawScene(
      slots([
        { text: "AF41 50%", tone: "done", height: 0.6 },
        { text: "AF41", tone: "done", height: 0.6 },
        { text: "AF21 30%", tone: "base", height: 0.45 },
        { text: "BE 20%", tone: "muted", height: 0.3 },
      ]),
      [packetAt("wfq", "wan", "router", leftOf(WAN, 0, 1.3), "AF+BE", { tone: "base" })],
    ),
    counters: counters({ AF41: "50% share", AF21: "30% share", BE: "20% share" }),
    lines: [4],
  },
  {
    title: "Token bucket shapes and polices bursts",
    text: "A token bucket fills at the Committed Information Rate (CIR) up to burst size CBS. Packets spend tokens to leave: a shaper buffers excess bursts smoothly, while a policer drops them.",
    callout: { kind: "cost", text: "Policing causes spiky TCP drops; shaping smooths bursts into a queue at the cost of slight delay." },
    scene: drawScene(
      slots([
        { text: "T1 ok", tone: "done", height: 0.56 },
        { text: "T2 ok", tone: "done", height: 0.56 },
        { text: "T3 ok", tone: "done", height: 0.56 },
        { text: "0 tok!", tone: "active", height: 0.2, pulse: true },
      ]),
      [packetAt("shape", "wan", "router", leftOf(WAN, 0, 1.3), "CIR rate", { tone: "base" })],
      { bulkTone: "active" },
    ),
    counters: counters({ "Refill rate": "CIR", "Max burst": "CBS", Excess: "Shape / drop" }),
    lines: [5, 6],
  },
  {
    title: "Trust boundaries guard DSCP markings",
    text: "Never trust DSCP bits from untrusted laptops—any user could mark BitTorrent as EF 46. Edge switches remark untrusted traffic to BE 0, and public ISPs usually bleach DSCP at peering.",
    callout: { kind: "watch-out", text: "DSCP works inside enterprise LANs, MPLS WANs, and 5G cores, rarely across the open internet." },
    scene: drawScene(
      slots([
        { text: "Fake EF", tone: "active", height: 0.44, pulse: true },
        { text: "-> BE 0", tone: "muted", height: 0.28 },
        { text: "Trusted", tone: "done", height: 0.6 },
        { text: "-> EF 46", tone: "done", height: 0.6 },
      ]),
      [packetAt("bleach", "router", "bulk", leftOf(ROUTER, 0, 1.3), "re-mark 0", { tone: "active" })],
      { routerPulse: true },
    ),
    counters: counters({ Untrusted: "Reset to BE 0", Trusted: "Keep EF 46" }),
  },
  {
    title: "The whole idea",
    text: "QoS classifies packets with 6-bit DSCP marks, serves latency-sensitive EF traffic first via LLQ, shares the rest with WFQ, and enforces committed rates with token buckets.",
    scene: drawScene(
      slots([
        { text: "EF (46)", tone: "done", height: 0.72 },
        { text: "AF (34)", tone: "done", height: 0.54 },
        { text: "BE (0)", tone: "base", height: 0.36 },
        { text: "Tokens", tone: "done", height: 0.54 },
      ]),
      [packetAt("done-ef", "wan", "router", leftOf(WAN, 0, 1.3), "EF <2ms", { tone: "done" })],
      { wanTone: "done" },
    ),
    counters: counters({ Marking: "DSCP", Scheduler: "LLQ + WFQ", Rate: "Token Bucket" }),
  },
];

export const build: BuildSteps = (values) => {
  const cir = readNumber(values.cirMbps, "Committed rate (CIR Mbps)", 1, 500);
  const burst = readNumber(values.burstKb, "Burst size (CBS KB)", 4, 500);
  const offer = readNumber(values.offerMbps, "Incoming traffic Mbps", 1, 1000);
  if (typeof cir === "string") return { error: cir };
  if (typeof burst === "string") return { error: burst };
  if (typeof offer === "string") return { error: offer };

  const excess = Math.max(0, offer - cir);
  const tokensLeft = excess === 0 ? 4 : Math.max(0, Math.round(4 * (cir / offer)));
  const burstMs = Math.round(((burst * 8) / (cir * 1000)) * 1000);

  const tokenSlots: SlotSpec[] = Array.from({ length: 4 }, (_, i) =>
    i < tokensLeft
      ? { text: `T${i + 1}`, tone: "done", height: 0.6 }
      : { text: "empty", tone: "active", height: 0.2, pulse: excess > 0 },
  );

  return {
    steps: [
      {
        title: `Bucket fills at ${cir} Mbps (CBS ${burst} KB)`,
        text: `The token bucket refills at ${cir} Mbps and holds up to ${burst} KB of burst credit (${burstMs} ms worth of line time).`,
        scene: drawScene(
          slots(Array.from({ length: 4 }, (_, i) => ({ text: `T${i + 1}`, tone: "done", height: 0.6 }))),
        ),
        counters: counters({ CIR: `${cir} Mbps`, CBS: `${burst} KB`, "Burst window": `${burstMs} ms` }),
        lines: [5],
      },
      {
        title: excess > 0 ? `Offer ${offer} Mbps drains bucket (${excess} Mbps excess)` : `Offer ${offer} Mbps fits inside ${cir} Mbps CIR`,
        text:
          excess > 0
            ? `Traffic arrives faster than ${cir} Mbps, draining tokens. Excess ${excess} Mbps is queued by a shaper or dropped/remarked by a policer.`
            : `Traffic stays within the ${cir} Mbps token refill rate, so every packet acquires a token and transmits with zero shaping delay.`,
        scene: drawScene(
          slots(tokenSlots),
          [
            packetAt("b-out", "wan", "router", leftOf(WAN, 0, 1.3), excess > 0 ? `${cir}M cap` : `${offer}M ok`, {
              tone: excess > 0 ? "active" : "done",
            }),
          ],
          { wanTone: excess > 0 ? "active" : "done", routerPulse: excess > 0 },
        ),
        counters: counters({ Offered: `${offer} Mbps`, "Shaped out": `${Math.min(offer, cir)} Mbps`, Excess: `${excess} Mbps` }),
        lines: [5, 6],
      },
    ],
  };
};

type QosState = { tick: number; tokens: number };

export const live: Live<QosState> = {
  machines: [
    { id: "voice", name: "voice (EF)" },
    { id: "bulk", name: "bulk (BE)" },
  ],
  every: 1,
  start: { tick: 0, tokens: 3 },
  next(state, [voiceUp, bulkUp]) {
    const tick = state.tick + 1;
    const refill = 2;
    const spend = (voiceUp ? 1 : 0) + (bulkUp ? 2 : 0);
    const tokens = Math.max(0, Math.min(4, state.tokens + refill - spend));
    return { tick, tokens };
  },
  show(state, [voiceUp, bulkUp]) {
    const fg: SlotSpec[] = [
      voiceUp ? { text: "EF 46", tone: "done", height: 0.7 } : { text: "EF off", tone: "muted", height: 0.16 },
      bulkUp ? { text: "BE 0", tone: state.tokens > 0 ? "base" : "active", height: 0.4 } : { text: "BE off", tone: "muted", height: 0.16 },
      ...Array.from({ length: 4 }, (_, i): SlotSpec =>
        i < state.tokens ? { text: `Tok${i + 1}`, tone: "done", height: 0.5 } : { text: "empty", tone: "muted", height: 0.16 },
      ),
    ];

    if (!voiceUp && !bulkUp) {
      return {
        title: "Idle link: token bucket refills to full",
        text: "Neither EF voice nor BE bulk is sending, so tokens accumulate up to the CBS cap.",
        scene: drawScene(slots(fg), [], { voiceDown: true, bulkDown: true }),
        counters: counters({ Tokens: `${state.tokens}/4`, Active: "None" }),
        lines: [5],
      };
    }
    if (voiceUp && !bulkUp) {
      return {
        title: "EF voice alone: zero queue contention",
        text: "Voice packets spend 1 token per tick and glide through strict priority with < 1 ms jitter.",
        scene: drawScene(slots(fg), [packetAt("lv", "wan", "router", leftOf(WAN, 0, 1.3), "EF 46", { tone: "done" })], {
          bulkDown: true,
          wanTone: "done",
        }),
        counters: counters({ Tokens: `${state.tokens}/4`, Priority: "EF strict" }),
        lines: [2, 3],
      };
    }
    if (!voiceUp && bulkUp) {
      return {
        title: "Bulk only: shaped by token bucket",
        text: "Bulk traffic uses available tokens up to the committed rate without hurting any voice calls.",
        scene: drawScene(slots(fg), [packetAt("lb", "wan", "router", leftOf(WAN, 0, 1.3), "BE shaped", { tone: "base" })], {
          voiceDown: true,
        }),
        counters: counters({ Tokens: `${state.tokens}/4`, Priority: "BE only" }),
        lines: [5, 6],
      };
    }
    return {
      title: "LLQ sends EF first while shaping BE",
      text: "Voice preempts bulk in strict LLQ, while bulk traffic consumes leftover tokens at the committed rate.",
      scene: drawScene(slots(fg), [packetAt("lm", "wan", "router", leftOf(WAN, 0, 1.3), "EF -> BE", { tone: "done" })], {
        wanTone: "done",
      }),
      counters: counters({ Tokens: `${state.tokens}/4`, Voice: "Preempts", Bulk: "Shaped" }),
      lines: [2, 3, 5],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "qos-and-dscp",
  title: "QoS, DSCP Priority & Token Bucket",
  seoTitle: "QoS Explained: DSCP Marking, LLQ & Token Buckets",
  description:
    "Explore how DSCP markings (EF, AF, BE), strict priority LLQ, weighted fair queuing, and token buckets protect voice calls from bulk traffic.",
  intro:
    "When voice packets share a congested uplink with giant file transfers, plain FIFO queues add crushing jitter. Quality of Service (QoS) tags packets with 6-bit DSCP priorities, drains voice first through Low Latency Queuing, and enforces bandwidth limits with token buckets.",
  code: [
    "dscp = ip_hdr.tos >> 2  // 6-bit class",
    "classify(dscp): 46->EF, 34->AF41, 0->BE",
    "if !ef_queue.empty():",
    "  send(ef_queue.pop())  // strict LLQ",
    "else: send_wfq(af41=50%, af21=30%, be=20%)",
    "tokens = min(CBS, tokens + dt * CIR)",
    "if pkt.bytes <= tokens: tokens -= pkt.bytes",
  ],
  steps,
  live: true,
  input: [
    { name: "cirMbps", label: "Committed rate CIR Mbps (1 to 500)", value: "20" },
    { name: "burstKb", label: "Burst size CBS KB (4 to 500)", value: "40" },
    { name: "offerMbps", label: "Offered rate Mbps (1 to 1000)", value: "35" },
  ],
  questions: [
    {
      after: "Strict priority LLQ serves EF voice first",
      ask: "Why should strict priority EF queues have a maximum bandwidth cap (policer)?",
      options: [
        "To prevent a burst of EF packets from completely starving AF, BE, and control-plane traffic",
        "Because DSCP 46 cannot exceed 64 bytes per packet",
        "Because token buckets only work on TCP traffic",
      ],
      answer: 0,
      why: "Without an upper cap on the strict queue, continuous EF floods would block every lower queue indefinitely.",
    },
    {
      after: "Token bucket shapes and polices bursts",
      ask: "What is the key difference between a token-bucket shaper and a policer when traffic exceeds CIR?",
      options: [
        "A shaper buffers excess packets until tokens arrive; a policer immediately drops or remarks them",
        "A shaper doubles CIR automatically; a policer closes the TCP socket",
        "A policer only runs on IPv6 while a shaper only runs on IPv4",
      ],
      answer: 0,
      why: "Shaping smooths bursts with a queue (adding slight delay), whereas policing drops or re-marks out-of-profile packets at once.",
    },
  ],
  notes: [
    {
      title: "Common DSCP values to know",
      list: [
        "EF (46 / 0x2e): Expedited Forwarding for real-time VoIP audio.",
        "CS6 (48) & CS7 (56): Network control protocols such as BGP and OSPF.",
        "AF41 (34) & AF21 (18): Assured Forwarding for interactive video and transactional apps.",
        "BE / DF (0): Default Best Effort for ordinary bulk downloads.",
      ],
    },
    {
      title: "Single-rate vs two-rate three-color markers",
      paragraphs: [
        "Enterprise routers often color packets green (within CIR), yellow (above CIR but within PIR/EBS), or red (exceeding PIR), dropping red packets first during congestion using Weighted Random Early Detection (WRED).",
      ],
    },
    {
      title: "QoS across WANs vs the public internet",
      paragraphs: [
        "Because public internet peers do not honor external priority claims for free, ISPs reset DSCP to 0 at peering boundaries. End-to-end DSCP guarantees apply inside private campus LANs, SD-WAN tunnels, MPLS VPNs, and 5G slices.",
      ],
    },
  ],
  keywords: ["qos", "dscp", "token bucket", "llq", "wfq", "expedited forwarding", "traffic shaping", "policing"],
  related: [
    { path: "/networking/bufferbloat-and-fq-codel", why: "Compare class-based QoS with automatic per-flow FQ-CoDel." },
    { path: "/networking/sd-wan-architecture", why: "See how SD-WAN steers EF voice onto low-jitter MPLS paths." },
    { path: "/networking/mpls-label-switching", why: "Learn how MPLS maps DSCP into its 3-bit Traffic Class field." },
  ],
};
