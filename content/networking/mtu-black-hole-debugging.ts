import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  client: [-10.5, 3],
  edge: [-3.5, 3],
  gw: [3.5, 3],
  server: [10.5, 3],
};

const SLOTS_ORIGIN: [number, number] = [-4.8, 11.5];

type SlotSpec = { text: string; tone?: Tone; height?: number; pulse?: boolean };

function drawMtu(
  slots: SlotSpec[],
  {
    clientTone,
    edgeTone,
    gwTone,
    gwPulse = false,
    serverTone,
    tunnelTone = "done",
    packets = [],
  }: {
    clientTone?: Tone;
    edgeTone?: Tone;
    gwTone?: Tone;
    gwPulse?: boolean;
    serverTone?: Tone;
    tunnelTone?: Tone;
    packets?: Entity[];
  } = {},
): Scene {
  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: PLACES.client, name: "Client (1500)", tone: clientTone },
    { id: "edge", piece: "gate", place: PLACES.edge, name: "Firewall / Edge", tone: edgeTone },
    { id: "gw", piece: "router", place: PLACES.gw, name: "VPN GW (1420)", tone: gwTone, pulse: gwPulse },
    { id: "server", piece: "server", place: PLACES.server, name: "Server (1500)", tone: serverTone },
  ];
  const links: LinkSpec[] = [
    ["client", "edge", { flow: 1 }],
    ["edge", "gw", { flow: 1 }],
    ["gw", "server", { dashed: true, tone: tunnelTone }],
  ];
  return topology(nodes, links, [...windowSlots("mtu", SLOTS_ORIGIN, slots), ...packets]);
}

const full1500Slots: SlotSpec[] = [
  { text: "IP 20B", tone: "base", height: 0.42 },
  { text: "TCP 20B", tone: "base", height: 0.42 },
  { text: "360 B", tone: "done", height: 0.56 },
  { text: "360 B", tone: "done", height: 0.56 },
  { text: "360 B", tone: "done", height: 0.56 },
  { text: "380 B", tone: "active", height: 0.72, pulse: true },
  { text: "VPN 80B", tone: "active", height: 0.78, pulse: true },
];

