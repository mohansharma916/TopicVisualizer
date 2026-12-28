import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  client: [-10, 5],
  server: [10, 5],
};

type Pkt = {
  id: string;
  host: "client" | "server";
  from: "client" | "server";
  place: Place;
  text: string;
  tone?: "active" | "done" | "muted";
};

function draw(
  {
    clientTone,
    serverTone,
    flow,
    packets = [],
    extra = [],
  }: {
    clientTone?: "active" | "done";
    serverTone?: "active" | "done";
    flow?: number;
    packets?: Pkt[];
    extra?: Entity[];
  } = {},
): Scene {
  return topology(
    [
      { id: "client", piece: "phone", place: NODES.client, name: "client 10.0.0.5", tone: clientTone },
      { id: "server", piece: "server", place: NODES.server, name: "server 93.184.216.34", tone: serverTone },
    ],
    [["client", "server", { tone: flow ? "done" : "base", flow }]],
    [
      ...packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, size: 0.72 })),
      ...extra,
    ],
  );
}

type SocketRow = { id: string; cells: string[]; tone?: "base" | "active" | "done" | "muted" };

const socketTable = (rows: SocketRow[]) =>
  ruleTable("socks", [-3.8, 11.5], [
    { id: "hdr", cells: ["Proto", "Local", "Remote", "State"], tone: "muted" },
    ...rows,
  ]);

