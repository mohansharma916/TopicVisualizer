import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, wordRow, type LinkSpec, type NodeSpec } from "../networking";

const nodes: NodeSpec[] = [
  { id: "nicA", piece: "server", place: [-8, 2], name: "NIC A (AA:11)" },
  { id: "sw", piece: "balancer", place: [0, 2], name: "switch" },
  { id: "nicB", piece: "server", place: [8, 2], name: "NIC B (BB:22)" },
];

const links: LinkSpec[] = [
  ["nicA", "sw"],
  ["sw", "nicB"],
];

const ethertypeNames: Record<string, string> = {
  "0800": "IPv4",
  "0806": "ARP",
  "86DD": "IPv6",
};

function frameRow(
  highlight: number | "all" | "pad" | "bad",
  ethertype = "0800",
  payloadLabel = "Payload 46-1500B",
  pad = false,
) {
  const cells = [
    { text: "Preamble 8B", tone: highlight === 0 ? ("active" as const) : undefined },
    { text: "Dst MAC 6B", tone: highlight === 1 ? ("active" as const) : undefined },
    { text: "Src MAC 6B", tone: highlight === 1 ? ("done" as const) : undefined },
    { text: `Type ${ethertype}`, tone: highlight === 2 ? ("active" as const) : undefined },
    { text: payloadLabel, tone: highlight === "pad" ? ("active" as const) : highlight === "all" ? ("done" as const) : undefined },
    ...(pad ? [{ text: "Pad 00s", tone: "active" as const }] : []),
    { text: "FCS 4B", tone: highlight === "bad" ? ("active" as const) : highlight === 4 || highlight === "all" ? ("done" as const) : undefined },
  ];
  return wordRow("eth2", [-6, 11.5], cells);
}

