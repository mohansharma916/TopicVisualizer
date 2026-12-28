import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  ce1: [-10, 0],
  ler1: [-4, 0],
  lsr: [2, 0],
  ler2: [8, 0],
  ce2: [14, 0],
};

type LayerSpec = { label: string; tone?: "base" | "active" | "done" | "muted"; height?: number };

type DrawOpts = {
  activeNode?: keyof typeof NODES;
  pkt?: { host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: "active" | "done" };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ activeNode, pkt, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES) => (activeNode === id ? "done" : undefined);
  return topology(
    [
      { id: "ce1", piece: "phone", place: NODES.ce1, name: "CE1 (cust)", tone: toneOf("ce1") },
      { id: "ler1", piece: "router", place: NODES.ler1, name: "ingress LER", tone: toneOf("ler1") },
      { id: "lsr", piece: "router", place: NODES.lsr, name: "core LSR", tone: toneOf("lsr") },
      { id: "ler2", piece: "router", place: NODES.ler2, name: "egress LER", tone: toneOf("ler2") },
      { id: "ce2", piece: "server", place: NODES.ce2, name: "CE2 (10.9/16)", tone: toneOf("ce2") },
    ],
    [
      ["ce1", "ler1", { flow: 1 }],
      ["ler1", "lsr", { tone: "done", flow: 1 }],
      ["lsr", "ler2", { tone: "done", flow: 1 }],
      ["ler2", "ce2", { flow: 1 }],
    ],
    [
      ...(pkt
        ? [packetAt("pkt", pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, size: 0.72 })]
        : []),
      ...(stack ? headerStack("mpls", [-4, 11.5], stack) : []),
      ...extra,
    ],
  );
}

