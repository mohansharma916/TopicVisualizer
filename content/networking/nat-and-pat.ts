import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec } from "../networking";

const PRIVATE_A = "192.168.1.10";
const PRIVATE_B = "192.168.1.11";
const PUBLIC_IP = "203.0.113.5";
const SERVER_IP = "93.184.216.34";

type NatRow = { id: string; proto: string; inside: string; outside: string; tone?: Tone };

const baseNodes: NodeSpec[] = [
  { id: "phoneA", piece: "phone", place: [-9, 1.5], name: `Phone A (${PRIVATE_A})` },
  { id: "phoneB", piece: "phone", place: [-9, 6.5], name: `Phone B (${PRIVATE_B})` },
  { id: "nat", piece: "router", place: [-1, 4], name: `NAT Router (${PUBLIC_IP})` },
  { id: "server", piece: "server", place: [7.5, 4], name: `Web Server (${SERVER_IP})` },
];

const baseLinks: LinkSpec[] = [
  ["phoneA", "nat"],
  ["phoneB", "nat"],
  ["nat", "server"],
];

function natScene(
  rows: NatRow[],
  {
    nodes = baseNodes,
    links = baseLinks,
    props = [],
  }: { nodes?: NodeSpec[]; links?: LinkSpec[]; props?: Entity[] } = {},
): Scene {
  const tableRows = [
    { id: "hdr", cells: ["Proto", "Inside Local", "Outside Global"], tone: "muted" as const },
    ...rows.map((r) => ({ id: r.id, cells: [r.proto, r.inside, r.outside], tone: r.tone })),
  ];
  return topology(nodes, links, [...ruleTable("nat", [0, 11.5], tableRows), ...props]);
}

const emptyRows: NatRow[] = [{ id: "empty", proto: "TCP", inside: "(empty)", outside: "(waiting)" }];

