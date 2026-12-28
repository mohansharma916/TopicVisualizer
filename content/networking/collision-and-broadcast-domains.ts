import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, type LinkSpec, type NodeSpec } from "../networking";

const hubNodes: NodeSpec[] = [
  { id: "pc1", piece: "phone", place: [-9, -1], name: "PC 1" },
  { id: "pc2", piece: "phone", place: [-9, 6], name: "PC 2" },
  { id: "hub", piece: "balancer", place: [-1, 2.5], name: "L1 hub" },
  { id: "pc3", piece: "server", place: [7, -1], name: "PC 3" },
  { id: "pc4", piece: "server", place: [7, 6], name: "PC 4" },
];

const hubLinks: LinkSpec[] = [
  ["pc1", "hub"],
  ["pc2", "hub"],
  ["hub", "pc3"],
  ["hub", "pc4"],
];

const swNodes: NodeSpec[] = [
  { id: "pc1", piece: "phone", place: [-9, -1], name: "PC 1" },
  { id: "pc2", piece: "phone", place: [-9, 6], name: "PC 2" },
  { id: "sw1", piece: "gate", place: [-1, 2.5], name: "L2 switch" },
  { id: "pc3", piece: "server", place: [7, -1], name: "PC 3" },
  { id: "pc4", piece: "server", place: [7, 6], name: "PC 4" },
];

const swLinks: LinkSpec[] = [
  ["pc1", "sw1"],
  ["pc2", "sw1"],
  ["sw1", "pc3"],
  ["sw1", "pc4"],
];

const routedNodes: NodeSpec[] = [
  { id: "pc1", piece: "phone", place: [-9.5, -1], name: "PC 1" },
  { id: "pc2", piece: "phone", place: [-9.5, 6], name: "PC 2" },
  { id: "sw1", piece: "gate", place: [-3.5, 2.5], name: "Switch 1" },
  { id: "rtr", piece: "router", place: [2, 2.5], name: "L3 router" },
  { id: "sw2", piece: "gate", place: [7.5, 2.5], name: "Switch 2" },
  { id: "pc3", piece: "server", place: [12.5, 2.5], name: "PC 3" },
];

const routedLinks: LinkSpec[] = [
  ["pc1", "sw1"],
  ["pc2", "sw1"],
  ["sw1", "rtr"],
  ["rtr", "sw2"],
  ["sw2", "pc3"],
];

