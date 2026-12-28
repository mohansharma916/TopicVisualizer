import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places: Record<string, Place> = {
  wire: [-11, 3.5],
  phy: [-4.5, 3.5],
  ring: [1.5, 3.5],
  policer: [7.5, 3.5],
  egress: [13, 3.5],
};

type CounterRow = {
  id: string;
  layer: string;
  counter: string;
  val: string;
  cause: string;
  tone?: Tone;
};

const BASE_ROWS: CounterRow[] = [
  { id: "c1", layer: "1. L1 PHY / SFP", counter: "rx_crc_errors", val: "0", cause: "Bad fiber, SFP, or duplex" },
  { id: "c2", layer: "2. NIC RX Ring", counter: "rx_missed_errors", val: "0", cause: "Host CPU / ring full" },
  { id: "c3", layer: "3. QoS Policer", counter: "police_drops", val: "0", cause: "Burst > CIR contract" },
  { id: "c4", layer: "4. Egress Queue", counter: "tx_output_drops", val: "0", cause: "10G -> 1G tail drop" },
];

function diagTable(overrides: Partial<Record<string, Partial<CounterRow>>> = {}) {
  return ruleTable("diag", [-4.5, 11.5], [
    { id: "hdr", cells: ["Pipeline Stage", "Key Counter", "Count", "Root Cause"], tone: "muted" },
    ...BASE_ROWS.map((r) => {
      const ov = overrides[r.id];
      const row = { ...r, ...ov };
      return {
        id: row.id,
        cells: [row.layer, row.counter, row.val, row.cause],
        ...(row.tone ? { tone: row.tone } : {}),
      };
    }),
  ]);
}

