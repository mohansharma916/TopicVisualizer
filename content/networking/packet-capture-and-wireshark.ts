import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  client: [-9.5, 2.5],
  sw: [-2, 2.5],
  srv: [6, 1],
  cap: [6, 5.5],
};

type FilterRow = { id: string; stage: string; expr: string; outcome: string; tone?: Tone };

function capScene(
  rows: FilterRow[],
  {
    clientTone,
    swTone,
    swPulse = false,
    srvTone,
    capTone,
    spanTone = "done",
    spanFlow = 1,
    packets = [],
  }: {
    clientTone?: Tone;
    swTone?: Tone;
    swPulse?: boolean;
    srvTone?: Tone;
    capTone?: Tone;
    spanTone?: Tone;
    spanFlow?: number;
    packets?: Entity[];
  } = {},
): Scene {
  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: PLACES.client, name: "Client (10.0.1.5)", tone: clientTone },
    { id: "sw", piece: "gate", place: PLACES.sw, name: "Switch (SPAN)", tone: swTone, pulse: swPulse },
    { id: "srv", piece: "server", place: PLACES.srv, name: "Web Server :443", tone: srvTone },
    { id: "cap", piece: "server", place: PLACES.cap, name: "tcpdump / Wireshark", tone: capTone },
  ];
  const links: LinkSpec[] = [
    ["client", "sw", { flow: 1 }],
    ["sw", "srv", { flow: 1 }],
    ["sw", "cap", { dashed: true, tone: spanTone, flow: spanFlow }],
  ];
  return topology(nodes, links, [
    ...ruleTable("bpf", [-2.5, 11.5], [
      { id: "hdr", cells: ["Stage / Packet", "Rule or Field", "Result"], tone: "muted" },
      ...rows.map((r) => ({ id: r.id, cells: [r.stage, r.expr, r.outcome], tone: r.tone })),
    ]),
    ...packets,
  ]);
}