const steps: Step[] = [
  {
    title: "Small pings succeed while bulk data hangs",
    text: "Your laptop runs `ping` (84 B) and opens TCP cleanly, then freezes forever right after TLS ServerHello. Why do small packets work 100% while large payloads vanish silently?",
    scene: drawMtu(
      [
        { text: "IP 20B", tone: "done", height: 0.42 },
        { text: "ICMP 8B", tone: "done", height: 0.42 },
        { text: "56 B", tone: "done", height: 0.42 },
        { text: "free", tone: "muted", height: 0.2 },
        { text: "free", tone: "muted", height: 0.2 },
        { text: "free", tone: "muted", height: 0.2 },
      ],
      {
        clientTone: "done",
        serverTone: "done",
        packets: [packetAt("ping", "server", "client", leftOf(PLACES.server), "84B OK", { tone: "done" })],
      },
    ),
    counters: counters({ "ping (84 B)": "100% pass", "HTTPS GET": "Stalled" }),
  },
  {
    title: "TCP SYN advertises MSS 1460 from local NIC",
    text: "During the handshake, Client and Server only see their local 1500-byte Ethernet interfaces. Each advertises TCP MSS = 1460 bytes (1500 - 20 IP - 20 TCP) in its SYN packet.",
    scene: drawMtu(
      [
        { text: "IP 20B", tone: "base", height: 0.42 },
        { text: "TCP 20B", tone: "base", height: 0.42 },
        { text: "MSS", tone: "done", height: 0.62 },
        { text: "1460 B", tone: "done", height: 0.62 },
        { text: "DF=1", tone: "base", height: 0.42 },
        { text: "1500 B", tone: "done", height: 0.62 },
      ],
      {
        clientTone: "done",
        packets: [packetAt("syn", "server", "client", leftOf(PLACES.server), "SYN MSS=1460", { tone: "done" })],
      },
    ),
    lines: [0],
    counters: counters({ "Local MTU": "1500 B", "Advertised MSS": "1460 B" }),
  },
  {
    title: "VPN headers shrink the tunnel MTU to 1420",
    text: "Beyond the VPN Gateway, WireGuard or IPsec wraps every packet in 80 bytes of outer headers. Only 1420 bytes of inner packet fit inside a 1500-byte outer frame.",
    scene: drawMtu(full1500Slots, {
      gwTone: "active",
      tunnelTone: "active",
      packets: [packetAt("big", "gw", "edge", leftOf(PLACES.gw), "1500+80 > 1500", { tone: "active" })],
    }),
    lines: [1],
    counters: counters({ "Inner pkt": "1500 B", "VPN hdr": "+80 B", "Link cap": "1500 B" }),
  },
  {
    title: "Firewall blocks ICMP: a silent black hole",
    text: "The VPN Gateway drops the 1500B DF=1 packet and sends ICMP Type 3 Code 4 (MTU=1420). The Edge Firewall blocks all inbound ICMP, so the Client keeps retrying 1500B until TCP dies.",
    callout: { kind: "watch-out", text: "Blocking all ICMP breaks Path MTU Discovery and creates an invisible black hole." },
    scene: drawMtu(full1500Slots, {
      edgeTone: "active",
      gwTone: "active",
      gwPulse: true,
      tunnelTone: "active",
      packets: [
        packetAt("drop-data", "gw", "edge", leftOf(PLACES.gw), "DROP 1500B", { lost: true }),
        packetAt("drop-icmp", "edge", "gw", rightOf(PLACES.edge), "ICMP 3/4 DROP", { lost: true }),
      ],
    }),
    lines: [2, 3],
    counters: counters({ "ICMP 3/4": "Blocked!", "Client retries": "1500B forever" }),
  },
  {
    title: "Diagnose with DF-bit ping sweeps",
    text: "Binary-search with `ping -M do -s <payload>`: 1472 (+28B IP/ICMP = 1500B) drops silently, while 1392 (+28B = 1420B) returns cleanly. You just proved the exact bottleneck is 1420 bytes.",
    callout: { kind: "idea", text: "Always add 28 bytes (20 IPv4 + 8 ICMP) to your `ping -s` payload to get the wire MTU." },
    scene: drawMtu(
      [
        { text: "IP 20B", tone: "base", height: 0.42 },
        { text: "ICMP 8B", tone: "base", height: 0.42 },
        { text: "1392 B", tone: "done", height: 0.62 },
        { text: "= 1420B", tone: "done", height: 0.62 },
        { text: "VPN 80B", tone: "done", height: 0.62 },
        { text: "= 1500B", tone: "done", height: 0.62 },
      ],
      {
        clientTone: "done",
        gwTone: "done",
        serverTone: "done",
        packets: [packetAt("probe", "server", "client", leftOf(PLACES.server), "1392+28=1420 OK", { tone: "done" })],
      },
    ),
    lines: [4],
    counters: counters({ "ping -s 1472": "Timeout", "ping -s 1392": "Reply (1420B)" }),
  },
  {
    title: "Clamp TCP SYN MSS at the tunnel edge",
    text: "Configure `--clamp-mss-to-pmtu` on the gateway. As the Client's SYN crosses the router, it rewrites the TCP MSS option from 1460 down to 1380 (1420 - 40), forcing segments to fit.",
    callout: { kind: "idea", text: "MSS clamping works even when firewalls drop every single ICMP packet on the path." },
    scene: drawMtu(
      [
        { text: "IP 20B", tone: "base", height: 0.42 },
        { text: "TCP 20B", tone: "base", height: 0.42 },
        { text: "MSS", tone: "done", height: 0.68 },
        { text: "1380 B", tone: "done", height: 0.68 },
        { text: "VPN 80B", tone: "done", height: 0.68 },
        { text: "1500 OK", tone: "done", height: 0.68 },
      ],
      {
        clientTone: "done",
        edgeTone: "done",
        gwTone: "done",
        serverTone: "done",
        packets: [packetAt("clamped", "server", "gw", leftOf(PLACES.server), "SYN MSS=1380", { tone: "done" })],
      },
    ),
    lines: [5, 6],
    counters: counters({ "Original MSS": "1460 B", "Clamped MSS": "1380 B", "Outer frame": "1500 B" }),
  },
  {
    title: "Watch out: UDP and QUIC ignore TCP MSS",
    text: "MSS clamping only edits TCP SYN headers. UDP protocols like QUIC, WireGuard, and large DNS responses have no MSS option and still need allowed ICMP or Packetization Layer PMTUD (PLPMTUD).",
    callout: { kind: "cost", text: "Never rely on MSS clamping alone if your users run HTTP/3 (QUIC) over the same tunnel." },
    scene: drawMtu(
      [
        { text: "IP 20B", tone: "base", height: 0.42 },
        { text: "UDP 8B", tone: "active", height: 0.56 },
        { text: "QUIC", tone: "active", height: 0.56 },
        { text: "No MSS!", tone: "active", height: 0.72, pulse: true },
        { text: "PLPMTUD", tone: "done", height: 0.56 },
      ],
      {
        gwTone: "active",
        tunnelTone: "active",
        packets: [packetAt("quic-p", "gw", "edge", leftOf(PLACES.gw), "UDP probe", { tone: "active" })],
      },
    ),
    lines: [7],
    counters: counters({ TCP: "Fixed by MSS", "UDP / QUIC": "Needs PLPMTUD" }),
  },
  {
    title: "The whole idea",
    text: "When tiny control packets pass and bulk data hangs, blocked ICMP has broken PMTUD. Measure the bottleneck with DF=1 ping sweeps, allow ICMP Type 3 Code 4, and clamp TCP SYN MSS at tunnel edges.",
    scene: drawMtu(
      [
        { text: "IP 20B", tone: "done", height: 0.42 },
        { text: "TCP 20B", tone: "done", height: 0.42 },
        { text: "1380 B", tone: "done", height: 0.62 },
        { text: "VPN 80B", tone: "done", height: 0.62 },
        { text: "1500 OK", tone: "done", height: 0.62 },
      ],
      {
        clientTone: "done",
        edgeTone: "done",
        gwTone: "done",
        serverTone: "done",
        packets: [packetAt("done-p", "server", "client", leftOf(PLACES.server), "1420B stream", { tone: "done" })],
      },
    ),
    counters: counters({ "Tunnel MTU": "1420 B", "Clamped MSS": "1380 B" }),
  },
];