const steps: Step[] = [
  {
    title: "Wires carry bits, not packets",
    text: "On copper or fiber, a NIC sees a continuous stream of 1s and 0s. Without clear boundaries, NIC B has no idea where one packet starts or ends.",
    scene: topology(
      nodes,
      links,
      [packetAt("bits", "sw", "nicA", leftOf([0, 2]), "10101...", { tone: "active" })],
    ),
    counters: counters({ "Wire signal": "Raw bits" }),
  },
  {
    title: "Preamble and SFD lock the receiver clock",
    text: "NIC A transmits 7 bytes of 10101010 (Preamble) plus 1 byte 10101011 (SFD). That alternating wave wakes NIC B's clock and marks byte 0 of the frame.",
    scene: topology(
      nodes.map((n) => (n.id === "nicA" ? { ...n, tone: "done" } : n)),
      links,
      frameRow(0),
    ),
    counters: counters({ Preamble: "7 B (0xAA)", SFD: "1 B (0xAB)" }),
    lines: [0],
  },
  {
    title: "Destination MAC comes before Source MAC",
    text: "Next come 6-byte Dst MAC then 6-byte Src MAC. Putting Dst first lets a switch read the target port right away without waiting for the rest of the frame.",
    callout: { kind: "idea", text: "Cut-through switches start forwarding after reading just the first 6 bytes of the header!" },
    scene: topology(
      nodes.map((n) => (n.id === "sw" ? { ...n, tone: "active" } : n)),
      links,
      [
        ...frameRow(1),
        packetAt("hdr", "sw", "nicA", leftOf([0, 2]), "BB:22", { tone: "active" }),
      ],
    ),
    counters: counters({ "Header MACs": "12 bytes" }),
    lines: [1],
  },
  {
    title: "EtherType picks the next parser",
    text: "Bytes 12–13 hold EtherType: 0x0800 means IPv4, 0x0806 means ARP, and 0x86DD means IPv6. The OS reads those two bytes to hand the payload to the right protocol.",
    scene: topology(
      nodes,
      links,
      [
        ...frameRow(2, "0800"),
        ...ruleTable("etypes", [-4.5, 13.2], [
          { id: "v4", cells: ["0x0800", "IPv4"], tone: "done" },
          { id: "arp", cells: ["0x0806", "ARP"] },
          { id: "v6", cells: ["0x86DD", "IPv6"] },
        ]),
      ],
    ),
    counters: counters({ EtherType: "0x0800 (IPv4)" }),
    lines: [2],
  },
  {
    title: "Minimum 64 bytes: padding short frames",
    text: "An Ethernet II frame must be at least 64 bytes (Dst MAC through FCS) for collision timing. A 28-byte ARP payload gets 18 zero-bytes of padding to reach 46 payload bytes.",
    callout: { kind: "watch-out", text: "If an IP packet is shorter than 46 bytes, IP's Total Length field distinguishes real data from Ethernet padding." },
    scene: topology(
      nodes,
      links,
      frameRow("pad", "0806", "ARP 28B", true),
    ),
    counters: counters({ "Min frame": "64 B", Padding: "18 B" }),
    lines: [3],
  },
  {
    title: "CRC32 FCS checks every bit on arrival",
    text: "NIC A runs a 32-bit CRC polynomial over Dst MAC through Payload and appends the 4-byte FCS trailer. NIC B runs the same math and compares.",
    scene: topology(
      nodes.map((n) => (n.id === "nicB" ? { ...n, tone: "done" } : n)),
      links,
      [
        ...frameRow(4),
        packetAt("ok", "nicB", "sw", rightOf([8, 2]), "CRC ok", { tone: "done" }),
      ],
    ),
    counters: counters({ "FCS size": "4 B (32-bit)", Integrity: "Match" }),
    lines: [4, 5],
  },
  {
    title: "Bit flip breaks FCS: silent drop",
    text: "Electrical noise flips a single bit in flight. NIC B's CRC32 no longer matches the FCS trailer, so the NIC drops the frame silently—Ethernet never retries.",
    callout: { kind: "cost", text: "Ethernet catches corruption but does not fix or retransmit it; upper layers like TCP must recover." },
    scene: topology(
      nodes.map((n) => (n.id === "nicB" ? { ...n, tone: "active", pulse: true } : n)),
      links,
      [
        ...frameRow("bad"),
        packetAt("drop", "nicB", "sw", leftOf([8, 2]), "bad CRC", { lost: true }),
      ],
    ),
    counters: counters({ Integrity: "Mismatch", Action: "Drop" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Ethernet II frames wrap upper-layer data with a Preamble/SFD for clock sync, Dst/Src MACs, EtherType, 46–1,500 B payload, and a 4-byte CRC32 FCS to drop corrupted frames.",
    scene: topology(
      nodes.map((n) => ({ ...n, tone: "done" })),
      links,
      frameRow("all"),
    ),
  },
];

export const build: BuildSteps = ({ ethertype, payloadBytes, corrupt }) => {
  const et = ethertype.trim().toUpperCase().replace(/^0X/, "");
  if (!ethertypeNames[et]) return { error: "EtherType must be 0800 (IPv4), 0806 (ARP), or 86DD (IPv6)." };
  const payload = readNumber(payloadBytes, "Payload bytes", 1, 1500);
  if (typeof payload === "string") return { error: payload };
  const flip = corrupt.trim().toLowerCase();
  if (flip !== "yes" && flip !== "no") return { error: "Enter yes or no for bit flip." };

  const isBad = flip === "yes";
  const padBytes = Math.max(0, 46 - payload);
  const frameLen = 14 + payload + padBytes + 4;
  const wireLen = 8 + frameLen;
  const proto = ethertypeNames[et];

  return {
    steps: [
      {
        title: `Build ${frameLen} B Ethernet II (${proto})`,
        text: `NIC A writes Dst/Src MAC, EtherType 0x${et} (${proto}), ${payload} B payload${padBytes ? ` plus ${padBytes} B zero padding` : ""}, and 4 B CRC32 FCS.`,
        scene: topology(
          nodes.map((n) => (n.id === "nicA" ? { ...n, tone: "done" } : n)),
          links,
          [
            ...frameRow(padBytes > 0 ? "pad" : 2, et, `${proto} ${payload}B`, padBytes > 0),
            packetAt("b-tx", "sw", "nicA", leftOf([0, 2]), `0x${et}`, { tone: "done" }),
          ],
        ),
        counters: counters({ Frame: `${frameLen} B`, "On wire": `${wireLen} B`, Padding: `${padBytes} B` }),
        lines: [1, 2, 3, 4],
      },
      {
        title: isBad ? "Bit error hits on the wire" : "Frame reaches NIC B intact",
        text: isBad
          ? "A single bit flips during transmission. The 8 B Preamble/SFD is stripped, and NIC B checks the remaining bytes against FCS."
          : `NIC B locks onto the 8 B Preamble/SFD, reads the ${frameLen} B frame, and runs CRC32 over Dst MAC through payload.`,
        scene: topology(
          nodes.map((n) => (n.id === "nicB" ? { ...n, tone: isBad ? "active" : "done", pulse: isBad } : n)),
          links,
          [
            ...frameRow(isBad ? "bad" : 4, et, `${proto} ${payload}B`, padBytes > 0),
            packetAt("b-rx", "nicB", "sw", leftOf([8, 2]), isBad ? "bit flip" : "CRC ok", { tone: isBad ? "active" : "done" }),
          ],
        ),
        counters: counters({ CRC32: isBad ? "Mismatch" : "Match" }),
        lines: [5],
      },
      {
        title: isBad ? "NIC B drops frame silently" : `Delivered to ${proto} handler`,
        text: isBad
          ? "FCS failed, so NIC B discards the frame with zero notification. TCP or the app will have to time out and retry."
          : `FCS matches. NIC B strips MACs and FCS, reads EtherType 0x${et}, and hands ${payload} B cleanly to ${proto}.`,
        scene: topology(
          nodes.map((n) => (n.id === "nicB" ? { ...n, tone: isBad ? "active" : "done" } : n)),
          links,
          [
            ...frameRow(isBad ? "bad" : "all", et, `${proto} ${payload}B`, padBytes > 0),
            packetAt("b-end", "nicB", "sw", rightOf([8, 2]), isBad ? "dropped" : proto, isBad ? { lost: true } : { tone: "done" }),
          ],
        ),
        counters: counters({ Outcome: isBad ? "Dropped" : `Passed to ${proto}` }),
        lines: [isBad ? 6 : 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ethernet-frames",
  title: "Ethernet II Frames & FCS",
  seoTitle: "Ethernet II Frame Format, EtherType and CRC32 FCS",
  description:
    "Trace an Ethernet II frame from Preamble to 4-byte CRC32 FCS, see EtherType dispatch and minimum 64-byte padding, and catch bit errors.",
  intro:
    "Ethernet II packs raw data into frames that switches and network cards can parse at wire speed. A Preamble locks the clock, Destination and Source MACs steer the frame, EtherType names the inner protocol, and a 4-byte CRC32 FCS catches corrupted bits.",
  code: [
    "send 7B Preamble (0xAA) + 1B SFD (0xAB)",
    "write Dst MAC (6B) then Src MAC (6B)",
    "write EtherType (2B): 0800 IPv4, 0806 ARP",
    "pad payload with 0x00 if < 46 bytes",
    "append 4B CRC32 FCS over header+payload",
    "receiver: CRC matches? pass up by EtherType",
    "receiver: CRC mismatch? drop frame silently",
  ],
  steps,
  input: [
    { name: "ethertype", label: "EtherType (0800, 0806, 86DD)", value: "0800" },
    { name: "payloadBytes", label: "Payload bytes (1–1500)", value: "28" },
    { name: "corrupt", label: "Bit flip on wire? (yes / no)", value: "no" },
  ],
  questions: [
    {
      after: "Destination MAC comes before Source MAC",
      ask: "Why does an Ethernet II frame place Destination MAC before Source MAC?",
      options: [
        "So a cut-through switch can begin forwarding after reading the first 6 bytes",
        "Because senders do not always know their own MAC",
        "To align the 32-bit CRC checksum",
      ],
      answer: 0,
      why: "Reading the target port in the very first 6 bytes lets switches minimize latency before the full frame finishes arriving.",
    },
    {
      after: "Bit flip breaks FCS: silent drop",
      ask: "When a frame fails the CRC32 FCS check at the receiving NIC, what does Ethernet do?",
      options: ["Asks the sender for a retransmission", "Drops the frame silently", "Repairs up to 4 corrupted bytes"],
      answer: 1,
      why: "Ethernet performs error detection only, not error correction or retransmission; corrupted frames are silently discarded.",
    },
  ],
  notes: [
    {
      title: "Ethernet II byte layout",
      list: [
        "Preamble (7 B) + SFD (1 B): Layer 1 clock sync and start marker, stripped by the NIC before software sees the frame.",
        "Destination MAC (6 B) + Source MAC (6 B) + EtherType (2 B): the 14-byte Layer 2 header.",
        "Payload (46–1,500 B): padded with zeros if shorter than 46 B so total frame is at least 64 B.",
        "FCS (4 B): 32-bit cyclic redundancy check protecting Dst MAC through Payload.",
      ],
    },
    {
      title: "Why 64 bytes minimum and 1,518 bytes maximum?",
      paragraphs: [
        "Classic shared-wire Ethernet (CSMA/CD) needed frames to stay on the wire long enough for the sender to hear a collision from the far end of the cable—setting a 64-byte minimum.",
        "The 1,500-byte payload cap (MTU) balances header efficiency against delay and buffer sizes (14 + 1,500 + 4 = 1,518 B, or 1,522 B with an 802.1Q VLAN tag).",
      ],
    },
    {
      title: "CRC32 detects bursts, does not authenticate",
      paragraphs: [
        "CRC32 reliably catches random electrical noise and burst errors, but an attacker can recompute a valid FCS after tampering. Integrity against attackers requires TLS or MACsec.",
      ],
    },
  ],
  keywords: ["ethernet frame", "ethernet ii", "fcs", "crc32", "ethertype", "preamble sfd", "minimum frame size"],
  related: [
    { path: "/networking/mac-addresses", why: "Understand the 6-byte Destination and Source MAC format inside the header." },
    { path: "/networking/collision-and-broadcast-domains", why: "See why half-duplex collision detection forced the 64-byte minimum frame." },
    { path: "/networking/mac-learning-and-cam-tables", why: "Watch how switches use Dst MAC and Src MAC to forward frames." },
  ],
};
