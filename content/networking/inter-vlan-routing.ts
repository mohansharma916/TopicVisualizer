import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { packetAt, ruleTable, topology, tunnel, type LinkSpec, type NodeSpec } from "../networking";

const ROAS_NODES: NodeSpec[] = [
  { id: "pc1", piece: "server", place: [-8, 1.5], name: "PC-1 (V10)" },
  { id: "pc2", piece: "server", place: [-8, 6.5], name: "PC-2 (V20)" },
  { id: "sw", piece: "balancer", place: [-1.5, 4], name: "L2 Switch" },
  { id: "rtr", piece: "router", place: [6, 4], name: "Router (ROAS)" },
];

const SVI_NODES: NodeSpec[] = [
  { id: "pc1", piece: "server", place: [-8, 1.5], name: "PC-1 (V10)" },
  { id: "pc2", piece: "server", place: [-8, 6.5], name: "PC-2 (V20)" },
  { id: "l3sw", piece: "router", place: [-0.5, 4], name: "L3 Switch (SVIs)", tone: "done" },
];

const SVI_LINKS: LinkSpec[] = [
  ["pc1", "l3sw"],
  ["pc2", "l3sw"],
];

function sviTable(activeRow?: number): Entity[] {
  const rows = [
    { id: "h", cells: ["Interface", "Subnet", "Next Hop"] },
    { id: "v10", cells: ["Vlan10 (SVI)", "10.0.10.0/24", "Direct"], tone: activeRow === 1 ? ("done" as const) : undefined },
    { id: "v20", cells: ["Vlan20 (SVI)", "10.0.20.0/24", "Direct"], tone: activeRow === 2 ? ("done" as const) : undefined },
  ];
  return ruleTable("svi", [-3.5, 11.5], rows);
}

