import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec } from "../networking";

const HOME_IP = "192.168.1.10";
const CGNAT_IP_A = "100.64.0.12";
const CGNAT_IP_B = "100.64.0.13";
const ISP_PUB = "198.51.100.8";

const baseNodes: NodeSpec[] = [
  { id: "homeA", piece: "phone", place: [-11, 2], name: `Home A (${HOME_IP})` },
  { id: "cpeA", piece: "router", place: [-5, 2], name: `Home NAT1 (${CGNAT_IP_A})` },
  { id: "homeB", piece: "phone", place: [-11, 6.5], name: "Neighbor B" },
  { id: "cpeB", piece: "router", place: [-5, 6.5], name: `Neighbor NAT1 (${CGNAT_IP_B})` },
  { id: "cgnat", piece: "gate", place: [1.5, 4.25], name: `ISP CGNAT2 (${ISP_PUB})` },
  { id: "web", piece: "server", place: [8.5, 4.25], name: "Internet Server" },
];

const baseLinks: LinkSpec[] = [
  ["homeA", "cpeA"],
  ["homeB", "cpeB"],
  ["cpeA", "cgnat"],
  ["cpeB", "cgnat"],
  ["cgnat", "web"],
];

function cgnatScene(
  blocks: { id: string; sub: string; cgnat: string; range: string; tone?: "done" | "active" }[],
  { nodes = baseNodes, links = baseLinks, props = [] }: { nodes?: NodeSpec[]; links?: LinkSpec[]; props?: Entity[] } = {},
): Scene {
  const rows = [
    { id: "hdr", cells: ["Subscriber", "CGNAT WAN IP", "Port Block"], tone: "muted" as const },
    ...blocks.map((b) => ({ id: b.id, cells: [b.sub, b.cgnat, b.range], tone: b.tone })),
  ];
  return topology(nodes, links, [...ruleTable("pba", [-1, 11.5], rows), ...props]);
}

const defaultBlocks = [
  { id: "a", sub: "Home A", cgnat: CGNAT_IP_A, range: "1024-2047" },
  { id: "b", sub: "Neighbor B", cgnat: CGNAT_IP_B, range: "2048-3071" },
];

