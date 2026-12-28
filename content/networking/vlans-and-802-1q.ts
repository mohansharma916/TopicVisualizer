import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, packetAt, topology, wordRow, type LinkSpec, type NodeSpec } from "../networking";

const NODES: NodeSpec[] = [
  { id: "eng1", piece: "server", place: [-8, 1.5], name: "Eng PC-1 (V10)" },
  { id: "fin1", piece: "server", place: [-8, 6.5], name: "Fin PC-1 (V20)" },
  { id: "sw1", piece: "router", place: [-2.5, 4], name: "Switch 1" },
  { id: "sw2", piece: "router", place: [3.5, 4], name: "Switch 2" },
  { id: "eng2", piece: "server", place: [9, 1.5], name: "Eng PC-2 (V10)" },
  { id: "fin2", piece: "server", place: [9, 6.5], name: "Fin PC-2 (V20)" },
];

const LINKS: LinkSpec[] = [
  ["eng1", "sw1"],
  ["fin1", "sw1"],
  ["sw1", "sw2"],
  ["sw2", "eng2"],
  ["sw2", "fin2"],
];

function untaggedFrame(y = 11.5): Entity[] {
  return headerStack("hdr", [-3.5, y], [
    { label: "Dst MAC", tone: "base" },
    { label: "Src MAC", tone: "base" },
    { label: "Type 0800", tone: "base" },
    { label: "IP + Data", tone: "done" },
  ]);
}

function taggedFrame(vid: number, y = 11.5, pulseTag = false): Entity[] {
  return [
    ...headerStack("hdr", [-4.5, y], [
      { label: "Dst MAC", tone: "base" },
      { label: "Src MAC", tone: "base" },
      { label: `802.1Q V${vid}`, tone: "active", height: 0.62 },
      { label: "Type 0800", tone: "base" },
      { label: "IP + Data", tone: "done" },
    ]).map((b) => (pulseTag && b.id === "hdr-2" ? { ...b, pulse: true } : b)),
  ];
}

function tagFields(vid: number): Entity[] {
  return wordRow("tag", [-4.5, 11.5], [
    { text: "TPID 0x8100 (16b)", tone: "base" },
    { text: "PCP (3b)", tone: "done" },
    { text: "DEI (1b)", tone: "muted" },
    { text: `VID ${vid} (12b)`, tone: "active" },
  ]);
}

