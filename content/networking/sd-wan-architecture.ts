import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type Place } from "../networking";

const NODES: Record<string, Place> = {
  ctrl: [-1, -2],
  edge1: [-9, 5.5],
  mpls: [0, 2.5],
  bb: [0, 9],
  edge2: [9, 5.5],
};

type Pkt = {
  id: string;
  host: keyof typeof NODES;
  from: keyof typeof NODES;
  place: Place;
  text: string;
  tone?: "active" | "done" | "muted";
};

type DrawOpts = {
  noCtrl?: boolean;
  overlay?: boolean;
  down?: ("mpls" | "bb")[];
  pulse?: ("mpls" | "bb" | "edge1")[];
  mplsFlow?: number;
  bbFlow?: number;
  mplsTone?: "base" | "active" | "done" | "muted";
  bbTone?: "base" | "active" | "done" | "muted";
  packets?: Pkt[];
  extra?: Entity[];
};

function draw({
  noCtrl,
  overlay = true,
  down = [],
  pulse = [],
  mplsFlow,
  bbFlow,
  mplsTone,
  bbTone,
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const mplsDown = down.includes("mpls");
  const bbDown = down.includes("bb");
  const mTone = mplsDown ? "muted" : mplsTone ?? (mplsFlow ? "done" : "base");
  const bTone = bbDown ? "muted" : bbTone ?? (bbFlow ? "done" : "base");

  return topology(
    [
      ...(!noCtrl
        ? [{ id: "ctrl", piece: "balancer" as const, place: NODES.ctrl, name: "SD-WAN controller", tone: "done" as const }]
        : []),
      { id: "edge1", piece: "gate", place: NODES.edge1, name: "branch edge", pulse: pulse.includes("edge1") },
      {
        id: "mpls",
        piece: "router",
        place: NODES.mpls,
        name: mplsDown ? "MPLS down" : "MPLS WAN",
        down: mplsDown,
        pulse: pulse.includes("mpls"),
        tone: mTone === "active" ? "active" : undefined,
      },
      {
        id: "bb",
        piece: "router",
        place: NODES.bb,
        name: bbDown ? "Broadband down" : "Broadband",
        down: bbDown,
        pulse: pulse.includes("bb"),
        tone: bTone === "active" ? "active" : undefined,
      },
      { id: "edge2", piece: "gate", place: NODES.edge2, name: "HQ gateway" },
    ],
    [
      ...(!noCtrl
        ? [
            ["ctrl", "edge1", { dashed: true, tone: "done" as const }] as ["ctrl", "edge1", { dashed: true; tone: "done" }],
            ["ctrl", "edge2", { dashed: true, tone: "done" as const }] as ["ctrl", "edge2", { dashed: true; tone: "done" }],
          ]
        : []),
      ["edge1", "mpls", { dashed: overlay, tone: mTone, flow: mplsDown ? undefined : mplsFlow }],
      ["mpls", "edge2", { dashed: overlay, tone: mTone, flow: mplsDown ? undefined : mplsFlow }],
      ["edge1", "bb", { dashed: overlay, tone: bTone, flow: bbDown ? undefined : bbFlow }],
      ["bb", "edge2", { dashed: overlay, tone: bTone, flow: bbDown ? undefined : bbFlow }],
    ],
    [
      ...packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, size: 0.72 })),
      ...extra,
    ],
  );
}

const slaTable = (voiceRowTone: "done" | "active" = "done", bulkRowTone: "done" | "active" = "done", voicePath = "MPLS", bulkPath = "Broadband") =>
  ruleTable("sla", [-3.2, 11.5], [
    { id: "hdr", cells: ["App", "Max Jitter", "Max Loss", "Path"], tone: "muted" },
    { id: "voip", cells: ["VoIP (EF)", "< 15 ms", "< 1%", voicePath], tone: voiceRowTone },
    { id: "bulk", cells: ["Bulk Backup", "any", "< 5%", bulkPath], tone: bulkRowTone },
  ]);

