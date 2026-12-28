import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, rightOf, topology, type LinkSpec, type NodeSpec } from "../networking";

const HEADER_OVERHEAD = 54; // 14 B Ethernet II + 20 B IPv4 + 20 B TCP

const nodes: NodeSpec[] = [
  { id: "client", piece: "phone", place: [-9, 2], name: "sender" },
  { id: "sw", piece: "balancer", place: [-3, 2], name: "L2 switch" },
  { id: "router", piece: "router", place: [3, 2], name: "L3 router" },
  { id: "server", piece: "server", place: [9, 2], name: "receiver" },
];

const links: LinkSpec[] = [
  ["client", "sw"],
  ["sw", "router"],
  ["router", "server"],
];

const osiLayers = [
  { label: "L7 App", tone: "active" as const },
  { label: "L6 Pres" },
  { label: "L5 Sess" },
  { label: "L4 Trans" },
  { label: "L3 Net" },
  { label: "L2 Link" },
  { label: "L1 Bits" },
];

const tcpIpLayers = [
  { label: "App (L5-7)", tone: "done" as const },
  { label: "TCP (L4)", tone: "done" as const },
  { label: "IP (L3)", tone: "done" as const },
  { label: "Eth (L1-2)", tone: "done" as const },
];

const steps: Step[] = [
  {
    title: "Sending one request needs many jobs",
    text: "Your phone wants to send “GET /” across copper, switches, and routers. Someone must encode text, number bytes, pick a route, and frame signals on wire.",
    scene: topology(nodes, links, headerStack("app", [-2, 11.5], [{ label: "GET /", tone: "active" }])),
    counters: counters({ Layers: 1, Bytes: 5 }),
  },
  {
    title: "The 7 OSI layers divide the work",
    text: "The OSI model splits networking into 7 stacked jobs: Application, Presentation, Session, Transport, Network, Data Link, and Physical. Each layer serves only the one above it.",
    callout: { kind: "idea", text: "Think of OSI as a teaching map. Layer 2 does not care whether Layer 7 is HTTP or mail." },
    scene: { entities: headerStack("osi", [-5.5, 11.5], osiLayers) },
    counters: counters({ "OSI layers": 7 }),
    lines: [0],
  },
  {
    title: "TCP/IP merges the top three layers",
    text: "Real internet traffic uses the 4-layer TCP/IP stack. Apps handle encoding and sessions together, leaving TCP (ports), IP (routing), and Ethernet/Wi-Fi (link).",
    scene: { entities: headerStack("tcpip", [-4.5, 11.5], tcpIpLayers) },
    counters: counters({ "TCP/IP layers": 4, "Header bytes": HEADER_OVERHEAD }),
    lines: [0],
  },
  {
    title: "Encapsulation wraps headers going down",
    text: "At the sender, each layer prepends its own header: 20 B TCP, 20 B IPv4, and 14 B Ethernet II plus a 4 B trailer. Together, 5 bytes become a 63-byte frame.",
    scene: topology(
      nodes.map((n) => (n.id === "client" ? { ...n, tone: "active" } : n)),
      links,
      [
        ...headerStack("encap", [-4.5, 11.5], [
          { label: "Eth 14B", tone: "active" },
          { label: "IP 20B", tone: "done" },
          { label: "TCP 20B", tone: "done" },
          { label: "GET / (5B)" },
        ]),
        packetAt("frm", "sw", "client", leftOf([-3, 2]), "frame", { tone: "active" }),
      ],
    ),
    counters: counters({ Payload: "5 B", Headers: `${HEADER_OVERHEAD} B` }),
    lines: [1, 2],
  },
  {
    title: "A switch peeks only at Layer 2",
    text: "The L2 switch reads only the outer Ethernet header to pick an outgoing port. IP, TCP, and “GET /” stay untouched inside like a sealed envelope.",
    scene: topology(
      nodes.map((n) => (n.id === "sw" ? { ...n, tone: "done" } : n)),
      links,
      [
        ...headerStack("swview", [-4.5, 11.5], [
          { label: "Eth 14B", tone: "done" },
          { label: "IP 20B", tone: "muted" },
          { label: "TCP 20B", tone: "muted" },
          { label: "GET /", tone: "muted" },
        ]),
        packetAt("frm", "router", "sw", leftOf([3, 2]), "frame", { tone: "done" }),
      ],
    ),
    counters: counters({ "Layer read": "L2 only" }),
    lines: [3],
  },
  {
    title: "A router peels L2 and swaps it",
    text: "The router strips the old Ethernet header, checks IP (Layer 3) for the next hop, lowers TTL by 1, and wraps a brand-new Ethernet header for the next wire.",
    callout: { kind: "idea", text: "MAC addresses change at every router hop; IP addresses stay end-to-end (unless NAT runs)." },
    scene: topology(
      nodes.map((n) => (n.id === "router" ? { ...n, tone: "active" } : n)),
      links,
      [
        ...headerStack("rview", [-4.5, 11.5], [
          { label: "Eth2 14B", tone: "active" },
          { label: "IP (TTL-1)", tone: "done" },
          { label: "TCP 20B", tone: "muted" },
          { label: "GET /", tone: "muted" },
        ]),
        packetAt("frm", "server", "router", leftOf([9, 2]), "frame2", { tone: "active" }),
      ],
    ),
    counters: counters({ "Layer read": "L2 + L3", "L2 frames": 2 }),
    lines: [4],
  },
  {
    title: "Decapsulation peels headers going up",
    text: "At the receiver, the NIC strips Ethernet, the kernel checks IP and strips it, TCP reorders bytes by port, and the web server finally reads “GET /”.",
    scene: topology(
      nodes.map((n) => (n.id === "server" ? { ...n, tone: "done" } : n)),
      links,
      [
        ...headerStack("decap", [-4.5, 11.5], [
          { label: "Eth2", tone: "muted" },
          { label: "IP", tone: "muted" },
          { label: "TCP", tone: "muted" },
          { label: "GET /", tone: "done" },
        ]),
        packetAt("frm", "server", "router", rightOf([9, 2]), "GET /", { tone: "done" }),
      ],
    ),
    counters: counters({ Delivered: "GET /" }),
    lines: [5],
  },
  {
    title: "Small payloads pay steep header tax",
    text: "Wrapping a 10-byte message in 54 bytes of headers means 84% of wire time carries overhead. Worse, exceeding the 1,500 B MTU forces fragmentation or drops.",
    callout: { kind: "cost", text: "Always batch tiny writes or keep headers compact; every layer adds bytes and CPU work." },
    scene: {
      entities: headerStack("cost", [-4.5, 11.5], [
        { label: "Eth 14B", tone: "active" },
        { label: "IP 20B", tone: "active" },
        { label: "TCP 20B", tone: "active" },
        { label: "10B data", tone: "muted" },
      ]),
    },
    counters: counters({ Overhead: "84%", "MTU limit": "1,500 B" }),
  },
  {
    title: "The whole idea",
    text: "Layering splits networking into independent wrappers. Senders encapsulate top-down, switches read L2, routers swap L2 using L3, and receivers decapsulate bottom-up.",
    scene: topology(
      nodes.map((n) => ({ ...n, tone: "done" })),
      links,
      headerStack("end", [-4.5, 11.5], tcpIpLayers),
    ),
  },
];