const steps: Step[] = [
  {
    title: "Private addresses cannot cross the internet",
    text: "Both phones sit on a home LAN using private IPv4 addresses like 192.168.1.10. Internet backbone routers drop private source packets immediately because thousands of homes reuse those same numbers.",
    scene: natScene(emptyRows, {
      nodes: [
        { ...baseNodes[0], tone: "active" },
        baseNodes[1],
        baseNodes[2],
        baseNodes[3],
      ],
      props: [packetAt("p1", "nat", "phoneA", leftOf([-1, 4]), "192.168.1.10?", { tone: "active", lost: true })],
    }),
    counters: counters({ "Private IPs": 2, "Public IPs": 1 }),
  },
  {
    title: "Outbound packet enters the NAT router",
    text: "Phone A opens a web tab from 192.168.1.10:51000 toward 93.184.216.34:443. The packet reaches the home router, which holds a single public IPv4 address: 203.0.113.5.",
    scene: natScene(emptyRows, {
      props: [packetAt("p1", "nat", "phoneA", leftOf([-1, 4]), "1.10:51000", { tone: "active" })],
    }),
    lines: [0, 1],
    counters: counters({ Source: "192.168.1.10:51000", "NAT entries": 0 }),
  },
  {
    title: "Rewrite source and save the mapping",
    text: "The router rewrites the source IP to 203.0.113.5 and picks a free external port, 40001. It records the pair in its NAT translation table before forwarding the packet onto the internet.",
    callout: { kind: "idea", text: "PAT (Port Address Translation) overloads one public IP across many hosts using ports." },
    scene: natScene(
      [{ id: "r1", proto: "TCP", inside: `${PRIVATE_A}:51000`, outside: `${PUBLIC_IP}:40001`, tone: "done" }],
      {
        nodes: [baseNodes[0], baseNodes[1], { ...baseNodes[2], tone: "done" }, baseNodes[3]],
        props: [packetAt("p1", "server", "nat", leftOf([7.5, 4]), "113.5:40001", { tone: "done" })],
      },
    ),
    lines: [1, 2, 3],
    counters: counters({ "External src": "203.0.113.5:40001", "NAT entries": 1 }),
  },
  {
    title: "Two phones pick the same source port",
    text: "Phone B now connects to the same server and happens to choose ephemeral port 51000 too. Keeping port 51000 for both would collide on the return trip, so PAT allocates a fresh external port: 40002.",
    callout: { kind: "watch-out", text: "Because both inside ports were 51000, the router must translate the port, not just the IP." },
    scene: natScene(
      [
        { id: "r1", proto: "TCP", inside: `${PRIVATE_A}:51000`, outside: `${PUBLIC_IP}:40001` },
        { id: "r2", proto: "TCP", inside: `${PRIVATE_B}:51000`, outside: `${PUBLIC_IP}:40002`, tone: "active" },
      ],
      {
        nodes: [baseNodes[0], { ...baseNodes[1], tone: "active" }, baseNodes[2], baseNodes[3]],
        props: [packetAt("p2", "server", "nat", leftOf([7.5, 4]), "113.5:40002", { tone: "active" })],
      },
    ),
    lines: [1, 2, 3],
    counters: counters({ "Phone A port": 40001, "Phone B port": 40002, "NAT entries": 2 }),
  },
  {
    title: "Return traffic matches by external port",
    text: "The web server replies to 203.0.113.5:40002. The router looks up port 40002 in its NAT table, finds 192.168.1.11:51000, rewrites the destination IP and port, and delivers it to Phone B.",
    scene: natScene(
      [
        { id: "r1", proto: "TCP", inside: `${PRIVATE_A}:51000`, outside: `${PUBLIC_IP}:40001` },
        { id: "r2", proto: "TCP", inside: `${PRIVATE_B}:51000`, outside: `${PUBLIC_IP}:40002`, tone: "done" },
      ],
      {
        props: [packetAt("p2-ret", "phoneB", "nat", rightOf([-9, 6.5]), "dst 1.11:51000", { tone: "done" })],
      },
    ),
    lines: [4, 5, 6],
    counters: counters({ Matched: "port 40002 -> 1.11:51000" }),
  },
  {
    title: "Unsolicited inbound packets are dropped",
    text: "A random host sends a packet to 203.0.113.5:8080 with no prior outbound flow. Port 8080 is absent from the NAT table, so the router cannot guess an internal host and drops the packet.",
    callout: { kind: "cost", text: "State tables expire idle entries and cap concurrent flows to around 65,535 ports per public IP." },
    scene: natScene(
      [
        { id: "r1", proto: "TCP", inside: `${PRIVATE_A}:51000`, outside: `${PUBLIC_IP}:40001` },
        { id: "r2", proto: "TCP", inside: `${PRIVATE_B}:51000`, outside: `${PUBLIC_IP}:40002` },
      ],
      {
        nodes: [baseNodes[0], baseNodes[1], { ...baseNodes[2], pulse: true }, { ...baseNodes[3], name: "Stranger" }],
        props: [packetAt("unsol", "nat", "server", rightOf([-1, 4]), "dst :8080", { tone: "active", lost: true })],
      },
    ),
    lines: [4, 7],
    counters: counters({ "Port 8080": "no entry -> drop" }),
  },
  {
    title: "The whole idea",
    text: "PAT lets an entire private network share one public IPv4 address by rewriting source IP and port on exit, storing the mapping, and reversing it by destination port on return.",
    scene: natScene([
      { id: "r1", proto: "TCP", inside: `${PRIVATE_A}:51000`, outside: `${PUBLIC_IP}:40001`, tone: "done" },
      { id: "r2", proto: "TCP", inside: `${PRIVATE_B}:51000`, outside: `${PUBLIC_IP}:40002`, tone: "done" },
    ]),
    counters: counters({ "Public IPs used": 1, "Active flows": 2 }),
  },
];