const steps: Step[] = [
  {
    title: "Two senders on one wire collide",
    text: "Early Ethernet wired hosts to a passive Layer 1 hub. When PC 1 and PC 2 transmit at the same instant, their electrical voltages crash together and corrupt both frames.",
    scene: topology(
      hubNodes.map((n) => (n.id === "hub" ? { ...n, tone: "active", pulse: true } : n)),
      hubLinks,
      [
        packetAt("col1", "hub", "pc1", leftOf([-1, 2.5]), "crash!", { lost: true }),
        packetAt("col2", "hub", "pc2", rightOf([-1, 2.5]), "crash!", { lost: true }),
      ],
    ),
    counters: counters({ "Collision domains": 1, "Broadcast domains": 1 }),
    lines: [0],
  },
  {
    title: "A hub repeats every bit everywhere",
    text: "A hub has zero intelligence: every frame entering one port is blasted out all other ports. All 4 hosts share 1 collision domain and split a single half-duplex wire.",
    scene: topology(
      hubNodes.map((n) => (n.id === "pc1" ? { ...n, tone: "done" } : { ...n, tone: "active" })),
      hubLinks,
      [
        packetAt("h2", "pc2", "hub", rightOf([-9, 6]), "copy", { tone: "active" }),
        packetAt("h3", "pc3", "hub", leftOf([7, -1]), "copy", { tone: "active" }),
        packetAt("h4", "pc4", "hub", leftOf([7, 6]), "copy", { tone: "active" }),
      ],
    ),
    counters: counters({ "Collision domains": 1, "Share of wire": "25%" }),
    lines: [0, 1],
  },
  {
    title: "CSMA/CD backs off after each jam",
    text: "When PC 1 detects a collision, it sends a 32-bit jam signal, then waits a random exponential backoff before retrying. More hosts means more collisions and wasted time.",
    callout: { kind: "cost", text: "Half-duplex shared hubs collapse toward 30–40% real throughput under heavy load." },
    scene: topology(
      hubNodes.map((n) => (n.id === "pc1" || n.id === "pc2" ? { ...n, tone: "active", pulse: true } : n)),
      hubLinks,
      [packetAt("jam", "hub", "pc1", leftOf([-1, 2.5]), "jam!", { tone: "active" })],
    ),
    counters: counters({ Protocol: "CSMA/CD", Mode: "Half-duplex" }),
    lines: [1],
  },
  {
    title: "A switch isolates every port's collisions",
    text: "Replace the hub with a Layer 2 switch. Each port buffers frames and runs full-duplex, so PC 1 -> PC 3 and PC 2 -> PC 4 run simultaneously with zero collisions.",
    callout: { kind: "idea", text: "Every port on a switch is its own separate collision domain." },
    scene: topology(
      swNodes.map((n) => ({ ...n, tone: "done" })),
      swLinks,
      [
        packetAt("s1", "pc3", "pc1", leftOf([7, -1]), "1->3", { tone: "done" }),
        packetAt("s2", "pc4", "pc2", leftOf([7, 6]), "2->4", { tone: "done" }),
      ],
    ),
    counters: counters({ "Collision domains": 4, "Broadcast domains": 1 }),
    lines: [2],
  },
  {
    title: "Switches still flood broadcasts to all",
    text: "When PC 1 sends an ARP or DHCP broadcast to FF:FF:FF:FF:FF:FF, the switch must copy it out every port. A switch breaks collision domains, not broadcast domains.",
    scene: topology(
      swNodes.map((n) => (n.id === "pc1" ? { ...n, tone: "done" } : { ...n, tone: "active" })),
      swLinks,
      [
        packetAt("b2", "pc2", "sw1", rightOf([-9, 6]), "FF:FF", { tone: "active" }),
        packetAt("b3", "pc3", "sw1", leftOf([7, -1]), "FF:FF", { tone: "active" }),
        packetAt("b4", "pc4", "sw1", leftOf([7, 6]), "FF:FF", { tone: "active" }),
      ],
    ),
    counters: counters({ "Collision domains": 4, "Broadcast domains": 1 }),
    lines: [3],
  },
  {
    title: "A router stops broadcasts at Layer 3",
    text: "Place a Layer 3 router between Switch 1 and Switch 2. The router absorbs PC 1's broadcast on its left interface and never forwards it to Switch 2.",
    scene: topology(
      routedNodes.map((n) => (n.id === "rtr" ? { ...n, tone: "done" } : n)),
      routedLinks,
      [
        packetAt("rb1", "pc2", "sw1", rightOf([-9.5, 6]), "FF:FF", { tone: "active" }),
        packetAt("rb2", "rtr", "sw1", leftOf([2, 2.5]), "stop", { lost: true }),
      ],
    ),
    counters: counters({ "Broadcast domains": 2, "Router ports": 2 }),
    lines: [4],
  },
  {
    title: "Broadcast storms melt looped switches",
    text: "If two switches are wired in a loop without Spanning Tree, one broadcast circles endlessly and doubles on every pass until every port hits 100% saturation.",
    callout: { kind: "watch-out", text: "One physical loop in a single broadcast domain can take down an entire building in milliseconds." },
    scene: topology(
      [
        { id: "pc1", piece: "phone", place: [-9, 2.5], name: "PC 1" },
        { id: "swA", piece: "gate", place: [-1, -0.5], name: "Switch A", tone: "active", pulse: true },
        { id: "swB", piece: "gate", place: [-1, 5.5], name: "Switch B", tone: "active", pulse: true },
        { id: "pc2", piece: "server", place: [7, 2.5], name: "PC 2", tone: "active" },
      ],
      [
        ["pc1", "swA", { tone: "active", flow: 1 }],
        ["swA", "swB", { tone: "active", flow: 1 }],
        ["swB", "swA", { tone: "active", flow: 1 }],
        ["swA", "pc2", { tone: "active", flow: 1 }],
      ],
      [packetAt("storm", "swB", "swA", rightOf([-1, 5.5]), "loop!", { tone: "active" })],
    ),
    counters: counters({ "Port load": "100%", Loops: "Fatal" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Hubs share 1 collision and 1 broadcast domain across all ports. Switches isolate collisions to 1 domain per port, while routers (or VLANs) stop broadcasts at Layer 3.",
    scene: topology(
      routedNodes.map((n) => ({ ...n, tone: "done" })),
      routedLinks,
    ),
  },
];

const devices = ["hub", "switch", "router"] as const;

export const build: BuildSteps = ({ device, hosts }) => {
  const kind = device.trim().toLowerCase() as (typeof devices)[number];
  if (!devices.includes(kind)) return { error: "Device must be hub, switch, or router." };
  const count = readNumber(hosts, "Connected hosts", 2, 6);
  if (typeof count === "string") return { error: count };

  const collisionDomains = kind === "hub" ? 1 : count;
  const broadcastDomains = kind === "router" ? count : 1;
  const hostNodes: NodeSpec[] = Array.from({ length: count }, (_, i) => ({
    id: `h${i + 1}`,
    piece: i % 2 === 0 ? "phone" : "server",
    place: [i < count / 2 ? -9 : 9, (i % Math.ceil(count / 2)) * 4.5 - 1],
    name: `Host ${i + 1}`,
  }));
  const centerNode: NodeSpec = {
    id: "center",
    piece: kind === "router" ? "router" : kind === "switch" ? "gate" : "balancer",
    place: [0, 2],
    name: kind === "router" ? "L3 router" : kind === "switch" ? "L2 switch" : "L1 hub",
  };
  const centerLinks: LinkSpec[] = hostNodes.map((h) => [h.id, "center"]);

  return {
    steps: [
      {
        title: `${count} hosts on a ${kind}`,
        text: `You connect ${count} hosts to one ${kind}. Count how many collision domains and broadcast domains this topology creates.`,
        scene: topology([centerNode, ...hostNodes], centerLinks),
        counters: counters({ "Collision domains": collisionDomains, "Broadcast domains": broadcastDomains }),
      },
      {
        title: kind === "hub" ? "Simultaneous frames collide!" : "Simultaneous frames stay isolated",
        text:
          kind === "hub"
            ? `Host 1 and Host 2 send at once. Because a hub shares 1 collision domain across all ${count} hosts, both frames collide.`
            : `Host 1 and Host 2 send at once. Each port is its own collision domain (${collisionDomains} total), so zero collisions occur.`,
        scene: topology(
          [
            { ...centerNode, tone: kind === "hub" ? "active" : "done", pulse: kind === "hub" },
            ...hostNodes,
          ],
          centerLinks,
          [
            packetAt("b-t1", "center", "h1", leftOf([0, 2]), kind === "hub" ? "crash" : "ok1", kind === "hub" ? { lost: true } : { tone: "done" }),
            packetAt("b-t2", "center", "h2", rightOf([0, 2]), kind === "hub" ? "crash" : "ok2", kind === "hub" ? { lost: true } : { tone: "done" }),
          ],
        ),
        counters: counters({ "Collision domains": collisionDomains }),
        lines: kind === "hub" ? [0] : [2],
      },
      {
        title: kind === "router" ? "Router stops L2 broadcast" : `${kind} floods broadcast to all ${count} ports`,
        text:
          kind === "router"
            ? `Host 1 sends FF:FF:FF:FF:FF:FF. The router stops L2 broadcasts at its interface—each port is its own broadcast domain (${broadcastDomains} total).`
            : `Host 1 sends FF:FF:FF:FF:FF:FF. The ${kind} copies it to every other host, forming 1 shared broadcast domain.`,
        scene: topology(
          [
            { ...centerNode, tone: kind === "router" ? "done" : "active" },
            ...hostNodes.map((h) => (h.id === "h1" ? { ...h, tone: "done" as const } : kind === "router" ? h : { ...h, tone: "active" as const })),
          ],
          centerLinks,
          kind === "router"
            ? [packetAt("b-stop", "center", "h1", leftOf([0, 2]), "stop", { lost: true })]
            : hostNodes.slice(1).map((h, idx) =>
                packetAt(`b-bc${idx}`, h.id, "center", h.place[0] < 0 ? rightOf(h.place) : leftOf(h.place), "FF:FF", { tone: "active" }),
              ),
        ),
        counters: counters({ "Broadcast domains": broadcastDomains }),
        lines: kind === "router" ? [4] : [3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "collision-and-broadcast-domains",
  title: "Collision vs Broadcast Domains",
  seoTitle: "Collision Domains vs Broadcast Domains Explained",
  description:
    "Compare hubs, switches, and routers: see why hubs share one collision domain, switches isolate ports, and routers stop broadcasts.",
  intro:
    "A collision domain is the set of devices whose frames can collide on a shared wire, while a broadcast domain is the set of devices that receive each other's Layer 2 broadcasts. Hubs merge both into one, switches break up collision domains per port, and routers terminate broadcast domains.",
  code: [
    "hub (L1): repeat bits to all ports -> 1 CD, 1 BD",
    "if two hosts transmit on hub -> CSMA/CD backoff",
    "switch (L2): buffer & isolate ports -> N CDs",
    "switch on FF:FF:FF:FF:FF:FF -> flood -> 1 BD",
    "router (L3): drop L2 broadcast -> 1 BD per port",
    "switch loop without STP -> broadcast storm",
  ],
  steps,
  input: [
    { name: "device", label: "Center device (hub, switch, router)", value: "switch" },
    { name: "hosts", label: "Connected hosts (2–6)", value: "4" },
  ],
  questions: [
    {
      after: "A switch isolates every port's collisions",
      ask: "You plug 8 computers into an 8-port Layer 2 switch. How many collision domains and broadcast domains exist?",
      options: [
        "1 collision domain, 8 broadcast domains",
        "8 collision domains, 1 broadcast domain",
        "8 collision domains, 8 broadcast domains",
      ],
      answer: 1,
      why: "Each switch port isolates collisions (8 collision domains), while broadcasts still flood across all ports (1 broadcast domain).",
    },
    {
      after: "A router stops broadcasts at Layer 3",
      ask: "Which device stops a Layer 2 broadcast (FF:FF:FF:FF:FF:FF) from spreading into another subnet?",
      options: ["A Layer 1 hub", "An unmanaged Layer 2 switch", "A Layer 3 router"],
      answer: 2,
      why: "Routers operate at Layer 3 and do not forward Layer 2 broadcasts across interfaces.",
    },
  ],
  notes: [
    {
      title: "Quick domain cheat sheet",
      list: [
        "Repeater / Hub (L1): 1 collision domain, 1 broadcast domain.",
        "Bridge / Switch (L2): 1 collision domain per port, 1 broadcast domain (per VLAN).",
        "Router (L3): 1 collision domain per port, 1 broadcast domain per routed interface.",
      ],
    },
    {
      title: "Why full-duplex switches eliminated collisions",
      paragraphs: [
        "Modern twisted-pair Ethernet uses separate wire pairs for transmit and receive, and switch ports buffer incoming frames in RAM. A host and switch can transmit simultaneously with zero CSMA/CD collisions.",
      ],
    },
    {
      title: "Controlling broadcast domain size",
      paragraphs: [
        "Large flat broadcast domains waste CPU and bandwidth on every host because every ARP and mDNS packet interrupts every NIC. Engineers split networks into smaller subnets and VLANs to keep broadcast domains small.",
      ],
    },
  ],
  keywords: ["collision domain", "broadcast domain", "hub vs switch vs router", "csma cd", "broadcast storm", "full duplex"],
  related: [
    { path: "/networking/mac-learning-and-cam-tables", why: "See how a switch learns MACs so unicasts never flood other ports." },
    { path: "/networking/vlans-and-802-1q", why: "Split one physical switch into multiple isolated broadcast domains." },
    { path: "/networking/spanning-tree-protocol", why: "Prevent broadcast storms when redundant switches form loops." },
  ],
};
