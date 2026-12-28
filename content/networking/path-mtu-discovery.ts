import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, rightOf, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places = {
  src: [-10.5, 4],
  r1: [-3.5, 4],
  r2: [3.5, 4],
  dst: [10.5, 4],
} satisfies Record<string, Place>;

const links: LinkSpec[] = [
  ["src", "r1"],
  ["r1", "r2", { dashed: true, tone: "done" }],
  ["r2", "dst"],
];

type Picture = {
  srcTone?: Tone;
  r1Tone?: Tone;
  r1Pulse?: boolean;
  r2Tone?: Tone;
  dstTone?: Tone;
  props?: Entity[];
};

function draw({ srcTone, r1Tone, r1Pulse, r2Tone, dstTone, props = [] }: Picture = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "src", piece: "phone", place: places.src, name: "sender (1500)", tone: srcTone },
    { id: "r1", piece: "router", place: places.r1, name: "R1 (tunnel in)", tone: r1Tone, pulse: r1Pulse },
    { id: "r2", piece: "router", place: places.r2, name: "R2 (tunnel out)", tone: r2Tone },
    { id: "dst", piece: "server", place: places.dst, name: "receiver", tone: dstTone },
  ];
  return topology(nodes, links, props);
}

const stackAt = (ipBytes: number, tcpBytes: number, dataBytes: number, df: string, tone?: Tone) =>
  headerStack("pkt", [-2.5, 11.5], [
    { label: `IP ${ipBytes}B (${df})`, tone: tone ?? "base" },
    { label: `TCP ${tcpBytes}B`, tone: "base" },
    { label: `Data ${dataBytes}B`, tone: tone ?? "done" },
  ]);

const steps: Step[] = [
  {
    title: "A tunnel shrinks the path mid-flight",
    text: "Your sender sits on 1500-byte Ethernet, so TCP picks a 1460-byte payload (MSS). Between R1 and R2, a VPN tunnel adds headers and caps packets at 1400 bytes.",
    scene: draw({
      props: stackAt(20, 20, 1460, "DF=1"),
    }),
    counters: counters({ "LAN MTU": "1500 B", "Tunnel MTU": "1400 B", "TCP MSS": "1460 B" }),
  },
  {
    title: "Sender marks packets Don't Fragment",
    text: "Path MTU Discovery sets the IPv4 Don't Fragment bit (DF=1). That tells every router along the path: never slice this packet if it is too big; drop it and tell me instead.",
    callout: { kind: "idea", text: "In IPv6, routers never fragment at all, so PMTUD is mandatory for every flow." },
    scene: draw({
      srcTone: "done",
      props: [
        packetAt("probe1", "r1", "src", leftOf(places.r1), "1500B DF=1", { tone: "done" }),
        ...stackAt(20, 20, 1460, "DF=1", "done"),
      ],
    }),
    counters: counters({ "Packet size": "1500 B", "DF flag": 1 }),
    lines: [0, 1],
  },
  {
    title: "R1 hits the 1400-byte tunnel wall",
    text: "R1 checks the next hop: the 1500-byte packet exceeds the 1400-byte tunnel MTU, and DF=1 forbids fragmenting it. R1 has no choice except to drop the packet.",
    scene: draw({
      r1Tone: "active",
      r1Pulse: true,
      props: [
        packetAt("drop1", "r1", "src", leftOf(places.r1), "DROP", { lost: true }),
        ...stackAt(20, 20, 1460, "1500 > 1400", "active"),
      ],
    }),
    counters: counters({ "Packet size": "1500 B", "Next-hop MTU": "1400 B", Status: "Dropped" }),
    lines: [2, 3],
  },
  {
    title: "ICMP Type 3 Code 4 carries the MTU",
    text: "R1 replies with ICMP Destination Unreachable, Code 4 (Fragmentation Needed). Inside that ICMP header, R1 writes the exact bottleneck: Next-Hop MTU = 1400.",
    scene: draw({
      r1Tone: "active",
      srcTone: "base",
      props: [
        packetAt("icmp", "src", "r1", rightOf(places.src), "ICMP 1400", { tone: "active" }),
      ],
    }),
    counters: counters({ "ICMP Type/Code": "3 / 4", "Reported MTU": "1400 B" }),
    lines: [3, 4],
  },
  {
    title: "Shrink Path MTU and clamp TCP MSS",
    text: "The sender records 1400 bytes in its Path MTU cache for this destination and shrinks TCP MSS from 1460 to 1360 bytes (1400 - 20 IP - 20 TCP).",
    scene: draw({
      srcTone: "done",
      props: stackAt(20, 20, 1360, "DF=1", "done"),
    }),
    counters: counters({ "Cached PMTU": "1400 B", "New MSS": "1360 B" }),
    lines: [5],
  },
  {
    title: "Smaller probe sails across the tunnel",
    text: "TCP re-segments the data into 1360-byte chunks (1400B total with DF=1). R1 encapsulates it cleanly inside the tunnel, and it reaches the receiver with zero fragmentation.",
    scene: draw({
      srcTone: "done",
      r1Tone: "done",
      r2Tone: "done",
      dstTone: "done",
      props: [
        packetAt("ok1", "dst", "src", leftOf(places.dst), "1400B OK", { tone: "done" }),
        ...stackAt(20, 20, 1360, "DF=1", "done"),
      ],
    }),
    counters: counters({ "Packet size": "1400 B", "Tunnel MTU": "1400 B", Status: "Delivered" }),
    lines: [6],
  },
  {
    title: "Watch out: ICMP black holes stall flows",
    text: "If an over-strict firewall silently drops ICMP Type 3 Code 4 messages, the sender never learns about the 1400-byte limit. It keeps retrying 1500B packets forever and the connection hangs.",
    callout: { kind: "watch-out", text: "Fix black holes with Packetization Layer PMTUD (PLPMTUD, RFC 4821) or MSS clamping at tunnel edges." },
    scene: draw({
      r1Tone: "active",
      r1Pulse: true,
      props: [
        packetAt("bh1", "r1", "src", leftOf(places.r1), "1500B stuck", { lost: true }),
      ],
    }),
    counters: counters({ "ICMP reply": "Blocked", Result: "Black hole" }),
    lines: [3],
  },
  {
    title: "The whole idea",
    text: "Send with DF=1, catch ICMP Fragmentation Needed messages carrying the bottleneck MTU, and lower your packet size and TCP MSS to match. You avoid mid-path fragmentation while discovering the true path ceiling.",
    scene: draw({
      srcTone: "done",
      r1Tone: "done",
      r2Tone: "done",
      dstTone: "done",
      props: stackAt(20, 20, 1360, "PMTU=1400", "done"),
    }),
    counters: counters({ "Discovered PMTU": "1400 B", "Optimal MSS": "1360 B" }),
  },
];

