import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, wordRow, type Place } from "../networking";

const VIP = "10.1.0.1";
const VMAC = "00:00:5e:00:01:0a";

const NODES: Record<string, Place> = {
  hostA: [-11, 2],
  hostB: [-11, 9],
  sw: [-3.5, 5.5],
  r1: [3.5, 2],
  r2: [3.5, 9],
  wan: [11, 5.5],
};

type Pkt = {
  id: string;
  host: string;
  from: string;
  place: Place;
  text: string;
  tone?: "active" | "done" | "muted";
};

type DrawOpts = {
  master?: "r1" | "r2" | "both" | "none";
  down?: ("r1" | "r2")[];
  pulse?: ("r1" | "r2")[];
  r1Pri?: number;
  r2Pri?: number;
  camTo?: "r1" | "r2";
  packets?: Pkt[];
  extra?: Entity[];
};

function draw({
  master = "r1",
  down = [],
  pulse = [],
  r1Pri = 150,
  r2Pri = 100,
  camTo,
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const r1Down = down.includes("r1");
  const r2Down = down.includes("r2");
  const r1Active = master === "r1" || master === "both";
  const r2Active = master === "r2" || master === "both";
  const camTarget = camTo ?? (master === "r2" ? "r2" : "r1");
  const syncBroken = master === "both";

  return topology(
    [
      { id: "hostA", piece: "phone", place: NODES.hostA, name: "host A" },
      { id: "hostB", piece: "phone", place: NODES.hostB, name: "host B" },
      { id: "sw", piece: "gate", place: NODES.sw, name: "L2 switch" },
      {
        id: "r1",
        piece: "router",
        place: NODES.r1,
        name: r1Down ? "R1 down" : `R1 (${r1Active ? "Master" : "Backup"} ${r1Pri})`,
        down: r1Down,
        pulse: pulse.includes("r1"),
        tone: r1Down ? "muted" : master === "both" ? "active" : r1Active ? "done" : undefined,
      },
      {
        id: "r2",
        piece: "router",
        place: NODES.r2,
        name: r2Down ? "R2 down" : `R2 (${r2Active ? "Master" : "Backup"} ${r2Pri})`,
        down: r2Down,
        pulse: pulse.includes("r2"),
        tone: r2Down ? "muted" : master === "both" ? "active" : r2Active ? "done" : undefined,
      },
      { id: "wan", piece: "server", place: NODES.wan, name: "ISP core" },
    ],
    [
      ["hostA", "sw", { tone: master === "none" ? "muted" : "done", flow: master === "none" ? undefined : 1 }],
      ["hostB", "sw", { tone: master === "none" ? "muted" : "base" }],
      ["sw", "r1", { tone: r1Down ? "muted" : camTarget === "r1" ? "done" : "base", flow: !r1Down && r1Active ? 1 : undefined }],
      ["sw", "r2", { tone: r2Down ? "muted" : camTarget === "r2" ? "done" : "base", flow: !r2Down && r2Active ? 1 : undefined }],
      ["r1", "r2", { dashed: true, tone: syncBroken ? "active" : "done" }],
      ["r1", "wan", { tone: r1Down ? "muted" : r1Active ? "done" : "base", flow: !r1Down && r1Active ? 1 : undefined }],
      ["r2", "wan", { tone: r2Down ? "muted" : r2Active ? "done" : "base", flow: !r2Down && r2Active ? 1 : undefined }],
    ],
    [
      ...packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, size: 0.72 })),
      ...extra,
    ],
  );
}

const vipRow = (owner: string, camPort: string, tone: "done" | "active" = "done") =>
  wordRow("vip", [-2.4, 11.5], [
    { text: `VIP ${VIP}`, tone },
    { text: `VMAC ${VMAC}`, tone },
    { text: `Master: ${owner}`, tone },
    { text: `CAM: ${camPort}` },
  ]);

