import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber, thousands } from "../kit";
import { wordRow } from "../networking";

const WEIGHTS = [128, 64, 32, 16, 8, 4, 2, 1];

const toBits = (n: number) => WEIGHTS.map((w) => ((n & w) !== 0 ? 1 : 0));

function bitScene(
  octets: { text: string; tone?: Tone }[],
  weights: { text: string; tone?: Tone }[],
  bits: { text: string; tone?: Tone }[],
  summary?: { text: string; tone?: Tone }[],
): Scene {
  const entities: Entity[] = [
    ...wordRow("oct", [-2, 0], octets),
    ...wordRow("wts", [-2, 1.5], weights),
    ...wordRow("bits", [-2, 3.0], bits),
  ];
  if (summary) entities.push(...wordRow("sum", [-2, 4.5], summary));
  return { entities };
}

const steps: Step[] = [
  {
    title: "An IPv4 address is 32 bits in 4 octets",
    text: "Humans write 192.168.10.25, but routers process 32 bits grouped into four 8-bit octets. Each dotted number simply represents one byte from 0 to 255.",
    scene: bitScene(
      [
        { text: "192", tone: "done" },
        { text: "168", tone: "done" },
        { text: "10", tone: "done" },
        { text: "25", tone: "active" },
      ],
      [
        { text: "11000000", tone: "done" },
        { text: "10101000", tone: "done" },
        { text: "00001010", tone: "done" },
        { text: "00011001", tone: "active" },
      ],
      [
        { text: "8 bits", tone: "base" },
        { text: "8 bits", tone: "base" },
        { text: "8 bits", tone: "base" },
        { text: "8 bits", tone: "base" },
      ],
    ),
    counters: counters({ "Total bits": 32, Octets: "4 x 8 bits" }),
    lines: [0],
  },
  {
    title: "Powers of 2 decode each 8-bit octet",
    text: "From left to right, the 8 bit positions carry weights 128, 64, 32, 16, 8, 4, 2, 1. For 192, turning on 128 and 64 gives 11000000.",
    scene: bitScene(
      [
        { text: "Octet 1 = 192", tone: "done" },
        { text: "128 + 64", tone: "active" },
      ],
      WEIGHTS.map((w) => ({ text: String(w), tone: w >= 64 ? "done" : "base" })),
      toBits(192).map((b) => ({ text: String(b), tone: b ? "active" : "muted" })),
    ),
    counters: counters({ Decimal: 192, Binary: "11000000" }),
    lines: [1],
  },
  {
    title: "Legacy Class A, B, and C fixed splits",
    text: "Early IPv4 fixed the network boundary by the first octet: Class A used /8 (16.7M hosts), Class B used /16 (65,534 hosts), and Class C used /24 (254 hosts).",
    scene: bitScene(
      [
        { text: "Class A /8", tone: "done" },
        { text: "0xxxxxxx", tone: "base" },
        { text: "16.7M hosts", tone: "base" },
      ],
      [
        { text: "Class B /16", tone: "done" },
        { text: "10xxxxxx", tone: "base" },
        { text: "65,534 hosts", tone: "base" },
      ],
      [
        { text: "Class C /24", tone: "active" },
        { text: "110xxxxx", tone: "base" },
        { text: "254 hosts", tone: "active" },
      ],
    ),
    counters: counters({ "Class A": "1-126", "Class B": "128-191", "Class C": "192-223" }),
    lines: [2],
  },
  {
    title: "Why classful masks wasted millions of IPs",
    text: "A campus needing 300 devices overflowed a Class C (/24 = 254 hosts) and was handed an entire Class B (/16 = 65,534 hosts), stranding 65,200+ unused addresses.",
    callout: { kind: "cost", text: "Rigid /8, /16, and /24 boundaries caused severe IPv4 exhaustion in the 1990s." },
    scene: bitScene(
      [
        { text: "Need: 300", tone: "active" },
        { text: "Class C: 254", tone: "active" },
        { text: "Too small!", tone: "active" },
      ],
      [
        { text: "Class B: 65,534", tone: "done" },
        { text: "Used: 300", tone: "done" },
        { text: "Wasted: 65,234", tone: "active" },
      ],
      [{ text: "99.5% idle!", tone: "active" }],
    ),
    counters: counters({ Needed: 300, "Assigned /16": "65,534", Wasted: "65,234" }),
  },
  {
    title: "Bitwise AND splits network vs host bits",
    text: "A subnet mask puts 1s over network bits and 0s over host bits. With /24 (255.255.255.0), bitwise AND keeps the first 24 bits and zeros the last 8.",
    scene: bitScene(
      [
        { text: "IP", tone: "base" },
        { text: "192", tone: "done" },
        { text: "168", tone: "done" },
        { text: "10", tone: "done" },
        { text: "25", tone: "active" },
      ],
      [
        { text: "Mask", tone: "base" },
        { text: "255", tone: "done" },
        { text: "255", tone: "done" },
        { text: "255", tone: "done" },
        { text: "0", tone: "muted" },
      ],
      [
        { text: "Net", tone: "base" },
        { text: "192", tone: "done" },
        { text: "168", tone: "done" },
        { text: "10", tone: "done" },
        { text: "0", tone: "done" },
      ],
    ),
    counters: counters({ Mask: "255.255.255.0", Network: "192.168.10.0" }),
    lines: [3],
  },
  {
    title: "Subtract 2 for network and broadcast ID",
    text: "With h host bits, 2^h combinations exist. All-zeros (.0) identifies the subnet itself and all-ones (.255) is the broadcast address, leaving 2^h - 2 usable host IPs.",
    callout: { kind: "idea", text: "For /24, h = 8, so 2^8 - 2 = 254 usable hosts (.1 through .254)." },
    scene: bitScene(
      [
        { text: "h = 8 bits", tone: "done" },
        { text: "2^8 = 256 total", tone: "base" },
      ],
      [
        { text: ".0 Network", tone: "muted" },
        { text: ".1 .. .254 Usable (254)", tone: "done" },
        { text: ".255 Bcast", tone: "active" },
      ],
      [{ text: "Usable = 2^h - 2", tone: "done" }],
    ),
    counters: counters({ "Host bits (h)": 8, Usable: "254" }),
    lines: [4, 5],
  },
  {
    title: "Watch out for the /31 router exception",
    text: "Strictly applying 2^h - 2 to a /31 (h = 1) gives 2^1 - 2 = 0 hosts. RFC 3021 allows /31 on point-to-point router links with no broadcast address, saving 2 IPs per link.",
    callout: { kind: "watch-out", text: "Do not try /31 on a normal multi-host LAN; only two-ended P2P links support it." },
    scene: bitScene(
      [
        { text: "/31 (h=1)", tone: "active" },
        { text: "2^1 - 2 = 0?", tone: "active" },
      ],
      [
        { text: "RFC 3021", tone: "done" },
        { text: ".0 = R1", tone: "done" },
        { text: ".1 = R2", tone: "done" },
      ],
      [{ text: "No broadcast needed on P2P", tone: "base" }],
    ),
    counters: counters({ "/31 LAN": "0 hosts", "/31 P2P": "2 hosts" }),
  },
  {
    title: "The whole idea",
    text: "IPv4 is 32 bits split by a binary mask into network bits on the left and h host bits on the right. Every normal subnet provides 2^h - 2 usable host addresses.",
    scene: bitScene(
      [
        { text: "Network bits (n)", tone: "done" },
        { text: "Host bits (h = 32 - n)", tone: "active" },
      ],
      [
        { text: "IP & Mask = Net ID", tone: "done" },
        { text: "Usable = 2^h - 2", tone: "done" },
      ],
      [{ text: "32 bits total", tone: "base" }],
    ),
    counters: counters({ Formula: "2^(32 - prefix) - 2" }),
  },
];