const steps: Step[] = [
  {
    title: "ISPs ran out of public IPv4 addresses too",
    text: "An ISP has 4,000 home subscribers but only 64 public IPv4 addresses left. It cannot hand one public IP to every home router, so it must share each public IP across 64 households.",
    scene: cgnatScene(defaultBlocks, {
      nodes: [baseNodes[0], baseNodes[1], baseNodes[2], baseNodes[3], { ...baseNodes[4], tone: "active" }, baseNodes[5]],
    }),
    counters: counters({ Subscribers: 4000, "Public IPs": 64, "Ratio": "64:1" }),
  },
  {
    title: "RFC 6598 sets aside 100.64.0.0/10",
    text: "If the ISP gave home routers 192.168.x.x or 10.x.x.x WAN addresses, routing would collide with customers' own LANs. Instead, CGNAT uses the dedicated shared pool 100.64.0.0/10 (4.19 million addresses).",
    callout: { kind: "idea", text: "100.64.0.0/10 is never routed on the internet and never used inside normal home LANs." },
    scene: cgnatScene(
      [
        { ...defaultBlocks[0], tone: "done" },
        defaultBlocks[1],
      ],
      {
        props: [packetAt("p1", "cpeA", "homeA", rightOf([-5, 2]), CGNAT_IP_A, { tone: "done" })],
      },
    ),
    lines: [0, 1],
    counters: counters({ "Shared Pool": "100.64.0.0/10", "Home A WAN": CGNAT_IP_A }),
  },
  {
    title: "Double-NAT rewrites the packet twice",
    text: "Home A sends from 192.168.1.10:5000. Home NAT1 translates it to 100.64.0.12:41000. Then ISP CGNAT2 translates it a second time to public IP 198.51.100.8:1024 before reaching the internet.",
    scene: cgnatScene(
      [
        { ...defaultBlocks[0], tone: "done" },
        defaultBlocks[1],
      ],
      {
        links: [
          ["homeA", "cpeA", { tone: "done", flow: 1 }],
          ["homeB", "cpeB"],
          ["cpeA", "cgnat", { tone: "done", flow: 1, dashed: true }],
          ["cpeB", "cgnat"],
          ["cgnat", "web", { tone: "done", flow: 1 }],
        ],
        props: [
          packetAt("hop1", "cgnat", "cpeA", leftOf([1.5, 4.25]), "100.64.0.12:41000", { tone: "done" }),
          packetAt("hop2", "web", "cgnat", leftOf([8.5, 4.25]), "198.51.100.8:1024", { tone: "done" }),
        ],
      },
    ),
    lines: [1, 2, 3],
    counters: counters({ "NAT1 out": "100.64.0.12:41000", "NAT2 out": "198.51.100.8:1024" }),
  },
  {
    title: "Port-block allocation divides the 64k ports",
    text: "To stop one noisy subscriber from hogging all 64,511 ports and to shrink abuse logs, CGNAT assigns fixed blocks of 1,024 ports per customer: ports 1024-2047 for Home A, 2048-3071 for Neighbor B.",
    callout: { kind: "idea", text: "Deterministic port blocks let ISPs identify a subscriber from timestamp + port without logging every flow." },
    scene: cgnatScene([
      { ...defaultBlocks[0], tone: "done" },
      { ...defaultBlocks[1], tone: "done" },
    ]),
    lines: [4],
    counters: counters({ "Ports per home": 1024, "Homes per IP": 64 }),
  },
  {
    title: "Exceeding your port block stalls connections",
    text: "Home A opens 1,025 simultaneous connections (torrenting, heavy browser tabs, or gaming). Port block 1024-2047 is full, so the 1,025th SYN packet is dropped at CGNAT2 while Neighbor B keeps working.",
    callout: { kind: "cost", text: "Aggressive port-block caps break apps that open hundreds of parallel sockets." },
    scene: cgnatScene(
      [
        { ...defaultBlocks[0], tone: "active" },
        { ...defaultBlocks[1], tone: "done" },
      ],
      {
        nodes: [baseNodes[0], baseNodes[1], baseNodes[2], baseNodes[3], { ...baseNodes[4], pulse: true }, baseNodes[5]],
        props: [packetAt("drop", "cgnat", "cpeA", leftOf([1.5, 4.25]), "1025th SYN", { tone: "active", lost: true })],
      },
    ),
    lines: [5],
    counters: counters({ "Home A used": "1024 / 1024", "1025th flow": "dropped" }),
  },
  {
    title: "Inbound port forwarding and reputation break",
    text: "Home A configures port forwarding on NAT1, but NAT1's WAN is 100.64.0.12—unreachable from the internet. Worse, if Neighbor B abuses 198.51.100.8, sites CAPTCHA or IP-ban Home A too.",
    callout: { kind: "watch-out", text: "Hosting servers, P2P games, and IP-based bans all suffer under CGNAT." },
    scene: cgnatScene(
      [
        { ...defaultBlocks[0], tone: "active" },
        { ...defaultBlocks[1], tone: "active" },
      ],
      {
        nodes: [baseNodes[0], baseNodes[1], { ...baseNodes[2], tone: "active" }, baseNodes[3], { ...baseNodes[4], down: true }, baseNodes[5]],
        props: [packetAt("ban", "cgnat", "web", rightOf([1.5, 4.25]), "403 IP banned", { tone: "active", lost: true })],
      },
    ),
    counters: counters({ "Self-hosting": "blocked", "Shared fate": "64 homes" }),
  },
  {
    title: "The whole idea",
    text: "CGNAT inserts an ISP-level NAT2 in 100.64.0.0/10 behind customer routers, carving each public IP into port blocks. It buys time for IPv4, at the cost of port limits, broken inbound access, and shared IP fate.",
    scene: cgnatScene([
      { ...defaultBlocks[0], tone: "done" },
      { ...defaultBlocks[1], tone: "done" },
    ]),
    counters: counters({ "Long-term fix": "IPv6" }),
  },
];

