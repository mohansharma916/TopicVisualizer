import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber, thousands } from "../kit";
import { headerStack, leftOf, message, packetAt, topology, type Place } from "../networking";

const places = {
  src: [-8, 3] satisfies Place,
  sw: [0, 3] satisfies Place,
  dst: [8, 3] satisfies Place,
};

function drawLink({
  srcTone,
  swTone,
  dstTone,
  swDown,
  swPulse,
  dashed,
  flow,
  stack,
  msg,
}: {
  srcTone?: Tone;
  swTone?: Tone;
  dstTone?: Tone;
  swDown?: boolean;
  swPulse?: boolean;
  dashed?: boolean;
  flow?: number;
  stack: { label: string; tone?: Tone; height?: number }[];
  msg?: Entity[];
}): Scene {
  return topology(
    [
      { id: "src", piece: "server", place: places.src, name: "sender", tone: srcTone },
      { id: "sw", piece: "router", place: places.sw, name: "switch", tone: swTone, down: swDown, pulse: swPulse },
      { id: "dst", piece: "server", place: places.dst, name: "receiver", tone: dstTone },
    ],
    [
      ["src", "sw", { tone: srcTone ?? "base", dashed, flow }],
      ["sw", "dst", { tone: dstTone ?? "base", dashed, flow }],
    ],
    [
      ...(msg ?? []),
      ...headerStack("frame", [-5.5, 11.5], stack),
    ],
  );
}