export const build: BuildSteps = ({ payloadBytes, hops }) => {
  const payload = readNumber(payloadBytes, "Payload size", 1, 1460);
  if (typeof payload === "string") return { error: payload };
  const hopCount = readNumber(hops, "Router hops", 1, 5);
  if (typeof hopCount === "string") return { error: hopCount };

  const totalBytes = payload + HEADER_OVERHEAD;
  const overheadPct = Math.round((HEADER_OVERHEAD / totalBytes) * 100);
  const framesCreated = hopCount + 1;

  return {
    steps: [
      {
        title: `Wrap ${payload} B payload at sender`,
        text: `Sender adds 20 B TCP, 20 B IP, and 14 B Ethernet II (+ 4 B FCS on wire), turning ${payload} B of app data into ${totalBytes} B.`,
        scene: topology(
          nodes.map((n) => (n.id === "client" ? { ...n, tone: "active" } : n)),
          links,
          [
            ...headerStack("b-encap", [-4.5, 11.5], [
              { label: "Eth 14B", tone: "active" },
              { label: "IP 20B", tone: "done" },
              { label: "TCP 20B", tone: "done" },
              { label: `${payload}B data` },
            ]),
            packetAt("b-frm", "sw", "client", leftOf([-3, 2]), `${totalBytes}B`, { tone: "active" }),
          ],
        ),
        counters: counters({ Total: `${totalBytes} B`, Overhead: `${overheadPct}%` }),
        lines: [1, 2],
      },
      {
        title: `Hop 1: switch forwards, router swaps L2`,
        text: `The switch forwards on L2. Router 1 peels the incoming Ethernet header, decrements IP TTL by 1, and wraps a fresh L2 header.`,
        scene: topology(
          nodes.map((n) => (n.id === "router" ? { ...n, tone: "active" } : n)),
          links,
          [
            ...headerStack("b-hop", [-4.5, 11.5], [
              { label: "Eth2 14B", tone: "active" },
              { label: "IP (TTL-1)", tone: "done" },
              { label: "TCP 20B", tone: "muted" },
              { label: `${payload}B data`, tone: "muted" },
            ]),
            packetAt("b-frm", "router", "sw", leftOf([3, 2]), "L2 swap", { tone: "active" }),
          ],
        ),
        counters: counters({ "Hop": `1 of ${hopCount}`, "L2 swaps": 1 }),
        lines: [3, 4],
      },
      {
        title: `After ${hopCount} hops, receiver peels up`,
        text: `Across ${hopCount} router hops, ${framesCreated} distinct L2 frames carried the same IP/TCP payload. Receiver strips Eth, IP, and TCP to read ${payload} B.`,
        scene: topology(
          nodes.map((n) => (n.id === "server" ? { ...n, tone: "done" } : n)),
          links,
          [
            ...headerStack("b-done", [-4.5, 11.5], [
              { label: "Eth", tone: "muted" },
              { label: "IP", tone: "muted" },
              { label: "TCP", tone: "muted" },
              { label: `${payload}B data`, tone: "done" },
            ]),
            packetAt("b-frm", "server", "router", rightOf([9, 2]), `${payload}B`, { tone: "done" }),
          ],
        ),
        counters: counters({ "L2 frames": framesCreated, Overhead: `${overheadPct}%` }),
        lines: [5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "osi-model",
  title: "The OSI & TCP/IP Layers",
  seoTitle: "OSI Model vs TCP/IP Layers: Encapsulation Explained",
  description:
    "Watch 7 OSI layers wrap data in headers at the sender, peel and re-wrap Layer 2 at a router, and decapsulate at the server.",
  intro:
    "Networks split communication into stacked layers so each protocol solves one problem without knowing about the others. As data leaves a sender it is encapsulated top-down, routers replace only the Layer 2 frame per hop, and the receiver decapsulates bottom-up.",
  code: [
    "split: App(5-7), Trans(4), Net(3), Link(1-2)",
    "sender: wrap data with TCP, IP, then Ethernet",
    "put bits onto wire (L1)",
    "switch: read L2 Dst MAC, forward unchanged",
    "router: strip L2, check L3 IP, wrap new L2",
    "receiver: strip L2 -> L3 -> L4, deliver to app",
  ],
  steps,
  input: [
    { name: "payloadBytes", label: "Payload size (bytes, 1–1460)", value: "100" },
    { name: "hops", label: "Router hops (1–5)", value: "2" },
  ],
  questions: [
    {
      after: "A switch peeks only at Layer 2",
      ask: "Which layer header does an ordinary Layer 2 switch inspect before forwarding a frame?",
      options: ["Layer 3 IP header", "Layer 2 Ethernet MAC header", "Layer 4 TCP ports"],
      answer: 1,
      why: "A Layer 2 switch reads only the Ethernet MAC addresses and never modifies or reads IP or TCP headers.",
    },
    {
      after: "A router peels L2 and swaps it",
      ask: "When a packet crosses a router onto a new Ethernet link, which header is replaced?",
      options: ["The Layer 2 Ethernet header", "The Layer 4 TCP port numbers", "The Layer 7 HTTP body"],
      answer: 0,
      why: "Routers strip the incoming Layer 2 frame and wrap the IP packet in a fresh Layer 2 frame for the next hop.",
    },
  ],
  notes: [
    {
      title: "The 7 OSI layers vs 4 TCP/IP layers",
      list: [
        "OSI 7–5 (Application, Presentation, Session) map to the single TCP/IP Application layer (HTTP, DNS, TLS).",
        "OSI 4 (Transport) handles process-to-process delivery via TCP or UDP ports.",
        "OSI 3 (Network) handles end-to-end logical addressing and routing via IPv4/IPv6.",
        "OSI 2–1 (Data Link, Physical) handle hop-by-hop framing (MACs) and bits on copper, fiber, or radio.",
      ],
    },
    {
      title: "Why routers rewrite Layer 2 at every hop",
      paragraphs: [
        "Ethernet MAC addresses only identify hardware on the current local link. When a router forwards a packet from your Wi-Fi router toward an ISP fiber link, the physical medium changes and the next hop has a different MAC address.",
        "IP headers survive the entire journey (except TTL decrementing by 1 per hop and header checksum updates), while Layer 2 headers are local-only wrappers.",
      ],
    },
    {
      title: "Encapsulation overhead",
      paragraphs: [
        "Every layer header consumes link bandwidth. Sending a 10-byte sensor reading over IPv4 + TCP + Ethernet costs 54 bytes of headers (plus 4 bytes FCS and 8 bytes preamble on the wire).",
      ],
    },
  ],
  keywords: ["osi model", "tcp ip model", "encapsulation", "decapsulation", "7 layers", "layer 2 vs layer 3", "networking layers"],
  related: [
    { path: "/networking/ethernet-frames", why: "Zoom into the Layer 2 Ethernet II header and FCS trailer wrapped around IP." },
    { path: "/networking/tcp", why: "See how Layer 4 TCP sequences and acknowledges the inner bytes." },
    { path: "/system-design/how-a-request-travels", why: "Follow a full web request across DNS, TCP, TLS, and servers." },
  ],
};
