import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places = {
  src: [-9, 3],
  r1: [0, 3],
  dst: [9, 3],
} satisfies Record<string, Place>;

const links: LinkSpec[] = [
  ["src", "r1"],
  ["r1", "dst"],
];

function draw(
  { srcTone, r1Tone, dstTone, props = [] }: { srcTone?: Tone; r1Tone?: Tone; dstTone?: Tone; props?: Entity[] } = {},
): Scene {
  const nodes: NodeSpec[] = [
    { id: "src", piece: "phone", place: places.src, name: "sender", tone: srcTone },
    { id: "r1", piece: "router", place: places.r1, name: "R1 (MTU 1000)", tone: r1Tone },
    { id: "dst", piece: "server", place: places.dst, name: "receiver", tone: dstTone },
  ];
  return topology(nodes, links, props);
}

const fragHeader = (id: string, ipId: number, mf: 0 | 1, offsetUnits: number, dataLen: number, tone: Tone = "done") =>
  headerStack(id, [-4, 11.5], [
    { label: `ID=${ipId}`, tone: "base" },
    { label: `MF=${mf}`, tone: mf === 1 ? "active" : "done" },
    { label: `Off=${offsetUnits} (×8)`, tone },
    { label: `Data ${dataLen}B`, tone },
  ]);

