import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  vm1: [-10, 2.5],
  vtep1: [-4, 2.5],
  spine: [2, 5.5],
  vtep2: [8, 2.5],
  vm2: [14, 2.5],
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
      { id: "vm1", piece: "phone", place: NODES.vm1, name: "VM1 (VNI 5000)", tone: toneOf("vm1") },
      { id: "vtep1", piece: "gate", place: NODES.vtep1, name: "Leaf VTEP1 (10.0.0.1)", tone: toneOf("vtep1"), pulse: pulse === "vtep1" },
      { id: "spine", piece: "router", place: NODES.spine, name: "L3 Spine (ECMP)", tone: toneOf("spine"), pulse: pulse === "spine" },
      { id: "vtep2", piece: "gate", place: NODES.vtep2, name: "Leaf VTEP2 (10.0.0.2)", tone: toneOf("vtep2") },
      { id: "vm2", piece: "server", place: NODES.vm2, name: "VM2 (VNI 5000)", tone: toneOf("vm2") },
    ],
    [
      ["vm1", "vtep1", { flow: 1 }],
      ["vtep1", "spine", { flow: 1 }],
      ["spine", "vtep2", { flow: 1 }],
      ["vtep1", "vtep2", { dashed: true, tone: "done" }],
      ["vtep2", "vm2", { flow: 1 }],
    ],
    [
      ...(pkt ? [packetAt("pkt", pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
      ...(stack ? headerStack("vxlan", [-6.5, 11.5], stack) : []),
      ...extra,
    ],
  );
}

const steps: Step[] = [
  {
    title: "802.1Q's 4,094-VLAN ceiling and STP limits",
    text: "Traditional 802.1Q VLAN tags use 12 bits (max 4,094 tenants) and rely on Spanning Tree to block redundant L2 links. Modern multi-tenant clouds need millions of segments over all-active L3 ECMP spines.",
    scene: draw({
      active: "vtep1",
      pulse: "spine",
      pkt: { host: "vtep1", from: "vm1", text: "VLAN > 4094?", lost: true },
    }),
    counters: counters({ "802.1Q limit": "4,094 VLANs", "STP links": "Half blocked" }),
  },
  {
    title: "VXLAN bridges L2 over an L3 IP fabric",
    text: "Virtual Extensible LAN (VXLAN, RFC 7348) lets VMs in different racks share one Layer 2 subnet. Leaf switches act as Virtual Tunnel Endpoints (VTEPs) over a pure L3 routed underlay.",
    scene: draw({
      active: "vtep1",
      pkt: { host: "vtep1", from: "vm1", text: "L2 Frame", tone: "done" },
      stack: [{ label: "Inner L2" }, { label: "Inner IP" }, { label: "Data" }],
    }),
    counters: counters({ Underlay: "Pure L3 IP", Overlay: "Virtual L2" }),
    lines: [0],
  },
  {
    title: "MAC-in-UDP encapsulation (50B overhead)",
    text: "VTEP1 wraps VM1's full Ethernet frame inside 50 bytes of outer headers: 14B Outer Eth, 20B Outer IP (10.0.0.1 -> 10.0.0.2), 8B UDP (dst port 4789), and an 8B VXLAN header.",
    scene: draw({
      active: "vtep1",
      pkt: { host: "spine", from: "vtep1", text: "UDP :4789", tone: "done" },
      stack: [
        { label: "Out Eth 14B" },
        { label: "Out IP 20B", tone: "done", height: 0.56 },
        { label: "UDP :4789 8B", tone: "done", height: 0.56 },
        { label: "VXLAN 8B", tone: "active", height: 0.56 },
        { label: "In L2" },
        { label: "Data" },
      ],
    }),
    counters: counters({ Overhead: "50 bytes", "UDP dst": "4789" }),
    lines: [1, 2],
  },
  {
    title: "24-bit VNI unlocks 16.7 million segments",
    text: "Inside the 8-byte VXLAN header sits a 24-bit VXLAN Network Identifier (VNI), supporting 16,777,216 isolated tenant segments. Tenant A (VNI 5000) and Tenant B (VNI 5001) can even reuse 10.0.0.5.",
    callout: { kind: "idea", text: "Bit I=1 in the VXLAN flags byte marks a valid 24-bit VNI." },
    scene: draw({
      active: "vtep1",
      extra: wordRow("vxhdr", [-5.5, 11.5], [
        { text: "Flags I=1 (8b)" },
        { text: "Reserved (24b)" },
        { text: "VNI 5000 (24b)", tone: "active" },
        { text: "Reserved (8b)" },
      ]),
    }),
    counters: counters({ "VNI bits": 24, "Max VNIs": "16,777,216" }),
    lines: [1],
  },
  {
    title: "Outer UDP source port unlocks spine ECMP",
    text: "Because every VXLAN packet goes to UDP/4789 between two VTEP IPs, spines could send all flows down one link. VTEP1 hashes the inner 5-tuple into the outer UDP source port (e.g. 53104) to spread flows evenly.",
    scene: draw({
      active: "spine",
      pkt: { host: "spine", from: "vtep1", text: "src :53104", tone: "done" },
      stack: [
        { label: "Out IP 10.0.0.2" },
        { label: "UDP 53104->4789", tone: "active", height: 0.56 },
        { label: "VNI 5000", tone: "done", height: 0.56 },
        { label: "In L2+IP" },
      ],
    }),
    counters: counters({ "Src port": "Hash(inner)", ECMP: "All spines" }),
    lines: [3],
  },
  {
    title: "BUM traffic: multicast flood vs BGP EVPN",
    text: "How does VTEP1 know VM2 sits behind VTEP2? Classic flood-and-learn broadcasts ARP over underlay multicast; modern fabrics use BGP EVPN Type-2 routes so leaves advertise MAC/IP bindings directly.",
    callout: { kind: "idea", text: "EVPN turns ARP requests into local proxy replies, eliminating east-west broadcast floods." },
    scene: draw({
      active: "vtep2",
      pkt: { host: "vtep1", from: "vtep2", text: "EVPN MAC->VTEP2", tone: "done" },
    }),
    counters: counters({ "Control plane": "BGP EVPN", "ARP flood": "Eliminated" }),
    lines: [4],
  },
  {
    title: "Decapsulation at VTEP2 and 1550B MTU",
    text: "VTEP2 sees UDP port 4789, maps VNI 5000 to Tenant A's bridge table, strips the 50-byte outer header, and delivers the original L2 frame to VM2. Underlay fabrics must raise MTU to >= 1550 B (typically 9000 B).",
    callout: { kind: "cost", text: "If underlay switches stay at 1500B MTU, 1500B VM frames become 1550B and silently drop." },
    scene: draw({
      active: "vm2",
      pkt: { host: "vm2", from: "vtep2", text: "Inner L2", tone: "done" },
      stack: [{ label: "In L2", tone: "done" }, { label: "In IP", tone: "done" }, { label: "Data" }],
    }),
    counters: counters({ "Min fabric MTU": "1550 B", Stripped: "50 bytes" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "VXLAN wraps Layer 2 frames inside UDP/4789 with a 24-bit VNI (16.7M tenants), hashes inner flows into the outer UDP source port for spine ECMP, and uses BGP EVPN to stretch L2 over L3 fabrics.",
    scene: draw({
      active: "vm2",
      stack: [
        { label: "Out Eth+IP (34B)", tone: "done" },
        { label: "UDP:4789 (8B)", tone: "done" },
        { label: "VNI (8B)", tone: "active" },
        { label: "Inner L2 Frame" },
      ],
    }),
    counters: counters({ Overhead: "50 bytes", Segments: "16.7M VNIs" }),
  },
];

export const build: BuildSteps = (values) => {
  const vni = readNumber(values.vni, "Tenant VNI", 1, 16_777_215);
  if (typeof vni === "string") return { error: vni };
  const innerMtu = readNumber(values.innerMtu, "VM MTU (bytes)", 576, 9000);
  if (typeof innerMtu === "string") return { error: innerMtu };
  const control = values.control.trim().toLowerCase();
  if (control !== "evpn" && control !== "flood") return { error: "Control plane must be evpn or flood." };

  const fabricMtu = innerMtu + 50;
  const isEvpn = control === "evpn";

  return {
    steps: [
      {
        title: isEvpn ? `BGP EVPN resolves VNI ${vni}` : `Flood-and-learn discovers VNI ${vni}`,
        text: isEvpn
          ? `VTEP2 advertises VM2's MAC in VNI ${vni} via BGP EVPN Type-2, so VTEP1 knows the target VTEP without flooding ARP.`
          : `VTEP1 encapsulates VM1's unknown-unicast/ARP frame for VNI ${vni} into underlay multicast so every VTEP learns VM1's MAC.`,
        scene: draw({
          active: "vtep1",
          pkt: {
            host: isEvpn ? "vtep1" : "spine",
            from: isEvpn ? "vtep2" : "vtep1",
            text: isEvpn ? `EVPN ${vni}` : `BUM ${vni}`,
            tone: isEvpn ? "done" : "active",
          },
        }),
        lines: [4],
        counters: counters({ VNI: vni, Mode: isEvpn ? "BGP EVPN" : "Multicast flood" }),
      },
      {
        title: `Encapsulate ${innerMtu}B frame -> ${fabricMtu}B`,
        text: `VTEP1 adds 50 bytes (Outer Eth + IP + UDP:4789 + VNI ${vni}), requiring at least ${fabricMtu} bytes of underlay MTU.`,
        scene: draw({
          active: "spine",
          pkt: { host: "spine", from: "vtep1", text: `VNI ${vni}`, tone: "done" },
          stack: [
            { label: "Out Eth 14B" },
            { label: "Out IP 20B", tone: "done", height: 0.56 },
            { label: "UDP :4789", tone: "done", height: 0.56 },
            { label: `VNI ${vni}`, tone: "active", height: 0.56 },
            { label: `In L2 (${innerMtu}B)` },
          ],
        }),
        lines: [1, 2, 3, 6],
        counters: counters({ "VM MTU": `${innerMtu} B`, "Fabric MTU": `${fabricMtu} B` }),
      },
      {
        title: `VTEP2 strips 50B and delivers to VM2`,
        text: `VTEP2 matches VNI ${vni}, decapsulates the 50-byte outer header, and delivers the ${innerMtu}-byte-safe L2 frame to VM2.`,
        scene: draw({
          active: "vm2",
          pkt: { host: "vm2", from: "vtep2", text: "Inner L2", tone: "done" },
          stack: [{ label: "Inner L2", tone: "done" }, { label: "Inner IP", tone: "done" }, { label: "Data" }],
        }),
        lines: [5],
        counters: counters({ VNI: vni, Delivered: "VM2" }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "vxlan-overlay-networks",
  title: "VXLAN Overlays & 16M VNIs",
  seoTitle: "VXLAN Overlay Networks: 24-Bit VNI, VTEPs & MAC-in-UDP",
  description:
    "Explore how VXLAN wraps Layer 2 frames inside UDP port 4789 with 16.7M VNIs to stretch tenant subnets over L3 ECMP fabrics.",
  intro:
    "Classic VLANs cap out at 4,094 segments and rely on Spanning Tree to block redundant paths. VXLAN encapsulates full Layer 2 Ethernet frames inside UDP packets between leaf VTEPs, scaling to 16.7 million tenant VNIs over a routed Layer 3 spine.",
  code: [
    "VM1 -> leaf VTEP1: send native L2 frame",
    "VTEP1: prepend 8B VXLAN (24-bit VNI)",
    "prepend 8B UDP (dst=4789) + 20B IP + 14B Eth",
    "outer_udp_src = hash(inner 5-tuple) for ECMP",
    "control plane: BGP EVPN maps MAC -> VTEP IP",
    "VTEP2: strip 50B outer -> match VNI -> fwd L2",
    "underlay_mtu >= inner_mtu + 50 (e.g. 1550B)",
  ],
  steps,
  input: [
    { name: "vni", label: "Tenant VNI (1-16777215)", value: "5000" },
    { name: "innerMtu", label: "VM MTU (576-9000 bytes)", value: "1500" },
    { name: "control", label: "MAC learning (evpn or flood)", value: "evpn" },
  ],
  questions: [
    {
      after: "Outer UDP source port unlocks spine ECMP",
      ask: "Why does VTEP1 set the outer UDP source port to a hash of the inner packet's 5-tuple?",
      options: [
        "So Layer 3 spine routers spread different inner flows evenly across ECMP paths",
        "Because UDP port 4789 only accepts encrypted payloads",
        "To let VMs bypass ARP completely",
      ],
      answer: 0,
      why: "Spine switches hash outer L3/L4 headers for ECMP; varying the outer UDP source port per inner flow prevents elephant polarization without reordering packets inside a flow.",
    },
    {
      after: "Decapsulation at VTEP2 and 1550B MTU",
      ask: "If VMs inside a VXLAN overlay use a standard 1500-byte MTU, what minimum MTU must the underlay fabric support?",
      options: ["1500 bytes", "1524 bytes", "1550 bytes"],
      answer: 2,
      why: "Outer Ethernet (14B) + Outer IPv4 (20B) + UDP (8B) + VXLAN (8B) adds 50 bytes, requiring at least 1550 bytes (usually configured as 9000-byte jumbo frames).",
    },
  ],
  notes: [
    {
      title: "VXLAN Header Breakdown (8 Bytes)",
      list: [
        "Flags (8 bits): bit 3 (I=1) indicates a valid VNI; all other bits reserved as 0.",
        "Reserved (24 bits): set to 0 on transmit, ignored on receive.",
        "VNI (24 bits): 16,777,216 virtual network segments, plus 8 trailing reserved bits.",
      ],
    },
    {
      title: "Symmetric vs Asymmetric IRB",
      paragraphs: [
        "When VM1 in VNI 5000 talks to VM2 in VNI 5001 across subnets, BGP EVPN switches can route between VNIs at the ingress leaf (asymmetric IRB) or via an intermediate Layer 3 VNI (symmetric IRB).",
      ],
    },
    {
      title: "Why Hardware VTEPs Matter",
      paragraphs: [
        "Software VTEPs inside hypervisors work well for virtualized workloads, while hardware leaf ASICs offload VXLAN encap/decap at 100–400 Gbps line rate for bare-metal servers and appliances.",
      ],
    },
  ],
  keywords: ["VXLAN", "VNI", "VTEP", "MAC-in-UDP", "BGP EVPN", "UDP 4789", "overlay network"],
  related: [
    { path: "/networking/spine-and-leaf-fabric", why: "Understand the Layer 3 ECMP spine-and-leaf underlay beneath VXLAN." },
    { path: "/networking/vlans-and-802-1q", why: "Compare 12-bit 802.1Q VLAN tags against 24-bit VXLAN VNIs." },
    { path: "/networking/tunnels-and-gre", why: "Contrast GRE Layer 3 encapsulation with VXLAN MAC-in-UDP Layer 2 overlays." },
  ],
};