export const build: BuildSteps = ({ linkMtu, overhead }) => {
  const mtu = readNumber(linkMtu, "Local MTU", 1280, 1500);
  if (typeof mtu === "string") return { error: mtu };
  const oh = readNumber(overhead, "Tunnel overhead", 8, 120);
  if (typeof oh === "string") return { error: oh };

  const tunnelMtu = mtu - oh;
  const origMss = mtu - 40;
  const clampedMss = tunnelMtu - 40;
  const pingPayload = tunnelMtu - 28;

  return {
    steps: [
      {
        title: `SYN advertises ${origMss}B MSS on ${mtu}B LAN`,
        text: `On a ${mtu}-byte LAN, TCP proposes MSS = ${origMss} bytes. With ${oh} bytes of tunnel overhead, outer frames reach ${mtu + oh} bytes and drop silently if ICMP is blocked.`,
        scene: drawMtu(
          [
            { text: "IP 20B", tone: "base", height: 0.42 },
            { text: "TCP 20B", tone: "base", height: 0.42 },
            { text: `${origMss}B`, tone: "active", height: 0.72, pulse: true },
            { text: `OH ${oh}B`, tone: "active", height: 0.72, pulse: true },
          ],
          {
            gwTone: "active",
            gwPulse: true,
            tunnelTone: "active",
            packets: [packetAt("b-drop", "gw", "edge", leftOf(PLACES.gw), `${mtu + oh}>${mtu}`, { lost: true })],
          },
        ),
        lines: [0, 1, 2],
        counters: counters({ "Tunnel MTU": `${tunnelMtu} B`, "Ping max (-s)": `${pingPayload} B` }),
      },
      {
        title: `Clamp SYN MSS to ${clampedMss} bytes`,
        text: `Rewriting SYN MSS from ${origMss} to ${clampedMss} (${tunnelMtu} - 40) bounds inner packets to ${tunnelMtu} bytes. Plus ${oh}B tunnel headers, outer packets equal ${mtu}B and sail through.`,
        scene: drawMtu(
          [
            { text: "IP 20B", tone: "done", height: 0.42 },
            { text: "TCP 20B", tone: "done", height: 0.42 },
            { text: `${clampedMss}B`, tone: "done", height: 0.62 },
            { text: `OH ${oh}B`, tone: "done", height: 0.62 },
            { text: `${mtu} OK`, tone: "done", height: 0.62 },
          ],
          {
            clientTone: "done",
            edgeTone: "done",
            gwTone: "done",
            serverTone: "done",
            packets: [packetAt("b-ok", "server", "gw", leftOf(PLACES.server), `MSS=${clampedMss}`, { tone: "done" })],
          },
        ),
        lines: [5, 6],
        counters: counters({ "Clamped MSS": `${clampedMss} B`, "Inner MTU": `${tunnelMtu} B` }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "mtu-black-hole-debugging",
  title: "MTU Black Holes & MSS Clamping",
  seoTitle: "MTU Black Holes & TCP MSS Clamping Explained",
  description:
    "Debug silent MTU black holes where ping works and HTTPS hangs. Find bottleneck MTUs with DF=1 probes and clamp TCP SYN MSS.",
  intro:
    "One of networking's trickiest failures happens when small packets succeed and handshakes finish, yet large transfers stall forever. Blocked ICMP messages break Path MTU Discovery across a VPN or PPPoE tunnel, and TCP SYN MSS clamping fixes the hang at the tunnel edge.",
  code: [
    "syn.mss = local_mtu - 40  // 1460 on 1500B LAN",
    "tunnel_mtu = link_mtu - overhead  // e.g. 1420",
    "gw drops 1500B DF=1 pkt -> sends ICMP 3/4",
    "firewall drops ICMP 3/4 -> silent black hole",
    "debug: ping -M do -s <bytes>  (+28B = MTU)",
    "router intercepts SYN and SYN-ACK packets:",
    "  if syn.mss > tunnel_mtu - 40: clamp MSS",
    "// UDP/QUIC have no MSS -> rely on PLPMTUD",
  ],
  steps,
  input: [
    { name: "linkMtu", label: "Local LAN MTU (1280 to 1500)", value: "1500" },
    { name: "overhead", label: "Tunnel overhead bytes (8 to 120)", value: "80" },
  ],
  questions: [
    {
      after: "Firewall blocks ICMP: a silent black hole",
      ask: "Why does a TCP connection still complete its 3-way handshake across an MTU black hole before stalling?",
      options: [
        "SYN, SYN-ACK, and ACK are tiny (~40-60 bytes) and pass easily; only full-sized 1500B data packets hit the tunnel cap",
        "TCP ignores the Don't Fragment bit during the handshake",
        "Firewalls allow ICMP only during the first 3 packets",
      ],
      answer: 0,
      why: "Tiny handshake and small request packets fit under the 1420-byte tunnel MTU; stalling begins once TLS certificates or bulk payloads hit 1500 bytes.",
    },
    {
      after: "Diagnose with DF-bit ping sweeps",
      ask: "If `ping -M do -s 1392` succeeds over IPv4 and `1393` fails, what is the path MTU?",
      options: ["1392 bytes", "1420 bytes (1392 + 20 IPv4 + 8 ICMP)", "1432 bytes (1392 + 40 TCP)"],
      answer: 1,
      why: "IPv4 adds a 20-byte IP header and an 8-byte ICMP Echo header around the payload, so 1392 + 28 = 1420 bytes total.",
    },
  ],
  notes: [
    {
      title: "Common encapsulation overheads",
      list: [
        "PPPoE (DSL/Fiber): 8 bytes -> 1492 MTU (1452 MSS).",
        "GRE / VXLAN: 24 bytes (GRE) or 50 bytes (VXLAN) -> 1476 or 1450 MTU.",
        "WireGuard (IPv4): 60-80 bytes -> 1420-1440 MTU (1380-1400 MSS).",
        "IPsec ESP tunnel: ~56-80 bytes depending on AES-GCM / NAT-T UDP encapsulation.",
      ],
    },
    {
      title: "Linux nftables / iptables MSS clamping",
      code: [
        {
          language: "bash",
          source: "iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu",
        },
      ],
    },
    {
      title: "PLPMTUD (RFC 4821 / RFC 8899)",
      paragraphs: [
        "Modern QUIC and Linux TCP (`net.ipv4.tcp_mtu_probing=1`) can run Packetization Layer PMTUD: instead of waiting on ICMP from intermediate routers, the sender starts with a conservative packet size and probes upward until ACKs stop arriving.",
      ],
    },
  ],
  keywords: ["mtu black hole", "mss clamping", "pmtud", "icmp type 3 code 4", "df bit", "wireguard mtu", "plpmtud", "pppoe"],
  related: [
    { path: "/networking/path-mtu-discovery", why: "Review normal ICMP Type 3 Code 4 Path MTU Discovery before firewalls break it." },
    { path: "/networking/wireguard-vpn", why: "See how WireGuard's UDP + ChaCha20 encapsulation reduces inner path MTU." },
    { path: "/networking/tunnels-and-gre", why: "Compare GRE, IP-in-IP, and VXLAN header overheads across overlay links." },
  ],
};