const steps: Step[] = [
  {
    title: "2020-byte packet meets a 1000-byte link",
    text: "The sender transmits 2000 bytes of payload plus a 20-byte IPv4 header (2020B total) with DF=0. At R1, the outgoing link MTU is only 1000 bytes.",
    scene: draw({
      srcTone: "done",
      props: [
        packetAt("orig", "r1", "src", leftOf(places.r1), "2020B DF=0", { tone: "base" }),
        ...headerStack("orig-stk", [-3.5, 11.5], [
          { label: "ID=42", tone: "base" },
          { label: "DF=0 MF=0", tone: "base" },
          { label: "Off=0", tone: "base" },
          { label: "Data 2000B", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "Total size": "2020 B", "Outgoing MTU": "1000 B", "DF flag": 0 }),
    lines: [0],
  },
  {
    title: "Round payload down to a multiple of 8",
    text: "The 13-bit Fragment Offset counts in 8-byte blocks. Subtracting the 20-byte IPv4 header leaves 980 bytes; the largest multiple of 8 is 976 bytes (122 × 8).",
    callout: { kind: "idea", text: "A 13-bit offset (0..8191) times 8 covers up to 65,528 bytes, matching IPv4's 65,535-byte max packet." },
    scene: draw({
      r1Tone: "active",
      props: windowSlots("calc", [-2.5, 11.5], [
        { text: "MTU 1000", tone: "base", height: 0.42 },
        { text: "-20B hdr", tone: "base", height: 0.42 },
        { text: "= 980B", tone: "muted", height: 0.42 },
        { text: "-> 976B (122×8)", tone: "done", height: 0.72, pulse: true },
      ]),
    }),
    counters: counters({ "Available": "980 B", "Max aligned": "976 B", "Offset step": "122 units" }),
    lines: [1],
  },
  {
    title: "Fragment 1: ID=42, MF=1, Offset=0",
    text: "R1 slices bytes 0..975 into Fragment 1 (996B total). It copies ID=42, sets MF=1 (More Fragments follow), and writes Offset=0.",
    scene: draw({
      r1Tone: "done",
      props: [
        packetAt("f1", "dst", "r1", leftOf(places.dst), "F1 (996B)", { tone: "done" }),
        ...fragHeader("f1-stk", 42, 1, 0, 976, "done"),
      ],
    }),
    counters: counters({ Fragment: "1 of 3", "Bytes": "0..975 (976B)", "Total len": "996 B" }),
    lines: [2, 3, 4],
  },
  {
    title: "Fragment 2: ID=42, MF=1, Offset=122",
    text: "The next 976 bytes (976..1951) become Fragment 2. It keeps ID=42 and MF=1, while Offset becomes 976 / 8 = 122.",
    scene: draw({
      r1Tone: "done",
      props: [
        packetAt("f2", "dst", "r1", leftOf(places.dst, 1), "F2 (996B)", { tone: "done" }),
        ...fragHeader("f2-stk", 42, 1, 122, 976, "done"),
      ],
    }),
    counters: counters({ Fragment: "2 of 3", "Bytes": "976..1951", "Offset": "122 (976B)" }),
    lines: [2, 3, 4],
  },
  {
    title: "Fragment 3: ID=42, MF=0, Offset=244",
    text: "The final 48 bytes (1952..1999) form Fragment 3 (68B total). R1 clears MF=0 to signal the end and sets Offset = 1952 / 8 = 244.",
    scene: draw({
      r1Tone: "done",
      dstTone: "done",
      props: [
        packetAt("f3", "dst", "r1", leftOf(places.dst, 2), "F3 (68B)", { tone: "done" }),
        ...fragHeader("f3-stk", 42, 0, 244, 48, "done"),
      ],
    }),
    counters: counters({ Fragment: "3 of 3", "Bytes": "1952..1999", "Offset": "244 (1952B)" }),
    lines: [2, 3, 4],
  },
  {
    title: "Destination reassembles using ID and Offset",
    text: "Intermediate routers never reassemble—even if Fragment 3 arrives before Fragment 2. The receiver groups slices by (SrcIP, ID=42) and writes each at Offset × 8.",
    scene: draw({
      dstTone: "done",
      props: windowSlots("reasm", [-2.5, 11.5], [
        { text: "0..975 (F1)", tone: "done", height: 0.7 },
        { text: "976..1951 (F2)", tone: "done", height: 0.7 },
        { text: "1952..1999 (F3)", tone: "done", height: 0.5 },
        { text: "2000B Complete", tone: "done", height: 0.85 },
      ]),
    }),
    counters: counters({ "Reassembled": "2000 B", "Saw MF=0": "Yes" }),
    lines: [5, 6],
  },
  {
    title: "The hidden cost of losing one slice",
    text: "If just one fragment drops, the receiver's reassembly timer expires and discards all slices—forcing the entire 2000B packet to be resent. Plus, TCP/UDP ports exist only in Fragment 1.",
    callout: { kind: "watch-out", text: "Stateful firewalls and NAT boxes must buffer fragments or match rules only on Fragment 1." },
    scene: draw({
      r1Tone: "active",
      dstTone: "active",
      props: [
        packetAt("drop-f2", "r1", "src", leftOf(places.r1), "F2 lost", { lost: true }),
        ...windowSlots("miss", [-2.5, 11.5], [
          { text: "0..975 (F1)", tone: "done", height: 0.7 },
          { text: "MISSING F2", tone: "active", height: 0.25, pulse: true },
          { text: "1952..1999 (F3)", tone: "done", height: 0.5 },
          { text: "Timeout Drop!", tone: "active", height: 0.42 },
        ]),
      ],
    }),
    counters: counters({ "Lost slice": "F2", Result: "Whole datagram dropped" }),
  },
  {
    title: "The whole idea",
    text: "IPv4 splits oversized DF=0 packets into 8-byte-aligned chunks sharing an Identification number, with MF=1 on all slices except the last and Offset marking byte position ÷ 8. Only the final destination reassembles them.",
    scene: draw({
      srcTone: "done",
      r1Tone: "done",
      dstTone: "done",
      props: fragHeader("end-stk", 42, 0, 244, 48, "done"),
    }),
    counters: counters({ Fragments: 3, "Payload": "2000 B" }),
  },
];

export const build: BuildSteps = ({ payloadBytes, mtuBytes }) => {
  const payload = readNumber(payloadBytes, "Payload bytes", 64, 9000);
  if (typeof payload === "string") return { error: payload };
  const mtu = readNumber(mtuBytes, "Link MTU", 68, 4500);
  if (typeof mtu === "string") return { error: mtu };

  const chunk = Math.floor((mtu - 20) / 8) * 8;
  if (chunk < 8) return { error: "Link MTU must allow at least 8 payload bytes after the 20-byte IPv4 header." };

  const total = payload + 20;
  if (total <= mtu) {
    return {
      steps: [
        {
          title: `Packet (${total}B) fits ${mtu}B MTU`,
          text: `${payload}B payload + 20B IPv4 header = ${total}B, which fits inside the ${mtu}B link MTU without splitting.`,
          scene: draw({
            srcTone: "done",
            props: [
              packetAt("ok", "r1", "src", leftOf(places.r1), `${total}B`, { tone: "done" }),
              ...fragHeader("nofrag", 42, 0, 0, payload, "done"),
            ],
          }),
          counters: counters({ Total: `${total} B`, MTU: `${mtu} B`, Fragments: 1 }),
          lines: [0],
        },
        {
          title: "Delivered unfragmented",
          text: "R1 forwards the single packet intact with MF=0 and Offset=0 straight to the destination.",
          scene: draw({ srcTone: "done", r1Tone: "done", dstTone: "done", props: fragHeader("nofrag2", 42, 0, 0, payload, "done") }),
          counters: counters({ Fragments: 1, "Reassembly": "Not needed" }),
          lines: [5],
        },
      ],
    };
  }

  const frags: { idx: number; offsetBytes: number; len: number; mf: 0 | 1; offsetUnits: number }[] = [];
  for (let off = 0, idx = 1; off < payload; off += chunk, idx++) {
    const len = Math.min(chunk, payload - off);
    const mf: 0 | 1 = off + len < payload ? 1 : 0;
    frags.push({ idx, offsetBytes: off, len, mf, offsetUnits: off / 8 });
  }

  return {
    steps: [
      {
        title: `Split ${payload}B across ${mtu}B MTU`,
        text: `Each fragment fits ${chunk}B payload (largest 8-byte multiple <= ${mtu - 20}B). That produces ${frags.length} fragments.`,
        scene: draw({
          r1Tone: "active",
          props: headerStack("orig", [-3.5, 11.5], [
            { label: "ID=42", tone: "base" },
            { label: "DF=0", tone: "base" },
            { label: `Total ${total}B`, tone: "active" },
            { label: `Max ${chunk}B/frag`, tone: "done" },
          ]),
        }),
        counters: counters({ "Max chunk": `${chunk} B`, Fragments: frags.length }),
        lines: [0, 1],
      },
      ...frags.slice(0, 6).map((f): Step => ({
        title: `Frag ${f.idx}: MF=${f.mf}, Offset=${f.offsetUnits}`,
        text: `Carries ${f.len}B (bytes ${f.offsetBytes}..${f.offsetBytes + f.len - 1}), total ${f.len + 20}B. Offset = ${f.offsetBytes} / 8 = ${f.offsetUnits}.`,
        scene: draw({
          r1Tone: "done",
          dstTone: f.mf === 0 ? "done" : undefined,
          props: [
            packetAt(`f-${f.idx}`, "dst", "r1", leftOf(places.dst), `F${f.idx}`, { tone: "done" }),
            ...fragHeader(`fh-${f.idx}`, 42, f.mf, f.offsetUnits, f.len, "done"),
          ],
        }),
        counters: counters({ Fragment: `${f.idx} of ${frags.length}`, "Total len": `${f.len + 20} B`, Offset: f.offsetUnits }),
        lines: [2, 3, 4],
      })),
      {
        title: `Reassembled ${payload}B at receiver`,
        text: `Destination groups all ${frags.length} slices with ID=42, writes each at Offset × 8, and sees MF=0 to complete ${payload} bytes.`,
        scene: draw({
          dstTone: "done",
          props: windowSlots("done", [-2.5, 11.5], frags.slice(0, 4).map((f) => ({
            text: `F${f.idx}:${f.len}B`,
            tone: "done" as const,
            height: 0.65,
          }))),
        }),
        counters: counters({ Fragments: frags.length, Reassembled: `${payload} B` }),
        lines: [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ip-fragmentation",
  title: "IPv4 Fragmentation & Reassembly",
  seoTitle: "IPv4 Fragmentation: ID, MF Flag & 8-Byte Offset Explained",
  description:
    "Watch IPv4 split oversized packets using Identification, MF flag, and 8-byte Fragment Offsets, then reassemble at the destination host.",
  intro:
    "When an IPv4 packet with DF=0 hits a link smaller than its length, the router slices its payload into 8-byte-aligned fragments. Each slice shares an Identification number, carries an MF flag and an 8-byte Fragment Offset, and is reassembled only by the destination host.",
  code: [
    "if packet_len > next_mtu and DF == 0:",
    "  chunk = floor((next_mtu - 20) / 8) * 8",
    "  for off = 0; off < payload_len; off += chunk:",
    "    mf = (off + chunk < payload_len) ? 1 : 0",
    "    send frag(id, mf, off / 8, payload[off..])",
    "receiver: buffer by (src_ip, id) at off * 8",
    "when byte 0..end filled (mf == 0): deliver up",
  ],
  steps,
  input: [
    { name: "payloadBytes", label: "Original IP payload (bytes)", value: "2000" },
    { name: "mtuBytes", label: "Outgoing link MTU (bytes)", value: "1000" },
  ],
  questions: [
    {
      after: "Round payload down to a multiple of 8",
      ask: "On a 1000-byte MTU link with a 20-byte IPv4 header, why is max fragment payload 976 bytes instead of 980?",
      options: [
        "IPv4 reserves 4 bytes for CRC",
        "Fragment Offset counts in 8-byte blocks, and 976 is the largest multiple of 8 <= 980",
        "Routers always pad headers to 24 bytes",
      ],
      answer: 1,
      why: "980 / 8 = 122.5, which cannot fit in an integer offset; 122 × 8 = 976 bytes.",
    },
    {
      after: "Fragment 2: ID=42, MF=1, Offset=122",
      ask: "Which fragment carries MF=0?",
      options: ["Only the first fragment", "Every fragment except the first", "Only the last fragment"],
      answer: 2,
      why: "MF (More Fragments) stays 1 on every non-final slice and drops to 0 on the very last fragment.",
    },
  ],
  notes: [
    {
      title: "The three IPv4 fragmentation fields",
      list: [
        "Identification (16 bits): identical on every fragment belonging to the same original packet.",
        "Flags (3 bits): bit 1 is DF (Don't Fragment), bit 2 is MF (More Fragments = 1 until the final slice).",
        "Fragment Offset (13 bits): starting byte position divided by 8.",
      ],
    },
    {
      title: "Why modern networks avoid fragmentation",
      list: [
        "Amplified packet loss: losing 1 of 10 fragments ruins the entire datagram.",
        "Middlebox headaches: UDP/TCP port numbers appear only in Fragment 1 (Offset 0).",
        "Security attacks: overlapping fragment offsets once fooled stateless firewalls.",
      ],
    },
    {
      title: "How IPv6 changed this",
      paragraphs: [
        "IPv6 removed fragmentation fields from its fixed 40-byte header entirely. Only the sending host can fragment—using an optional Fragment Extension Header—after Path MTU Discovery reports a smaller link.",
      ],
    },
  ],
  keywords: ["ipv4 fragmentation", "fragment offset", "more fragments", "mf flag", "ip identification", "reassembly", "mtu"],
  related: [
    { path: "/networking/path-mtu-discovery", why: "How DF=1 and ICMP Type 3 Code 4 avoid router fragmentation altogether." },
    { path: "/networking/fiber-copper-and-mtu", why: "Why physical links have maximum frame sizes like 1500 bytes." },
    { path: "/networking/udp", why: "Why large UDP datagrams trigger IP fragmentation more often than TCP." },
  ],
};