const steps: Step[] = [
  {
    title: "Expensive MPLS vs idle broadband",
    text: "Traditional branches send everything down expensive MPLS while cheap broadband sits idle as a cold standby. Static routing cannot tell a live voice call from a nightly backup.",
    scene: draw({
      noCtrl: true,
      overlay: false,
      mplsFlow: 1.5,
      mplsTone: "active",
      bbTone: "muted",
      packets: [{ id: "cong", host: "mpls", from: "edge1", place: leftOf(NODES.mpls), text: "Voice + Backup", tone: "active" }],
    }),
    counters: counters({ MPLS: "95% full", Broadband: "0% (idle)" }),
  },
  {
    title: "Separate control plane from data plane",
    text: "A central SD-WAN controller pushes SLA policies and tunnel keys over lightweight control links. Actual user traffic never transits the controller; it flows directly edge-to-edge.",
    callout: { kind: "idea", text: "One policy change on the controller programs 500 branch edges consistently." },
    scene: draw({
      packets: [
        { id: "pol1", host: "edge1", from: "ctrl", place: leftOf(NODES.edge1), text: "SLA policy", tone: "done" },
        { id: "pol2", host: "edge2", from: "ctrl", place: rightOf(NODES.edge2), text: "keys", tone: "done" },
      ],
    }),
    counters: counters({ "Control plane": "Central", "Data plane": "Edge-to-edge" }),
    lines: [0],
  },
  {
    title: "Active-active encrypted IPsec overlays",
    text: "The branch edge builds encrypted IPsec overlay tunnels over both MPLS and Broadband at once. To apps inside the LAN, both underlays look like one fabric.",
    scene: draw({ mplsFlow: 1, bbFlow: 1 }),
    counters: counters({ Overlays: "2 active", Encryption: "IPsec AES-GCM" }),
    lines: [1],
  },
  {
    title: "BFD probes measure jitter and loss",
    text: "Each tunnel continuously exchanges sub-second BFD probes. Right now MPLS measures 8 ms latency, 1 ms jitter, and 0% loss; Broadband shows 28 ms, 18 ms jitter, and 0.4% loss.",
    scene: draw({
      mplsFlow: 1,
      bbFlow: 1,
      packets: [
        { id: "bfd1", host: "mpls", from: "edge1", place: leftOf(NODES.mpls), text: "1 ms jit", tone: "done" },
        { id: "bfd2", host: "bb", from: "edge1", place: leftOf(NODES.bb), text: "18 ms jit", tone: "active" },
      ],
    }),
    counters: counters({ "MPLS jitter": "1 ms", "BB jitter": "18 ms" }),
    lines: [2],
  },
  {
    title: "App-aware policy steers each flow",
    text: "Deep Packet Inspection identifies VoIP and cloud backups on the first packets. Voice rides low-jitter MPLS while bulk backups use Broadband, unlocking both links at once.",
    scene: draw({
      mplsFlow: 1,
      bbFlow: 1,
      packets: [
        { id: "voip", host: "mpls", from: "edge1", place: leftOf(NODES.mpls), text: "VoIP", tone: "done" },
        { id: "bulk", host: "bb", from: "edge1", place: leftOf(NODES.bb), text: "Backup", tone: "done" },
      ],
      extra: slaTable("done", "done"),
    }),
    counters: counters({ VoIP: "MPLS (1 ms jit)", Backup: "Broadband" }),
    lines: [3, 4],
  },
  {
    title: "MPLS brownout: SLA steering moves voice",
    text: "MPLS stays physically up, but jitter spikes to 45 ms and packet loss hits 3%. BFD catches the brownout immediately and shifts VoIP onto Broadband without dropping the call.",
    callout: { kind: "watch-out", text: "Link-up detection alone misses brownouts; continuous SLA probing is essential." },
    scene: draw({
      pulse: ["mpls"],
      mplsTone: "active",
      bbFlow: 1.4,
      packets: [
        { id: "jit", host: "mpls", from: "edge1", place: leftOf(NODES.mpls), text: "45ms jit!", tone: "active" },
        { id: "v2", host: "bb", from: "edge1", place: leftOf(NODES.bb), text: "VoIP moved", tone: "done" },
      ],
      extra: slaTable("active", "done", "Broadband (failover)", "Broadband"),
    }),
    counters: counters({ "MPLS state": "SLA breach (45 ms)", "VoIP path": "Broadband" }),
    lines: [5],
  },
  {
    title: "Forward Error Correction on lossy links",
    text: "When Broadband suffers 2% random loss and no clean path exists, the edge adds lightweight FEC parity packets (or duplicates critical voice frames) so HQ reconstructs lost packets.",
    callout: { kind: "cost", text: "FEC trades 10-20% extra bandwidth for smooth audio without retransmission delay." },
    scene: draw({
      down: ["mpls"],
      bbFlow: 1.4,
      packets: [
        { id: "fec", host: "edge2", from: "bb", place: leftOf(NODES.edge2), text: "VoIP + FEC", tone: "done" },
      ],
    }),
    counters: counters({ "Underlay loss": "2%", "Effective loss": "0%" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "SD-WAN builds encrypted overlays across every WAN circuit, measures live jitter and loss with probes, and steers each application to the best healthy path. Try Live to toggle links.",
    scene: draw({
      mplsFlow: 1,
      bbFlow: 1,
      packets: [
        { id: "ok1", host: "edge2", from: "mpls", place: leftOf(NODES.edge2, 0), text: "VoIP", tone: "done" },
        { id: "ok2", host: "edge2", from: "bb", place: leftOf(NODES.edge2, 1), text: "Bulk", tone: "done" },
      ],
      extra: slaTable("done", "done"),
    }),
  },
];

type SdwanState = { tick: number };

export const live: Live<SdwanState> = {
  machines: [
    { id: "mpls", name: "MPLS WAN" },
    { id: "bb", name: "Broadband" },
  ],
  every: 1.5,
  start: { tick: 0 },
  next: (s) => ({ tick: s.tick + 1 }),
  show: (_s, [mplsUp, bbUp]) => {
    const down: ("mpls" | "bb")[] = [...(!mplsUp ? (["mpls"] as const) : []), ...(!bbUp ? (["bb"] as const) : [])];
    if (!mplsUp && !bbUp) {
      return {
        title: "All WAN overlays are down",
        text: "Both MPLS and Broadband are down. No overlay path exists between branch and HQ until one link returns.",
        scene: draw({ down, extra: slaTable("active", "active", "none", "none") }),
        counters: counters({ VoIP: "down", Backup: "down" }),
      };
    }
    if (!mplsUp) {
      return {
        title: "MPLS down: both flows steered to Broadband",
        text: "Probes see MPLS unreachable, so the edge steers VoIP onto Broadband alongside bulk traffic with QoS priority.",
        scene: draw({ down, bbFlow: 1.5, extra: slaTable("active", "done", "Broadband (failover)", "Broadband") }),
        counters: counters({ VoIP: "Broadband", Backup: "Broadband" }),
        lines: [5],
      };
    }
    if (!bbUp) {
      return {
        title: "Broadband down: all traffic on MPLS",
        text: "Broadband is unavailable, so MPLS carries VoIP while non-critical bulk traffic queues or uses spare MPLS headroom.",
        scene: draw({ down, mplsFlow: 1.5, extra: slaTable("done", "active", "MPLS", "MPLS (fallback)") }),
        counters: counters({ VoIP: "MPLS", Backup: "MPLS (fallback)" }),
        lines: [5],
      };
    }
    return {
      title: "Both overlays healthy: optimal split",
      text: "VoIP takes low-jitter MPLS while bulk backups use Broadband. Stop either WAN link in Live to watch steering adapt.",
      scene: draw({ mplsFlow: 1, bbFlow: 1, extra: slaTable("done", "done") }),
      counters: counters({ VoIP: "MPLS", Backup: "Broadband" }),
      lines: [3, 4],
    };
  },
};

export const build: BuildSteps = (values) => {
  const mplsJit = readNumber(values.mplsJitter, "MPLS jitter", 0, 100);
  if (typeof mplsJit === "string") return { error: mplsJit };
  const bbJit = readNumber(values.bbJitter, "Broadband jitter", 0, 100);
  if (typeof bbJit === "string") return { error: bbJit };
  const maxJit = readNumber(values.maxJitter, "Voice SLA max jitter", 1, 50);
  if (typeof maxJit === "string") return { error: maxJit };

  const mplsOk = mplsJit <= maxJit;
  const bbOk = bbJit <= maxJit;
  const voiceOnMpls = mplsOk || (!bbOk && mplsJit <= bbJit);
  const voiceLink = voiceOnMpls ? "mpls" : "bb";
  const voiceName = voiceOnMpls ? "MPLS" : "Broadband";
  const bulkName = voiceOnMpls ? "Broadband" : "MPLS";
  const bothViolated = !mplsOk && !bbOk;

  return {
    steps: [
      {
        title: "Measure live overlay jitter",
        text: `BFD probes report ${mplsJit} ms jitter on MPLS and ${bbJit} ms jitter on Broadband against a ${maxJit} ms voice SLA.`,
        scene: draw({
          mplsFlow: 1,
          bbFlow: 1,
          mplsTone: mplsOk ? "done" : "active",
          bbTone: bbOk ? "done" : "active",
          packets: [
            { id: "p1", host: "mpls", from: "edge1", place: leftOf(NODES.mpls), text: `${mplsJit} ms`, tone: mplsOk ? "done" : "active" },
            { id: "p2", host: "bb", from: "edge1", place: leftOf(NODES.bb), text: `${bbJit} ms`, tone: bbOk ? "done" : "active" },
          ],
        }),
        counters: counters({ MPLS: `${mplsJit} ms`, Broadband: `${bbJit} ms`, "Voice SLA": `<= ${maxJit} ms` }),
        lines: [2],
      },
      {
        title: `Steer VoIP to ${voiceName}`,
        text: bothViolated
          ? `Neither link meets <= ${maxJit} ms, so the edge picks the lower-jitter ${voiceName} path and enables FEC to protect voice.`
          : `${voiceName} meets the <= ${maxJit} ms voice SLA, so VoIP flows over ${voiceName} while Bulk Backup stays on ${bulkName}.`,
        scene: draw({
          mplsFlow: 1,
          bbFlow: 1,
          mplsTone: mplsOk ? "done" : "active",
          bbTone: bbOk ? "done" : "active",
          packets: [
            { id: "v", host: voiceLink, from: "edge1", place: leftOf(NODES[voiceLink]), text: "VoIP", tone: bothViolated ? "active" : "done" },
            { id: "b", host: voiceOnMpls ? "bb" : "mpls", from: "edge1", place: leftOf(NODES[voiceOnMpls ? "bb" : "mpls"]), text: "Bulk", tone: "done" },
          ],
          extra: slaTable(bothViolated ? "active" : "done", "done", voiceName, bulkName),
        }),
        lines: bothViolated ? [5, 6] : [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "sd-wan-architecture",
  title: "SD-WAN Policy Steering & Overlays",
  seoTitle: "SD-WAN Architecture: App-Aware Policy Steering & Overlays",
  description:
    "Watch an SD-WAN controller steer real-time voice over low-jitter MPLS and bulk backups over broadband using encrypted overlay tunnels.",
  intro:
    "Software-Defined WAN (SD-WAN) decouples centralized policy control from encrypted edge overlays. By continuously measuring latency, jitter, and loss across MPLS, fiber, and broadband links, edge routers steer every application onto the path that satisfies its SLA.",
  code: [
    "controller pushes SLA policies to edges",
    "edges build IPsec overlays on all WANs",
    "measure(latency, jitter, loss) via BFD",
    "if app == voice and path.meets_sla():",
    "  steer(voice -> best_sla_path)",
    "on sla_breach: failover_overlay()",
    "if loss > 0: add_fec_parity(voice)",
  ],
  steps,
  live: true,
  input: [
    { name: "mplsJitter", label: "MPLS jitter in ms (0-100)", value: "45" },
    { name: "bbJitter", label: "Broadband jitter in ms (0-100)", value: "10" },
    { name: "maxJitter", label: "Voice SLA max jitter ms (1-50)", value: "15" },
  ],
  questions: [
    {
      after: "BFD probes measure jitter and loss",
      ask: "Why is physical interface link-up status insufficient for steering VoIP calls?",
      options: [
        "Brownouts leave links physically up while jitter or packet loss ruins audio",
        "MPLS interfaces do not have link LEDs",
        "Broadband cannot carry UDP packets",
      ],
      answer: 0,
      why: "Upstream congestion causes severe jitter and packet drops while the local Ethernet port stays physically up.",
    },
    {
      after: "MPLS brownout: SLA steering moves voice",
      ask: "How does an SD-WAN edge handle an MPLS brownout that breaches the jitter SLA?",
      options: [
        "Reboots the branch router",
        "Moves the voice flow onto a healthier overlay tunnel automatically",
        "Drops all VoIP packets until MPLS recovers",
      ],
      answer: 1,
      why: "Sub-second BFD probes detect the SLA violation and swing the session onto the healthy broadband overlay.",
    },
  ],
  notes: [
    {
      title: "Underlay vs overlay",
      list: [
        "Underlay: physical transport circuits from ISPs (MPLS, DIA fiber, broadband cable, 5G).",
        "Overlay: encrypted IPsec tunnels built between SD-WAN edges over those circuits, hiding ISP routing details.",
      ],
    },
    {
      title: "First-packet classification",
      paragraphs: [
        "To steer on the very first packet, SD-WAN edges cache DNS/IP-to-application mappings and combine them with TLS SNI and Deep Packet Inspection.",
      ],
    },
    {
      title: "Zero-Touch Provisioning (ZTP)",
      paragraphs: [
        "New branches plug in a commodity WAN router, authenticate via hardware certificate to the controller, and download their full overlay and security policy in minutes.",
      ],
    },
  ],
  keywords: ["sd-wan", "overlay network", "application-aware routing", "sla steering", "bfd", "brownout", "forward error correction", "mpls broadband"],
  related: [
    { path: "/networking/tunnels-and-gre", why: "How overlay tunnels encapsulate private traffic across public networks." },
    { path: "/networking/ipsec-ikev2-tunnels", why: "The IPsec encryption layer protecting SD-WAN overlay traffic." },
    { path: "/networking/qos-and-dscp", why: "Marking voice packets with DSCP EF alongside SD-WAN steering." },
  ],
};