export const build: BuildSteps = ({ packetSize, tunnelMtu }) => {
  const pkt = readNumber(packetSize, "Packet size", 576, 9000);
  if (typeof pkt === "string") return { error: pkt };
  const mtu = readNumber(tunnelMtu, "Tunnel MTU", 576, 9000);
  if (typeof mtu === "string") return { error: mtu };

  const mss = mtu - 40;
  if (pkt <= mtu) {
    return {
      steps: [
        {
          title: `Send ${pkt}B packet with DF=1`,
          text: `Sender transmits ${pkt} bytes (${pkt - 40}B TCP payload) with DF=1 toward the ${mtu}B tunnel.`,
          scene: draw({ srcTone: "done", props: [packetAt("p1", "r1", "src", leftOf(places.r1), `${pkt}B`, { tone: "done" }), ...stackAt(20, 20, pkt - 40, "DF=1", "done")] }),
          counters: counters({ "Packet size": `${pkt} B`, "Tunnel MTU": `${mtu} B` }),
          lines: [0, 1],
        },
        {
          title: "Fits the tunnel on the first try",
          text: `Since ${pkt} <= ${mtu}, R1 forwards the packet without dropping it or sending ICMP Type 3 Code 4.`,
          scene: draw({ srcTone: "done", r1Tone: "done", r2Tone: "done", dstTone: "done", props: [packetAt("p2", "dst", "r1", leftOf(places.dst), `${pkt}B OK`, { tone: "done" })] }),
          counters: counters({ Status: "Delivered", "ICMP needed": "No" }),
          lines: [6],
        },
      ],
    };
  }

  return {
    steps: [
      {
        title: `Probe at ${pkt}B with DF=1`,
        text: `Sender starts with a ${pkt}-byte packet (${pkt - 40}B payload) marked DF=1, larger than the ${mtu}-byte tunnel.`,
        scene: draw({ srcTone: "done", props: [packetAt("p1", "r1", "src", leftOf(places.r1), `${pkt}B`, { tone: "done" }), ...stackAt(20, 20, pkt - 40, "DF=1")] }),
        counters: counters({ "Packet size": `${pkt} B`, "Tunnel MTU": `${mtu} B` }),
        lines: [0, 1],
      },
      {
        title: `R1 drops ${pkt}B and sends ICMP`,
        text: `${pkt} > ${mtu} and DF=1 forbids slicing. R1 drops the packet and returns ICMP Type 3 Code 4 with MTU=${mtu}.`,
        scene: draw({
          r1Tone: "active",
          r1Pulse: true,
          props: [
            packetAt("drop", "r1", "src", leftOf(places.r1), "DROP", { lost: true }),
            packetAt("icmp", "src", "r1", rightOf(places.src), `MTU=${mtu}`, { tone: "active" }),
          ],
        }),
        counters: counters({ "Dropped": `${pkt} B`, "Reported MTU": `${mtu} B` }),
        lines: [2, 3, 4],
      },
      {
        title: `Lower MSS to ${mss}B and succeed`,
        text: `Sender updates Path MTU to ${mtu}B and clamps TCP MSS to ${mss}B (${mtu} - 40). The smaller packet crosses cleanly.`,
        scene: draw({
          srcTone: "done",
          r1Tone: "done",
          r2Tone: "done",
          dstTone: "done",
          props: [
            packetAt("ok", "dst", "src", leftOf(places.dst), `${mtu}B OK`, { tone: "done" }),
            ...stackAt(20, 20, mss, "DF=1", "done"),
          ],
        }),
        counters: counters({ "New PMTU": `${mtu} B`, "New MSS": `${mss} B` }),
        lines: [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "path-mtu-discovery",
  title: "Path MTU Discovery (PMTUD)",
  seoTitle: "Path MTU Discovery (PMTUD): DF=1, ICMP & MSS Clamping",
  description:
    "See how Path MTU Discovery probes links with DF=1, handles ICMP Fragmentation Needed messages, and lowers TCP MSS to avoid black holes.",
  intro:
    "Path MTU Discovery finds the smallest packet size allowed anywhere along an end-to-end route without router fragmentation. Senders mark packets DF=1, listen for ICMP Fragmentation Needed replies carrying the tightest link MTU, and shrink their packets and TCP MSS to fit.",
  code: [
    "pmtu = local_interface_mtu",
    "send packet with IPv4 DF = 1",
    "if router_next_mtu < packet_len and DF == 1:",
    "  drop packet; send ICMP Type 3 Code 4 (mtu)",
    "if sender receives ICMP Frag Needed(mtu):",
    "  pmtu = mtu; tcp_mss = mtu - ip_hdr - tcp_hdr",
    "retransmit segments sized <= pmtu",
  ],
  steps,
  input: [
    { name: "packetSize", label: "Initial packet size (bytes)", value: "1500" },
    { name: "tunnelMtu", label: "Tunnel MTU (bytes)", value: "1400" },
  ],
  questions: [
    {
      after: "R1 hits the 1400-byte tunnel wall",
      ask: "Why doesn't R1 just split the 1500-byte packet into two smaller fragments?",
      options: [
        "IPv4 routers never fragment packets",
        "The sender set DF=1, forbidding fragmentation",
        "TCP packets are encrypted inside IP",
      ],
      answer: 1,
      why: "DF=1 explicitly forbids routers from fragmenting; R1 must drop the packet and send an ICMP Type 3 Code 4 notice.",
    },
    {
      after: "Shrink Path MTU and clamp TCP MSS",
      ask: "If the discovered Path MTU is 1400 bytes (20B IPv4 + 20B TCP), what is the new TCP MSS?",
      options: ["1400 bytes", "1380 bytes", "1360 bytes"],
      answer: 2,
      why: "Subtract both the 20-byte IPv4 header and 20-byte TCP header: 1400 - 40 = 1360 bytes of TCP payload.",
    },
  ],
  notes: [
    {
      title: "MTU vs MSS at a glance",
      list: [
        "MTU (Maximum Transmission Unit): largest Layer 3 IP packet a link carries (e.g. 1500 bytes on Ethernet).",
        "MSS (Maximum Segment Size): largest TCP payload inside that packet, usually MTU minus 40 bytes (IPv4) or 60 bytes (IPv6).",
        "Tunnels (GRE, IPsec, WireGuard, VXLAN) add outer headers, shrinking the inner MTU below 1500 bytes.",
      ],
    },
    {
      title: "Inspecting PMTU and fixing black holes",
      list: [
        "Linux caches per-destination Path MTU in the route cache: check with `ip route get <dest>`.",
        "Test path limits manually with `ping -M do -s 1472 <host>` (1472 + 20 IP + 8 ICMP = 1500B).",
        "TCP MSS clamping (`iptables -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu`) avoids relying on ICMP.",
      ],
    },
    {
      title: "Why IPv6 makes PMTUD mandatory",
      paragraphs: [
        "IPv6 routers never fragment packets in flight, so every IPv6 host behaves as if DF=1 is always set. Dropping ICMPv6 Packet Too Big (Type 2) breaks IPv6 connections immediately.",
      ],
    },
  ],
  keywords: ["pmtud", "path mtu discovery", "df bit", "icmp fragmentation needed", "mss clamping", "mtu black hole", "tunnel mtu"],
  related: [
    { path: "/networking/ip-fragmentation", why: "What happens when DF=0 and an IPv4 router splits the packet instead." },
    { path: "/networking/mtu-black-hole-debugging", why: "How to diagnose and fix flows stalled by blocked ICMP messages." },
    { path: "/networking/tunnels-and-gre", why: "Why encapsulation shrinks the effective MTU between routers." },
  ],
};
