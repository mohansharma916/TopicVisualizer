import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  lanA: [-10, 2.5],
  rA: [-4, 2.5],
  inet: [2, 5.5],
  rB: [8, 2.5],
  lanB: [14, 2.5],
};

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  tunnelOn?: boolean;
  active?: keyof typeof NODES;
  pulse?: keyof typeof NODES;
  pkt?: { host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ tunnelOn = true, active, pulse, pkt, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined => (active === id ? "done" : undefined);
  return topology(
    [
      { id: "lanA", piece: "phone", place: NODES.lanA, name: "10.1.0.5 (Site A)", tone: toneOf("lanA") },
      { id: "rA", piece: "gate", place: NODES.rA, name: "Tunnel A (198.51.100.1)", tone: toneOf("rA"), pulse: pulse === "rA" },
      { id: "inet", piece: "router", place: NODES.inet, name: "ISP Transit", tone: toneOf("inet"), pulse: pulse === "inet" },
      { id: "rB", piece: "gate", place: NODES.rB, name: "Tunnel B (203.0.113.2)", tone: toneOf("rB") },
      { id: "lanB", piece: "server", place: NODES.lanB, name: "10.2.0.9 (Site B)", tone: toneOf("lanB") },
    ],
    [
      ["lanA", "rA", { flow: 1 }],
      ["rA", "inet", { flow: 1 }],
      ["inet", "rB", { flow: 1 }],
      ...(tunnelOn ? ([["rA", "rB", { dashed: true, tone: "done" as const }]] as ["rA", "rB", { dashed: true; tone: "done" }][]) : []),
      ["rB", "lanB", { flow: 1 }],
    ],
    [
      ...(pkt ? [packetAt("pkt", pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
      ...(stack ? headerStack("gre", [-5, 11.5], stack) : []),
      ...extra,
    ],
  );
}

const steps: Step[] = [
  {
    title: "Private packets fail across transit cores",
    text: "Host 10.1.0.5 sends a packet to 10.2.0.9 (or an OSPF multicast packet). ISP transit routers hold no routes for private RFC 1918 subnets and drop the packet immediately.",
    scene: draw({
      tunnelOn: false,
      pulse: "inet",
      pkt: { host: "inet", from: "rA", text: "10.2/16 drop", lost: true },
      stack: [{ label: "L2" }, { label: "IP 10.1 -> 10.2", tone: "active" }, { label: "TCP" }, { label: "Data" }],
    }),
    counters: counters({ Inner: "10.1 -> 10.2", "ISP route": "None -> Drop" }),
  },
  {
    title: "IP-in-IP (Proto 4): bare 20-byte wrap",
    text: "IP-in-IP prepends only a 20-byte outer IPv4 header with Protocol = 4 (or 41 for IPv6-in-IPv4). It adds minimal overhead, but cannot carry Ethernet frames, MPLS, or arbitrary Layer 2 protocols.",
    callout: { kind: "idea", text: "Protocol 4 means 'another IPv4 header follows immediately after this one.'" },
    scene: draw({
      active: "rA",
      pkt: { host: "inet", from: "rA", text: "Proto 4", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "Outer IP (p=4)", tone: "done", height: 0.56 },
        { label: "Inner IP 10.2.0.9" },
        { label: "TCP" },
        { label: "Data" },
      ],
    }),
    counters: counters({ Overhead: "20 bytes", "Outer proto": "4 (IPIP)" }),
    lines: [0],
  },
  {
    title: "The 4-byte GRE shim header (Proto 47)",
    text: "Generic Routing Encapsulation inserts 4 bytes between the outer and inner headers: C/K/S flags (for optional checksum, 32-bit Key, or Sequence) plus a 16-bit EtherType (0x0800 IPv4, 0x86DD IPv6, 0x6558 Ethernet).",
    scene: draw({
      active: "rA",
      extra: wordRow("grehdr", [-5, 11.5], [
        { text: "Flags C|K|S (13b)", tone: "active" },
        { text: "Ver=0 (3b)" },
        { text: "Proto Type (16b: 0x0800)", tone: "done" },
      ]),
    }),
    counters: counters({ "GRE base": "4 bytes", "Outer proto": "47 (GRE)" }),
    lines: [1, 2],
  },
  {
    title: "Encapsulating at Tunnel Source (rA)",
    text: "Router A takes the whole inner packet (10.1.0.5 -> 10.2.0.9), prepends the 4-byte GRE header, and wraps both inside a routable outer IPv4 header (198.51.100.1 -> 203.0.113.2, proto=47).",
    scene: draw({
      active: "rA",
      pkt: { host: "rA", from: "lanA", text: "Encap GRE", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "Outer IP (p=47)", tone: "done", height: 0.56 },
        { label: "GRE 0x0800", tone: "active", height: 0.56 },
        { label: "Inner IP 10.2.0.9" },
        { label: "Data" },
      ],
    }),
    counters: counters({ Overhead: "24 bytes", "Outer TTL": 64 }),
    lines: [1, 2, 3],
  },
  {
    title: "Transit forwards solely on the outer IP",
    text: "The ISP router only reads outer destination 203.0.113.2 and decrements the outer TTL. The inner 10.1.0.5 -> 10.2.0.9 packet stays untouched—so the entire transit path looks like one hop to Site A.",
    scene: draw({
      active: "inet",
      pkt: { host: "inet", from: "rA", text: "-> 203.0.113.2", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "Outer IP (TTL=63)", tone: "done", height: 0.56 },
        { label: "GRE 0x0800", height: 0.56 },
        { label: "Inner IP (TTL intact)" },
        { label: "Data" },
      ],
    }),
    counters: counters({ "ISP lookup": "203.0.113.2", "Inner TTL": "Unchanged" }),
    lines: [4],
  },
  {
    title: "Decapsulating at Tunnel Destination (rB)",
    text: "Router B sees outer destination 203.0.113.2 and protocol 47. It strips the 20-byte outer IP and 4-byte GRE header, reads EtherType 0x0800, and routes the native inner packet to 10.2.0.9.",
    scene: draw({
      active: "rB",
      pkt: { host: "lanB", from: "rB", text: "10.2.0.9", tone: "done" },
      stack: [{ label: "L2" }, { label: "Inner IP 10.2.0.9", tone: "done" }, { label: "TCP" }, { label: "Data" }],
    }),
    counters: counters({ Action: "Strip 24B", Delivered: "10.2.0.9" }),
    lines: [5],
  },
  {
    title: "MTU shrink and zero native encryption",
    text: "A 24-byte GRE header lowers a 1500-byte link to 1476 bytes (or 1472 with a 4-byte GRE Key). Also, GRE sends payloads in cleartext—pair GRE inside IPsec when crossing untrusted WANs.",
    callout: { kind: "watch-out", text: "Forgetting to lower tunnel MTU or clamp TCP MSS causes silent DF=1 black holes." },
    scene: draw({
      active: "rA",
      pulse: "rA",
      pkt: { host: "inet", from: "rA", text: "1524B > MTU", lost: true },
      stack: [
        { label: "Outer 20B", tone: "active" },
        { label: "GRE 4B", tone: "active" },
        { label: "1500B Inner?", tone: "active" },
      ],
    }),
    counters: counters({ "Effective MTU": "1476 bytes", Encryption: "None (cleartext)" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "IP-in-IP (20B, proto 4) and GRE (24B, proto 47) wrap whole packets inside routable outer IP headers so private subnets, multicast, and non-IP protocols cross incompatible transit networks—at the cost of reduced MTU.",
    scene: draw({
      active: "lanB",
      stack: [
        { label: "Outer IP (20B)", tone: "done" },
        { label: "GRE (4B)", tone: "active" },
        { label: "Inner IP", tone: "done" },
        { label: "Payload" },
      ],
    }),
    counters: counters({ IPIP: "20B (IP only)", GRE: "24B (Any L3/L2)" }),
  },
];

export const build: BuildSteps = (values) => {
  const mode = values.mode.trim().toLowerCase();
  if (mode !== "ipip" && mode !== "gre") return { error: "Tunnel type must be ipip or gre." };
  const mtu = readNumber(values.mtu, "Underlay MTU (bytes)", 576, 9000);
  if (typeof mtu === "string") return { error: mtu };
  const keyOpt = values.key.trim().toLowerCase();
  if (keyOpt !== "yes" && keyOpt !== "no") return { error: "GRE Key extension must be yes or no." };

  const overhead = mode === "ipip" ? 20 : keyOpt === "yes" ? 28 : 24;
  const innerMtu = mtu - overhead;
  const protoNum = mode === "ipip" ? 4 : 47;

  const stack: LayerSpec[] =
    mode === "ipip"
      ? [{ label: "L2" }, { label: "Outer IP (p=4)", tone: "done", height: 0.56 }, { label: "Inner IP" }, { label: "Data" }]
      : [
          { label: "L2" },
          { label: "Outer IP (p=47)", tone: "done", height: 0.56 },
          { label: keyOpt === "yes" ? "GRE+Key (8B)" : "GRE (4B)", tone: "active", height: 0.56 },
          { label: "Inner IP" },
          { label: "Data" },
        ];

  return {
    steps: [
      {
        title: `Encapsulate with ${mode.toUpperCase()} (${overhead}B overhead)`,
        text: `Router A prepends a 20-byte outer IP header (proto=${protoNum})${mode === "gre" ? ` plus a ${overhead - 20}-byte GRE header` : ""}, reducing inner MTU from ${mtu} to ${innerMtu} bytes.`,
        scene: draw({
          active: "rA",
          pkt: { host: "rA", from: "lanA", text: `Proto ${protoNum}`, tone: "done" },
          stack,
        }),
        lines: mode === "ipip" ? [0] : [1, 2, 3],
        counters: counters({ Overhead: `${overhead} B`, "Inner MTU": `${innerMtu} B` }),
      },
      {
        title: "Transit routes outer header across ISP",
        text: `ISP routers forward strictly on outer destination 203.0.113.2, keeping inner 10.1 -> 10.2 headers and inner TTL untouched.`,
        scene: draw({
          active: "inet",
          pkt: { host: "inet", from: "rA", text: "203.0.113.2", tone: "done" },
          stack,
        }),
        lines: [4],
        counters: counters({ "Outer dst": "203.0.113.2", "Inner TTL": "Intact" }),
      },
      {
        title: "Router B strips tunnel and delivers",
        text: `Router B strips ${overhead} bytes of outer encapsulation and delivers the original ${innerMtu}-byte-safe IP packet to 10.2.0.9.`,
        scene: draw({
          active: "lanB",
          pkt: { host: "lanB", from: "rB", text: "10.2.0.9", tone: "done" },
          stack: [{ label: "L2" }, { label: "Inner IP 10.2.0.9", tone: "done" }, { label: "Data" }],
        }),
        lines: [5, 6],
        counters: counters({ Stripped: `${overhead} B`, Delivered: "10.2.0.9" }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "tunnels-and-gre",
  title: "IP-in-IP & GRE Tunnels",
  seoTitle: "IP-in-IP vs GRE Tunnel Encapsulation & MTU Overhead",
  description:
    "Inspect how IP-in-IP (Proto 4) and GRE (Proto 47) wrap inner packets inside outer IP headers, and calculate exact tunnel MTU overhead.",
  intro:
    "When packets must cross a transit network that lacks routes for private addresses, IPv6, or multicast routing protocols, routers wrap them inside another IP header. IP-in-IP and GRE build point-to-point logical links across any IPv4 fabric.",
  code: [
    "IPIP: prepend 20B outer IPv4 (proto=4)",
    "GRE: prepend 4B shim (flags + EtherType)",
    "  optional: +4B Checksum, +4B Key, +4B Seq",
    "prepend 20B outer IPv4 (proto=47)",
    "ISP: route only on outer dstIP",
    "egress: strip outer IP + GRE -> fwd inner",
    "tunnel_mtu = underlay_mtu - 24 (or -28)",
  ],
  steps,
  input: [
    { name: "mode", label: "Tunnel type (ipip or gre)", value: "gre" },
    { name: "mtu", label: "Underlay MTU (576-9000 bytes)", value: "1500" },
    { name: "key", label: "GRE Key extension (yes or no)", value: "no" },
  ],
  questions: [
    {
      after: "The 4-byte GRE shim header (Proto 47)",
      ask: "Why does GRE add a 4-byte header on top of the outer IPv4 header instead of using IP-in-IP?",
      options: [
        "Its 16-bit Protocol Type lets GRE carry IPv6, Ethernet, MPLS, or multicast—not just IPv4",
        "GRE encrypts the inner payload with AES-256",
        "GRE compresses the inner IP header down to 4 bytes",
      ],
      answer: 0,
      why: "GRE's EtherType field identifies any Layer 3 or Layer 2 payload, whereas IP-in-IP (proto 4) only carries IPv4.",
    },
    {
      after: "MTU shrink and zero native encryption",
      ask: "Over a standard 1500-byte Ethernet underlay, what is the maximum inner packet size for basic GRE (no options)?",
      options: ["1480 bytes", "1476 bytes", "1450 bytes"],
      answer: 1,
      why: "1500 - 20B (outer IPv4) - 4B (GRE header) = 1476 bytes.",
    },
  ],
  notes: [
    {
      title: "IP Protocol Numbers to Remember",
      list: [
        "Protocol 4: IP-in-IP (IPv4 encapsulated in IPv4).",
        "Protocol 41: 6in4 (IPv6 encapsulated directly in IPv4).",
        "Protocol 47: GRE (Generic Routing Encapsulation, carrying any EtherType).",
      ],
    },
    {
      title: "GRE Keepalives and ECMP Keys",
      paragraphs: [
        "GRE is stateless, so a tunnel interface stays 'up' unless GRE keepalives (echoed back by the remote end) detect a black hole. Adding a 32-bit GRE Key separates multiple logical tunnels between the same two IPs.",
      ],
    },
    {
      title: "GRE Over IPsec",
      paragraphs: [
        "Because pure IPsec cannot carry OSPF/BGP multicast easily and pure GRE lacks encryption, enterprises routinely run OSPF inside GRE and encrypt the GRE packets with IPsec transport mode.",
      ],
    },
  ],
  keywords: ["GRE", "IP-in-IP", "encapsulation", "protocol 47", "tunnel MTU", "EtherType", "GRE over IPsec"],
  related: [
    { path: "/networking/vxlan-overlay-networks", why: "See how data centers scale Layer 2 tunneling with MAC-in-UDP and 24-bit VNIs." },
    { path: "/networking/path-mtu-discovery", why: "Understand why GRE tunnel overhead triggers DF=1 MTU black holes." },
    { path: "/networking/ipsec-ikev2-tunnels", why: "Add cryptographic confidentiality and integrity to GRE tunnels." },
  ],
};