const steps: Step[] = [
  {
    title: "Switched networks hide neighbor traffic",
    text: "Unlike an old Ethernet hub, an L2 switch learns MAC addresses and forwards Client -> Server traffic only out the server's port. Your capture laptop sees zero packets from that flow.",
    scene: capScene(
      [{ id: "r1", stage: "Capture NIC", expr: "Normal port", outcome: "Blind to Client->Srv", tone: "active" }],
      {
        clientTone: "done",
        srvTone: "done",
        spanTone: "muted",
        spanFlow: 0,
        packets: [packetAt("flow1", "srv", "client", leftOf(PLACES.srv), "443 only", { tone: "done" })],
      },
    ),
    counters: counters({ "Switch port": "Unicast only", "Captured": "0 pkts" }),
  },
  {
    title: "SPAN port mirroring copies frames to NIC",
    text: "A switch SPAN (mirror) port duplicates every RX/TX frame from the server port to your capture host. Enabling promiscuous mode lets the capture NIC accept frames for any MAC.",
    scene: capScene(
      [
        { id: "r1", stage: "SPAN Mirror", expr: "Port Gi0/1 -> Gi0/24", outcome: "Copies RX+TX", tone: "done" },
        { id: "r2", stage: "Promisc NIC", expr: "IFF_PROMISC", outcome: "Accept all MACs", tone: "done" },
      ],
      {
        swTone: "done",
        capTone: "done",
        packets: [
          packetAt("m1", "srv", "client", leftOf(PLACES.srv), "TCP 443", { tone: "done" }),
          packetAt("m2", "cap", "sw", leftOf(PLACES.cap), "Mirror copy", { tone: "done" }),
        ],
      },
    ),
    lines: [0, 1],
    counters: counters({ Mirror: "SPAN active", "NIC mode": "Promiscuous" }),
  },
  {
    title: "BPF capture filter drops noise in kernel",
    text: "Running `tcpdump \"tcp port 443\"` compiles your filter into classic BPF bytecode inside the kernel's `AF_PACKET` socket. SSH, ARP, and DNS packets are discarded before copying to user space.",
    callout: { kind: "idea", text: "Capture filters shrink disk I/O and CPU at line rate because dropped packets never leave the kernel." },
    scene: capScene(
      [
        { id: "p1", stage: "TCP :443", expr: "tcp port 443", outcome: "KEEP -> pcap", tone: "done" },
        { id: "p2", stage: "SSH :22", expr: "port 22 != 443", outcome: "DROP in kernel", tone: "active" },
        { id: "p3", stage: "ARP", expr: "EtherType 0x0806", outcome: "DROP in kernel", tone: "active" },
      ],
      {
        swTone: "done",
        capTone: "done",
        packets: [
          packetAt("keep", "cap", "sw", leftOf(PLACES.cap), "443 -> pcap", { tone: "done" }),
          packetAt("drop-ssh", "sw", "client", rightOf(PLACES.sw), "SSH drop", { lost: true }),
        ],
      },
    ),
    lines: [2, 3],
    counters: counters({ Filter: "cBPF in kernel", Kept: "TCP :443 only" }),
  },
  {
    title: "Ring buffers and snaplen prevent drops",
    text: "Kernel `libpcap` copies matched packets through a memory-mapped ring buffer to `.pcapng` on disk. Setting `-s 96` (snaplen) captures only headers, saving ~90% disk bandwidth on 10G links.",
    scene: capScene(
      [
        { id: "s1", stage: "Ring Buffer", expr: "4 MB mmap ring", outcome: "Zero-copy batch", tone: "done" },
        { id: "s2", stage: "Snaplen -s 96", expr: "First 96 bytes", outcome: "Headers kept", tone: "done" },
      ],
      {
        capTone: "done",
        packets: [packetAt("snap", "cap", "sw", leftOf(PLACES.cap), "96B hdr", { tone: "done" })],
      },
    ),
    lines: [4],
    counters: counters({ Snaplen: "96 bytes", "Disk saved": "~90%" }),
  },
  {
    title: "Watch out: unfiltered bursts drop packets",
    text: "Capturing `any` without a BPF filter on a busy 10 Gbps server overflows the kernel ring buffer when disk writes lag. `tcpdump` prints `packets dropped by kernel`, hiding the bug you hunted.",
    callout: { kind: "watch-out", text: "Always check `dropped by kernel` at exit; a missing RST in your pcap may be a capture drop." },
    scene: capScene(
      [
        { id: "d1", stage: "10G Burst", expr: "No BPF filter", outcome: "Ring 100% FULL", tone: "active" },
        { id: "d2", stage: "Kernel Drop", expr: "pcap_stats()", outcome: "14,200 dropped!", tone: "active" },
      ],
      {
        swTone: "active",
        swPulse: true,
        capTone: "active",
        spanTone: "active",
        spanFlow: 2,
        packets: [packetAt("ovf", "cap", "sw", leftOf(PLACES.cap), "RING FULL", { lost: true })],
      },
    ),
    lines: [3, 4],
    counters: counters({ "Ring status": "Overflowed", "Dropped": "14,200 pkts" }),
  },
  {
    title: "Display filters search pcap non-destructively",
    text: "In Wireshark, display filters like `tcp.flags.reset == 1` run in user space over the saved `.pcapng` file. Hiding packets in the GUI never deletes them from disk, so you can pivot queries freely.",
    scene: capScene(
      [
        { id: "w1", stage: "BPF Capture", expr: "tcp port 443", outcome: "Saved 5,000 pkts", tone: "done" },
        { id: "w2", stage: "Display Filter", expr: "tcp.flags.reset==1", outcome: "Show 3 RSTs", tone: "active" },
      ],
      {
        capTone: "done",
        packets: [packetAt("rst", "cap", "sw", leftOf(PLACES.cap), "3 RSTs", { tone: "active" })],
      },
    ),
    lines: [5],
    counters: counters({ "On disk": "5,000 pkts", "Visible": "3 RSTs" }),
  },
  {
    title: "Dissectors peel headers and track TCP state",
    text: "Wireshark dissectors walk bytes recursively: Ethernet (`0x0800`) -> IPv4 (`proto=6`) -> TCP (`port 443`) -> TLS (`ClientHello`). Stateful analyzers flag `[TCP Retransmission]` and `[Dup ACK]` automatically.",
    callout: { kind: "cost", text: "Deep dissector trees and stream reassembly use heavy RAM; filter big traces with `tshark` first." },
    scene: capScene(
      [
        { id: "l2", stage: "L2 Ethernet", expr: "EtherType 0x0800", outcome: "-> IPv4" },
        { id: "l3", stage: "L3 IPv4", expr: "Protocol = 6", outcome: "-> TCP" },
        { id: "l4", stage: "L4 TCP", expr: "Port 443 + Seq", outcome: "-> TLS / Retrans", tone: "done" },
      ],
      { capTone: "done" },
    ),
    lines: [6, 7],
    counters: counters({ Dissectors: "L2 -> L3 -> L4 -> L7", Analysis: "Seq/ACK tracked" }),
  },
  {
    title: "The whole idea",
    text: "Mirror traffic with SPAN or a TAP, use tight kernel BPF capture filters so ring buffers never overflow, and let Wireshark's non-destructive display filters and protocol dissectors pinpoint the exact fault.",
    scene: capScene(
      [
        { id: "f1", stage: "1. Mirror", expr: "SPAN / TAP", outcome: "See wire frames", tone: "done" },
        { id: "f2", stage: "2. BPF", expr: "Kernel filter", outcome: "Save relevant only", tone: "done" },
        { id: "f3", stage: "3. Wireshark", expr: "Display + Dissect", outcome: "Root cause", tone: "done" },
      ],
      { swTone: "done", capTone: "done", spanTone: "done" },
    ),
    counters: counters({ Kernel: "BPF capture filter", "User space": "Display + Dissector" }),
  },
];