const steps: Step[] = [
  {
    title: "One switch, two isolated teams",
    text: "Engineering and Finance share the same 24-port switches. Without VLANs, one ARP broadcast from Eng PC-1 floods every port—including Finance PCs—wasting bandwidth and exposing local broadcast traffic.",
    scene: topology(
      NODES.map((n) => (n.id === "eng1" || n.id === "fin1" || n.id === "fin2" ? { ...n, pulse: n.id !== "eng1", tone: n.id === "eng1" ? "active" : undefined } : n)),
      LINKS.map(([a, b]) => [a, b, { flow: 1, tone: "active" }]),
      [packetAt("arp", "fin1", "sw1", [-5.2, 5.5], "ARP!", { tone: "active" })],
    ),
    counters: counters({ "Broadcast domains": 1, "Flooded ports": 4 }),
  },
  {
    title: "Access ports tag on ingress",
    text: "Eng PC-1 sends a standard untagged Ethernet frame. Switch 1 knows port Gi0/1 belongs to VLAN 10, so it keeps the frame internal to VLAN 10 and drops it from Finance ports.",
    callout: { kind: "idea", text: "End hosts never see VLAN tags on access ports—the switch assigns membership by port." },
    scene: topology(
      NODES.map((n) => (n.id === "eng1" || n.id === "sw1" ? { ...n, tone: "done" } : n)),
      LINKS.map(([a, b]) => [a, b, a === "eng1" ? { flow: 1, tone: "done" } : undefined]),
      [
        packetAt("f1", "sw1", "eng1", [-4.8, 2.7], "Untagged", { tone: "done" }),
        ...untaggedFrame(11.5),
      ],
    ),
    counters: counters({ Port: "Gi0/1 Access", VLAN: 10, "Frame bytes": 1518 }),
    lines: [0, 1],
  },
  {
    title: "Inside the 4-byte 802.1Q tag",
    text: "To carry multiple VLANs across one trunk cable, IEEE 802.1Q inserts 4 bytes after Src MAC: a 16-bit TPID (0x8100), 3-bit priority (PCP), 1-bit drop flag (DEI), and 12-bit VLAN ID (0–4095).",
    scene: { entities: tagFields(10) },
    counters: counters({ "Tag size": "4 bytes", TPID: "0x8100", "Usable VLANs": "1–4094" }),
    lines: [2],
  },
  {
    title: "Trunk links carry tagged frames",
    text: "Switch 1 pushes VLAN 10's 4-byte tag onto the frame before sending it over the trunk to Switch 2. Finance's VLAN 20 frames ride the exact same fiber tagged with VID 20.",
    scene: topology(
      NODES.map((n) => (n.id === "sw1" || n.id === "sw2" ? { ...n, tone: "done" } : n)),
      LINKS.map(([a, b]) => [a, b, a === "sw1" && b === "sw2" ? { flow: 1.5, tone: "done" } : undefined]),
      [
        packetAt("f1", "sw2", "sw1", [0.5, 4], "VID 10", { tone: "active" }),
        ...taggedFrame(10, 11.5, true),
      ],
    ),
    counters: counters({ Link: "802.1Q Trunk", "VID on wire": 10, "Frame bytes": 1522 }),
    lines: [2, 3],
  },
  {
    title: "Egress access port strips the tag",
    text: "Switch 2 reads VID 10, matches only VLAN 10 access ports, and pops the 4-byte 802.1Q header before forwarding to Eng PC-2. Finance PC-2 stays completely silent.",
    scene: topology(
      NODES.map((n) => (n.id === "sw2" || n.id === "eng2" ? { ...n, tone: "done" } : n)),
      LINKS.map(([a, b]) => [a, b, b === "eng2" ? { flow: 1, tone: "done" } : undefined]),
      [
        packetAt("f1", "eng2", "sw2", [6.2, 2.7], "Untagged", { tone: "done" }),
        ...untaggedFrame(11.5),
      ],
    ),
    counters: counters({ Port: "Gi0/2 Access", Tag: "Stripped", "Frame bytes": 1518 }),
    lines: [4, 5],
  },
  {
    title: "The native VLAN stays untagged",
    text: "One VLAN per trunk—the native VLAN (default 1)—travels without an 802.1Q header for legacy compatibility. If Switch 1 sets native VLAN 1 and Switch 2 sets 99, untagged frames cross VLANs.",
    callout: { kind: "watch-out", text: "Always match native VLAN IDs on both ends of a trunk, or move native to an unused VLAN." },
    scene: topology(
      NODES.map((n) => (n.id === "sw1" || n.id === "sw2" ? { ...n, tone: "active", pulse: true } : n)),
      LINKS.map(([a, b]) => [a, b, a === "sw1" && b === "sw2" ? { flow: 1, tone: "active" } : undefined]),
      [
        packetAt("nat", "sw2", "sw1", [0.5, 4], "No Tag!", { tone: "active" }),
        ...untaggedFrame(11.5),
      ],
    ),
    counters: counters({ "SW1 Native": "VLAN 1", "SW2 Native": "VLAN 99", Risk: "Leak!" }),
    lines: [3],
  },
  {
    title: "Tag overhead and double-tagging risk",
    text: "Adding 4 bytes raises max Ethernet frame size from 1518 to 1522 bytes, requiring baby-giant MTU support. Worse, leaving native VLAN 1 enabled lets an attacker stack two tags to hop VLANs.",
    callout: { kind: "cost", text: "4 extra bytes per tagged frame—plus strict trunk pruning needed to block VLAN hopping." },
    scene: {
      entities: headerStack("dbl", [-5, 11.5], [
        { label: "Dst MAC", tone: "base" },
        { label: "Src MAC", tone: "base" },
        { label: "Outer V1", tone: "active" },
        { label: "Inner V20", tone: "active" },
        { label: "Data", tone: "muted" },
      ]),
    },
    counters: counters({ "Max tagged frame": "1522 B", "QinQ frame": "1526 B" }),
  },
  {
    title: "The whole idea",
    text: "VLANs carve one physical switch into isolated Layer-2 broadcast domains. Access ports keep hosts untagged, while trunk ports insert a 4-byte 802.1Q tag carrying the 12-bit VLAN ID across shared cables.",
    scene: topology(
      NODES.map((n) => (n.id.startsWith("eng") || n.id.startsWith("sw") ? { ...n, tone: "done" } : n)),
      LINKS.map(([a, b]) => [a, b, a === "sw1" && b === "sw2" ? { flow: 1, tone: "done" } : undefined]),
      taggedFrame(10, 11.5),
    ),
  },
];

