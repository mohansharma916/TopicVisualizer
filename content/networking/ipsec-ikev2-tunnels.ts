import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  lanA: [-10, 2.5],
  gwA: [-4, 2.5],
  inet: [2, 5.5],
  gwB: [8, 2.5],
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
      { id: "gwA", piece: "gate", place: NODES.gwA, name: "GW A (203.0.113.1)", tone: toneOf("gwA"), pulse: pulse === "gwA" },
      { id: "inet", piece: "router", place: NODES.inet, name: "ISP / NAT Transit", tone: toneOf("inet"), pulse: pulse === "inet" },
      { id: "gwB", piece: "gate", place: NODES.gwB, name: "GW B (198.51.100.2)", tone: toneOf("gwB"), pulse: pulse === "gwB" },
      { id: "lanB", piece: "server", place: NODES.lanB, name: "10.2.0.9 (Site B)", tone: toneOf("lanB") },
    ],
    [
      ["lanA", "gwA", { flow: 1 }],
      ["gwA", "inet", { flow: 1 }],
      ["inet", "gwB", { flow: 1 }],
      ...(tunnelOn ? ([["gwA", "gwB", { dashed: true, tone: "done" as const }]] as ["gwA", "gwB", { dashed: true; tone: "done" }][]) : []),
      ["gwB", "lanB", { flow: 1 }],
    ],
    [
      ...(pkt ? [packetAt("pkt", pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
      ...(stack ? headerStack("esp", [-6.5, 11.5], stack) : []),
      ...extra,
    ],
  );
}

const steps: Step[] = [
  {
    title: "Plaintransit IP exposes site-to-site traffic",
    text: "Site A (10.1.0.0/24) needs to reach Site B (10.2.0.0/24) over a public ISP. Unencrypted IP or GRE packets let transit taps read data and spoof source addresses. IPsec adds cryptographic confidentiality and integrity.",
    scene: draw({
      tunnelOn: false,
      pulse: "inet",
      pkt: { host: "inet", from: "gwA", text: "Cleartext!", lost: true },
      stack: [{ label: "Outer IP" }, { label: "GRE" }, { label: "Plain Inner IP", tone: "active" }, { label: "Data" }],
    }),
    counters: counters({ Encryption: "None", Integrity: "None" }),
  },
  {
    title: "Phase 1: IKE_SA_INIT agrees keys on UDP/500",
    text: "IKEv2 starts on UDP port 500 with IKE_SA_INIT: gateways propose crypto suites (e.g. AES-256-GCM, SHA-256), exchange Diffie-Hellman public keys, and swap nonces to derive a shared IKE Security Association.",
    scene: draw({
      active: "gwA",
      pkt: { host: "gwB", from: "gwA", text: "IKE_SA_INIT", tone: "done" },
      stack: [
        { label: "UDP :500", tone: "done", height: 0.56 },
        { label: "SA Proposal" },
        { label: "DH Key Share", tone: "active", height: 0.56 },
        { label: "Nonce" },
      ],
    }),
    counters: counters({ "IKE Port": "UDP 500", Phase: "IKE_SA_INIT" }),
    lines: [0],
  },
  {
    title: "Phase 2: IKE_AUTH creates Child ESP SAs",
    text: "Encrypted inside the IKE SA, IKE_AUTH verifies peer certificates or PSKs, negotiates Traffic Selectors (10.1.0.0/24 <-> 10.2.0.0/24), and installs two unidirectional ESP Child SAs tagged with 32-bit SPIs.",
    callout: { kind: "idea", text: "IKEv2 merges Phase 1 and Phase 2 into just 4 messages (2 round trips), half the round trips of IKEv1." },
    scene: draw({
      active: "gwB",
      pkt: { host: "gwB", from: "gwA", text: "IKE_AUTH", tone: "done" },
      stack: [
        { label: "Encrypted IKE", tone: "done", height: 0.56 },
        { label: "ID + Cert/PSK" },
        { label: "TS 10.1<->10.2", tone: "active", height: 0.56 },
        { label: "SPI 0x4a8c19", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "Child SA": "Unidirectional", "Total RTTs": 2 }),
    lines: [1, 2],
  },
  {
    title: "Tunnel mode vs Transport mode headers",
    text: "In Transport mode (host-to-host or GRE), ESP sits after the original IP header. In Site-to-Site Tunnel mode, GW A encrypts the entire original IP packet and prepends a brand-new Outer IP header.",
    scene: draw({
      active: "gwA",
      pkt: { host: "gwA", from: "lanA", text: "Tunnel Mode", tone: "done" },
      stack: [
        { label: "Outer IP (p=50)", tone: "done", height: 0.56 },
        { label: "ESP Hdr", tone: "active", height: 0.56 },
        { label: "Enc [Inner IP + TCP + Data]", tone: "done" },
        { label: "ESP ICV (16B)", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ Mode: "Tunnel (Site-to-Site)", "Outer proto": "50 (ESP)" }),
    lines: [3, 4],
  },
  {
    title: "Inside an ESP packet (IP Protocol 50)",
    text: "ESP carries a 4B SPI (identifying the key/SA), 4B Sequence Number, 8B IV, encrypted payload + padding + Next Header byte, and a 16B Integrity Check Value (ICV) authenticating everything after Outer IP.",
    scene: draw({
      active: "inet",
      pkt: { host: "inet", from: "gwA", text: "ESP p=50", tone: "done" },
      extra: wordRow("espflds", [-6, 11.5], [
        { text: "SPI (4B)", tone: "done" },
        { text: "Seq (4B)", tone: "active" },
        { text: "IV (8B)" },
        { text: "Encrypted Inner + Pad + NH", tone: "done" },
        { text: "ICV Tag (16B)", tone: "active" },
      ]),
    }),
    counters: counters({ "ESP Proto": 50, "ICV size": "16 bytes" }),
    lines: [3, 4],
  },
  {
    title: "NAT-Traversal wraps ESP inside UDP/4500",
    text: "Raw ESP (Protocol 50) has no TCP or UDP ports, so NAT routers cannot multiplex multiple VPN clients behind one public IP. When IKEv2 detects NAT, both gateways switch to UDP/4500 encapsulation.",
    callout: { kind: "idea", text: "NAT-T adds an 8-byte UDP header (port 4500) between Outer IP and ESP so standard PAT/NAT tables work." },
    scene: draw({
      active: "inet",
      pkt: { host: "inet", from: "gwA", text: "UDP :4500", tone: "done" },
      stack: [
        { label: "Outer IP (p=17)", tone: "done", height: 0.56 },
        { label: "UDP :4500 (8B)", tone: "active", height: 0.56 },
        { label: "ESP Hdr (8B)", tone: "done", height: 0.56 },
        { label: "Enc Inner IP + ICV" },
      ],
    }),
    counters: counters({ "NAT-T Port": "UDP 4500", "Extra cost": "+8 bytes" }),
    lines: [4],
  },
  {
    title: "Replay window, rekeying, and selector drops",
    text: "GW B checks each ESP Sequence Number against a 64-packet sliding window to reject replays, verifies the ICV, and matches Traffic Selectors. Mismatched subnets or Phase 2 lifetimes drop packets silently.",
    callout: { kind: "watch-out", text: "Asymmetric Traffic Selectors (e.g. /24 vs /16) are the #1 cause of flaky IPsec Child SAs." },
    scene: draw({
      active: "gwB",
      pulse: "gwB",
      pkt: { host: "gwB", from: "inet", text: "TS mismatch", lost: true },
    }),
    counters: counters({ "Replay window": "64 packets", Rekey: "CREATE_CHILD_SA" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "IKEv2 (UDP 500 or 4500) authenticates peers in 2 round trips and installs keyed Child SAs identified by SPIs. ESP (Protocol 50) then encrypts and authenticates entire IP packets across untrusted WANs.",
    scene: draw({
      active: "lanB",
      pkt: { host: "lanB", from: "gwB", text: "10.2.0.9", tone: "done" },
      stack: [
        { label: "Outer IP", tone: "done" },
        { label: "ESP SPI+Seq", tone: "active" },
        { label: "Enc Inner IP", tone: "done" },
        { label: "ICV", tone: "active" },
      ],
    }),
    counters: counters({ Control: "IKEv2 (500/4500)", Data: "ESP (Proto 50)" }),
  },
];

export const build: BuildSteps = (values) => {
  const mode = values.mode.trim().toLowerCase();
  if (mode !== "tunnel" && mode !== "transport") return { error: "IPsec mode must be tunnel or transport." };
  const nat = values.nat.trim().toLowerCase();
  if (nat !== "yes" && nat !== "no") return { error: "NAT traversal must be yes or no." };
  const mtu = readNumber(values.mtu, "Underlay MTU (bytes)", 576, 9000);
  if (typeof mtu === "string") return { error: mtu };

  const outerIpBytes = mode === "tunnel" ? 20 : 0;
  const natBytes = nat === "yes" ? 8 : 0;
  const espFixedBytes = 8 + 8 + 2 + 16; // SPI+Seq(8) + IV(8) + min Pad/NH(2) + ICV(16) = 34B
  const overhead = outerIpBytes + natBytes + espFixedBytes;
  const innerMtu = mtu - overhead;

  const stack: LayerSpec[] = [
    ...(mode === "tunnel" ? [{ label: nat === "yes" ? "Outer IP (p=17)" : "Outer IP (p=50)", tone: "done" as const, height: 0.56 }] : [{ label: "Orig IP", tone: "done" as const, height: 0.56 }]),
    ...(nat === "yes" ? [{ label: "UDP :4500 (8B)", tone: "active" as const, height: 0.56 }] : []),
    { label: "ESP SPI+Seq+IV", tone: "active", height: 0.56 },
    { label: mode === "tunnel" ? "Enc [Inner IP+Data]" : "Enc [TCP+Data]" },
    { label: "ICV (16B)", tone: "done", height: 0.56 },
  ];

  return {
    steps: [
      {
        title: `IKEv2 negotiates ${mode} Child SA`,
        text: `Gateways complete IKE_SA_INIT and IKE_AUTH over ${nat === "yes" ? "UDP/4500 (NAT detected)" : "UDP/500"}, installing a 32-bit SPI and AES-GCM keys for ${mode} mode.`,
        scene: draw({
          active: "gwA",
          pkt: { host: "gwB", from: "gwA", text: nat === "yes" ? "UDP :4500" : "UDP :500", tone: "done" },
        }),
        lines: [0, 1, 2],
        counters: counters({ Mode: mode, "NAT-T": nat === "yes" ? "UDP/4500" : "Native ESP" }),
      },
      {
        title: `ESP encapsulation (${overhead}B min overhead)`,
        text: `Each packet adds ${overhead} bytes (${mode === "tunnel" ? "20B Outer IP + " : ""}${nat === "yes" ? "8B UDP/4500 + " : ""}34B ESP framing/IV/ICV), leaving ${innerMtu} bytes of safe inner MTU.`,
        scene: draw({
          active: "inet",
          pkt: { host: "inet", from: "gwA", text: `-${overhead}B MTU`, tone: "done" },
          stack,
        }),
        lines: [3, 4],
        counters: counters({ Overhead: `${overhead} B`, "Inner MTU": `${innerMtu} B` }),
      },
      {
        title: "Verify SPI, replay window, and ICV",
        text: `GW B looks up the SPI, checks the 64-packet replay window, verifies the 16-byte ICV, and forwards the decrypted ${innerMtu}-byte-safe payload to 10.2.0.9.`,
        scene: draw({
          active: "lanB",
          pkt: { host: "lanB", from: "gwB", text: "10.2.0.9", tone: "done" },
        }),
        lines: [5, 6],
        counters: counters({ "Inner MTU": `${innerMtu} B`, Auth: "ICV OK" }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ipsec-ikev2-tunnels",
  title: "IPsec IKEv2 Tunnel & ESP Packets",
  seoTitle: "IPsec IKEv2 Negotiation & ESP Packet Encapsulation",
  description:
    "Learn how IKEv2 negotiates Security Associations on UDP 500/4500 and how IPsec ESP (Proto 50) encrypts and authenticates site-to-site IP packets.",
  intro:
    "When branches connect across public ISPs, raw IP or GRE packets leak payloads and invite spoofing. IPsec pairs an IKEv2 control plane (UDP 500/4500) with Encapsulating Security Payload (ESP, Protocol 50) to encrypt and authenticate Layer 3 traffic.",
  code: [
    "IKE_SA_INIT (UDP:500): DH + cipher + nonce",
    "IKE_AUTH: verify ID + Traffic Selectors",
    "install Child SA: SPI + AES-GCM keys",
    "wrap inner IP -> ESP(SPI, Seq, IV, Pad, ICV)",
    "prepend Outer IP (proto=50) or UDP:4500",
    "rx: lookup SPI -> check 64-pkt replay window",
    "decrypt & verify ICV -> match Traffic Selector",
  ],
  steps,
  input: [
    { name: "mode", label: "IPsec mode (tunnel or transport)", value: "tunnel" },
    { name: "nat", label: "NAT traversal UDP/4500 (yes or no)", value: "no" },
    { name: "mtu", label: "Underlay MTU (576-9000 bytes)", value: "1500" },
  ],
  questions: [
    {
      after: "Tunnel mode vs Transport mode headers",
      ask: "How does IPsec Tunnel mode differ from Transport mode for site-to-site VPN gateways?",
      options: [
        "Tunnel mode encrypts the entire original IP packet and prepends a new Outer IP header",
        "Tunnel mode only encrypts the TCP payload while leaving the inner IP header visible to ISPs",
        "Tunnel mode skips the IKEv2 key exchange",
      ],
      answer: 0,
      why: "Site-to-site gateways use Tunnel mode so private RFC 1918 inner IP addresses stay hidden inside a routable Outer IP header.",
    },
    {
      after: "NAT-Traversal wraps ESP inside UDP/4500",
      ask: "Why does IPsec switch from Protocol 50 to UDP port 4500 when a gateway sits behind NAT?",
      options: [
        "Raw ESP has no TCP/UDP ports for PAT/NAT state tracking",
        "UDP 4500 doubles AES-GCM throughput in hardware",
        "ISPs block all packets larger than 500 bytes on UDP 500",
      ],
      answer: 0,
      why: "NAT routers rewrite source ports to multiplex flows; wrapping ESP inside UDP/4500 gives NAT devices a port tuple to track.",
    },
  ],
  notes: [
    {
      title: "What the 32-bit SPI Does",
      paragraphs: [
        "Because a gateway may terminate thousands of tunnels, the Security Parameters Index (SPI) in every ESP header acts as a fast lookup key telling the receiver exactly which Security Association, cipher key, and Traffic Selector to apply.",
      ],
    },
    {
      title: "IKEv2 vs Legacy IKEv1",
      list: [
        "IKEv2 completes initial setup in 4 messages (IKE_SA_INIT + IKE_AUTH) instead of IKEv1's 6+3 Main/Quick mode messages.",
        "IKEv2 has built-in Dead Peer Detection (DPD) and NAT-T detection.",
        "IKEv2 supports MOBIKE for client IP roaming without tearing down Child SAs.",
      ],
    },
    {
      title: "Why ESP Replaced AH",
      paragraphs: [
        "Authentication Header (AH, Protocol 51) authenticates the outer IP header too—which breaks across NAT because NAT rewrites outer IP addresses. ESP with AEAD (AES-GCM) provides both encryption and authentication while staying NAT-friendly over UDP/4500.",
      ],
    },
  ],
  keywords: [
    "IPsec",
    "IKEv2",
    "ESP protocol 50",
    "Security Association",
    "SPI",
    "NAT-T UDP 4500",
    "tunnel mode",
  ],
  related: [
    { path: "/networking/tunnels-and-gre", why: "See how GRE tunnels work without encryption and why GRE often runs over IPsec transport mode." },
    { path: "/networking/wireguard-vpn", why: "Compare IPsec's extensible negotiation against WireGuard's minimalist design." },
    { path: "/networking/nat-and-pat", why: "Understand why PAT/NAT requires transport ports like UDP/4500." },
  ],
};