export const build: BuildSteps = (values) => {
  const subs = readNumber(values.subs, "Subscribers per public IP", 2, 128);
  if (typeof subs === "string") return { error: subs };
  const conns = readNumber(values.conns, "Connections opened", 1, 5000);
  if (typeof conns === "string") return { error: conns };

  const blockSize = Math.floor((65536 - 1024) / subs);
  const startA = 1024;
  const endA = startA + blockSize - 1;
  const startB = endA + 1;
  const endB = startB + blockSize - 1;
  const exhausted = conns > blockSize;

  const rows = [
    { id: "a", sub: "Home A", cgnat: CGNAT_IP_A, range: `${startA}-${endA}`, tone: exhausted ? ("active" as const) : ("done" as const) },
    { id: "b", sub: "Neighbor B", cgnat: CGNAT_IP_B, range: `${startB}-${endB}`, tone: "done" as const },
  ];

  return {
    steps: [
      {
        title: `${subs} subscribers share 1 public IP`,
        text: `Dividing 64,512 usable ports among ${subs} homes gives each subscriber a block of ${blockSize} ports. Home A gets ${startA}-${endA} on ${ISP_PUB}.`,
        scene: cgnatScene(rows),
        lines: [0, 4],
        counters: counters({ "Ports / home": blockSize, "Home A block": `${startA}-${endA}` }),
      },
      {
        title: exhausted ? `Port exhaustion at ${conns} flows` : `${conns} flows fit inside the port block`,
        text: exhausted
          ? `Home A opens ${conns} connections, exceeding its ${blockSize}-port limit. The extra ${conns - blockSize} flows drop at CGNAT2 while Neighbor B stays isolated.`
          : `Home A opens ${conns} of its ${blockSize} ports (${blockSize - conns} left). All connections translate cleanly through CGNAT2 to ${ISP_PUB}.`,
        scene: cgnatScene(rows, {
          nodes: [baseNodes[0], baseNodes[1], baseNodes[2], baseNodes[3], { ...baseNodes[4], pulse: exhausted }, baseNodes[5]],
          props: [
            packetAt(
              "flow",
              exhausted ? "cgnat" : "web",
              exhausted ? "cpeA" : "cgnat",
              exhausted ? leftOf([1.5, 4.25]) : leftOf([8.5, 4.25]),
              exhausted ? `${conns} > ${blockSize}` : `${conns}/${blockSize} ok`,
              { tone: exhausted ? "active" : "done", lost: exhausted },
            ),
          ],
        }),
        lines: exhausted ? [4, 5] : [1, 2, 3],
        counters: counters({ Requested: conns, Limit: blockSize, Dropped: exhausted ? conns - blockSize : 0 }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "cgnat-carrier-grade-nat",
  title: "Carrier-Grade NAT (CGNAT)",
  seoTitle: "Carrier-Grade NAT (CGNAT), 100.64.0.0/10 & Port Blocks",
  description:
    "Explore how ISPs share scarce public IPv4 addresses with double-NAT in 100.64.0.0/10, port-block limits, and broken inbound hosting.",
  intro:
    "When ISPs run short of public IPv4 addresses, they place a second NAT layer inside their core network. Subscribers receive a shared 100.64.0.0/10 WAN address and a fixed slice of ports on a shared public IP.",
  code: [
    "assign subscriber WAN from 100.64.0.0/10",
    "packet leaves home NAT1 -> CGNAT2",
    "lookup subscriber's pre-allocated port block",
    "if free port in block: rewrite to publicIP:port",
    "  log only (subscriber, port_block, timestamp)",
    "else: drop packet (port block exhausted)",
  ],
  steps,
  input: [
    { name: "subs", label: "Subscribers per public IP (2-128)", value: "64" },
    { name: "conns", label: "Connections opened (1-5000)", value: "1200" },
  ],
  questions: [
    {
      after: "RFC 6598 sets aside 100.64.0.0/10",
      ask: "Why did RFC 6598 reserve 100.64.0.0/10 for CGNAT instead of reusing 192.168.0.0/16?",
      options: [
        "100.64.0.0/10 avoids colliding with customers' own private LAN subnets",
        "100.64.0.0/10 is globally routable on internet backbone routers",
        "192.168.0.0/16 cannot carry TCP port numbers",
      ],
      answer: 0,
      why: "If a home router's WAN and LAN both used 192.168.x.x, routing between them would collide and break.",
    },
    {
      after: "Exceeding your port block stalls connections",
      ask: "Why do ISPs allocate fixed port blocks per subscriber instead of sharing one global pool dynamically?",
      options: [
        "It prevents one subscriber from exhausting ports and cuts per-flow logging",
        "It lets customers accept unsolicited inbound connections",
        "It encrypts traffic between the home router and the ISP",
      ],
      answer: 0,
      why: "Port-block allocation isolates noisy neighbors and allows deterministic identification from port ranges.",
    },
  ],
  notes: [
    {
      title: "Detecting CGNAT at Home",
      paragraphs: [
        "Check your router's WAN IP status page. If it falls inside 100.64.0.0 to 100.127.255.255—or differs from what 'what is my IP' websites show—your ISP is using CGNAT.",
      ],
    },
    {
      title: "Law-Enforcement Logging Pressure",
      paragraphs: [
        "With 64 households sharing 198.51.100.8, an external server only logs the shared public IP and source port. Port-block allocation lets the ISP trace a timestamp and port back to a customer without recording every single socket.",
      ],
    },
    {
      title: "Workarounds and the Real Exit",
      list: [
        "NAT traversal (STUN/TURN/ICE) or outbound WireGuard tunnels for remote access",
        "Requesting a dedicated static IPv4 from the ISP (often paid)",
        "Deploying native dual-stack IPv6 so every device gets a globally routable address",
      ],
    },
  ],
  keywords: ["CGNAT", "carrier-grade NAT", "100.64.0.0/10", "RFC 6598", "double NAT", "port block allocation", "IPv4 exhaustion"],
  related: [
    { path: "/networking/nat-and-pat", why: "Review how single-layer NAT and PAT rewrite IP:port pairs at a home router." },
    { path: "/networking/ipv6-addressing", why: "See how 128-bit IPv6 addresses eliminate the scarcity that drives CGNAT." },
    { path: "/networking/nat-traversal-hole-punching", why: "Learn how peers punch through double-NAT using STUN and UDP hole punching." },
  ],
};