export const build: BuildSteps = (values) => {
  const vlan = readNumber(values.vlan, "VLAN ID", 2, 4094);
  if (typeof vlan === "string") return { error: vlan };
  const native = readNumber(values.native, "Native VLAN ID", 1, 4094);
  if (typeof native === "string") return { error: native };
  const isNative = vlan === native;

  return {
    steps: [
      {
        title: `Access ingress in VLAN ${vlan}`,
        text: `Host 1 sends an untagged Ethernet frame into Switch 1's access port, which belongs to VLAN ${vlan}.`,
        scene: topology(
          NODES.map((n) => (n.id === "eng1" || n.id === "sw1" ? { ...n, tone: "done" } : n)),
          LINKS.map(([a, b]) => [a, b, a === "eng1" ? { flow: 1, tone: "done" } : undefined]),
          [packetAt("u1", "sw1", "eng1", [-4.8, 2.7], "Untagged", { tone: "done" }), ...untaggedFrame(11.5)],
        ),
        counters: counters({ "Access VLAN": vlan, "Native VLAN": native }),
        lines: [0, 1],
      },
      {
        title: isNative ? `Matches native VLAN ${native}: untagged` : `Insert 4-byte 802.1Q tag (VID ${vlan})`,
        text: isNative
          ? `Because VLAN ${vlan} equals the trunk's native VLAN ${native}, Switch 1 skips the 802.1Q tag and sends the frame untagged across the trunk.`
          : `VLAN ${vlan} differs from native VLAN ${native}, so Switch 1 inserts TPID 0x8100 and VID ${vlan} before sending on the trunk.`,
        scene: topology(
          NODES.map((n) => (n.id === "sw1" || n.id === "sw2" ? { ...n, tone: "done" } : n)),
          LINKS.map(([a, b]) => [a, b, a === "sw1" && b === "sw2" ? { flow: 1.5, tone: isNative ? "active" : "done" } : undefined]),
          [
            packetAt("u1", "sw2", "sw1", [0.5, 4], isNative ? "Untagged" : `VID ${vlan}`, { tone: isNative ? "active" : "done" }),
            ...(isNative ? untaggedFrame(11.5) : taggedFrame(vlan, 11.5, true)),
          ],
        ),
        counters: counters({ "Trunk VLAN": vlan, Tagged: isNative ? "No (native)" : "Yes (4B)", "Frame bytes": isNative ? 1518 : 1522 }),
        lines: [2, 3],
      },
      {
        title: `Deliver untagged to VLAN ${vlan} host`,
        text: isNative
          ? `Switch 2 receives an untagged frame on the trunk, maps it to its native VLAN ${native}, and forwards it to the destination host.`
          : `Switch 2 inspects VID ${vlan}, strips the 4-byte 802.1Q header, and delivers a clean untagged frame to the VLAN ${vlan} host.`,
        scene: topology(
          NODES.map((n) => (n.id === "sw2" || n.id === "eng2" ? { ...n, tone: "done" } : n)),
          LINKS.map(([a, b]) => [a, b, b === "eng2" ? { flow: 1, tone: "done" } : undefined]),
          [packetAt("u1", "eng2", "sw2", [6.2, 2.7], "Untagged", { tone: "done" }), ...untaggedFrame(11.5)],
        ),
        counters: counters({ Delivered: `VLAN ${vlan}`, "Host sees": "Untagged 1518B" }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "vlans-and-802-1q",
  title: "VLANs & 802.1Q Trunk Tags",
  seoTitle: "VLANs & 802.1Q Trunk Tagging Explained Visually",
  description: "See how switches isolate broadcast domains with VLANs and insert 4-byte IEEE 802.1Q tags on trunk links while keeping access ports untagged.",
  intro:
    "Virtual LANs (VLANs) split one physical Ethernet switch into separate Layer-2 broadcast domains so teams stay isolated. When traffic crosses a shared trunk cable between switches, IEEE 802.1Q inserts a 4-byte tag carrying the VLAN ID.",
  code: [
    "on ingress_access(port, frame):",
    "  vid = port.access_vlan",
    "on egress_trunk(trunk, frame, vid):",
    "  if vid != trunk.native_vlan: insert_8021q(vid)",
    "on egress_access(port, frame):",
    "  strip_8021q(); forward(frame, port)",
  ],
  steps,
  input: [
    { name: "vlan", label: "VLAN ID (2–4094)", value: "10" },
    { name: "native", label: "Native VLAN ID (1–4094)", value: "1" },
  ],
  questions: [
    {
      after: "Inside the 4-byte 802.1Q tag",
      ask: "Which EtherType (TPID) tells a switch that the next 4 bytes are an IEEE 802.1Q VLAN tag?",
      options: ["0x0800", "0x8100", "0x86DD"],
      answer: 1,
      why: "0x8100 is the Tag Protocol Identifier (TPID) for 802.1Q; 0x0800 is IPv4 and 0x86DD is IPv6.",
    },
    {
      after: "The native VLAN stays untagged",
      ask: "Switch A uses native VLAN 1 and Switch B uses native VLAN 99 on their shared trunk. What happens to untagged VLAN 1 frames?",
      options: ["They are dropped immediately", "Switch B places them into VLAN 99", "Switch B adds a VLAN 1 tag"],
      answer: 1,
      why: "Because native frames carry no VLAN ID on the wire, the receiving switch assigns any untagged trunk frame to its own configured native VLAN.",
    },
  ],
  notes: [
    {
      title: "Access vs. Trunk ports in practice",
      list: [
        "Access port: belongs to a single VLAN; connects to PCs, printers, or servers; sends and expects untagged Ethernet frames.",
        "Trunk port: carries multiple VLANs simultaneously between switches or hypervisors; tags every VLAN except the native VLAN.",
        "Reserved IDs: 0 (priority-tagged only) and 4095 are reserved; usable standard VLAN IDs are 1 through 4094.",
      ],
    },
    {
      title: "Voice + Data on one desk port",
      paragraphs: [
        "An IP phone often sits between the wall jack and a PC. The switch configures an untagged access VLAN for the PC and a tagged Voice VLAN on the very same port via LLDP-MED or CDP.",
      ],
    },
    {
      title: "802.1Q configuration example",
      code: [
        {
          language: "Cisco IOS",
          source: "interface Gi0/1\n  switchport mode access\n  switchport access vlan 10\ninterface Gi0/24\n  switchport mode trunk\n  switchport trunk native vlan 999\n  switchport trunk allowed vlan 10,20",
        },
      ],
    },
  ],
  keywords: ["vlan", "802.1q", "trunk port", "access port", "native vlan", "tpid 0x8100", "broadcast domain", "vlan hopping"],
  related: [
    { path: "/networking/inter-vlan-routing", why: "How packets actually move from VLAN 10 to VLAN 20 using a router or SVI." },
    { path: "/networking/spanning-tree-protocol", why: "How switches prevent Layer-2 loops across trunk links." },
    { path: "/networking/vxlan-overlay-networks", why: "How cloud data centers stretch Layer-2 beyond 4,094 VLANs." },
  ],
};