const steps: Step[] = [
  {
    title: "VLANs isolate, so hosts cannot talk",
    text: "PC-1 in VLAN 10 (10.0.10.5) wants to reach PC-2 in VLAN 20 (10.0.20.5). An L2 switch blocks broadcasts and unicasts between VLANs, so the packet needs a Layer-3 gateway.",
    scene: topology(
      [
        { id: "pc1", piece: "server", place: [-8, 1.5], name: "PC-1 (V10)", tone: "active" },
        { id: "pc2", piece: "server", place: [-8, 6.5], name: "PC-2 (V20)" },
        { id: "sw", piece: "balancer", place: [-1.5, 4], name: "L2 Switch" },
      ],
      [
        ["pc1", "sw", { flow: 1, tone: "active" }],
        ["pc2", "sw"],
      ],
      [packetAt("drop", "sw", "pc1", [-4.5, 2.7], "Blocked", { lost: true })],
    ),
    counters: counters({ "PC-1": "VLAN 10", "PC-2": "VLAN 20", Reachable: "No" }),
  },
  {
    title: "Legacy fix: one cable per VLAN",
    text: "Early networks plugged two separate cables between the switch and router—one access port in VLAN 10, one in VLAN 20. With 30 VLANs, you waste 30 physical router ports.",
    scene: topology(
      [
        { id: "pc1", piece: "server", place: [-8, 1.5], name: "PC-1 (V10)" },
        { id: "pc2", piece: "server", place: [-8, 6.5], name: "PC-2 (V20)" },
        { id: "sw", piece: "balancer", place: [-1.5, 4], name: "L2 Switch" },
        { id: "r1", piece: "router", place: [5.5, 1.5], name: "Gi0/0 (V10)" },
        { id: "r2", piece: "router", place: [5.5, 6.5], name: "Gi0/1 (V20)" },
      ],
      [
        ["pc1", "sw"],
        ["pc2", "sw"],
        ["sw", "r1", { tone: "base" }],
        ["sw", "r2", { tone: "base" }],
      ],
    ),
    counters: counters({ "Router cables": "1 per VLAN", Scales: "Poorly" }),
  },
  {
    title: "Router-on-a-stick uses subinterfaces",
    text: "Router-on-a-stick replaces separate cables with one 802.1Q trunk. The router creates virtual subinterfaces—Gi0/0.10 (10.0.10.1) and Gi0/0.20 (10.0.20.1)—sharing one physical wire.",
    scene: topology(
      ROAS_NODES.map((n) => (n.id === "rtr" ? { ...n, tone: "done" } : n)),
      [
        ["pc1", "sw"],
        ["pc2", "sw"],
        ["sw", "rtr", { dashed: true, tone: "done", flow: 1 }],
      ],
    ),
    counters: counters({ Trunk: "Gi0/0 (802.1Q)", Subinterfaces: ".10 & .20" }),
    lines: [0, 1],
  },
  {
    title: "The trunk hairpin bottleneck",
    text: "PC-1 sends a packet tagged VID 10 up the trunk to the router. The router routes it to 10.0.20.5, retags it VID 20, and sends it back down the exact same cable—consuming double link bandwidth.",
    callout: { kind: "cost", text: "A 1 Gbps Router-on-a-stick trunk can only route 500 Mbps of bidirectional inter-VLAN traffic." },
    scene: topology(
      ROAS_NODES.map((n) => (n.id === "rtr" || n.id === "pc1" || n.id === "pc2" ? { ...n, tone: "active" } : n)),
      [
        ["pc1", "sw", { flow: 1, tone: "done" }],
        ["pc2", "sw", { flow: 1, tone: "active" }],
        ["sw", "rtr", { flow: 2, tone: "active" }],
      ],
      [
        packetAt("up", "rtr", "sw", [2.2, 3.2], "V10 Up", { tone: "done" }),
        packetAt("down", "sw", "rtr", [2.2, 5.2], "V20 Back", { tone: "active" }),
      ],
    ),
    counters: counters({ "Trunk passes": "2x per pkt", "Max 1G rate": "500 Mbps" }),
    lines: [1, 2],
  },
  {
    title: "Layer-3 switches bring routing inside",
    text: "A Layer-3 switch puts an IP routing engine directly onto the switching ASIC. Inter-VLAN packets never leave the chassis to visit an external router, eliminating the trunk hairpin.",
    scene: topology(
      SVI_NODES,
      [
        ["pc1", "l3sw", { flow: 1, tone: "done" }],
        ["pc2", "l3sw", { flow: 1, tone: "done" }],
      ],
      [tunnel("pc1", "pc2", "done", 1)],
    ),
    counters: counters({ "External trunk": "None", "Routing plane": "Internal ASIC" }),
    lines: [3],
  },
  {
    title: "SVIs act as virtual gateways",
    text: "On an L3 switch, each VLAN gets a Switch Virtual Interface (SVI)—such as interface Vlan10 (10.0.10.1) and Vlan20 (10.0.20.1). Hosts point their default gateway straight at the SVI.",
    callout: { kind: "idea", text: "An SVI stays up as long as at least one access or trunk port in that VLAN is active." },
    scene: topology(SVI_NODES, SVI_LINKS, sviTable(2)),
    counters: counters({ "Vlan10 GW": "10.0.10.1", "Vlan20 GW": "10.0.20.1" }),
    lines: [3, 4],
  },
  {
    title: "Wire-speed ASIC forwarding",
    text: "PC-1 sends its frame to Vlan10's MAC. In nanoseconds, the switch ASIC looks up 10.0.20.5 in hardware TCAM, decrements TTL, rewrites Src/Dst MACs for Vlan20, and forwards straight to PC-2.",
    scene: topology(
      SVI_NODES.map((n) => ({ ...n, tone: "done" })),
      [
        ["pc1", "l3sw", { flow: 1.5, tone: "done" }],
        ["pc2", "l3sw", { flow: 1.5, tone: "done" }],
      ],
      [
        packetAt("fast", "pc2", "l3sw", [-4.5, 5.2], "TTL-1, V20", { tone: "done" }),
        ...sviTable(2),
      ],
    ),
    counters: counters({ Latency: "< 1 µs", Throughput: "Line rate (10+ Gbps)" }),
    lines: [4, 5],
  },
  {
    title: "The whole idea",
    text: "Router-on-a-stick connects VLANs over one 802.1Q trunk using subinterfaces, halving trunk speed with a hairpin path. Layer-3 switch SVIs put virtual gateways in hardware to route between VLANs at wire speed.",
    scene: topology(
      SVI_NODES.map((n) => ({ ...n, tone: "done" })),
      [
        ["pc1", "l3sw", { flow: 1, tone: "done" }],
        ["pc2", "l3sw", { flow: 1, tone: "done" }],
      ],
      sviTable(),
    ),
  },
];

