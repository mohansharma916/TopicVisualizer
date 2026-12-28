import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, rightOf, ruleTable, topology, type Place } from "../networking";

const NODES: Record<string, Place> = {
  laptop: [-10, 2.5],
  nat: [-4, 2.5],
  inet: [2, 5.5],
  gw: [8, 2.5],
  app: [14, 2.5],
};

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  tunnelOn?: boolean;
  natDown?: boolean;
  active?: keyof typeof NODES;
  pulse?: keyof typeof NODES;
  laptopName?: string;
  pkt?: { host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean; side?: "left" | "right" };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ tunnelOn = true, natDown = false, active, pulse, laptopName, pkt, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined => (active === id ? "done" : undefined);
  return topology(
    [
      { id: "laptop", piece: "phone", place: NODES.laptop, name: laptopName ?? "Peer A (10.10.0.2)", tone: toneOf("laptop"), pulse: pulse === "laptop" },
      { id: "nat", piece: "router", place: NODES.nat, name: "Home NAT (198.51.100.10)", tone: toneOf("nat"), down: natDown },
      { id: "inet", piece: "router", place: NODES.inet, name: "ISP Transit", tone: toneOf("inet"), pulse: pulse === "inet" },
      { id: "gw", piece: "gate", place: NODES.gw, name: "Peer B (203.0.113.5:51820)", tone: toneOf("gw"), pulse: pulse === "gw" },
      { id: "app", piece: "server", place: NODES.app, name: "App (10.20.0.8)", tone: toneOf("app") },
    ],
    [
      ["laptop", "nat", { flow: natDown ? 0 : 1 }],
      ["nat", "inet", { flow: natDown ? 0 : 1 }],
      ["inet", "gw", { flow: 1 }],
      ...(tunnelOn ? ([["laptop", "gw", { dashed: true, tone: "done" as const }]] as ["laptop", "gw", { dashed: true; tone: "done" }][]) : []),
      ["gw", "app", { flow: 1 }],
    ],
    [
      ...(pkt
        ? [
            packetAt(
              "pkt",
              pkt.host,
              pkt.from,
              pkt.side === "right" ? rightOf(NODES[pkt.host]) : leftOf(NODES[pkt.host]),
              pkt.text,
              { tone: pkt.tone, lost: pkt.lost, size: 0.74 },
            ),
          ]
        : []),
      ...(stack ? headerStack("wg", [-6.5, 11.5], stack) : []),
      ...extra,
    ],
  );
}

const cryptoTable = (endpoint = "198.51.100.10:51820", allowed = "10.10.0.2/32", tone: Tone = "done") =>
  ruleTable("ckr", [-6, 11.5], [
    { id: "hdr", cells: ["Peer Public Key", "Endpoint", "AllowedIPs"], tone: "muted" },
    { id: "pA", cells: ["kA9f...x2Q=", endpoint, allowed], tone },
    { id: "pB", cells: ["kB3x...m7P=", "203.0.113.5:51820", "10.20.0.0/24"] },
  ]);

