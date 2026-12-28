import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, wordRow, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  red: [-10, 1],
  blue: [-10, 7],
  br0: [-1, 4],
  host: [6, 4],
  ext: [13, 4],
};

type DrawOpts = {
  redTone?: Tone;
  blueTone?: Tone;
  brTone?: Tone;
  hostTone?: Tone;
  redConnected?: boolean;
  blueConnected?: boolean;
  brToHost?: boolean;
  hostToExt?: boolean;
  redFlow?: number;
  blueFlow?: number;
  hostFlow?: number;
  extFlow?: number;
  tableRows?: { id: string; cells: string[]; tone?: Tone }[];
  packets?: Entity[];
  extra?: Entity[];
};

function draw({
  redTone,
  blueTone,
  brTone,
  hostTone,
  redConnected = true,
  blueConnected = true,
  brToHost = true,
  hostToExt = true,
  redFlow,
  blueFlow,
  hostFlow,
  extFlow,
  tableRows,
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "red", piece: "server", place: NODES.red, name: "ns-red (10.10.0.2)", tone: redTone },
    { id: "blue", piece: "server", place: NODES.blue, name: "ns-blue (10.10.0.3)", tone: blueTone },
    { id: "br0", piece: "router", place: NODES.br0, name: "bridge br0 (.1)", tone: brTone },
    { id: "host", piece: "gate", place: NODES.host, name: "root eth0 + NAT", tone: hostTone },
    { id: "ext", piece: "server", place: NODES.ext, name: "internet (8.8.8.8)" },
  ];
  const links: LinkSpec[] = [
    ...(redConnected ? ([["red", "br0", { tone: redTone ?? "base", ...(redFlow ? { flow: redFlow } : {}) }]] as LinkSpec[]) : []),
    ...(blueConnected ? ([["blue", "br0", { tone: blueTone ?? "base", ...(blueFlow ? { flow: blueFlow } : {}) }]] as LinkSpec[]) : []),
    ...(brToHost ? ([["br0", "host", { tone: hostTone ?? "base", ...(hostFlow ? { flow: hostFlow } : {}) }]] as LinkSpec[]) : []),
    ...(hostToExt ? ([["host", "ext", { tone: hostTone ?? "base", ...(extFlow ? { flow: extFlow } : {}) }]] as LinkSpec[]) : []),
  ];
  return topology(nodes, links, [
    ...(tableRows
      ? ruleTable("ns-tbl", [-3.5, 11.5], [
          { id: "hdr", cells: ["Namespace", "Interface", "IP / Peer"], tone: "muted" },
          ...tableRows,
        ])
      : []),
    ...packets,
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "One shared kernel stack breaks isolation",
    text: "By default, every Linux process shares one routing table, one loopback, and one port table. If App A binds :8080, App B crashes with EADDRINUSE.",
    scene: draw({
      redTone: "active",
      blueTone: "active",
      redConnected: false,
      blueConnected: false,
      brToHost: false,
      hostToExt: false,
      extra: wordRow("clash", [-3.2, 11.5], [
        { text: "App A: :8080", tone: "done" },
        { text: "App B: :8080", tone: "active" },
        { text: "EADDRINUSE!", tone: "active" },
      ]),
    }),
    counters: counters({ "Network stacks": 1, "Port :8080": "Conflict!" }),
  },
  {
    title: "ip netns creates isolated stacks",
    text: "Running `ip netns add ns-red` and `ns-blue` creates separate kernel network namespaces. Each gets its own interfaces, routing table, and iptables—but zero links out yet.",
    scene: draw({
      redConnected: false,
      blueConnected: false,
      brToHost: false,
      hostToExt: false,
      tableRows: [
        { id: "r", cells: ["ns-red", "lo only", "isolated"], tone: "done" },
        { id: "b", cells: ["ns-blue", "lo only", "isolated"], tone: "done" },
      ],
    }),
    counters: counters({ Namespaces: "root + 2", "ns-red eth": 0, Reachable: "None" }),
    lines: [0],
  },
  {
    title: "A veth pair is a virtual patch cable",
    text: "A `veth` pair creates two linked virtual NICs in the kernel. Every packet transmitted into one end immediately arrives on the RX queue of its peer.",
    callout: { kind: "idea", text: "Think of a veth pair as a zero-length Ethernet cable between two software ports." },
    scene: draw({
      redTone: "done",
      blueConnected: false,
      brToHost: false,
      hostToExt: false,
      redFlow: 1,
      packets: [packetAt("v1", "br0", "red", leftOf(NODES.br0), "veth0<->veth1", { tone: "done" })],
      tableRows: [
        { id: "r", cells: ["ns-red", "eth0", "peer: veth-red"], tone: "done" },
        { id: "b", cells: ["ns-blue", "lo only", "unwired"] },
      ],
    }),
    counters: counters({ Device: "veth pair", Hop: "Memory copy/ptr", MTU: "1500 B" }),
    lines: [1, 2],
  },
  {
    title: "Bridge br0 switches frames at Layer 2",
    text: "Attaching both host-side ends (`veth-red`, `veth-blue`) to Linux bridge `br0` builds a software L2 switch. `ns-red` (10.10.0.2) now ARPs and pings `ns-blue` (10.10.0.3) directly.",
    scene: draw({
      redTone: "done",
      blueTone: "done",
      brTone: "done",
      brToHost: false,
      hostToExt: false,
      redFlow: 1,
      blueFlow: 1,
      packets: [packetAt("l2", "blue", "br0", rightOf(NODES.blue), "10.10.0.3", { tone: "done" })],
      tableRows: [
        { id: "r", cells: ["ns-red", "eth0", "10.10.0.2/24"], tone: "done" },
        { id: "b", cells: ["ns-blue", "eth0", "10.10.0.3/24"], tone: "done" },
      ],
    }),
    counters: counters({ Bridge: "br0 (L2 MAC)", "ARP domain": "10.10.0.0/24", Path: "red->br0->blue" }),
    lines: [3, 4],
  },
  {
    title: "Assign br0 an IP as the default gateway",
    text: "Putting `10.10.0.1/24` on `br0` gives containers a Layer 3 gateway into the root namespace. Packets bound for `8.8.8.8` leave `ns-red` toward `br0` via `default via 10.10.0.1`.",
    scene: draw({
      redTone: "done",
      brTone: "done",
      hostToExt: false,
      redFlow: 1,
      hostFlow: 1,
      packets: [packetAt("gw", "host", "br0", leftOf(NODES.host), "dst 8.8.8.8", { tone: "base" })],
      tableRows: [
        { id: "gw", cells: ["root", "br0", "10.10.0.1/24"], tone: "done" },
        { id: "rt", cells: ["ns-red", "default", "via 10.10.0.1"], tone: "done" },
      ],
    }),
    counters: counters({ Gateway: "br0 10.10.0.1", "ip_forward": "1 (enabled)" }),
    lines: [5],
  },
  {
    title: "Without NAT, external routers drop 10.10.0.2",
    text: "If `root` forwards `src=10.10.0.2` straight out `eth0`, internet routers have no route back to that private bridge subnet—reply packets vanish.",
    callout: { kind: "watch-out", text: "Forgetting MASQUERADE or ip_forward=1 is the #1 reason container outbound traffic times out." },
    scene: draw({
      hostTone: "active",
      redFlow: 1,
      hostFlow: 1,
      extFlow: 1,
      packets: [packetAt("drop-nat", "ext", "host", leftOf(NODES.ext), "src 10.10.0.2", { lost: true })],
      tableRows: [
        { id: "nat0", cells: ["root", "eth0", "no NAT rule!"], tone: "active" },
      ],
    }),
    counters: counters({ "Src IP": "10.10.0.2 (priv)", Reply: "Unroutable", Dropped: "Yes" }),
    lines: [5],
  },
  {
    title: "MASQUERADE NAT reaches the internet",
    text: "Adding `iptables -t nat -A POSTROUTING -s 10.10.0.0/24 -o eth0 -j MASQUERADE` rewrites `src` to the host IP (`203.0.113.9`), allowing replies back into `ns-red`.",
    scene: draw({
      redTone: "done",
      brTone: "done",
      hostTone: "done",
      redFlow: 1,
      hostFlow: 1,
      extFlow: 1,
      packets: [packetAt("ok-nat", "ext", "host", leftOf(NODES.ext), "src 203.0.113.9", { tone: "done" })],
      tableRows: [
        { id: "nat1", cells: ["root", "POSTROUTING", "MASQUERADE"], tone: "done" },
        { id: "con", cells: ["conntrack", "10.10.0.2", "-> 203.0.113.9"], tone: "done" },
      ],
    }),
    counters: counters({ "Host SNAT": "203.0.113.9", Conntrack: "Active", Status: "Connected" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Linux containers run on standard kernel primitives: `netns` isolates each stack, `veth` pairs act as virtual cables, `br0` switches L2 locally, and host routing + NAT reaches outside.",
    scene: draw({
      redTone: "done",
      blueTone: "done",
      brTone: "done",
      hostTone: "done",
      redFlow: 1,
      blueFlow: 1,
      hostFlow: 1,
      extFlow: 1,
      tableRows: [
        { id: "s1", cells: ["netns", "isolate", "IP/route/ports"], tone: "done" },
        { id: "s2", cells: ["veth + br0", "wire L2", "local subnet"], tone: "done" },
      ],
    }),
    counters: counters({ Isolation: "netns", Wiring: "veth + bridge", Egress: "Route + NAT" }),
  },
];

export const build: BuildSteps = (values) => {
  const redOctet = readNumber(values.redHost, "ns-red host octet", 2, 250);
  if (typeof redOctet === "string") return { error: redOctet };
  const blueOctet = readNumber(values.blueHost, "ns-blue host octet", 2, 250);
  if (typeof blueOctet === "string") return { error: blueOctet };
  if (redOctet === blueOctet) return { error: "ns-red and ns-blue must have distinct host IPs." };

  const redIp = `10.10.0.${redOctet}`;
  const blueIp = `10.10.0.${blueOctet}`;

  return {
    steps: [
      {
        title: `Wire ${redIp} and ${blueIp} via br0`,
        text: `veth pairs attach ns-red (${redIp}) and ns-blue (${blueIp}) to Linux bridge br0 (10.10.0.1). ARP resolves MACs across the bridge.`,
        scene: draw({
          redTone: "done",
          blueTone: "done",
          brTone: "done",
          brToHost: false,
          hostToExt: false,
          redFlow: 1,
          blueFlow: 1,
          packets: [packetAt("b-l2", "blue", "br0", rightOf(NODES.blue), blueIp, { tone: "done" })],
          tableRows: [
            { id: "br", cells: ["ns-red", "eth0", `${redIp}/24`], tone: "done" },
            { id: "bb", cells: ["ns-blue", "eth0", `${blueIp}/24`], tone: "done" },
          ],
        }),
        counters: counters({ "ns-red": redIp, "ns-blue": blueIp, Gateway: "10.10.0.1" }),
        lines: [0, 1, 2, 3, 4],
      },
      {
        title: `NAT ${redIp} out host eth0`,
        text: `Outbound traffic from ${redIp} routes via br0 into root eth0, where MASQUERADE rewrites the source IP for internet delivery.`,
        scene: draw({
          redTone: "done",
          brTone: "done",
          hostTone: "done",
          redFlow: 1,
          hostFlow: 1,
          extFlow: 1,
          packets: [packetAt("b-nat", "ext", "host", leftOf(NODES.ext), "SNAT ok", { tone: "done" })],
          tableRows: [{ id: "bn", cells: ["conntrack", redIp, "-> 203.0.113.9"], tone: "done" }],
        }),
        counters: counters({ Original: redIp, Translated: "203.0.113.9", Mode: "MASQUERADE" }),
        lines: [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "linux-network-namespaces",
  title: "Linux netns, veth Pairs & Bridges",
  seoTitle: "Linux Network Namespaces, veth Pairs & Bridges Explained",
  description:
    "See how Linux netns isolates network stacks, veth pairs act as virtual cables, bridges switch L2 frames, and host NAT reaches external networks.",
  intro:
    "Every Docker container and Kubernetes pod starts as a Linux network namespace. By combining `netns` isolation with `veth` virtual cables, a Linux bridge, and host NAT, the kernel builds complete virtual networks without dedicated hypervisors.",
  code: [
    "ip netns add ns-red && ip netns add ns-blue",
    "ip link add eth0-r type veth peer name veth-r",
    "ip link set eth0-r netns ns-red",
    "ip link add br0 type bridge && ip link set br0 up",
    "ip link set veth-r master br0",
    "sysctl -w net.ipv4.ip_forward=1",
    "iptables -t nat -A POSTROUTING -j MASQUERADE",
  ],
  steps,
  input: [
    { name: "redHost", label: "ns-red IP suffix in 10.10.0.x (2-250)", value: "2" },
    { name: "blueHost", label: "ns-blue IP suffix in 10.10.0.x (2-250)", value: "3" },
  ],
  questions: [
    {
      after: "A veth pair is a virtual patch cable",
      ask: "How do packets cross from an isolated network namespace back to the host root namespace?",
      options: [
        "Through one end of a veth pair placed inside the namespace whose peer sits in the root",
        "By sharing the exact same TCP port table across namespaces",
        "Via a physical loopback cable plugged into eth0",
      ],
      answer: 0,
      why: "A veth pair is always created as two coupled endpoints; moving one into the netns while keeping its peer in root creates a direct kernel tunnel.",
    },
    {
      after: "Without NAT, external routers drop 10.10.0.2",
      ask: "What happens if ip_forward=1 is set on the host, but no MASQUERADE/SNAT rule exists on eth0?",
      options: [
        "Packets cannot leave br0 at all",
        "Packets leave eth0 with private source 10.10.0.2, so remote servers cannot route replies back",
        "The Linux bridge automatically assigns a public IP to ns-red",
      ],
      answer: 1,
      why: "Upstream routers do not have routes to private 10.10.0.0/24 bridge subnets unless you announce them via BGP or SNAT/MASQUERADE them to the host IP.",
    },
  ],
  notes: [
    {
      title: "What a network namespace isolates",
      list: [
        "Network devices (loopback lo, eth0, dummy, veth interfaces).",
        "IPv4/IPv6 routing tables and policy routing rules.",
        "Netfilter/iptables/nftables hooks, conntrack state, and listening sockets.",
      ],
    },
    {
      title: "Bridge vs routed veth",
      paragraphs: [
        "Docker's default bridge plugs every container's veth into docker0. Some cloud CNIs skip the bridge entirely, assigning /32 host routes straight onto each host-side veth to avoid L2 ARP broadcasts.",
      ],
    },
    {
      title: "Seeing into a namespace",
      paragraphs: [
        "Running `ip netns exec ns-red ip addr` or `nsenter --net=/var/run/netns/ns-red ss -ltn` inspects a container's interfaces and sockets from the host without installing tools inside the container.",
      ],
    },
  ],
  keywords: ["linux network namespace", "netns", "veth pair", "linux bridge", "container networking", "masquerade", "ip_forward"],
  related: [
    { path: "/networking/kubernetes-cni-and-services", why: "How Kubernetes orchestrates netns, veth, and overlays across multi-node clusters." },
    { path: "/networking/nat-and-pat", why: "How MASQUERADE rewrites private container IPs onto the host's public address." },
    { path: "/networking/vlans-and-802-1q", why: "How hardware L2 isolation compares to software bridges and namespaces." },
  ],
};