type TracePkt = { id: string; label: string; proto: "tcp443" | "udp53" | "icmp"; flags: "syn" | "rst" | "none" };
const TRACE: TracePkt[] = [
  { id: "t1", label: "TCP :443 SYN", proto: "tcp443", flags: "syn" },
  { id: "t2", label: "TCP :443 RST", proto: "tcp443", flags: "rst" },
  { id: "t3", label: "UDP :53 DNS", proto: "udp53", flags: "none" },
  { id: "t4", label: "ICMP Echo", proto: "icmp", flags: "none" },
];

export const build: BuildSteps = (values) => {
  const cap = values.captureFilter.trim().toLowerCase();
  const disp = values.displayFilter.trim().toLowerCase();
  if (!["all", "tcp443", "udp53", "icmp"].includes(cap)) {
    return { error: "Capture filter must be: all, tcp443, udp53, or icmp." };
  }
  if (!["none", "rst", "syn"].includes(disp)) {
    return { error: "Display filter must be: none, rst, or syn." };
  }

  const captured = TRACE.filter((p) => cap === "all" || p.proto === cap);
  const shown = captured.filter((p) => disp === "none" || p.flags === disp);

  return {
    steps: [
      {
        title: `Kernel BPF '${cap}' keeps ${captured.length} of ${TRACE.length} pkts`,
        text: `The cBPF filter runs inside the kernel before copying to disk. ${captured.length} packet(s) pass into the pcap file while ${TRACE.length - captured.length} non-matching packet(s) drop at zero user-space cost.`,
        scene: capScene(
          TRACE.map((p) => {
            const pass = cap === "all" || p.proto === cap;
            return { id: p.id, stage: p.label, expr: `BPF: ${cap}`, outcome: pass ? "SAVE to pcap" : "DROP in kernel", tone: pass ? "done" : "active" };
          }),
          {
            swTone: "done",
            capTone: "done",
            packets: [packetAt("b-cap", "cap", "sw", leftOf(PLACES.cap), `${captured.length} saved`, { tone: "done" })],
          },
        ),
        lines: [2, 3],
        counters: counters({ "Saved to pcap": captured.length, "Dropped in kernel": TRACE.length - captured.length }),
      },
      {
        title: `Wireshark display '${disp}' shows ${shown.length} pkts`,
        text: `Wireshark dissects all ${captured.length} saved packet(s) and applies display filter '${disp}' in the GUI. ${shown.length} packet(s) appear on screen; the others remain safely in the pcap.`,
        scene: capScene(
          captured.map((p) => {
            const vis = disp === "none" || p.flags === disp;
            return { id: p.id, stage: p.label, expr: `Display: ${disp}`, outcome: vis ? "VISIBLE" : "Hidden (in pcap)", tone: vis ? "done" : undefined };
          }),
          {
            capTone: "done",
            packets: [packetAt("b-disp", "cap", "sw", leftOf(PLACES.cap), `${shown.length} shown`, { tone: shown.length ? "done" : "active" })],
          },
        ),
        lines: [5, 6],
        counters: counters({ "In pcap": captured.length, "Displayed": shown.length }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "packet-capture-and-wireshark",
  title: "Packet Capture & BPF Filter Logic",
  seoTitle: "Packet Capture: tcpdump BPF vs Wireshark Filters",
  description:
    "See how SPAN port mirroring, kernel cBPF capture filters, and Wireshark display filters & protocol dissectors work together.",
  intro:
    "Packet capture turns invisible wire traffic into inspectable frames, but capturing everything at gigabit speeds drops packets fast. Understanding how switch SPAN mirroring, kernel BPF capture filters, and Wireshark's display dissectors split the work prevents blind spots.",
  code: [
    "switch.span_mirror(src=Gi0/1, dst=capture_nic)",
    "capture_nic.set_promiscuous(true)",
    "kernel: run cBPF bytecode on AF_PACKET",
    "  if !match(filter): drop before ring copy",
    "write matched bytes[:snaplen] to .pcapng",
    "wireshark: filter view (non-destructive)",
    "dissect(L2 -> L3 -> L4 -> L7) by offset",
    "track TCP seq/ack -> flag retrans & RSTs",
  ],
  steps,
  input: [
    { name: "captureFilter", label: "BPF capture (all, tcp443, udp53, icmp)", value: "tcp443" },
    { name: "displayFilter", label: "Display filter (none, rst, syn)", value: "syn" },
  ],
  questions: [
    {
      after: "BPF capture filter drops noise in kernel",
      ask: "What is the key difference between a tcpdump BPF capture filter and a Wireshark display filter?",
      options: [
        "BPF runs in the kernel before saving to disk; display filters hide packets in the UI after capture",
        "Display filters drop packets inside the network switch ASIC",
        "BPF can only filter HTTP URLs, whereas display filters check MAC addresses",
      ],
      answer: 0,
      why: "Capture filters (BPF) prevent unwanted traffic from ever entering the pcap file; display filters non-destructively query what was already captured.",
    },
    {
      after: "Dissectors peel headers and track TCP state",
      ask: "How does Wireshark know which dissector to invoke after parsing an IPv4 header?",
      options: [
        "It inspects the IPv4 Protocol field (e.g., 6 for TCP, 17 for UDP), then dispatches by port or heuristics",
        "It guesses solely from packet byte length",
        "It reads the switch SPAN port number",
      ],
      answer: 0,
      why: "Each layer declares the next layer via a protocol selector: EtherType in Ethernet, Protocol in IPv4, and port numbers or payload signatures above L4.",
    },
  ],
  notes: [
    {
      title: "BPF vs Display Filter syntax cheat sheet",
      list: [
        "Host IP: BPF `host 10.0.1.5` vs Wireshark `ip.addr == 10.0.1.5`.",
        "TCP port: BPF `tcp port 443` vs Wireshark `tcp.port == 443`.",
        "TCP RST flag: BPF `tcp[13] & 4 != 0` vs Wireshark `tcp.flags.reset == 1`.",
      ],
    },
    {
      title: "SPAN port vs inline Network TAP",
      paragraphs: [
        "Switch SPAN ports are convenient and free, but switches treat mirroring as low priority and may drop mirrored frames or rewrite VLAN tags under congestion. Hardware optical/copper TAPs passively copy 100% of full-duplex wire traffic with zero switch CPU impact.",
      ],
    },
    {
      title: "Decrypting TLS in Wireshark with SSLKEYLOGFILE",
      paragraphs: [
        "Because TLS 1.3 uses ephemeral ECDHE keys, capturing the server's private certificate key can no longer decrypt traces. Setting `SSLKEYLOGFILE` on the client logs per-session TLS secrets so Wireshark can decode HTTP/2 and HTTP/3 payloads.",
      ],
    },
  ],
  keywords: ["packet capture", "wireshark", "tcpdump", "bpf", "capture filter", "display filter", "span port", "dissector"],
  related: [
    { path: "/networking/ebpf-and-xdp", why: "See how classic cBPF packet filters evolved into programmable eBPF and XDP hooks." },
    { path: "/networking/mac-learning-and-cam-tables", why: "Understand why switches isolate unicast frames away from other ports." },
    { path: "/networking/tcp", why: "Review the sequence, ACK, and flag fields that Wireshark dissectors track." },
  ],
};