export const build: BuildSteps = (values) => {
  const srcVlan = readNumber(values.srcVlan, "Source VLAN", 2, 4094);
  if (typeof srcVlan === "string") return { error: srcVlan };
  const dstVlan = readNumber(values.dstVlan, "Destination VLAN", 2, 4094);
  if (typeof dstVlan === "string") return { error: dstVlan };
  if (srcVlan === dstVlan) return { error: "Source and Destination VLANs must be different for inter-VLAN routing." };

  const roasNodes: NodeSpec[] = [
    { id: "pc1", piece: "server", place: [-8, 1.5], name: `Host A (V${srcVlan})`, tone: "done" },
    { id: "pc2", piece: "server", place: [-8, 6.5], name: `Host B (V${dstVlan})`, tone: "done" },
    { id: "sw", piece: "balancer", place: [-1.5, 4], name: "L2 Switch" },
    { id: "rtr", piece: "router", place: [6, 4], name: `Gi0/0.${srcVlan} & .${dstVlan}`, tone: "active" },
  ];

  const sviNodes: NodeSpec[] = [
    { id: "pc1", piece: "server", place: [-8, 1.5], name: `Host A (V${srcVlan})`, tone: "done" },
    { id: "pc2", piece: "server", place: [-8, 6.5], name: `Host B (V${dstVlan})`, tone: "done" },
    { id: "l3sw", piece: "router", place: [-0.5, 4], name: `SVI V${srcVlan} / V${dstVlan}`, tone: "done" },
  ];

  return {
    steps: [
      {
        title: `ROAS: hairpin VLAN ${srcVlan} to ${dstVlan}`,
        text: `Host A sends packet tagged VID ${srcVlan} up the trunk to subinterface Gi0/0.${srcVlan}. The router routes it and sends it back down tagged VID ${dstVlan}.`,
        scene: topology(
          roasNodes,
          [
            ["pc1", "sw", { flow: 1, tone: "done" }],
            ["pc2", "sw", { flow: 1, tone: "active" }],
            ["sw", "rtr", { flow: 2, tone: "active" }],
          ],
          [
            packetAt("p1", "rtr", "sw", [2.2, 3.2], `V${srcVlan} Up`, { tone: "done" }),
            packetAt("p2", "sw", "rtr", [2.2, 5.2], `V${dstVlan} Down`, { tone: "active" }),
          ],
        ),
        counters: counters({ Mode: "Router-on-a-stick", "Trunk passes": "2x" }),
        lines: [0, 1, 2],
      },
      {
        title: `SVI: hardware route V${srcVlan} to V${dstVlan}`,
        text: `On an L3 switch, Vlan${srcVlan} receives the frame, the ASIC routes it internally to Vlan${dstVlan}, and Host B receives it in one pass at line rate.`,
        scene: topology(
          sviNodes,
          [
            ["pc1", "l3sw", { flow: 1.5, tone: "done" }],
            ["pc2", "l3sw", { flow: 1.5, tone: "done" }],
          ],
          [
            packetAt("p3", "pc2", "l3sw", [-4.5, 5.2], `SVI V${dstVlan}`, { tone: "done" }),
            ...ruleTable("bsvi", [-3.5, 11.5], [
              { id: "h", cells: ["SVI", "VLAN", "Path"] },
              { id: "a", cells: [`Vlan${srcVlan}`, String(srcVlan), "Ingress"], tone: "base" },
              { id: "b", cells: [`Vlan${dstVlan}`, String(dstVlan), "ASIC Direct"], tone: "done" },
            ]),
          ],
        ),
        counters: counters({ Mode: "L3 Switch SVI", "External hairpin": "None" }),
        lines: [3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "inter-vlan-routing",
  title: "Inter-VLAN Routing & SVIs",
  seoTitle: "Inter-VLAN Routing: Router-on-a-Stick vs L3 SVI",
  description:
    "Compare Router-on-a-stick trunk hairpins against Layer-3 switch SVIs that route packets between VLANs inside hardware at full wire speed.",
  intro:
    "VLANs isolate Layer-2 broadcast domains, so hosts in different VLANs need a Layer-3 router to communicate. You can hairpin traffic up a trunk to an external router-on-a-stick, or use Switch Virtual Interfaces (SVIs) inside a Layer-3 switch.",
  code: [
    "on router_subif(trunk, pkt):",
    "  src_vlan = pop_8021q(pkt)",
    "  push_8021q(pkt, lookup_route(pkt.dst))",
    "on l3_switch_svi(svi_in, pkt):",
    "  svi_out = tcam_lookup(pkt.dst)",
    "  rewrite_mac_ttl(pkt, svi_out); forward()",
  ],
  steps,
  input: [
    { name: "srcVlan", label: "Source VLAN (2–4094)", value: "10" },
    { name: "dstVlan", label: "Destination VLAN (2–4094)", value: "20" },
  ],
  questions: [
    {
      after: "The trunk hairpin bottleneck",
      ask: "Why does Router-on-a-stick cut maximum inter-VLAN throughput in half on a single 1 Gbps trunk?",
      options: [
        "802.1Q tags consume 500 Mbps of overhead",
        "Every routed packet crosses the same physical trunk twice",
        "Subinterfaces only support half-duplex Ethernet",
      ],
      answer: 1,
      why: "Traffic travels up the trunk in the source VLAN and back down the same wire in the destination VLAN, using twice the bandwidth.",
    },
    {
      after: "SVIs act as virtual gateways",
      ask: "What is a Switch Virtual Interface (SVI) on a Layer-3 switch?",
      options: [
        "A physical uplink port reserved for management",
        "A virtual Layer-3 interface bound to a VLAN as its gateway",
        "A backup cable used by Spanning Tree",
      ],
      answer: 1,
      why: "An SVI (like interface Vlan10) gives a VLAN a logical Layer-3 IP gateway inside the switch's routing ASIC.",
    },
  ],
  notes: [
    {
      title: "When Router-on-a-stick still makes sense",
      paragraphs: [
        "Branch offices with a small firewall/router and a cheap Layer-2 switch often use Router-on-a-stick. If you already want a firewall inspecting every packet between Guest Wi-Fi and Corporate VLANs, hairpinning through the firewall is desirable.",
      ],
    },
    {
      title: "SVIs vs Routed Switch Ports",
      list: [
        "SVI (interface Vlan10): routes for an entire VLAN across multiple switch ports.",
        "Routed port (no switchport): turns one physical switch port into a point-to-point Layer-3 link to an upstream router.",
        "ip routing: must be enabled globally on an L3 switch before SVIs forward packets between subnets.",
      ],
    },
    {
      title: "Configuring SVIs on an L3 switch",
      code: [
        {
          language: "Cisco IOS",
          source: "ip routing\ninterface Vlan10\n  ip address 10.0.10.1 255.255.255.0\n  no shutdown\ninterface Vlan20\n  ip address 10.0.20.1 255.255.255.0\n  no shutdown",
        },
      ],
    },
  ],
  keywords: ["inter-vlan routing", "svi", "router on a stick", "layer 3 switch", "subinterface", "802.1q", "default gateway", "tcam"],
  related: [
    { path: "/networking/vlans-and-802-1q", why: "How 802.1Q trunk tags separate VLANs on the wire." },
    { path: "/networking/longest-prefix-match", why: "How the Layer-3 routing engine picks the best subnet route." },
    { path: "/networking/arp-address-resolution", why: "How hosts resolve the SVI's MAC address before sending traffic." },
  ],
};