export const build: BuildSteps = (values) => {
  const port = readNumber(values.port, "Client port", 1024, 65535);
  if (typeof port === "string") return { error: port };
  const extBase = readNumber(values.extBase, "External base port", 1024, 65000);
  if (typeof extBase === "string") return { error: extBase };

  const extA = extBase;
  const extB = extBase + 1;
  const rowA: NatRow = { id: "r1", proto: "TCP", inside: `${PRIVATE_A}:${port}`, outside: `${PUBLIC_IP}:${extA}`, tone: "done" };
  const rowB: NatRow = { id: "r2", proto: "TCP", inside: `${PRIVATE_B}:${port}`, outside: `${PUBLIC_IP}:${extB}`, tone: "active" };

  return {
    steps: [
      {
        title: `Both phones send from port ${port}`,
        text: `Phone A (${PRIVATE_A}:${port}) and Phone B (${PRIVATE_B}:${port}) open connections to ${SERVER_IP}:443. The NAT router must keep both streams distinct on ${PUBLIC_IP}.`,
        scene: natScene(emptyRows, {
          props: [
            packetAt("pa", "nat", "phoneA", leftOf([-1, 4]), `1.10:${port}`, { tone: "done" }),
            packetAt("pb", "nat", "phoneB", leftOf([-1, 4], 1), `1.11:${port}`, { tone: "active" }),
          ],
        }),
        lines: [0, 1],
        counters: counters({ "Inside port": port, "Public IP": PUBLIC_IP }),
      },
      {
        title: `Translate to ports ${extA} and ${extB}`,
        text: `PAT assigns ${PUBLIC_IP}:${extA} to Phone A and ${PUBLIC_IP}:${extB} to Phone B, storing both tuples in the NAT table before forwarding.`,
        scene: natScene([rowA, rowB], {
          props: [
            packetAt("pa", "server", "nat", leftOf([7.5, 4]), `:${extA}`, { tone: "done" }),
            packetAt("pb", "server", "nat", leftOf([7.5, 4], 1), `:${extB}`, { tone: "active" }),
          ],
        }),
        lines: [1, 2, 3],
        counters: counters({ "Phone A ext": extA, "Phone B ext": extB }),
      },
      {
        title: `Replies route back via ${extA} and ${extB}`,
        text: `When replies return to ${PUBLIC_IP}:${extA} and :${extB}, the router matches each destination port in the table and restores ${PRIVATE_A}:${port} and ${PRIVATE_B}:${port}.`,
        scene: natScene([{ ...rowA, tone: "done" }, { ...rowB, tone: "done" }], {
          props: [
            packetAt("ra", "phoneA", "nat", rightOf([-9, 1.5]), `-> 1.10:${port}`, { tone: "done" }),
            packetAt("rb", "phoneB", "nat", rightOf([-9, 6.5]), `-> 1.11:${port}`, { tone: "done" }),
          ],
        }),
        lines: [4, 5, 6],
        counters: counters({ "Flows restored": 2 }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "nat-and-pat",
  title: "NAT & PAT Port Address Translation",
  seoTitle: "How NAT and PAT Translate Private IP and Ports",
  description:
    "See how routers rewrite private IP:port pairs to one public IP with unique ports using a NAT table, and why unsolicited packets drop.",
  intro:
    "Private IPv4 addresses cannot be routed on the public internet. Port Address Translation (PAT) lets hundreds of private devices share a single public IPv4 address by rewriting both the source IP and source port in a stateful translation table.",
  code: [
    "on outbound packet (srcIP:srcPort -> dst):",
    "  extPort = allocate_free_port(publicIP)",
    "  table[extPort] = (srcIP, srcPort, dst)",
    "  rewrite src = publicIP:extPort; forward",
    "on inbound packet (dst = publicIP:extPort):",
    "  if extPort in table: rewrite dst; forward",
    "  else: drop unsolicited packet",
    "expire idle entries after timeout",
  ],
  steps,
  input: [
    { name: "port", label: "Inside source port (1024-65535)", value: "51000" },
    { name: "extBase", label: "Starting external port", value: "40001" },
  ],
  questions: [
    {
      after: "Two phones pick the same source port",
      ask: "Two LAN devices both use source port 51000 toward the same server. How does PAT separate their return traffic?",
      options: [
        "It assigns each flow a distinct external port on the public IP",
        "It rejects the second device until the first closes",
        "It sends the private IP inside the TCP options",
      ],
      answer: 0,
      why: "PAT rewrites each flow's source port to a unique external port on the public IP and maps replies by that port.",
    },
    {
      after: "Unsolicited inbound packets are dropped",
      ask: "A packet arrives from the internet for 203.0.113.5:8080, which is not in the NAT table. What happens?",
      options: [
        "The router broadcasts it to every LAN host",
        "The router drops it because no internal mapping exists",
        "The router assigns a new port and forwards it to Phone A",
      ],
      answer: 1,
      why: "Without an existing NAT table entry or static port forward, the router cannot know which private host should receive it.",
    },
  ],
  notes: [
    {
      title: "NAT vs PAT (NAPT)",
      paragraphs: [
        "Static 1:1 NAT maps one private IP to one dedicated public IP, which saves no addresses. PAT (also called NAPT or NAT overload) maps many private IP:port tuples onto one public IP using unique external ports.",
      ],
    },
    {
      title: "RFC 1918 Private Ranges",
      list: [
        "10.0.0.0/8 (16.7 million addresses for large enterprises)",
        "172.16.0.0/12 (1 million addresses)",
        "192.168.0.0/16 (65,536 addresses common in homes)",
      ],
    },
    {
      title: "Why Port Exhaustion Happens",
      paragraphs: [
        "Each TCP or UDP mapping consumes one external port out of roughly 64,511 usable ephemeral ports per public IP (though 5-tuple tracking allows port reuse across different destination IP:port pairs).",
      ],
    },
  ],
  keywords: ["NAT", "PAT", "port address translation", "NAT table", "RFC 1918", "private IP", "ephemeral port"],
  related: [
    { path: "/networking/private-ip-and-loopback", why: "Understand the RFC 1918 private ranges that require NAT to reach the internet." },
    { path: "/networking/cgnat-carrier-grade-nat", why: "See how ISPs stack a second layer of NAT when even public customer IPs run out." },
    { path: "/networking/ports-and-sockets", why: "Learn how 16-bit port numbers identify individual connections on a host." },
  ],
};