const steps: Step[] = [
  {
    title: "Legacy VPN bloat vs stateless routing",
    text: "Traditional VPNs require heavy daemon negotiation, separate firewall ACLs, and fixed endpoint IPs—breaking whenever a laptop switches from Wi-Fi to LTE. WireGuard strips the tunnel down to ~4,000 lines of kernel code.",
    scene: draw({
      tunnelOn: false,
      pulse: "inet",
      pkt: { host: "inet", from: "nat", text: "10.20.0.8 drop", lost: true },
    }),
    counters: counters({ "Code size": "~4,000 LoC", Transport: "UDP :51820" }),
  },
  {
    title: "Cryptokey Routing: bind pubkey to AllowedIPs",
    text: "WireGuard's core idea is Cryptokey Routing: a single table maps each peer's Curve25519 public key directly to its AllowedIPs. Outbound checks dst IP to pick a peer; inbound verifies inner src IP against AllowedIPs.",
    callout: { kind: "idea", text: "AllowedIPs acts as both the outbound routing table and the inbound source-IP firewall." },
    scene: draw({
      active: "gw",
      extra: cryptoTable(),
    }),
    counters: counters({ Lookup: "dst_ip -> pubkey", "Reverse check": "inner_src" }),
    lines: [0, 5],
  },
  {
    title: "Noise_IKpsk2: 1-RTT fixed-cipher handshake",
    text: "Instead of multi-round cipher negotiation, Peer A sends a 148-byte Noise_IK Initiation over UDP/51820 using Peer B's known static key. Peer B replies in 92 bytes—one round trip establishes symmetric session keys.",
    scene: draw({
      active: "gw",
      pkt: { host: "gw", from: "laptop", text: "Noise Init 148B", tone: "done" },
      extra: cryptoTable(),
    }),
    counters: counters({ Handshake: "1 RTT", "Init / Resp": "148B / 92B" }),
    lines: [1],
  },
  {
    title: "Fixed cryptographic suite (no downgrade)",
    text: "WireGuard hardcodes modern primitives: Curve25519 for ECDH, ChaCha20-Poly1305 for authenticated encryption, BLAKE2s for hashing, and SipHash24 for hash tables. Zero cipher-suite negotiation means zero downgrade attacks.",
    scene: draw({
      active: "laptop",
      stack: [
        { label: "Curve25519", tone: "done", height: 0.56 },
        { label: "ChaCha20-Poly1305", tone: "active", height: 0.56 },
        { label: "BLAKE2s", tone: "done", height: 0.56 },
        { label: "SipHash24" },
      ],
    }),
    counters: counters({ AEAD: "ChaCha20-Poly1305", KDF: "BLAKE2s" }),
    lines: [1, 3],
  },
  {
    title: "UDP/51820 data packet and 60B IPv4 overhead",
    text: "Each data packet prepends 20B Outer IP, 8B UDP (:51820), 16B WireGuard header (receiver index + 64-bit counter), and appends a 16B Poly1305 auth tag—totaling 60 bytes over IPv4 (MTU 1420).",
    scene: draw({
      active: "inet",
      pkt: { host: "inet", from: "laptop", text: "UDP :51820", tone: "done" },
      stack: [
        { label: "Outer IP (20B)", tone: "done", height: 0.56 },
        { label: "UDP :51820 (8B)", tone: "done", height: 0.56 },
        { label: "WG Hdr (16B)", tone: "active", height: 0.56 },
        { label: "Enc Inner IP" },
        { label: "Poly1305 (16B)", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ "IPv4 overhead": "60 bytes", "Default MTU": "1420 bytes" }),
    lines: [2, 3],
  },
  {
    title: "Silent drops and 64-bit anti-replay window",
    text: "Unauthenticated packets and failed Poly1305 tags are dropped silently with zero ICMP or error reply, making WireGuard invisible to port scanners. A 64-bit counter plus sliding window rejects replayed packets.",
    callout: { kind: "watch-out", text: "Because WireGuard never responds to invalid probes, firewall troubleshooting relies on handshake timestamps." },
    scene: draw({
      active: "gw",
      pulse: "gw",
      pkt: { host: "gw", from: "inet", text: "Bad tag drop", lost: true },
    }),
    counters: counters({ "Bad packet": "Silent drop", Counter: "64-bit monotonic" }),
    lines: [4],
  },
  {
    title: "Seamless IP roaming when networks switch",
    text: "Your laptop moves from Home Wi-Fi to LTE (192.0.2.44:41902). Once Peer B verifies the Poly1305 tag under Peer A's key, it updates Peer A's endpoint IP:port automatically—zero dropped TCP sessions.",
    callout: { kind: "idea", text: "Set PersistentKeepalive = 25s behind stateful NATs so inbound return paths stay open." },
    scene: draw({
      natDown: true,
      active: "gw",
      laptopName: "Peer A (LTE 192.0.2.44)",
      pkt: { host: "gw", from: "laptop", text: "New src IP!", tone: "done" },
      extra: cryptoTable("192.0.2.44:41902", "10.10.0.2/32", "active"),
    }),
    counters: counters({ Roaming: "Instant", Keepalive: "25s optional" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "WireGuard binds each peer's Curve25519 public key directly to AllowedIPs, completes a silent 1-RTT Noise handshake over UDP/51820, and encrypts inner IP packets with ChaCha20-Poly1305—delivering 60B IPv4 overhead and effortless roaming.",
    scene: draw({
      active: "app",
      pkt: { host: "app", from: "gw", text: "10.20.0.8", tone: "done" },
      extra: cryptoTable("192.0.2.44:41902", "10.10.0.2/32", "done"),
    }),
    counters: counters({ Protocol: "UDP/51820", Overhead: "60B IPv4 / 80B IPv6" }),
  },
];

function validCidr(raw: string): string | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(raw.trim());
  if (!m) return null;
  const octets = m.slice(1, 5).map(Number);
  const mask = Number(m[5]);
  if (octets.some((o) => o > 255) || mask > 32) return null;
  return `${octets.join(".")}/${mask}`;
}

export const build: BuildSteps = (values) => {
  const outer = values.outer.trim().toLowerCase();
  if (outer !== "ipv4" && outer !== "ipv6") return { error: "Outer IP version must be ipv4 or ipv6." };
  const mtu = readNumber(values.mtu, "Underlay MTU (bytes)", 1280, 9000);
  if (typeof mtu === "string") return { error: mtu };
  const prefix = validCidr(values.prefix);
  if (!prefix) return { error: "AllowedIPs must be a valid IPv4 CIDR like 10.20.0.0/24." };

  const outerIpBytes = outer === "ipv4" ? 20 : 40;
  const overhead = outerIpBytes + 8 + 16 + 16; // Outer IP + UDP + WG hdr + Poly1305 tag
  const tunnelMtu = mtu - overhead;

  return {
    steps: [
      {
        title: `Bind peer key to ${prefix}`,
        text: `Cryptokey Routing binds Peer B's public key kB3x...m7P= to AllowedIPs ${prefix}. Outbound traffic targeting ${prefix} selects Peer B automatically.`,
        scene: draw({
          active: "gw",
          extra: ruleTable("ckr", [-6, 11.5], [
            { id: "hdr", cells: ["Peer Key", "Endpoint", "AllowedIPs"], tone: "muted" },
            { id: "pB", cells: ["kB3x...m7P=", "203.0.113.5:51820", prefix], tone: "done" },
          ]),
        }),
        lines: [0, 5],
        counters: counters({ AllowedIPs: prefix, "Outer IP": outer.toUpperCase() }),
      },
      {
        title: `Encapsulate over ${outer.toUpperCase()} (${overhead}B overhead)`,
        text: `Peer A wraps the inner IP packet in ${outerIpBytes}B ${outer.toUpperCase()}, 8B UDP (:51820), 16B WG header, and 16B Poly1305 tag—lowering tunnel MTU to ${tunnelMtu} bytes.`,
        scene: draw({
          active: "inet",
          pkt: { host: "inet", from: "laptop", text: "WG Data", tone: "done" },
          stack: [
            { label: `Out ${outer.toUpperCase()} (${outerIpBytes}B)`, tone: "done", height: 0.56 },
            { label: "UDP :51820 (8B)", tone: "done", height: 0.56 },
            { label: "WG Hdr (16B)", tone: "active", height: 0.56 },
            { label: "Inner IP" },
            { label: "Tag (16B)", tone: "active", height: 0.56 },
          ],
        }),
        lines: [2, 3],
        counters: counters({ Overhead: `${overhead} B`, "Tunnel MTU": `${tunnelMtu} B` }),
      },
      {
        title: "Verify tag and AllowedIPs at Peer B",
        text: `Peer B checks the 16B Poly1305 tag, validates the 64-bit replay counter, confirms the decrypted source belongs to ${prefix} policy, and forwards cleanly.`,
        scene: draw({
          active: "app",
          pkt: { host: "app", from: "gw", text: "Verified", tone: "done" },
        }),
        lines: [4, 5],
        counters: counters({ "Tunnel MTU": `${tunnelMtu} B`, Auth: "Poly1305 OK" }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "wireguard-vpn",
  title: "WireGuard VPN & Cryptokey Routing",
  seoTitle: "WireGuard VPN: Noise Handshake & Cryptokey Routing",
  description:
    "See how WireGuard binds Curve25519 peer public keys to AllowedIPs, completes a 1-RTT Noise handshake over UDP/51820, and roams across IPs.",
  intro:
    "Traditional VPNs separate tunnel encryption from routing tables and require chatty multi-round handshakes. WireGuard embeds a fixed modern crypto suite into a tiny stateless kernel interface that maps each peer's public key directly to the IP prefixes it may send and receive.",
  code: [
    "route_lookup(dst_ip) -> peer_pubkey",
    "noise_ik: 1-RTT Curve25519 + BLAKE2s",
    "hdr = outerIP(20B) + UDP:51820(8B) + WG(16B)",
    "ct = ChaCha20Poly1305(key, ctr, inner_ip)",
    "if tag_invalid: drop_silently() // no ICMP",
    "verify inner_src in peer.AllowedIPs",
    "if outer_src changed: update peer.endpoint",
  ],
  steps,
  input: [
    { name: "outer", label: "Outer IP version (ipv4 or ipv6)", value: "ipv4" },
    { name: "mtu", label: "Underlay MTU (1280-9000 bytes)", value: "1500" },
    { name: "prefix", label: "Peer AllowedIPs prefix (CIDR)", value: "10.20.0.0/24" },
  ],
  questions: [
    {
      after: "Cryptokey Routing: bind pubkey to AllowedIPs",
      ask: "What happens if an authenticated WireGuard peer decrypts a packet whose inner source IP is NOT in that peer's AllowedIPs?",
      options: [
        "WireGuard drops the packet because AllowedIPs also enforces inbound source filtering",
        "WireGuard dynamically adds the source IP to AllowedIPs",
        "WireGuard sends an ICMP Redirect back through the tunnel",
      ],
      answer: 0,
      why: "AllowedIPs is bidirectional: it routes outbound packets to a peer and rejects inbound packets from any source IP outside that peer's list.",
    },
    {
      after: "Silent drops and 64-bit anti-replay window",
      ask: "Why does WireGuard stay completely silent when an unauthenticated packet arrives on UDP/51820?",
      options: [
        "To hide from port scanners and avoid amplification or state-exhaustion DoS",
        "Because UDP does not allow servers to send error packets",
        "To force TCP to retransmit the handshake",
      ],
      answer: 0,
      why: "Dropping unauthenticated packets without any reply prevents attackers from probing open WireGuard endpoints or amplifying spoofed traffic.",
    },
  ],
  notes: [
    {
      title: "Why WireGuard MTU Defaults to 1420",
      paragraphs: [
        "A WireGuard IPv4 packet adds 60 bytes (20B outer IP + 8B UDP + 16B WG header + 16B Poly1305 tag); over IPv6 it adds 80 bytes. Setting wg0 MTU to 1420 leaves headroom for both IPv4 and IPv6 underlays over standard 1500-byte Ethernet.",
      ],
    },
    {
      title: "Fixed Cryptography vs Cipher Agility",
      list: [
        "Key Exchange: Curve25519 (Noise_IKpsk2 pattern with optional pre-shared key for post-quantum resistance).",
        "Data Cipher: ChaCha20-Poly1305 (fast in software without AES-NI and constant-time).",
        "Hashing & MACs: BLAKE2s and SipHash24.",
      ],
    },
    {
      title: "Stateless Roaming & NAT Keepalives",
      paragraphs: [
        "Because peers are identified by public key rather than source IP, mobile clients seamlessly roam between Wi-Fi and cellular without re-handshaking. Peers behind stateful NAT use PersistentKeepalive = 25 to keep firewall pinholes open.",
      ],
    },
  ],
  keywords: [
    "WireGuard",
    "Cryptokey Routing",
    "AllowedIPs",
    "Noise_IK",
    "ChaCha20-Poly1305",
    "UDP 51820",
    "VPN roaming",
  ],
  related: [
    { path: "/networking/ipsec-ikev2-tunnels", why: "Compare WireGuard's minimalist design against IKEv2 and IPsec ESP tunnels." },
    { path: "/networking/nat-traversal-hole-punching", why: "See how UDP hole punching and keepalives maintain paths across NATs." },
    { path: "/security/public-key-encryption", why: "Review the asymmetric public/private key math behind Curve25519." },
  ],
};