const steps: Step[] = [
  {
    title: "Copper attenuation caps runs at 100 m",
    text: "Cat6a twisted-pair copper pushes 10 Gbps as electrical voltage pulses. Resistance and alien crosstalk weaken (attenuate) the signal, capping reliable runs at 100 meters.",
    scene: drawLink({
      srcTone: "done",
      swTone: "active",
      dstTone: "muted",
      swPulse: true,
      flow: 1,
      stack: [
        { label: "Cat6a", tone: "done" },
        { label: "100m max", tone: "active" },
        { label: "Attenuation", tone: "active" },
      ],
      msg: [message("sig", "sw", leftOf(places.sw), { text: "weak", from: "src", tone: "active" })],
    }),
    counters: counters({ Medium: "Cat6a Copper", "Max reach": "100 m" }),
    lines: [0],
  },
  {
    title: "Multi-mode fiber spans data center halls",
    text: "Multi-mode fiber (MMF) shines 850 nm light down a wide 50 um glass core. Light rays bounce along multiple paths (modal dispersion), smearing pulses past 100–400 m.",
    scene: drawLink({
      srcTone: "done",
      swTone: "done",
      dstTone: "done",
      flow: 2,
      stack: [
        { label: "OM4 MMF", tone: "done" },
        { label: "50um core", tone: "base" },
        { label: "850nm LED", tone: "done" },
        { label: "100-400m", tone: "base" },
      ],
      msg: [message("mmf", "dst", [6.2, 3], { text: "100G", from: "src", tone: "done" })],
    }),
    counters: counters({ Core: "50 um (MMF)", Reach: "100–400 m" }),
    lines: [1],
  },
  {
    title: "Single-mode fiber reaches tens of km",
    text: "Single-mode fiber (SMF) narrows the core to 9 um and uses a 1310/1550 nm laser so light follows one straight path. Low loss reaches 10 to 80+ km.",
    scene: drawLink({
      srcTone: "done",
      swTone: "done",
      dstTone: "done",
      dashed: true,
      flow: 3,
      stack: [
        { label: "OS2 SMF", tone: "done" },
        { label: "9um core", tone: "done" },
        { label: "1310nm Laser", tone: "done" },
        { label: "10-80km", tone: "done" },
      ],
      msg: [message("smf", "dst", [6.2, 3], { text: "Laser", from: "src", tone: "done" })],
    }),
    counters: counters({ Core: "9 um (SMF)", Reach: "10–80 km" }),
    lines: [2],
  },
  {
    title: "Standard 1500-byte MTU repeats headers",
    text: "Classic Ethernet sets Maximum Transmission Unit (MTU) to 1500 bytes. Sending 9000 bytes takes 6 frames, paying 66 bytes of Ethernet + IP + TCP overhead on each frame.",
    scene: drawLink({
      srcTone: "done",
      swTone: "base",
      dstTone: "done",
      flow: 1,
      stack: [
        { label: "L2 26B", tone: "active" },
        { label: "IP 20B", tone: "active" },
        { label: "TCP 20B", tone: "active" },
        { label: "1460B x6", tone: "base" },
      ],
    }),
    counters: counters({ MTU: "1,500 B", "Frames / 9KB": "6 frames" }),
    lines: [3],
  },
  {
    title: "Jumbo frames pack 9000 bytes in one shot",
    text: "Raising MTU to 9000 bytes puts ~8,960 bytes of TCP payload into one frame. Header tax drops from 4.4% to 0.7%, and receiver CPU interrupts drop 6x.",
    callout: { kind: "idea", text: "Storage (iSCSI/NFS) and GPU clusters love 9000-byte MTU for higher line efficiency." },
    scene: drawLink({
      srcTone: "done",
      swTone: "done",
      dstTone: "done",
      flow: 3,
      stack: [
        { label: "L2 26B", tone: "base" },
        { label: "IP 20B", tone: "base" },
        { label: "TCP 20B", tone: "base" },
        { label: "8960B Payload", tone: "done", height: 0.75 },
      ],
      msg: [message("jumbo", "dst", [6.2, 3], { text: "9000B", from: "src", tone: "done" })],
    }),
    counters: counters({ MTU: "9,000 B", "Header tax": "0.7%" }),
    lines: [4],
  },
  {
    title: "One 1500-byte switch breaks jumbo frames",
    text: "Every NIC and switch port in the VLAN must allow 9000 bytes. If the middle switch defaults to 1500-byte MTU, it silently drops jumbo frames—a black hole.",
    callout: { kind: "watch-out", text: "Never enable jumbo frames unless you verify MTU end-to-end across every hop." },
    scene: drawLink({
      srcTone: "done",
      swTone: "active",
      swDown: true,
      swPulse: true,
      dstTone: "muted",
      stack: [
        { label: "L2 26B", tone: "base" },
        { label: "9000B Frame", tone: "active" },
        { label: "Sw MTU 1500!", tone: "active" },
        { label: "DROPPED", tone: "active" },
      ],
      msg: [packetAt("drop", "sw", "src", leftOf(places.sw), "Drop", { lost: true })],
    }),
    counters: counters({ "Sent MTU": "9,000 B", "Switch MTU": "1,500 B" }),
    lines: [5],
  },
  {
    title: "Jumbo cost: larger losses on noisy links",
    text: "A 9000-byte frame takes 6x longer to serialize, adding jitter for tiny voice packets, and a single bit flip forces retransmitting 6x more bytes.",
    callout: { kind: "cost", text: "Keep 1500 B on WAN/internet links; save 9000 B for clean, dedicated LANs." },
    scene: drawLink({
      srcTone: "active",
      swTone: "base",
      dstTone: "active",
      stack: [
        { label: "1 bit flip", tone: "active" },
        { label: "9000B lost", tone: "active" },
        { label: "6x retransmit", tone: "base" },
      ],
    }),
    counters: counters({ "1500B delay": "1.2 us @10G", "9000B delay": "7.2 us @10G" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Choose copper under 100 m, MMF inside data centers, and single-mode fiber for kilometers. Enable 9000-byte jumbo frames only when every switch and host agrees end-to-end.",
    scene: drawLink({
      srcTone: "done",
      swTone: "done",
      dstTone: "done",
      flow: 2,
      stack: [
        { label: "Cu <=100m", tone: "base" },
        { label: "MMF <=400m", tone: "done" },
        { label: "SMF 80km", tone: "done" },
        { label: "MTU Match", tone: "done" },
      ],
    }),
    counters: counters({ Rule: "Match link & MTU" }),
  },
];

export const build: BuildSteps = ({ mtu, payload }) => {
  const mtuVal = readNumber(mtu, "MTU", 576, 9000);
  if (typeof mtuVal === "string") return { error: mtuVal };
  const kb = readNumber(payload, "Transfer size (KB)", 1, 64);
  if (typeof kb === "string") return { error: kb };

  const bytes = kb * 1024;
  const mss = mtuVal - 40;
  const frames = Math.ceil(bytes / mss);
  const headerBytes = frames * 66;
  const overheadPct = ((headerBytes / (bytes + headerBytes)) * 100).toFixed(1);
  const isJumbo = mtuVal > 1500;

  return {
    steps: [
      {
        title: `Split ${kb} KB across ${mtuVal}-byte MTU`,
        text: `Subtracting 20B IP and 20B TCP leaves ${thousands(mss)} payload bytes per frame. Transferring ${thousands(bytes)} bytes requires ${frames} frames.`,
        scene: drawLink({
          srcTone: "done",
          swTone: "done",
          dstTone: "done",
          flow: isJumbo ? 3 : 1,
          stack: [
            { label: "L2 26B", tone: "base" },
            { label: "IP+TCP 40B", tone: "base" },
            { label: `${mss}B x${frames}`, tone: "done" },
          ],
        }),
        counters: counters({ MSS: `${mss} B`, Frames: frames }),
        lines: [3, 4],
      },
      {
        title: `Header overhead is ${overheadPct}%`,
        text: `Across ${frames} frames, Ethernet (26B incl. preamble/FCS) plus IP+TCP (40B) add ${thousands(headerBytes)} bytes of framing overhead (${overheadPct}% of wire bytes).`,
        scene: drawLink({
          srcTone: "done",
          swTone: "done",
          dstTone: "done",
          stack: [
            { label: `${frames} frames`, tone: "done" },
            { label: `${headerBytes}B hdr`, tone: isJumbo ? "done" : "active" },
            { label: `${overheadPct}% tax`, tone: isJumbo ? "done" : "active" },
          ],
        }),
        counters: counters({ "Header bytes": thousands(headerBytes), Overhead: `${overheadPct}%` }),
        lines: [4],
      },
      {
        title: isJumbo ? "Verify 9000B path end-to-end" : "Safe across any standard Ethernet",
        text: isJumbo
          ? `Because ${mtuVal} > 1500, every switch port on the path must support jumbo frames, otherwise packets silently drop.`
          : `At ${mtuVal} <= 1500 bytes, every standard Ethernet switch and internet link accepts the frames without drops.`,
        scene: drawLink({
          srcTone: "done",
          swTone: isJumbo ? "active" : "done",
          swPulse: isJumbo,
          dstTone: "done",
          stack: [
            { label: `MTU ${mtuVal}`, tone: isJumbo ? "active" : "done" },
            { label: isJumbo ? "Check hops" : "Path safe", tone: isJumbo ? "active" : "done" },
          ],
        }),
        counters: counters({ MTU: `${mtuVal} B`, Path: isJumbo ? "Needs jumbo L2" : "Universal" }),
        lines: [5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "fiber-copper-and-mtu",
  title: "Copper, Fiber Optics & Jumbo MTU",
  seoTitle: "Copper vs Fiber Optics & 9000-Byte Jumbo MTU Explained",
  description:
    "Compare copper attenuation, multi-mode vs single-mode fiber distance, and how 9000-byte jumbo frames cut overhead vs standard 1500-byte Ethernet MTU.",
  intro:
    "Physical links trade distance, cost, and signal attenuation across copper, multi-mode fiber, and single-mode fiber. Above the physical wire, Ethernet MTU controls how many bytes ride per frame—1500 bytes everywhere, or 9000-byte jumbo frames on tuned LANs.",
  code: [
    "copper (Cat6a): 10 Gbps up to 100 m",
    "MMF (50um, 850nm): 10-100G up to ~400 m",
    "SMF (9um, 1310nm): 10-400G up to 80 km",
    "mtu = 1500 -> 6 frames per 9000 B",
    "mtu = 9000 -> 1 frame, 6x fewer IRQs",
    "if any hop MTU < frame -> silent drop",
  ],
  steps,
  input: [
    { name: "mtu", label: "MTU in bytes (576 to 9000)", value: "9000" },
    { name: "payload", label: "Transfer size in KB (1 to 64)", value: "18" },
  ],
  questions: [
    {
      after: "Single-mode fiber reaches tens of km",
      ask: "You must link two data centers 15 km apart at 100 Gbps. Which physical cable works?",
      options: ["Cat6a copper", "OM4 multi-mode fiber", "OS2 single-mode fiber"],
      answer: 2,
      why: "Single-mode fiber's 9 um core avoids modal dispersion and carries laser light over tens of kilometers.",
    },
    {
      after: "One 1500-byte switch breaks jumbo frames",
      ask: "You set 9000-byte MTU on two servers, but leave a middle top-of-rack switch at 1500 bytes. What happens to large transfers?",
      options: [
        "The switch fragments the L2 frame into six 1500B frames",
        "Large frames are silently dropped by the switch",
        "Both servers auto-negotiate down to 1500B instantly",
      ],
      answer: 1,
      why: "Ethernet switches do not fragment Layer 2 frames; oversized frames exceeding a port's MTU are dropped as giants.",
    },
  ],
  notes: [
    {
      title: "Quick medium comparison",
      list: [
        "Cat6 / Cat6a Copper: cheap RJ-45, PoE capable, 1–10 Gbps up to 100 m; vulnerable to EMI.",
        "Multi-Mode Fiber (OM3/OM4/OM5, aqua jacket): cheaper 850 nm optics, 100–400 m inside data halls.",
        "Single-Mode Fiber (OS2, yellow jacket): 1310/1550 nm lasers, 10–80+ km across campuses and cities.",
      ],
    },
    {
      title: "Why MTU is 1500 vs 9000 (and 1500 + VLANs)",
      paragraphs: [
        "1500 bytes is the standard Layer 3 IP MTU. Adding an 802.1Q VLAN tag (4 B) or VXLAN tunnel (50 B) requires raising the underlying switch port MTU (for example to 1550 or 9000+) so encapsulated packets are not dropped.",
      ],
    },
    {
      title: "Testing path MTU safely",
      paragraphs: [
        "Test whether jumbo frames actually pass end-to-end with ping's Don't Fragment flag before enabling them in production: `ping -M do -s 8972 <host>` on Linux (8972 + 28B IP/ICMP = 9000 B).",
      ],
    },
  ],
  keywords: [
    "single mode vs multi mode fiber",
    "copper attenuation",
    "jumbo frames",
    "MTU 1500 vs 9000",
    "OS2 OM4",
    "Ethernet frame overhead",
  ],
  related: [
    { path: "/networking/ethernet-frames", why: "Inspect the Ethernet header, preamble, and FCS around the MTU payload." },
    { path: "/networking/path-mtu-discovery", why: "See how Layer 3 discovers smaller MTUs across routers." },
    { path: "/networking/mtu-black-hole-debugging", why: "Debug silent hangs caused by mismatched MTU and blocked ICMP." },
  ],
};
