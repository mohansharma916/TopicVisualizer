import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  hostA: [-10, 2.5],
  swA: [-4, 2.5],
  tap: [2, 5.5],
  swB: [8, 2.5],
  hostB: [14, 2.5],
};

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  active?: keyof typeof NODES;
  pulse?: keyof typeof NODES;
  pkt?: { host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ active, pulse, pkt, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined => (active === id ? "done" : undefined);
  return topology(
    [
      { id: "hostA", piece: "phone", place: NODES.hostA, name: "Host A (10.0.1.5)", tone: toneOf("hostA") },
      { id: "swA", piece: "gate", place: NODES.swA, name: "Switch A PHY (MACsec)", tone: toneOf("swA"), pulse: pulse === "swA" },
      { id: "tap", piece: "router", place: NODES.tap, name: "Dark Fiber / Tap", tone: toneOf("tap"), pulse: pulse === "tap" },
      { id: "swB", piece: "gate", place: NODES.swB, name: "Switch B PHY (MACsec)", tone: toneOf("swB"), pulse: pulse === "swB" },
      { id: "hostB", piece: "server", place: NODES.hostB, name: "Host B (10.0.1.9)", tone: toneOf("hostB") },
    ],
    [
      ["hostA", "swA", { flow: 1 }],
      ["swA", "tap", { flow: 1 }],
      ["tap", "swB", { flow: 1 }],
      ["swA", "swB", { dashed: true, tone: "done" }],
      ["swB", "hostB", { flow: 1 }],
    ],
    [
      ...(pkt ? [packetAt("pkt", pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
      ...(stack ? headerStack("macsec", [-6.5, 11.5], stack) : []),
      ...extra,
    ],
  );
}

const steps: Step[] = [
  {
    title: "Dark fiber taps see plain Layer 2 frames",
    text: "TLS and IPsec hide Layer 4–7 payloads, but leave Ethernet headers, ARP, LLDP, and unencrypted VLAN traffic exposed on campus or metro fiber—where a passive optical splitter needs no power to eavesdrop.",
    scene: draw({
      pulse: "tap",
      pkt: { host: "tap", from: "swA", text: "Plain L2", lost: true },
      stack: [{ label: "Dst/Src MAC" }, { label: "0x0800 IP", tone: "active" }, { label: "ARP / Data", tone: "active" }],
    }),
    counters: counters({ "Optical tap": "Passive", Exposure: "All L2/L3" }),
  },
  {
    title: "Hop-by-hop encryption inside switch PHYs",
    text: "IEEE 802.1AE MACsec encrypts inside Ethernet MAC/PHY silicon right above the physical wire at full 10G/100G/400G line rate. Unlike IPsec, switches decrypt on ingress, inspect Dst MAC and VLAN tags, and re-encrypt on egress.",
    callout: { kind: "idea", text: "MACsec protects single Layer 2 hops (Host-to-Switch or Switch-to-Switch) with sub-microsecond hardware latency." },
    scene: draw({
      active: "swA",
      pkt: { host: "swA", from: "hostA", text: "L2 Frame", tone: "done" },
      stack: [
        { label: "Host->SwA (Plain)", height: 0.42 },
        { label: "SwA->SwB (MACsec)", tone: "done", height: 0.56 },
        { label: "SwB->Host (Plain)", height: 0.42 },
      ],
    }),
    counters: counters({ Standard: "IEEE 802.1AE", Speed: "Line rate (100G+)" }),
  },
  {
    title: "MKA (0x888E) elects Key Server and pushes SAK",
    text: "Before traffic flows, adjacent PHYs run MACsec Key Agreement (MKA, EtherType 0x888E) using a pre-shared CAK or 802.1X EAP-TLS session key. MKA elects one Key Server that distributes 128/256-bit Secure Association Keys (SAKs).",
    scene: draw({
      active: "swB",
      pkt: { host: "swB", from: "swA", text: "MKA 0x888E", tone: "done" },
      extra: wordRow("mka", [-5.5, 11.5], [
        { text: "CAK (Root Key)", tone: "done" },
        { text: "MKA Key Server", tone: "active" },
        { text: "SAK (128/256b)", tone: "done" },
        { text: "AN 0..3" },
      ]),
    }),
    counters: counters({ Control: "MKA (0x888E)", Key: "SAK (AES-GCM)" }),
    lines: [0],
  },
  {
    title: "Anatomy of the 16-byte SecTAG (0x88E5)",
    text: "Switch A's PHY inserts a SecTAG right after Src MAC: EtherType 0x88E5 (2B), TCI/AN flags (1B), Short Length (1B), 32-bit Packet Number PN (4B), and an optional 8-byte Secure Channel Identifier (SCI).",
    scene: draw({
      active: "swA",
      extra: wordRow("sectag", [-6, 11.5], [
        { text: "0x88E5 (2B)", tone: "active" },
        { text: "TCI|AN (1B)", tone: "done" },
        { text: "SL (1B)" },
        { text: "PN (4B)", tone: "active" },
        { text: "SCI (8B opt)", tone: "done" },
      ]),
    }),
    counters: counters({ EtherType: "0x88E5", "SecTAG size": "8B or 16B" }),
    lines: [1],
  },
  {
    title: "AES-GCM encrypts payload and signs MACs",
    text: "AES-GCM encrypts the original EtherType and payload, then computes a 16-byte Integrity Check Value (ICV) covering Dst/Src MAC + SecTAG as Additional Authenticated Data. Spoofing a MAC or tampering breaks ICV.",
    scene: draw({
      active: "swA",
      pkt: { host: "tap", from: "swA", text: "MACsec Frame", tone: "done" },
      stack: [
        { label: "Dst/Src MAC (AAD)", tone: "done", height: 0.42 },
        { label: "SecTAG 16B (AAD)", tone: "active", height: 0.56 },
        { label: "Enc [Type + Data]", tone: "done", height: 0.56 },
        { label: "ICV (16B)", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ Cipher: "AES-GCM", Overhead: "32B (w/ SCI)" }),
    lines: [2, 3, 4],
  },
  {
    title: "Passive fiber tap captures unreadable ciphertext",
    text: "A wiretap on the fiber sees valid Ethernet MACs and SecTAG 0x88E5—needed for switch forwarding—followed by AES-GCM ciphertext and 16B ICV. Inner ARP, VLANs (if encrypted), IP headers, and payloads are unreadable.",
    scene: draw({
      active: "tap",
      pulse: "tap",
      pkt: { host: "tap", from: "swA", text: "Ciphertext", tone: "done" },
      stack: [
        { label: "MACs (Visible)" },
        { label: "SecTAG 0x88E5", tone: "done" },
        { label: "0x9f3a... (Cipher)", tone: "active" },
        { label: "ICV 16B", tone: "active" },
      ],
    }),
    counters: counters({ "Tap sees": "MAC + SecTAG", "Inner IP/Data": "Encrypted" }),
    lines: [4],
  },
  {
    title: "100G PN wrap, XPN, and 32B MTU overhead",
    text: "At 100 Gbps (~148.8 Mpps), a 32-bit Packet Number wraps 4.29B values in just 28.9 seconds! 802.1AEbw adds 64-bit Extended Packet Numbers (XPN) and seamless SAK rotation via AN 0..3. Ensure jumbo MTU (+32B).",
    callout: { kind: "watch-out", text: "Forgetting to raise switch interface MTU by 32 bytes drops 1500-byte frames after MACsec encryption." },
    scene: draw({
      active: "swB",
      pulse: "swB",
      pkt: { host: "swB", from: "tap", text: "1532B > 1500?", lost: true },
    }),
    counters: counters({ "32b PN @ 100G": "~28.9 sec", "64b XPN": ">3,900 yrs" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "MACsec (802.1AE) moves AES-GCM into NIC and switch PHYs: MKA (0x888E) rotates SAK keys, a 16B SecTAG (0x88E5) and 16B ICV wrap every Ethernet frame, and hop-by-hop hardware crypto secures links at 100G+ wire speed.",
    scene: draw({
      active: "hostB",
      pkt: { host: "hostB", from: "swB", text: "Verified L2", tone: "done" },
      stack: [
        { label: "MACs", tone: "done" },
        { label: "SecTAG 16B", tone: "active" },
        { label: "Enc Payload", tone: "done" },
        { label: "ICV 16B", tone: "active" },
      ],
    }),
    counters: counters({ Overhead: "24B or 32B", Latency: "Wire speed" }),
  },
];

export const build: BuildSteps = (values) => {
  const sci = values.sci.trim().toLowerCase();
  if (sci !== "yes" && sci !== "no") return { error: "Include 8B SCI must be yes or no." };
  const speed = readNumber(values.speed, "Link speed (Gbps)", 1, 400);
  if (typeof speed === "string") return { error: speed };
  const mtu = readNumber(values.mtu, "Payload MTU (bytes)", 576, 9000);
  if (typeof mtu === "string") return { error: mtu };

  const secTag = sci === "yes" ? 16 : 8;
  const overhead = secTag + 16; // SecTAG + 16B ICV
  const wireFrame = 14 + mtu + overhead;
  // Minimum 64B Ethernet + 20B IFG/preamble = 84B = 672 bits -> max Mpps = speed * 1000 / 672
  const maxPps = (speed * 1e9) / 672;
  const wrapSeconds = Math.round((2 ** 32 / maxPps) * 10) / 10;

  return {
    steps: [
      {
        title: `Build ${secTag}B SecTAG (${overhead}B total overhead)`,
        text: `Switch A adds a ${secTag}-byte SecTAG (${sci === "yes" ? "with 8B SCI" : "no SCI"}) and a 16-byte AES-GCM ICV. A ${mtu}-byte payload grows to ${wireFrame} bytes on the wire (14B MACs + ${mtu}B + ${overhead}B).`,
        scene: draw({
          active: "swA",
          pkt: { host: "tap", from: "swA", text: `${wireFrame}B wire`, tone: "done" },
          stack: [
            { label: "L2 MACs (14B)", tone: "done", height: 0.42 },
            { label: `SecTAG (${secTag}B)`, tone: "active", height: 0.56 },
            { label: `Enc ${mtu}B`, tone: "done", height: 0.56 },
            { label: "ICV (16B)", tone: "active", height: 0.56 },
          ],
        }),
        lines: [1, 2, 3, 4],
        counters: counters({ Overhead: `${overhead} B`, "Wire frame": `${wireFrame} B` }),
      },
      {
        title: `32-bit PN wrap at ${speed} Gbps`,
        text: `At ${speed} Gbps worst-case small frames (~${(maxPps / 1e6).toFixed(1)} Mpps), a 32-bit PN wraps in ~${wrapSeconds} s—requiring MKA to rotate SAKs early or enable 64-bit XPN.`,
        scene: draw({
          active: "swB",
          pkt: { host: "swB", from: "tap", text: `${wrapSeconds}s wrap`, tone: wrapSeconds < 60 ? "active" : "done" },
        }),
        lines: [5, 6],
        counters: counters({ "Max rate": `${(maxPps / 1e6).toFixed(1)} Mpps`, "32b PN wrap": `${wrapSeconds} s` }),
      },
      {
        title: "Verify ICV and strip SecTAG at Switch B",
        text: `Switch B's PHY checks the PN replay window, authenticates Dst/Src MAC + SecTAG with the 16B ICV, strips ${overhead} bytes of MACsec framing, and forwards the ${mtu}-byte frame to Host B.`,
        scene: draw({
          active: "hostB",
          pkt: { host: "hostB", from: "swB", text: `${mtu}B clean`, tone: "done" },
        }),
        lines: [5],
        counters: counters({ Stripped: `${overhead} B`, "Delivered MTU": `${mtu} B` }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "macsec-link-encryption",
  title: "MACsec Wire-Speed L2 Encryption",
  seoTitle: "MACsec (802.1AE) Hardware Layer 2 Frame Encryption",
  description:
    "Understand how IEEE 802.1AE MACsec encrypts Ethernet frames hop-by-hop inside NIC and switch PHYs using a 16B SecTAG (0x88E5) and AES-GCM ICV.",
  intro:
    "TLS and IPsec encrypt Layer 3 and above, leaving Ethernet control frames exposed and often bottlenecking CPUs at 100 Gbps. IEEE 802.1AE MACsec moves AES-GCM directly into NIC and switch PHYs to encrypt and authenticate every Layer 2 frame at full wire speed.",
  code: [
    "MKA (0x888E): elect Key Server, push SAK",
    "prepend SecTAG (0x88E5, TCI|AN, PN, SCI)",
    "AAD = DstMAC + SrcMAC + SecTAG",
    "ct, ICV = AES_GCM(SAK, PN, AAD, eth_body)",
    "wire: MACs + SecTAG + cipher + ICV(16B)",
    "rx PHY: check PN window, verify ICV",
    "if PN >= 2^32 (or XPN): rotate SAK (AN++)",
  ],
  steps,
  input: [
    { name: "sci", label: "Include 8B SCI in SecTAG (yes or no)", value: "yes" },
    { name: "speed", label: "Link speed in Gbps (1-400)", value: "100" },
    { name: "mtu", label: "Payload MTU (576-9000 bytes)", value: "1500" },
  ],
  questions: [
    {
      after: "AES-GCM encrypts payload and signs MACs",
      ask: "Why does MACsec leave the Ethernet Destination and Source MAC addresses unencrypted while authenticating them in the ICV?",
      options: [
        "Switches need readable MACs to forward frames, while the ICV blocks MAC spoofing or bit flips",
        "AES-GCM cannot encrypt 6-byte values",
        "ARP requires the ICV to replace the Source MAC",
      ],
      answer: 0,
      why: "Keeping MACs visible lets Layer 2 hardware forward frames normally, and including them as AES-GCM AAD ensures any tampering fails ICV verification.",
    },
    {
      after: "100G PN wrap, XPN, and 32B MTU overhead",
      ask: "Why did IEEE 802.1AEbw introduce 64-bit Extended Packet Numbers (XPN) for 100G+ links?",
      options: [
        "At 100+ Gbps, a 32-bit Packet Number exhausts in under 30 seconds, forcing constant SAK rekeys",
        "64-bit XPN eliminates the need for a 16-byte ICV",
        "32-bit PNs only work over IPv4 networks",
      ],
      answer: 0,
      why: "AES-GCM security forbids reusing a nonce/PN with the same key; 64-bit XPN prevents exhausting the counter space for thousands of years.",
    },
  ],
  notes: [
    {
      title: "MACsec vs IPsec vs TLS",
      list: [
        "MACsec (L2): Hop-by-hop inside PHY hardware, zero CPU hit, protects ARP/DHCP/LLDP/IP, stops at each router.",
        "IPsec (L3): End-to-end or site-to-site across untrusted routed WANs (ISP transit).",
        "TLS (L4+): End-to-end application sessions over TCP/QUIC.",
      ],
    },
    {
      title: "MKA & 802.1X Integration",
      paragraphs: [
        "MACsec Key Agreement (MKA) can derive its root Connectivity Association Key (CAK) either from a static pre-shared key on point-to-point switch uplinks or dynamically from the Master Session Key (MSK) generated during an 802.1X EAP-TLS login.",
      ],
    },
    {
      title: "Cloud & Carrier WAN Caveat",
      paragraphs: [
        "Standard MACsec requires direct Layer 2 adjacency or transparent carrier Ethernet (E-Line) that forwards EtherType 0x88E5 and 0x888E without rewriting MACs—otherwise use IPsec or WAN MACsec over MPLS/VXLAN.",
      ],
    },
  ],
  keywords: [
    "MACsec",
    "802.1AE",
    "SecTAG",
    "0x88E5",
    "MKA",
    "AES-GCM",
    "XPN",
    "Layer 2 encryption",
  ],
  related: [
    { path: "/networking/dot1x-network-access", why: "See how 802.1X EAP-TLS authentication bootstraps MKA keys on access ports." },
    { path: "/networking/ethernet-frames", why: "Review the base Ethernet frame layout that MACsec wraps with SecTAG and ICV." },
    { path: "/networking/ipsec-ikev2-tunnels", why: "Compare hop-by-hop L2 MACsec with routed L3 site-to-site IPsec tunnels." },
  ],
};