function pipelineScene({
  phyTone = "done",
  ringTone = "done",
  policerTone = "done",
  egressTone = "done",
  phyDown = false,
  props = [],
}: {
  phyTone?: Tone;
  ringTone?: Tone;
  policerTone?: Tone;
  egressTone?: Tone;
  phyDown?: boolean;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "wire", piece: "phone", place: places.wire, name: "Fiber / Copper", tone: phyTone === "active" ? "active" : "base" },
    { id: "phy", piece: "gate", place: places.phy, name: "1. PHY / FCS", tone: phyTone, ...(phyDown ? { down: true } : {}) },
    { id: "ring", piece: "cache", place: places.ring, name: "2. RX Ring", tone: ringTone },
    { id: "policer", piece: "balancer", place: places.policer, name: "3. QoS Policer", tone: policerTone },
    { id: "egress", piece: "router", place: places.egress, name: "4. Egress Queue", tone: egressTone },
  ];
  const links: LinkSpec[] = [
    ["wire", "phy", { tone: phyTone === "active" ? "active" : "done", flow: 1 }],
    ["phy", "ring", { tone: ringTone === "active" ? "active" : "done", flow: 1 }],
    ["ring", "policer", { tone: policerTone === "active" ? "active" : "done", flow: 1 }],
    ["policer", "egress", { tone: egressTone === "active" ? "active" : "done", flow: 1 }],
  ];
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "Packet loss happens at four distinct layers",
    text: "Users report 3% packet loss, yet ping only shows timeouts. Every packet passes four hardware and kernel checkpoints—and each leaves a completely different interface counter signature.",
    scene: pipelineScene({
      props: diagTable(),
    }),
    counters: counters({ Symptom: "3% loss", "Checkpoints": 4 }),
  },
  {
    title: "1. CRC/FCS errors point to physical Layer 1",
    text: "Dirty fiber, a failing SFP transceiver, or a bent Cat6 cable flips bits in transit. The NIC computes Ethernet CRC-32, fails the FCS check, and drops the frame while incrementing rx_crc_errors.",
    callout: { kind: "idea", text: "Never tweak TCP or QoS buffers when rx_crc_errors climbs—clean the fiber, replace the patch cable, or swap the SFP." },
    scene: pipelineScene({
      phyTone: "active",
      props: [
        packetAt("crc", "phy", "wire", leftOf(places.phy), "FCS mismatch!", { lost: true }),
        ...diagTable({ c1: { val: "14,209", tone: "active" } }),
      ],
    }),
    counters: counters({ Layer: "L1 PHY / SFP", Counter: "rx_crc_errors" }),
    lines: [0, 1],
  },
  {
    title: "Duplex mismatch triggers late collisions",
    text: "If one side runs half-duplex and the other full-duplex, both transmit at once. The half-duplex port records late_collisions while the full-duplex port sees FCS/CRC errors and runts under load.",
    scene: pipelineScene({
      phyTone: "active",
      phyDown: true,
      props: diagTable({ c1: { val: "4,810", cause: "Half vs Full duplex", tone: "active" } }),
    }),
    counters: counters({ Link: "100/Half vs Full", Counters: "late_collisions + CRC" }),
    lines: [1],
  },
  {
    title: "2. RX ring drops mean host CPU fell behind",
    text: "Here rx_crc_errors is zero—frames arrive cleanly—but the kernel cannot drain the NIC's DMA RX ring fast enough. New frames overflow the ring and increment rx_missed_errors (or fifo).",
    callout: { kind: "idea", text: "Fix RX ring overruns by enlarging the ring (ethtool -G), spreading interrupts across CPU cores with RSS, or raising NAPI budget." },
    scene: pipelineScene({
      ringTone: "active",
      props: [
        packetAt("ring-drop", "ring", "phy", leftOf(places.ring), "Ring full!", { lost: true }),
        ...diagTable({ c2: { val: "8,940", tone: "active" } }),
      ],
    }),
    counters: counters({ "CRC errors": 0, "RX missed": "8,940 (CPU slow)" }),
    lines: [2],
  },
  {
    title: "3. QoS policer drops enforce CIR contracts",
    text: "You bought a 500 Mbps circuit on a 1G port and burst to 800 Mbps. The provider's ingress token-bucket policer drops 300 Mbps cleanly—zero CRC errors, zero RX ring misses, rising police_drops.",
    callout: { kind: "watch-out", text: "Fix policer drops by shaping outbound traffic below CIR on your own router so micro-bursts buffer smoothly instead of slamming into the ISP's hard drop." },
    scene: pipelineScene({
      policerTone: "active",
      props: [
        packetAt("pol-drop", "policer", "ring", leftOf(places.policer), "> 500M CIR!", { lost: true }),
        ...diagTable({ c3: { val: "32,110", tone: "active" } }),
      ],
    }),
    counters: counters({ Contract: "500 Mbps CIR", Burst: "800 Mbps", Dropped: "300 Mbps" }),
    lines: [3],
  },
  {
    title: "4. Egress tail drops fill outbound queues",
    text: "Three 10G server ports burst simultaneously toward one 1G WAN uplink. When the switch's egress buffer hits 100%, new packets cannot fit and are tail-dropped (tx_output_drops).",
    scene: pipelineScene({
      egressTone: "active",
      props: [
        packetAt("tail", "egress", "policer", leftOf(places.egress), "Queue 100%!", { lost: true }),
        ...diagTable({ c4: { val: "51,044", tone: "active" } }),
      ],
    }),
    counters: counters({ Fan_in: "3x 10G -> 1G", Counter: "tx_output_drops" }),
    lines: [4, 5],
  },
  {
    title: "WRED and ECN warn TCP before tail drop",
    text: "Plain tail drops force all TCP flows to back off together (global synchronization). Weighted RED and ECN mark packets at 60% queue depth so TCP slows smoothly before the buffer hits 100%.",
    scene: pipelineScene({
      egressTone: "done",
      props: [
        packetAt("ecn", "egress", "policer", leftOf(places.egress), "ECN CE mark", { tone: "done" }),
        ...diagTable({ c4: { val: "0 drops", cause: "ECN marked at 60%", tone: "done" } }),
      ],
    }),
    counters: counters({ Queue: "60% depth", Action: "ECN mark (0 drops)" }),
    lines: [5],
  },
  {
    title: "Zero local drops? Look downstream",
    text: "If all four local interface counters stay at zero while users still see loss, your device forwarded every packet cleanly. Capture at both ends or run MTR/iperf3 to locate the congested hop downstream.",
    scene: pipelineScene({
      props: [
        packetAt("clean", "egress", "policer", leftOf(places.egress), "Forwarded OK", { tone: "done" }),
        ...diagTable({
          c1: { tone: "done" },
          c2: { tone: "done" },
          c3: { tone: "done" },
          c4: { tone: "done" },
        }),
      ],
    }),
    counters: counters({ "Local drops": 0, Next_step: "Check next hop" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Packet loss is four distinct failure modes, not one bug. Read rx_crc_errors (L1), rx_missed_errors (RX ring), police_drops (QoS CIR), and tx_output_drops (egress tail) to pinpoint the exact culprit fast.",
    scene: pipelineScene({
      props: diagTable({
        c1: { tone: "done" },
        c2: { tone: "done" },
        c3: { tone: "done" },
        c4: { tone: "done" },
      }),
    }),
  },
];

export const build: BuildSteps = ({ symptom, rateMbps }) => {
  const rate = readNumber(rateMbps, "Traffic rate (Mbps)", 50, 10000);
  if (typeof rate === "string") return { error: rate };
  const sym = symptom.trim().toLowerCase();
  const validSymptoms = ["rx_crc", "rx_missed", "policer", "tx_drop"] as const;
  if (!validSymptoms.includes(sym as (typeof validSymptoms)[number])) {
    return { error: "Symptom must be rx_crc, rx_missed, policer, or tx_drop." };
  }

  const map = {
    rx_crc: {
      rowId: "c1",
      stage: "phy" as const,
      from: "wire",
      title: "Diagnosis: L1 PHY / Cable / SFP",
      text: `At ${rate} Mbps, rx_crc_errors is climbing while higher layers show 0 drops. Clean the fiber optic patch, reseat the SFP, or check duplex speed.`,
      line: 1,
      fix: "Swap SFP / clean fiber / fix duplex",
    },
    rx_missed: {
      rowId: "c2",
      stage: "ring" as const,
      from: "phy",
      title: "Diagnosis: NIC RX Ring Overrun",
      text: `Frames pass FCS at ${rate} Mbps, but rx_missed_errors climbs because host CPUs cannot drain the RX ring fast enough. Increase ring size and enable RSS.`,
      line: 2,
      fix: "ethtool -G rx 4096 + multi-queue RSS",
    },
    policer: {
      rowId: "c3",
      stage: "policer" as const,
      from: "ring",
      title: "Diagnosis: QoS Policer Drop",
      text: `Bursts at ${rate} Mbps exceed your CIR contract. Add an outbound traffic shaper on your router to smooth bursts before hitting the provider policer.`,
      line: 3,
      fix: "Configure outbound QoS shaper <= CIR",
    },
    tx_drop: {
      rowId: "c4",
      stage: "egress" as const,
      from: "policer",
      title: "Diagnosis: Egress Queue Tail Drop",
      text: `Inbound ${rate} Mbps bursts fill the outbound buffer to 100%, triggering tx_output_drops. Upgrade link speed, add LACP/ECMP capacity, or enable WRED/ECN.`,
      line: 4,
      fix: "Add bandwidth, QoS priority, or ECN",
    },
  }[sym as (typeof validSymptoms)[number]];

  return {
    steps: [
      {
        title: `Inspect counters at ${rate} Mbps`,
        text: `Packets enter at ${rate} Mbps. Comparing all four counters isolates which stage is dropping frames.`,
        scene: pipelineScene({
          props: diagTable({ [map.rowId]: { val: "Climbing!", tone: "active" } }),
        }),
        counters: counters({ Rate: `${rate} Mbps`, Alert: map.rowId === "c1" ? "rx_crc_errors" : map.rowId === "c2" ? "rx_missed_errors" : map.rowId === "c3" ? "police_drops" : "tx_output_drops" }),
        lines: [0],
      },
      {
        title: map.title,
        text: map.text,
        scene: pipelineScene({
          ...(map.stage === "phy" ? { phyTone: "active" } : {}),
          ...(map.stage === "ring" ? { ringTone: "active" } : {}),
          ...(map.stage === "policer" ? { policerTone: "active" } : {}),
          ...(map.stage === "egress" ? { egressTone: "active" } : {}),
          props: [
            packetAt("bdrop", map.stage, map.from, leftOf(places[map.stage]), "DROP", { lost: true }),
            ...diagTable({ [map.rowId]: { val: "Dropping", cause: map.fix, tone: "active" } }),
          ],
        }),
        counters: counters({ Root_cause: map.title.replace("Diagnosis: ", ""), Fix: map.fix }),
        lines: [map.line],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "zero-packet-loss-diagnostics",
  title: "Hunting Packet Loss & CRC Drops",
  seoTitle: "Packet Loss Diagnostics: CRC Errors, Ring, Policer & Tail",
  description:
    "Pinpoint where packets disappear by distinguishing L1 CRC/duplex errors, NIC RX ring overruns, QoS policer drops, and egress tail drops.",
  intro:
    "Generic packet loss tells you something broke, not where. By reading four distinct interface counters in order—physical CRC errors, NIC RX ring misses, QoS policer drops, and egress queue tail drops—you can isolate Layer 1 faults from host CPU stalls and link congestion in seconds.",
  code: [
    "read interface counters at each stage:",
    "if rx_crc_errors > 0: check cable/SFP/duplex",
    "if rx_missed_errors > 0: grow RX ring / RSS",
    "if qos_policer_drops > 0: shape before CIR",
    "if tx_output_drops > 0: egress queue full",
    "  fix: add capacity, QoS priority, or ECN",
    "if all drop counters == 0: check downstream",
  ],
  steps,
  input: [
    { name: "symptom", label: "Counter: rx_crc, rx_missed, policer, or tx_drop", value: "rx_crc" },
    { name: "rateMbps", label: "Traffic rate (50 to 10000 Mbps)", value: "950" },
  ],
  questions: [
    {
      after: "1. CRC/FCS errors point to physical Layer 1",
      ask: "An interface shows 0 tx_output_drops and 0 rx_missed_errors, but rx_crc_errors grows steadily. What should you check first?",
      options: [
        "Increase the TCP receive window",
        "Inspect the fiber patch cord, SFP optic, or duplex settings",
        "Add a QoS shaper",
      ],
      answer: 1,
      why: "CRC/FCS failures mean bits arrived corrupted on the wire—always a Layer 1 media, optic, or duplex problem.",
    },
    {
      after: "2. RX ring drops mean host CPU fell behind",
      ask: "Packets arrive cleanly with zero CRC errors, yet rx_missed_errors increases during traffic spikes. What is overflowing?",
      options: [
        "The host NIC's DMA RX ring buffer because the kernel/CPU cannot poll packets fast enough",
        "The ISP's BGP routing table",
        "The Ethernet cable shielding",
      ],
      answer: 0,
      why: "rx_missed_errors means the NIC hardware received valid frames off the wire, but the host DMA ring filled before the driver drained it.",
    },
    {
      after: "4. Egress tail drops fill outbound queues",
      ask: "Why does shaping traffic slightly below CIR prevent ISP policer drops even when average throughput is unchanged?",
      options: [
        "A shaper buffers short micro-bursts smoothly instead of letting them spike past the policer's token bucket",
        "Shaping compresses IP headers by 50%",
        "Shaping disables Ethernet CRC checks",
      ],
      answer: 0,
      why: "Policers immediately drop bursts above CIR; shapers queue and pace bursts out smoothly so the ISP policer never triggers.",
    },
  ],
  notes: [
    {
      title: "Four diagnostic commands on Linux & switches",
      list: [
        "Linux NIC & ring: `ethtool -S eth0 | grep -E 'crc|missed|drop|fifo'` and `ethtool -g eth0`.",
        "Linux kernel socket/qdisc: `ip -s link show eth0` and `tc -s qdisc show dev eth0`.",
        "Switch/Router: `show interfaces counters errors` (CRC/FCS) and `show policy-map interface` (QoS drops).",
      ],
    },
    {
      title: "Micro-bursts fool 5-minute averages",
      paragraphs: [
        "A 1 Gbps port averaging 300 Mbps over 5 minutes can still suffer heavy tx_output_drops if 10 Gbps bursts last 10 milliseconds. Polling counters at 1-second intervals (or using micro-burst histograms) reveals hidden buffer exhaustion.",
      ],
    },
    {
      title: "Why softirq / RSS tuning matters at 10G+",
      paragraphs: [
        "At 10 Gbps, 64-byte packets arrive at 14.88 million packets per second (Mpps)—one every 67 nanoseconds. If all interrupts hit CPU core 0, rx_missed_errors explodes even when total CPU utilization looks low; Receive Side Scaling (RSS) spreads queues across cores.",
      ],
    },
  ],
  keywords: ["packet loss", "CRC errors", "FCS", "RX ring", "rx_missed_errors", "QoS policer", "tail drop", "duplex mismatch"],
  related: [
    { path: "/networking/ethernet-frames", why: "See how Ethernet FCS computes the 32-bit CRC checksum checked at the PHY." },
    { path: "/networking/fiber-copper-and-mtu", why: "Explore fiber optics, SFP transceivers, and physical-layer signal limits." },
    { path: "/networking/tcp-sack-and-fast-retransmit", why: "Follow how TCP recovers once lower layers drop packets." },
  ],
};