const steps: Step[] = [
  {
    title: "One IP address, many concurrent programs",
    text: "Your laptop (10.0.0.5) opens two browser tabs to 93.184.216.34 while an SSH session runs too. IP addresses alone only name machines; they cannot tell which stream gets each packet.",
    scene: draw({
      flow: 1,
      packets: [
        { id: "m1", host: "server", from: "client", place: leftOf(NODES.server, 0), text: "Tab 1?", tone: "active" },
        { id: "m2", host: "server", from: "client", place: leftOf(NODES.server, 1), text: "Tab 2?", tone: "active" },
      ],
    }),
    counters: counters({ "Client IP": "10.0.0.5", "Streams open": 3 }),
  },
  {
    title: "16-bit port ranges: 0 to 65,535",
    text: "TCP and UDP headers carry 16-bit source and destination ports. Ports 0-1023 are well-known services (22, 443), 1024-49151 are registered, and 49152-65535 (Linux 32768-60999) are ephemeral.",
    scene: draw({
      extra: wordRow("ranges", [-3.5, 11.5], [
        { text: "0-1023 Well-Known", tone: "done" },
        { text: "1024-49151 Registered" },
        { text: "49152-65535 Ephemeral", tone: "active" },
      ]),
    }),
    counters: counters({ "Port field": "16 bits", Max: "65,535" }),
  },
  {
    title: "Listening socket vs connected socket",
    text: "The web server calls bind()+listen() on 0.0.0.0:443, opening one passive LISTEN socket. It accepts incoming handshakes and spawns a dedicated connected socket per client stream.",
    callout: { kind: "idea", text: "A listening socket only accepts SYNs; it never carries application HTTP bytes itself." },
    scene: draw({
      serverTone: "done",
      extra: socketTable([
        { id: "l1", cells: ["TCP", "0.0.0.0:443", "*:*", "LISTEN"], tone: "done" },
        { id: "l2", cells: ["TCP", "0.0.0.0:22", "*:*", "LISTEN"] },
      ]),
    }),
    counters: counters({ "Listening on": ":443, :22" }),
    lines: [0, 1],
  },
  {
    title: "Ephemeral ports isolate two browser tabs",
    text: "When you open two tabs to port 443, your OS kernel assigns Tab 1 ephemeral source port 51420 and Tab 2 port 51421. Server replies to :51420 never leak into Tab 2.",
    scene: draw({
      clientTone: "done",
      serverTone: "done",
      flow: 1,
      packets: [
        { id: "t1", host: "server", from: "client", place: leftOf(NODES.server), text: "51420->443", tone: "done" },
        { id: "t2", host: "client", from: "server", place: rightOf(NODES.client), text: "443->51421", tone: "done" },
      ],
      extra: socketTable([
        { id: "c1", cells: ["TCP", "10.0.0.5:51420", "93.184.216.34:443", "ESTAB"], tone: "done" },
        { id: "c2", cells: ["TCP", "10.0.0.5:51421", "93.184.216.34:443", "ESTAB"], tone: "done" },
      ]),
    }),
    counters: counters({ "Tab 1 src": 51420, "Tab 2 src": 51421, "Server dst": 443 }),
    lines: [2, 3],
  },
  {
    title: "The 5-tuple uniquely names each stream",
    text: "Every packet is matched to a socket by its 5-tuple: (protocol, src IP, src port, dst IP, dst port). Changing even one field selects a completely different socket.",
    scene: draw({
      flow: 1,
      extra: wordRow("five", [-3.8, 11.5], [
        { text: "TCP" },
        { text: "10.0.0.5" },
        { text: "51420", tone: "active" },
        { text: "93.184.216.34" },
        { text: "443", tone: "done" },
      ]),
    }),
    counters: counters({ "Tuple fields": 5, Collisions: 0 }),
    lines: [4],
  },
  {
    title: "Why port 443 handles 100,000+ clients",
    text: "Server port 443 is never consumed by one client. Because each customer arrives with a different (src IP, src port), a single server IP:443 supports millions of unique 5-tuples.",
    callout: { kind: "idea", text: "Server concurrency is bounded by RAM and file descriptors, not the 65,535 port ceiling." },
    scene: draw({
      serverTone: "done",
      flow: 2,
      extra: socketTable([
        { id: "u1", cells: ["TCP", "93.184.216.34:443", "10.0.0.5:51420", "ESTAB"], tone: "done" },
        { id: "u2", cells: ["TCP", "93.184.216.34:443", "198.51.100.7:51420", "ESTAB"], tone: "done" },
        { id: "u3", cells: ["TCP", "93.184.216.34:443", "203.0.113.9:60012", "ESTAB"], tone: "done" },
      ]),
    }),
    counters: counters({ "Shared dst": "93.184.216.34:443", "Unique 5-tuples": "3+" }),
    lines: [4, 5],
  },
  {
    title: "Ephemeral port exhaustion on proxies",
    text: "A busy proxy opening outbound connections from one IP to one backend (10.2.0.9:8080) fixes 4 of the 5 tuple fields, leaving only ~28,232 Linux ephemeral ports before bind fails.",
    callout: { kind: "watch-out", text: "Fix outbound exhaustion with keep-alive connection pools or multiple source IPs." },
    scene: draw({
      clientTone: "active",
      flow: 1,
      packets: [{ id: "ex", host: "client", from: "server", place: rightOf(NODES.client), text: "EADDRNOTAVAIL", tone: "active" }],
      extra: socketTable([
        { id: "p1", cells: ["TCP", "10.0.0.5:32768", "10.2.0.9:8080", "TIME_WAIT"], tone: "active" },
        { id: "p2", cells: ["TCP", "10.0.0.5:60999", "10.2.0.9:8080", "TIME_WAIT"], tone: "active" },
      ]),
    }),
    counters: counters({ "Linux range": "32768-60999", "Free ports": 0 }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Well-known listening ports advertise services, ephemeral ports keep client streams separate, and the OS kernel routes every arriving packet cleanly by its full 5-tuple.",
    scene: draw({
      clientTone: "done",
      serverTone: "done",
      flow: 1,
      extra: socketTable([
        { id: "s0", cells: ["TCP", "93.184.216.34:443", "*:*", "LISTEN"], tone: "done" },
        { id: "s1", cells: ["TCP", "93.184.216.34:443", "10.0.0.5:51420", "ESTAB"], tone: "done" },
      ]),
    }),
  },
];

export const build: BuildSteps = (values) => {
  const srcPort1 = readNumber(values.srcPort1, "Client port 1", 1024, 65535);
  if (typeof srcPort1 === "string") return { error: srcPort1 };
  const srcPort2 = readNumber(values.srcPort2, "Client port 2", 1024, 65535);
  if (typeof srcPort2 === "string") return { error: srcPort2 };
  const dstPort = readNumber(values.dstPort, "Server port", 1, 65535);
  if (typeof dstPort === "string") return { error: dstPort };

  const collide = srcPort1 === srcPort2;
  return {
    steps: [
      {
        title: `Server listens on port ${dstPort}`,
        text: `The server opens a single passive LISTEN socket on 0.0.0.0:${dstPort}, ready to accept connections from any client.`,
        scene: draw({
          serverTone: "done",
          extra: socketTable([{ id: "bl", cells: ["TCP", `0.0.0.0:${dstPort}`, "*:*", "LISTEN"], tone: "done" }]),
        }),
        lines: [0, 1],
      },
      {
        title: `Stream 1 binds ephemeral port ${srcPort1}`,
        text: `Client tab 1 connects from 10.0.0.5:${srcPort1} to 93.184.216.34:${dstPort}, creating a unique 5-tuple socket.`,
        scene: draw({
          clientTone: "done",
          serverTone: "done",
          flow: 1,
          packets: [{ id: "b1", host: "server", from: "client", place: leftOf(NODES.server), text: `${srcPort1}->${dstPort}`, tone: "done" }],
          extra: socketTable([
            { id: "bl2", cells: ["TCP", `0.0.0.0:${dstPort}`, "*:*", "LISTEN"] },
            { id: "bc1", cells: ["TCP", `10.0.0.5:${srcPort1}`, `93.184.216.34:${dstPort}`, "ESTAB"], tone: "done" },
          ]),
        }),
        lines: [2, 3, 4],
      },
      {
        title: collide ? `Port ${srcPort2} collides on same 5-tuple!` : `Stream 2 uses port ${srcPort2} cleanly`,
        text: collide
          ? `Both tabs cannot use 10.0.0.5:${srcPort1} to 93.184.216.34:${dstPort} at once; the 5-tuple would be identical, so bind fails with EADDRINUSE.`
          : `Client tab 2 gets ephemeral port ${srcPort2}. Both streams share destination port ${dstPort} with zero collision because their 5-tuples differ.`,
        scene: draw({
          clientTone: collide ? "active" : "done",
          serverTone: "done",
          flow: 1,
          packets: [
            {
              id: "b2",
              host: collide ? "client" : "server",
              from: collide ? "server" : "client",
              place: collide ? rightOf(NODES.client) : leftOf(NODES.server),
              text: collide ? "EADDRINUSE" : `${srcPort2}->${dstPort}`,
              tone: collide ? "active" : "done",
            },
          ],
          extra: socketTable([
            { id: "bc1b", cells: ["TCP", `10.0.0.5:${srcPort1}`, `93.184.216.34:${dstPort}`, "ESTAB"], tone: "done" },
            {
              id: "bc2",
              cells: ["TCP", `10.0.0.5:${srcPort2}`, `93.184.216.34:${dstPort}`, collide ? "CONFLICT" : "ESTAB"],
              tone: collide ? "active" : "done",
            },
          ]),
        }),
        counters: counters({ "Stream 1": srcPort1, "Stream 2": srcPort2, Collision: collide ? "yes" : "no" }),
        lines: collide ? [6] : [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ports-and-sockets",
  title: "Ports, Ephemeral Ranges & 5-Tuple",
  seoTitle: "TCP/UDP Ports, Ephemeral Port Ranges & the 5-Tuple Explained",
  description:
    "Understand well-known listening ports, ephemeral client ports, and how the OS kernel uses the 5-tuple to demultiplex concurrent sockets.",
  intro:
    "IP addresses deliver packets to the right host, while 16-bit ports deliver them to the right program. Servers listen on fixed well-known ports, clients claim temporary ephemeral ports, and the kernel separates every concurrent connection by its unique 5-tuple.",
  code: [
    "server: bind(0.0.0.0, dst_port)",
    "server: listen() -> passive LISTEN socket",
    "client: pick free ephemeral src_port",
    "client: connect() -> unique 5-tuple",
    "kernel_route(proto, sip, sport, dip, dport)",
    "many clients share dst_port via sport/sip",
    "if all ephemeral ports busy: EADDRNOTAVAIL",
  ],
  steps,
  input: [
    { name: "srcPort1", label: "Client tab 1 port (1024-65535)", value: "51420" },
    { name: "srcPort2", label: "Client tab 2 port (1024-65535)", value: "51421" },
    { name: "dstPort", label: "Server listening port (1-65535)", value: "443" },
  ],
  questions: [
    {
      after: "Ephemeral ports isolate two browser tabs",
      ask: "Two browser tabs on your laptop connect to the same server on port 443. How does your OS keep their replies separate?",
      options: [
        "Each tab uses a different ephemeral source port, forming two distinct 5-tuples",
        "The server moves Tab 2 to port 444",
        "The OS assigns your laptop a second public IP address",
      ],
      answer: 0,
      why: "Different ephemeral source ports give each connection its own (proto, src IP, src port, dst IP, dst port) 5-tuple.",
    },
    {
      after: "Why port 443 handles 100,000+ clients",
      ask: "Why is a web server on port 443 NOT limited to 65,535 concurrent connected clients?",
      options: [
        "Ports are 32-bit on servers",
        "Each client brings a distinct (client IP, client port) pair in the 5-tuple",
        "HTTP closes the socket after every single byte",
      ],
      answer: 1,
      why: "Only the destination port is fixed at 443; millions of unique (src IP, src port) pairs map to distinct sockets.",
    },
  ],
  notes: [
    {
      title: "IANA port ranges",
      list: [
        "0-1023 (System / Well-Known): SSH 22, DNS 53, HTTP 80, HTTPS 443. Often require root/CAP_NET_BIND_SERVICE to bind.",
        "1024-49151 (Registered): databases and apps like PostgreSQL 5432, Redis 6379, HTTP-alt 8080.",
        "49152-65535 (Dynamic / Ephemeral): IANA default for client outbound ports; Linux commonly uses 32768-60999.",
      ],
    },
    {
      title: "Socket vs port",
      paragraphs: [
        "A port is just a 16-bit integer inside a packet header. A socket is the kernel object (buffers, TCP state, file descriptor) bound to either a listening address or an active 5-tuple.",
      ],
    },
    {
      title: "SO_REUSEADDR and SO_REUSEPORT",
      paragraphs: [
        "SO_REUSEADDR lets a restarting server re-bind a port while old client connections linger in TIME_WAIT. SO_REUSEPORT lets multiple worker threads bind the same listening IP:port and load-balance incoming SYNs in the kernel.",
      ],
    },
  ],
  keywords: ["ports", "ephemeral ports", "5-tuple", "listening socket", "well-known ports", "port exhaustion", "eaddrinuse", "demultiplexing"],
  related: [
    { path: "/networking/tcp-state-machine", why: "The lifecycle states each 5-tuple socket walks through from SYN_SENT to TIME_WAIT." },
    { path: "/networking/nat-and-pat", why: "How NAT gateways rewrite source ports to share one public IP." },
    { path: "/security/firewalls", why: "How packet filters match rules against the 5-tuple." },
  ],
};