const steps: Step[] = [
  {
    title: "Longest-prefix IP lookup at every hop",
    text: "Without MPLS, every core router searches a 900,000-prefix routing table for each packet's destination IP. Core switches carry pure transit traffic and shouldn't need full BGP tables.",
    scene: draw({
      activeNode: "ce1",
      pkt: { host: "ler1", from: "ce1", text: "10.9.1.4", tone: "active" },
      stack: [{ label: "L2" }, { label: "IP 10.9.1.4", tone: "active" }, { label: "TCP" }, { label: "Data" }],
    }),
    counters: counters({ Lookup: "LPM (IPv4)", "BGP routes": "900,000+" }),
  },
  {
    title: "The 32-bit MPLS shim header",
    text: "MPLS inserts a 4-byte shim header between Layer 2 and Layer 3 (EtherType 0x8847): a 20-bit Label, 3-bit Traffic Class (QoS), 1-bit Bottom-of-Stack flag (S), and 8-bit TTL.",
    callout: { kind: "idea", text: "S = 1 marks the deepest label right above the IP payload; S = 0 means another label follows." },
    scene: draw({
      extra: wordRow("shim", [-4, 11.5], [
        { text: "Label (20b)", tone: "done" },
        { text: "TC (3b)" },
        { text: "S (1b)", tone: "active" },
        { text: "TTL (8b)" },
      ]),
    }),
    counters: counters({ "Shim size": "32 bits (4 B)", EtherType: "0x8847" }),
  },
  {
    title: "Push at the ingress LER",
    text: "Ingress LER performs one IP lookup, assigns the packet to FEC 10.9.0.0/16, and pushes label 240 (S=1) onto the header stack before forwarding into the MPLS core.",
    scene: draw({
      activeNode: "ler1",
      pkt: { host: "ler1", from: "ce1", text: "Push 240", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "MPLS 240 (S=1)", tone: "done", height: 0.56 },
        { label: "IP 10.9.1.4" },
        { label: "TCP" },
        { label: "Data" },
      ],
    }),
    counters: counters({ Action: "PUSH 240", Router: "Ingress LER" }),
    lines: [0, 1],
  },
  {
    title: "Swap in O(1) at the core LSR",
    text: "Core LSR ignores the IP header entirely. Using label 240 as an exact array index in its LFIB, it swaps 240 for outgoing label 312 in fixed time and decrements MPLS TTL.",
    scene: draw({
      activeNode: "lsr",
      pkt: { host: "lsr", from: "ler1", text: "240 -> 312", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "MPLS 312 (S=1)", tone: "active", height: 0.56 },
        { label: "IP 10.9.1.4" },
        { label: "TCP" },
        { label: "Data" },
      ],
    }),
    counters: counters({ Action: "SWAP 240->312", Lookup: "O(1) LFIB" }),
    lines: [2, 3],
  },
  {
    title: "Label stacking for L3VPNs",
    text: "To isolate customers, ingress LER pushes an inner VPN label (880, S=1) and an outer transport label (312, S=0). Core LSRs only swap the outer label and stay BGP-free.",
    callout: { kind: "idea", text: "MPLS can stack arbitrarily many 32-bit labels: transport, fast-reroute, and service VPN." },
    scene: draw({
      activeNode: "lsr",
      pkt: { host: "lsr", from: "ler1", text: "312 | 880", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "Trans 312 (S=0)", tone: "active", height: 0.56 },
        { label: "VPN 880 (S=1)", tone: "done", height: 0.56 },
        { label: "IP 10.9.1.4" },
        { label: "Data" },
      ],
    }),
    counters: counters({ "Top label": "312 (S=0)", "Inner label": "880 (S=1)" }),
    lines: [2, 3],
  },
  {
    title: "Penultimate Hop Popping (PHP)",
    text: "Egress LER signals label 3 (implicit-null) upstream so the penultimate LSR pops the outer label one hop early. Egress LER avoids doing two separate lookups on arrival.",
    callout: { kind: "cost", text: "Without PHP, the egress LER would pop the transport label and immediately perform a second lookup." },
    scene: draw({
      activeNode: "lsr",
      pkt: { host: "ler2", from: "lsr", text: "Popped!", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "VPN 880 (S=1)", tone: "done", height: 0.56 },
        { label: "IP 10.9.1.4" },
        { label: "TCP" },
        { label: "Data" },
      ],
    }),
    counters: counters({ Signaled: "Label 3 (imp-null)", Action: "POP at LSR" }),
    lines: [4],
  },
  {
    title: "Final pop at egress and IP delivery",
    text: "Egress LER pops any remaining service label, matches 10.9.1.4 to the customer interface, and hands the clean original IPv4 packet to CE2.",
    scene: draw({
      activeNode: "ler2",
      pkt: { host: "ce2", from: "ler2", text: "10.9.1.4", tone: "done" },
      stack: [{ label: "L2" }, { label: "IP 10.9.1.4", tone: "done" }, { label: "TCP" }, { label: "Data" }],
    }),
    counters: counters({ Action: "POP + IP fwd", Delivered: "CE2" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "MPLS separates edge classification from core forwarding: push a 32-bit label at ingress, swap it in O(1) inside the core, and pop it via PHP before or at egress.",
    scene: draw({
      activeNode: "ce2",
      stack: [
        { label: "Push @ LER1", tone: "done" },
        { label: "Swap @ LSR", tone: "active" },
        { label: "PHP Pop", tone: "done" },
        { label: "IP @ CE2" },
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const inLabel = readNumber(values.inLabel, "Ingress label", 16, 999);
  if (typeof inLabel === "string") return { error: inLabel };
  const swapLabel = readNumber(values.swapLabel, "Swapped label", 16, 999);
  if (typeof swapLabel === "string") return { error: swapLabel };
  const php = values.php.trim().toLowerCase();
  if (php !== "yes" && php !== "no") return { error: "PHP must be yes or no." };
  if (inLabel === swapLabel) return { error: "Choose two different labels so Swap changes the label." };

  const isPhp = php === "yes";
  return {
    steps: [
      {
        title: `Ingress LER pushes label ${inLabel}`,
        text: `CE1 sends an IPv4 packet to ingress LER, which matches the FEC and pushes MPLS label ${inLabel} (S=1) between L2 and IP.`,
        scene: draw({
          activeNode: "ler1",
          pkt: { host: "ler1", from: "ce1", text: `Push ${inLabel}`, tone: "done" },
          stack: [{ label: "L2" }, { label: `MPLS ${inLabel}`, tone: "done", height: 0.56 }, { label: "IP 10.9.1.4" }, { label: "Data" }],
        }),
        lines: [0, 1],
      },
      {
        title: isPhp ? "Core LSR swaps, then PHP pops" : `Core LSR swaps ${inLabel} to ${swapLabel}`,
        text: isPhp
          ? `Core LSR receives ${inLabel}; because egress LER advertised implicit-null (label 3), LSR pops the MPLS shim before sending to egress.`
          : `Core LSR swaps incoming label ${inLabel} for outgoing label ${swapLabel} in its LFIB without reading the IP header.`,
        scene: draw({
          activeNode: "lsr",
          pkt: { host: "lsr", from: "ler1", text: isPhp ? `Pop ${inLabel}` : `${inLabel}->${swapLabel}`, tone: "active" },
          stack: isPhp
            ? [{ label: "L2" }, { label: "IP 10.9.1.4", tone: "done" }, { label: "Data" }]
            : [{ label: "L2" }, { label: `MPLS ${swapLabel}`, tone: "active", height: 0.56 }, { label: "IP 10.9.1.4" }, { label: "Data" }],
        }),
        lines: isPhp ? [4] : [2, 3],
      },
      {
        title: isPhp ? "Egress LER forwards plain IP" : `Egress LER pops ${swapLabel} and delivers`,
        text: isPhp
          ? "Egress LER receives bare IP directly (saving one lookup) and forwards it straight to CE2."
          : `Egress LER pops label ${swapLabel}, looks up 10.9.1.4, and delivers the IP packet to CE2.`,
        scene: draw({
          activeNode: "ce2",
          pkt: { host: "ce2", from: "ler2", text: "IP out", tone: "done" },
          stack: [{ label: "L2" }, { label: "IP 10.9.1.4", tone: "done" }, { label: "Data" }],
        }),
        lines: [5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "mpls-label-switching",
  title: "MPLS Label Pushing, Swapping & Popping",
  seoTitle: "MPLS Label Switching: Push, Swap, Pop & PHP Explained",
  description:
    "Step through MPLS 32-bit shim headers as ingress LERs push labels, core LSRs swap them, and penultimate hop popping strips them before egress.",
  intro:
    "Multiprotocol Label Switching (MPLS) sits between Layer 2 and Layer 3. An ingress router classifies a packet once and pushes a short 32-bit label, core routers swap that label in O(1) without reading IP headers, and the penultimate router pops it cleanly before egress.",
  code: [
    "ingress LER: lookup IP -> FEC",
    "  push(32b_label, S=1)",
    "core LSR: exact_lookup(top_label)",
    "  swap(in_label -> out_label), ttl--",
    "if next_hop == implicit_null(3): pop()",
    "egress LER: pop_remaining(), fwd_ip()",
  ],
  steps,
  input: [
    { name: "inLabel", label: "Ingress label (16-999)", value: "240" },
    { name: "swapLabel", label: "Core swap label (16-999)", value: "312" },
    { name: "php", label: "Penultimate Hop Popping (yes or no)", value: "yes" },
  ],
  questions: [
    {
      after: "Swap in O(1) at the core LSR",
      ask: "Which header field does a core LSR inspect to choose the outgoing interface?",
      options: [
        "Only the top 20-bit MPLS label in its LFIB",
        "The destination IPv4 address via longest-prefix match",
        "The TCP destination port",
      ],
      answer: 0,
      why: "Core LSRs do exact-match label switching on the top shim header and never parse IPv4/IPv6 headers.",
    },
    {
      after: "Penultimate Hop Popping (PHP)",
      ask: "Why does the penultimate LSR pop the outer transport label when signaled label 3?",
      options: [
        "To encrypt the packet payload",
        "To save the egress LER from doing two sequential lookups",
        "Because MPLS labels expire after 3 hops",
      ],
      answer: 1,
      why: "Removing the outer transport label one hop early lets the egress LER jump straight to its VPN or IP lookup.",
    },
  ],
  notes: [
    {
      title: "Reserved MPLS labels (0-15)",
      list: [
        "Label 0: IPv4 Explicit Null — keeps the shim header so QoS Traffic Class bits survive to egress.",
        "Label 3: Implicit Null — instructs the penultimate LSR to pop the label before forwarding (PHP).",
        "Labels 16+: normal dynamically signaled labels (via LDP, RSVP-TE, or Segment Routing).",
      ],
    },
    {
      title: "Why label stacking matters",
      paragraphs: [
        "Because the S (Bottom-of-Stack) bit marks whether more labels follow, carriers stack a transport label over a per-customer VPN label. Core routers only read the outer label and never learn customer routes.",
      ],
    },
    {
      title: "MPLS and Segment Routing (SR-MPLS)",
      paragraphs: [
        "Modern Segment Routing reuses the exact same MPLS data plane (push, swap, pop) while replacing LDP/RSVP signaling with source-routed label stacks pushed at the ingress edge.",
      ],
    },
  ],
  keywords: ["mpls", "label switching", "push swap pop", "penultimate hop popping", "ler", "lsr", "lfib", "shim header"],
  related: [
    { path: "/networking/longest-prefix-match", why: "The IP table lookup that MPLS avoids inside the provider core." },
    { path: "/networking/tunnels-and-gre", why: "Compare MPLS label encapsulation with IP-in-IP and GRE tunnels." },
    { path: "/networking/qos-and-dscp", why: "How the 3-bit Traffic Class field carries QoS priority across MPLS cores." },
  ],
};