const steps: Step[] = [
  {
    title: "One default gateway can strand a whole LAN",
    text: "Host A and Host B send all off-subnet packets to one gateway IP, 10.1.0.1. If R1 crashes, hosts keep ARPing and forwarding into a dead router until DHCP expires.",
    scene: draw({
      master: "none",
      down: ["r1"],
      pulse: ["r1"],
      packets: [{ id: "lost1", host: "sw", from: "hostA", place: leftOf(NODES.sw), text: "to 10.1.0.1?", tone: "active" }],
    }),
    counters: counters({ Gateway: VIP, Status: "unreachable" }),
  },
  {
    title: "Share a virtual IP and virtual MAC",
    text: "VRRP and HSRP group R1 (priority 150) and R2 (priority 100) behind one shared Virtual IP (10.1.0.1) and one Virtual MAC (00:00:5e:00:01:0a). Higher priority wins Master.",
    callout: { kind: "idea", text: "VRRP uses 00:00:5e:00:01:xx; Cisco HSRP uses 00:00:0c:07:ac:xx." },
    scene: draw({ master: "r1", extra: vipRow("R1", "port 1") }),
    counters: counters({ "R1 priority": 150, "R2 priority": 100, Role: "R1 Master" }),
    lines: [0, 1],
  },
  {
    title: "Master answers ARP and forwards traffic",
    text: "When Host A ARPs for 10.1.0.1, only Master R1 replies with the Virtual MAC. The L2 switch learns VMAC on port 1 toward R1, while Backup R2 stays silent.",
    scene: draw({
      master: "r1",
      packets: [
        { id: "arp1", host: "hostA", from: "r1", place: rightOf(NODES.hostA), text: "VMAC", tone: "done" },
        { id: "data1", host: "wan", from: "r1", place: leftOf(NODES.wan), text: "data", tone: "done" },
      ],
      extra: vipRow("R1", "port 1"),
    }),
    counters: counters({ "ARP reply": VMAC, "CAM table": "VMAC -> R1" }),
    lines: [2],
  },
  {
    title: "Periodic advertisements keep Backup quiet",
    text: "Master R1 multicasts VRRP advertisements every 1 second (or 50 ms BFD probes in sub-second setups). As long as R2 hears them, R2 stays in Backup.",
    scene: draw({
      master: "r1",
      packets: [{ id: "adv", host: "r2", from: "r1", place: leftOf(NODES.r2), text: "Pri 150 ok", tone: "done" }],
      extra: vipRow("R1", "port 1"),
    }),
    counters: counters({ "Hello interval": "1 s (BFD: 50 ms)", "Master down": "3.4 s (150 ms)" }),
    lines: [3],
  },
  {
    title: "R1 fails and the hold timer expires",
    text: "R1 crashes. Three advertisement intervals pass without a heartbeat. Backup R2 stops waiting, declares R1 dead, and starts promoting itself to Master.",
    scene: draw({
      master: "none",
      down: ["r1"],
      pulse: ["r2"],
      extra: vipRow("failing over...", "port 1", "active"),
    }),
    counters: counters({ "Missed hellos": "3", Action: "R2 promoting" }),
    lines: [4],
  },
  {
    title: "R2 promotes and sends Gratuitous ARP",
    text: "R2 takes ownership of 10.1.0.1 and broadcasts a Gratuitous ARP from the Virtual MAC. The L2 switch instantly moves VMAC to port 2; Host A sees zero IP or ARP change.",
    callout: { kind: "idea", text: "Because the virtual MAC never changes, hosts keep sending without even noticing failover." },
    scene: draw({
      master: "r2",
      down: ["r1"],
      pulse: ["r2"],
      camTo: "r2",
      packets: [
        { id: "garp", host: "sw", from: "r2", place: leftOf(NODES.sw), text: "GARP VMAC", tone: "done" },
        { id: "flow2", host: "wan", from: "r2", place: leftOf(NODES.wan), text: "restored", tone: "done" },
      ],
      extra: vipRow("R2", "port 2"),
    }),
    counters: counters({ "New Master": "R2", "CAM table": "VMAC -> R2" }),
    lines: [5],
  },
  {
    title: "Preemption and split-brain risk",
    text: "When R1 recovers, preempt lets higher-priority R1 reclaim Master. Watch out: if the L2 link between R1 and R2 breaks while both live, both claim Master (split-brain).",
    callout: { kind: "watch-out", text: "Two active Masters create duplicate MAC flaps and packet loss; keep redundant sync links." },
    scene: draw({
      master: "both",
      pulse: ["r1", "r2"],
      packets: [
        { id: "sb1", host: "sw", from: "r1", place: leftOf(NODES.r1), text: "I am Master!", tone: "active" },
        { id: "sb2", host: "sw", from: "r2", place: leftOf(NODES.r2), text: "I am Master!", tone: "active" },
      ],
      extra: vipRow("R1 & R2!", "flapping", "active"),
    }),
    counters: counters({ State: "split-brain", "Switch CAM": "flapping" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "VRRP and HSRP bind a Virtual IP and Virtual MAC to one Master router at a time. When it fails, Backup promotes and sends Gratuitous ARP to swing switch ports in milliseconds.",
    scene: draw({
      master: "r1",
      packets: [{ id: "ok", host: "wan", from: "r1", place: leftOf(NODES.wan), text: "HA traffic", tone: "done" }],
      extra: vipRow("R1", "port 1"),
    }),
  },
];

type VrrpState = { master: "r1" | "r2" | "none"; missed: number };

export const live: Live<VrrpState> = {
  machines: [
    { id: "r1", name: "R1 (Pri 150)" },
    { id: "r2", name: "R2 (Pri 100)" },
  ],
  every: 1.5,
  start: { master: "r1", missed: 0 },
  next: (state, [r1Up, r2Up]) => {
    if (!r1Up && !r2Up) return { master: "none", missed: 0 };
    if (r1Up) {
      if (state.master !== "r1") return { master: "r1", missed: 0 };
      return { master: "r1", missed: 0 };
    }
    // R1 is down, R2 is up
    if (state.master === "r1") {
      const nextMissed = state.missed + 1;
      if (nextMissed >= 2) return { master: "r2", missed: 0 };
      return { master: "r1", missed: nextMissed };
    }
    return { master: "r2", missed: 0 };
  },
  show: (state, [r1Up, r2Up]) => {
    const down: ("r1" | "r2")[] = [...(!r1Up ? (["r1"] as const) : []), ...(!r2Up ? (["r2"] as const) : [])];
    if (!r1Up && !r2Up) {
      return {
        title: "Both gateways are down",
        text: "Neither R1 nor R2 can answer for 10.1.0.1. Host traffic drops until at least one router recovers.",
        scene: draw({ master: "none", down, extra: vipRow("none", "blackhole", "active") }),
        counters: counters({ VIP: VIP, Master: "none", Traffic: "dropped" }),
      };
    }
    if (!r1Up && state.master === "r1") {
      return {
        title: "R1 stopped: hold timer counting down",
        text: `R2 has missed ${state.missed} advertisement${state.missed === 1 ? "" : "s"}. Until the hold timer expires, traffic still aims at R1.`,
        scene: draw({ master: "r1", down, pulse: ["r2"], extra: vipRow("hold timer...", "port 1", "active") }),
        counters: counters({ "Missed hellos": state.missed, Master: "R1 (stale)" }),
        lines: [4],
      };
    }
    if (state.master === "r2") {
      return {
        title: "R2 took over via Gratuitous ARP",
        text: "R2 promoted to Master and moved Virtual MAC 00:00:5e:00:01:0a to port 2. Hosts keep forwarding uninterrupted.",
        scene: draw({ master: "r2", down, camTo: "r2", extra: vipRow("R2", "port 2") }),
        counters: counters({ VIP: VIP, Master: "R2", "CAM port": "port 2" }),
        lines: [5],
      };
    }
    return {
      title: "R1 is Master for 10.1.0.1",
      text: "R1 owns the virtual IP and virtual MAC while R2 listens silently as Backup. Try turning R1 off in Live.",
      scene: draw({ master: "r1", down, camTo: "r1", extra: vipRow("R1", "port 1") }),
      counters: counters({ VIP: VIP, Master: "R1", "CAM port": "port 1" }),
      lines: [2, 3],
    };
  },
};

export const build: BuildSteps = (values) => {
  const pri1 = readNumber(values.pri1, "R1 priority", 1, 254);
  if (typeof pri1 === "string") return { error: pri1 };
  const pri2 = readNumber(values.pri2, "R2 priority", 1, 254);
  if (typeof pri2 === "string") return { error: pri2 };
  const preempt = values.preempt.trim().toLowerCase();
  if (preempt !== "yes" && preempt !== "no") return { error: "Preempt must be yes or no." };

  const winner: "r1" | "r2" = pri1 >= pri2 ? "r1" : "r2";
  const backup: "r1" | "r2" = winner === "r1" ? "r2" : "r1";
  const wName = winner.toUpperCase();
  const bName = backup.toUpperCase();
  const wPort = winner === "r1" ? "port 1" : "port 2";
  const bPort = backup === "r1" ? "port 1" : "port 2";
  const reclaims = preempt === "yes" && pri1 !== pri2;

  return {
    steps: [
      {
        title: `Election: ${wName} wins Master`,
        text: `${wName} (${winner === "r1" ? pri1 : pri2}) beats ${bName} (${backup === "r1" ? pri1 : pri2})${pri1 === pri2 ? " via higher interface IP tiebreaker" : ""}, claiming VIP ${VIP}.`,
        scene: draw({ master: winner, r1Pri: pri1, r2Pri: pri2, camTo: winner, extra: vipRow(wName, wPort) }),
        counters: counters({ R1: pri1, R2: pri2, Master: wName }),
        lines: [0, 1, 2],
      },
      {
        title: `${wName} fails: ${bName} promotes`,
        text: `After missed hellos, ${bName} promotes to Master and sends Gratuitous ARP so the switch swings VMAC to ${bPort}.`,
        scene: draw({
          master: backup,
          down: [winner],
          pulse: [backup],
          r1Pri: pri1,
          r2Pri: pri2,
          camTo: backup,
          packets: [{ id: "bgarp", host: "sw", from: backup, place: leftOf(NODES.sw), text: "GARP", tone: "done" }],
          extra: vipRow(bName, bPort),
        }),
        counters: counters({ Down: wName, Master: bName, "CAM port": bPort }),
        lines: [4, 5],
      },
      {
        title: reclaims ? `${wName} recovers and preempts` : `${wName} recovers as Backup`,
        text: reclaims
          ? `With preempt enabled and higher priority, ${wName} reclaims Master and moves VMAC back to ${wPort}.`
          : `${preempt === "no" ? "With preempt disabled" : "With equal priorities"}, ${bName} keeps Master to avoid an extra ARP flap.`,
        scene: draw({
          master: reclaims ? winner : backup,
          r1Pri: pri1,
          r2Pri: pri2,
          camTo: reclaims ? winner : backup,
          extra: vipRow(reclaims ? wName : bName, reclaims ? wPort : bPort),
        }),
        counters: counters({ Preempt: preempt, Master: reclaims ? wName : bName }),
        lines: [6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "vrrp-and-hsrp",
  title: "VRRP & HSRP Virtual Gateways",
  seoTitle: "VRRP and HSRP Virtual Gateways: Active-Standby Failover",
  description:
    "Learn how VRRP and HSRP share a virtual IP and MAC between Master and Backup routers for sub-second default gateway failover without host ARP changes.",
  intro:
    "VRRP (standard RFC 5798) and HSRP (Cisco) pair two or more routers behind a single virtual IP and virtual MAC address. Hosts always talk to that virtual gateway, so when the active router fails, the standby takes over via Gratuitous ARP without reconfiguring any client.",
  code: [
    "elect Master by highest priority (tie: IP)",
    "Master claims Virtual IP + Virtual MAC",
    "Master replies to ARP for VIP with VMAC",
    "every interval: Master multicasts hello",
    "Backup misses 3 hellos -> Master is dead",
    "Backup becomes Master, sends Gratuitous ARP",
    "if preempt and my_pri > master_pri: reclaim",
  ],
  steps,
  live: true,
  input: [
    { name: "pri1", label: "R1 priority (1-254)", value: "150" },
    { name: "pri2", label: "R2 priority (1-254)", value: "100" },
    { name: "preempt", label: "Preempt enabled (yes or no)", value: "yes" },
  ],
  questions: [
    {
      after: "Master answers ARP and forwards traffic",
      ask: "Why do VRRP and HSRP share a virtual MAC address in addition to a virtual IP?",
      options: [
        "So hosts do not need to update their ARP cache on failover",
        "Because Ethernet frames do not carry IP addresses",
        "To double the link bandwidth to 20 Gbps",
      ],
      answer: 0,
      why: "Hosts keep sending frames to the exact same VMAC; only the Layer 2 switch updates which port owns that VMAC.",
    },
    {
      after: "R2 promotes and sends Gratuitous ARP",
      ask: "What tells the L2 switch to forward gateway frames to R2 instead of dead R1?",
      options: [
        "Hosts re-running DHCP",
        "A Gratuitous ARP frame sent by R2 using the virtual MAC",
        "Spanning Tree recalculating root bridge",
      ],
      answer: 1,
      why: "R2 broadcasts a Gratuitous ARP with source MAC = VMAC, immediately updating the switch CAM table to R2's port.",
    },
  ],
  notes: [
    {
      title: "VRRP vs HSRP quick comparison",
      list: [
        "VRRP (RFC 5798): open standard, IP protocol 112, multicast 224.0.0.18, VMAC 00:00:5e:00:01:xx, preemption enabled by default.",
        "HSRP (RFC 2281): Cisco protocol, UDP port 1985, multicast 224.0.0.2 (v1) / 224.0.0.102 (v2), VMAC 00:00:0c:07:ac:xx, preemption off by default.",
      ],
    },
    {
      title: "Reaching sub-second failover",
      paragraphs: [
        "Classic 1-second hellos take ~3.4 seconds to fail over. Pairing VRRP/HSRP with BFD (Bidirectional Forwarding Detection) at 50 ms x 3 achieves failover in ~150 ms.",
      ],
    },
    {
      title: "Object tracking prevents blackholes",
      paragraphs: [
        "If R1's WAN uplink dies while its LAN port stays up, R1 still sends hellos and traps LAN traffic. Interface tracking lowers R1's priority (e.g. -60) when its WAN link drops so R2 preempts immediately.",
      ],
    },
  ],
  keywords: ["vrrp", "hsrp", "first hop redundancy", "virtual ip", "virtual mac", "gratuitous arp", "active standby", "preemption"],
  related: [
    { path: "/networking/arp-address-resolution", why: "How hosts resolve the gateway's virtual IP to its virtual MAC." },
    { path: "/networking/mac-learning-and-cam-tables", why: "How the L2 switch updates its port mapping on Gratuitous ARP." },
    { path: "/networking/anycast-routing", why: "How data center leaf switches scale active-active anycast gateways." },
  ],
};