function parseIp(raw: string): number[] | string {
  const parts = raw.trim().split(".");
  if (parts.length !== 4) return "Enter 4 octets separated by dots, like 192.168.10.25.";
  const nums: number[] = [];
  for (const p of parts) {
    const n = readNumber(p, "Each octet", 0, 255);
    if (typeof n === "string") return n;
    nums.push(n);
  }
  return nums;
}

export const build: BuildSteps = ({ ip, prefix }) => {
  const octets = parseIp(ip);
  if (typeof octets === "string") return { error: octets };
  const p = readNumber(prefix, "Prefix length", 8, 30);
  if (typeof p === "string") return { error: p };

  const ipInt = (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
  const maskInt = p === 0 ? 0 : ((0xffffffff << (32 - p)) >>> 0);
  const netInt = (ipInt & maskInt) >>> 0;
  const bcastInt = (netInt | (~maskInt >>> 0)) >>> 0;
  const fmt = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join(".");
  const h = 32 - p;
  const usable = 2 ** h - 2;
  const targetOctetIdx = Math.min(3, Math.floor(p / 8));
  const targetVal = octets[targetOctetIdx];
  const maskOctetVal = (maskInt >>> ((3 - targetOctetIdx) * 8)) & 255;

  return {
    steps: [
      {
        title: `Binary breakdown of octet ${targetOctetIdx + 1} (${targetVal})`,
        text: `Octet ${targetOctetIdx + 1} of ${octets.join(".")} is ${targetVal}, written in 8-bit binary using weights 128 down to 1.`,
        scene: bitScene(
          octets.map((v, i) => ({ text: String(v), tone: i === targetOctetIdx ? "active" : "done" })),
          WEIGHTS.map((w) => ({ text: String(w), tone: "base" })),
          toBits(targetVal).map((b) => ({ text: String(b), tone: b ? "active" : "muted" })),
        ),
        counters: counters({ IP: octets.join("."), [`Octet ${targetOctetIdx + 1}`]: toBits(targetVal).join("") }),
        lines: [0, 1],
      },
      {
        title: `Apply /${p} mask (${fmt(maskInt)})`,
        text: `Bitwise AND keeps ${p} network bits and clears ${h} host bits. Network ID is ${fmt(netInt)} and broadcast is ${fmt(bcastInt)}.`,
        scene: bitScene(
          [
            { text: `IP ${octets.join(".")}`, tone: "base" },
            { text: `Mask ${fmt(maskInt)}`, tone: "done" },
          ],
          WEIGHTS.map((w) => ({ text: String(w), tone: "base" })),
          toBits(maskOctetVal).map((b) => ({ text: String(b), tone: b ? "done" : "muted" })),
          [
            { text: `Net ${fmt(netInt)}`, tone: "done" },
            { text: `Bcast ${fmt(bcastInt)}`, tone: "active" },
          ],
        ),
        counters: counters({ Network: fmt(netInt), Broadcast: fmt(bcastInt) }),
        lines: [3, 4],
      },
      {
        title: `Calculate ${thousands(usable)} usable hosts`,
        text: `With h = 32 - ${p} = ${h} host bits, total addresses are 2^${h} = ${thousands(2 ** h)}. Subtracting network and broadcast leaves ${thousands(usable)} hosts.`,
        scene: bitScene(
          [
            { text: `Prefix /${p}`, tone: "done" },
            { text: `h = ${h} bits`, tone: "active" },
          ],
          [
            { text: `Total: ${thousands(2 ** h)}`, tone: "base" },
            { text: `Usable: ${thousands(usable)}`, tone: "done" },
          ],
          [{ text: `${fmt(netInt + 1)} .. ${fmt(bcastInt - 1)}`, tone: "done" }],
        ),
        counters: counters({ "Host bits": h, Usable: thousands(usable) }),
        lines: [5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ipv4-addressing-and-classes",
  title: "IPv4 Binary Octets & Masks",
  seoTitle: "IPv4 Binary Octets, Subnet Masks & 2^h - 2 Hosts",
  description:
    "Decode 32-bit IPv4 addresses into binary octets, see why classful A/B/C masks wasted space, and calculate 2^h - 2 usable hosts with any mask.",
  intro:
    "Every IPv4 address is a 32-bit binary number written as four 8-bit octets. A subnet mask separates network bits from host bits so routers know where the subnet ends and how many usable hosts (2^h - 2) belong inside it.",
  code: [
    "split 32-bit IP into four 8-bit octets",
    "decode octet with 128,64,32,16,8,4,2,1",
    "legacy: A=/8 (16M), B=/16 (65K), C=/24 (254)",
    "network_id = ip & mask",
    "h = 32 - prefix_bits",
    "usable_hosts = (2 ** h) - 2",
  ],
  steps,
  input: [
    { name: "ip", label: "IPv4 address (e.g. 192.168.10.25)", value: "192.168.10.25" },
    { name: "prefix", label: "Mask prefix bits (8 to 30)", value: "24" },
  ],
  questions: [
    {
      after: "Powers of 2 decode each 8-bit octet",
      ask: "Which binary octet equals decimal 192?",
      options: ["10000000", "11000000", "11100000"],
      answer: 1,
      why: "128 + 64 = 192, so the top two bits are 1 and the remaining six bits are 0.",
    },
    {
      after: "Subtract 2 for network and broadcast ID",
      ask: "How many usable host addresses exist in a /28 subnet (4 host bits)?",
      options: ["16", "14", "12"],
      answer: 1,
      why: "2^4 = 16 total addresses, minus 2 for network ID and broadcast ID leaves 14 usable hosts.",
    },
  ],
  notes: [
    {
      title: "Fast binary-to-decimal mask table",
      list: [
        "10000000 = 128 (/25), 11000000 = 192 (/26), 11100000 = 224 (/27)",
        "11110000 = 240 (/28), 11111000 = 248 (/29), 11111100 = 252 (/30)",
      ],
    },
    {
      title: "Why broadcast and network IDs are reserved",
      paragraphs: [
        "The lowest address (all host bits = 0) names the subnet in routing tables, while the highest address (all host bits = 1) delivers packets to every host on the broadcast domain (used by ARP and legacy discovery).",
      ],
    },
    {
      title: "Classful history vs modern routing",
      paragraphs: [
        "Classful addressing ended in 1993 with RFC 1519 (CIDR). Modern routers always pair a route with its prefix length rather than guessing /8, /16, or /24 from the leading bits.",
      ],
    },
  ],
  keywords: [
    "IPv4 binary",
    "octets",
    "subnet mask",
    "Class A B C",
    "usable hosts formula",
    "bitwise AND",
  ],
  related: [
    { path: "/networking/cidr-and-subnetting", why: "Split a /24 cleanly into /25, /26, and /27 blocks along bit boundaries." },
    { path: "/networking/vlsm-subnet-design", why: "Mix different mask sizes in one network without wasting space." },
    { path: "/networking/private-ip-and-loopback", why: "See which IPv4 ranges are reserved for private LANs and loopback." },
  ],
};
