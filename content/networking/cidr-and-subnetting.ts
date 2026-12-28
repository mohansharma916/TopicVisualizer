import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { windowSlots, wordRow } from "../networking";

function cidrScene(
  header: { text: string; tone?: Tone }[],
  slots: { text: string; tone?: Tone; height?: number; pulse?: boolean }[],
): Scene {
  return {
    entities: [
      ...wordRow("hdr", [-3.5, 8.2], header),
      ...windowSlots("blk", [-5.5, 11.5], slots),
    ],
  };
}

const steps: Step[] = [
  {
    title: "CIDR replaces rigid classes with /prefix",
    text: "Classless Inter-Domain Routing (RFC 4632) writes the exact network bit length after a slash, such as 192.168.1.0/24, freeing networks from fixed /8, /16, and /24 boxes.",
    scene: cidrScene(
      [
        { text: "192.168.1.0", tone: "done" },
        { text: "/24", tone: "active" },
        { text: "24 net bits", tone: "base" },
      ],
      [
        { text: ".0 .. .255", tone: "done", height: 0.78 },
        { text: "256 IPs", tone: "base", height: 0.65 },
        { text: "254 hosts", tone: "done", height: 0.78 },
      ],
    ),
    counters: counters({ Prefix: "/24", Mask: "255.255.255.0" }),
    lines: [0],
  },
  {
    title: "A /24 block holds 256 addresses",
    text: "Start with one /24 block: 192.168.1.0 through .255. All 8 bits of the last octet belong to hosts, giving one contiguous bar of 256 addresses.",
    scene: cidrScene(
      [{ text: "192.168.1.0/24 (1 block)", tone: "done" }],
      [
        { text: ".0-.63", tone: "done", height: 0.75 },
        { text: ".64-.127", tone: "done", height: 0.75 },
        { text: ".128-.191", tone: "done", height: 0.75 },
        { text: ".192-.255", tone: "done", height: 0.75 },
      ],
    ),
    counters: counters({ Subnets: 1, "Block size": 256, Usable: 254 }),
    lines: [1],
  },
  {
    title: "Borrow 1 bit: split /24 into two /25s",
    text: "Borrowing the 128-weight bit changes /24 to /25 (mask .128). The bar splits cleanly in half: .0–.127 and .128–.255, with 126 usable hosts in each.",
    scene: cidrScene(
      [
        { text: "/25", tone: "active" },
        { text: "255.255.255.128", tone: "base" },
        { text: "step 128", tone: "done" },
      ],
      [
        { text: ".0 /25", tone: "done", height: 0.8 },
        { text: ".1-.126", tone: "base", height: 0.5 },
        { text: ".128 /25", tone: "active", height: 0.8 },
        { text: ".129-.254", tone: "base", height: 0.5 },
      ],
    ),
    counters: counters({ Subnets: 2, "Block size": 128, Usable: "126 each" }),
    lines: [2, 3],
  },
  {
    title: "Borrow 2 bits: four /26 blocks of 64",
    text: "Borrowing 2 bits (128 + 64 = .192) produces 2^2 = 4 subnets stepping by 64: .0, .64, .128, and .192. Each /26 provides 62 usable host addresses.",
    scene: cidrScene(
      [
        { text: "/26", tone: "active" },
        { text: "255.255.255.192", tone: "base" },
        { text: "step 64", tone: "done" },
      ],
      [
        { text: ".0 /26", tone: "done", height: 0.78 },
        { text: ".64 /26", tone: "done", height: 0.78 },
        { text: ".128 /26", tone: "active", height: 0.78 },
        { text: ".192 /26", tone: "done", height: 0.78 },
      ],
    ),
    counters: counters({ Subnets: 4, "Block size": 64, Usable: "62 each" }),
    lines: [2, 3, 4],
  },
  {
    title: "Borrow 3 bits: eight /27 blocks of 32",
    text: "Borrowing 3 bits (.224) creates 2^3 = 8 subnets of 32 addresses (.0, .32, .64, .96, .128, .160, .192, .224), giving 30 usable hosts per subnet.",
    scene: cidrScene(
      [
        { text: "/27", tone: "active" },
        { text: "255.255.255.224", tone: "base" },
        { text: "step 32", tone: "done" },
      ],
      [0, 32, 64, 96, 128, 160, 192, 224].map((start, i) => ({
        text: `.${start}`,
        tone: i === 2 ? "active" : "done",
        height: i === 2 ? 0.85 : 0.65,
      })),
    ),
    counters: counters({ Subnets: 8, "Block size": 32, Usable: "30 each" }),
    lines: [2, 3, 4],
  },
  {
    title: "The magic number shortcut: 256 - mask",
    text: "Find any subnet step size instantly: subtract the interesting mask octet from 256. For /27 (mask 224), 256 - 224 = 32, so subnets begin every 32 addresses.",
    callout: { kind: "idea", text: "Equivalently, the block size equals 2^(32 - prefix) = the lowest 1-bit's weight." },
    scene: cidrScene(
      [
        { text: "256 - 224 = 32", tone: "done" },
        { text: "2^5 = 32", tone: "active" },
      ],
      [
        { text: "Net .64", tone: "base", height: 0.55 },
        { text: ".65-.94", tone: "done", height: 0.8 },
        { text: "Bcast .95", tone: "active", height: 0.55 },
        { text: "Next .96", tone: "base", height: 0.55 },
      ],
    ),
    counters: counters({ "Magic step": 32, "Block #3": ".64–.95" }),
    lines: [2, 3],
  },
  {
    title: "Misaligned ranges cannot be one CIDR",
    text: "Addresses .32 to .95 contain 64 IPs, yet 32 is not a multiple of 64. Because binary boundaries fall at 0, 64, 128, 192, .32–.95 takes two /27 blocks, never one /26.",
    callout: { kind: "watch-out", text: "A /k subnet's start address must always be divisible by its block size." },
    scene: cidrScene(
      [
        { text: ".32 .. .95", tone: "active" },
        { text: "not /26!", tone: "active" },
      ],
      [
        { text: ".0 /27", tone: "muted", height: 0.45 },
        { text: ".32 /27", tone: "active", height: 0.82, pulse: true },
        { text: ".64 /27", tone: "active", height: 0.82, pulse: true },
        { text: ".96 /27", tone: "muted", height: 0.45 },
      ],
    ),
    counters: counters({ ".32 mod 64": "32 (bad)", "Valid": "2x /27" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Each borrowed prefix bit doubles the subnet count and halves the block size. Valid CIDR blocks align strictly on multiples of 2^(32 - prefix).",
    scene: cidrScene(
      [
        { text: "/24 -> 256", tone: "base" },
        { text: "/25 -> 128", tone: "done" },
        { text: "/26 -> 64", tone: "done" },
        { text: "/27 -> 32", tone: "active" },
      ],
      [
        { text: "Aligned", tone: "done", height: 0.78 },
        { text: "Binary", tone: "done", height: 0.78 },
        { text: "Power of 2", tone: "done", height: 0.78 },
      ],
    ),
    counters: counters({ Rule: "start % size == 0" }),
  },
];

export const build: BuildSteps = ({ base, prefix }) => {
  const parts = base.trim().split(".");
  if (parts.length !== 4) return { error: "Enter a base /24 address like 192.168.10.0." };
  const octs: number[] = [];
  for (const part of parts) {
    const n = readNumber(part, "Each octet", 0, 255);
    if (typeof n === "string") return { error: n };
    octs.push(n);
  }
  const p = readNumber(prefix, "Target prefix", 25, 28);
  if (typeof p === "string") return { error: p };

  const netPrefix = `${octs[0]}.${octs[1]}.${octs[2]}`;
  const count = 2 ** (p - 24);
  const size = 2 ** (32 - p);
  const usable = size - 2;
  const lastMask = 256 - size;
  const shown = Math.min(count, 8);
  const blocks = Array.from({ length: shown }, (_, i) => i * size);

  return {
    steps: [
      {
        title: `Split ${netPrefix}.0/24 into ${count} /${p} blocks`,
        text: `Borrowing ${p - 24} bit${p - 24 > 1 ? "s" : ""} sets mask 255.255.255.${lastMask}. Block size is 256 - ${lastMask} = ${size} addresses.`,
        scene: cidrScene(
          [
            { text: `${netPrefix}.0/24`, tone: "base" },
            { text: `-> /${p}`, tone: "active" },
            { text: `step ${size}`, tone: "done" },
          ],
          blocks.map((start, i) => ({
            text: `.${start}`,
            tone: i === 0 ? "active" : "done",
            height: i === 0 ? 0.82 : 0.65,
          })),
        ),
        counters: counters({ Subnets: count, "Block size": size, Mask: `255.255.255.${lastMask}` }),
        lines: [2, 3],
      },
      {
        title: `First ${shown} subnet boundaries`,
        text: `Subnets start cleanly at ${blocks.slice(0, 4).map((s) => `.${s}`).join(", ")}${count > 4 ? "..." : ""}. Every block holds ${usable} usable hosts.`,
        scene: cidrScene(
          [
            { text: `${usable} hosts each`, tone: "done" },
            { text: `Showing ${shown}/${count}`, tone: "base" },
          ],
          blocks.map((start) => ({
            text: `.${start}-${start + size - 1}`,
            tone: "done",
            height: 0.72,
          })),
        ),
        counters: counters({ "First block": `${netPrefix}.0/${p}`, Usable: `${usable} each` }),
        lines: [4, 5],
      },
      {
        title: `Inspect subnet #1: ${netPrefix}.0/${p}`,
        text: `Subnet #1 uses .0 as network ID, .1 to .${size - 2} for ${usable} hosts, and .${size - 1} for broadcast. Subnet #2 starts at .${size}.`,
        scene: cidrScene(
          [{ text: `${netPrefix}.0/${p}`, tone: "done" }],
          [
            { text: "Net .0", tone: "muted", height: 0.5 },
            { text: `.1..${size - 2}`, tone: "done", height: 0.82 },
            { text: `Bcast .${size - 1}`, tone: "active", height: 0.5 },
            { text: `Next .${size}`, tone: "base", height: 0.65 },
          ],
        ),
        counters: counters({ Network: `${netPrefix}.0`, Broadcast: `${netPrefix}.${size - 1}` }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "cidr-and-subnetting",
  title: "CIDR Notation & Subnetting",
  seoTitle: "CIDR Subnetting: Split /24 into /25, /26, and /27 Blocks",
  description:
    "Watch a /24 network split along binary bit boundaries into /25, /26, and /27 subnets, and learn the magic-number shortcut to avoid misaligned ranges.",
  intro:
    "CIDR notation replaces rigid address classes with a flexible slash prefix like /25, /26, or /27. Each borrowed host bit doubles the number of subnets and cuts each subnet's size in half along strict power-of-two boundaries.",
  code: [
    "cidr = base_ip / prefix_bits",
    "start with /24 -> 256 addresses",
    "borrowed = new_prefix - 24",
    "subnet_count = 2 ** borrowed",
    "block_size = 256 / subnet_count",
    "require: start_address % block_size == 0",
  ],
  steps,
  input: [
    { name: "base", label: "Base /24 IP (e.g. 192.168.10.0)", value: "192.168.10.0" },
    { name: "prefix", label: "Target prefix (25 to 28)", value: "26" },
  ],
  questions: [
    {
      after: "Borrow 2 bits: four /26 blocks of 64",
      ask: "You split 192.168.1.0/24 into /26 subnets. What is the network address of the third subnet?",
      options: ["192.168.1.64", "192.168.1.128", "192.168.1.192"],
      answer: 1,
      why: "/26 blocks step by 64: #1 is .0, #2 is .64, #3 is .128, and #4 is .192.",
    },
    {
      after: "Misaligned ranges cannot be one CIDR",
      ask: "Can the 32-address range 10.0.0.16 to 10.0.0.47 be written as a single /27 CIDR block?",
      options: ["Yes, 47 - 16 + 1 = 32", "No, 16 is not divisible by 32", "Yes, with mask 255.255.255.224"],
      answer: 1,
      why: "A /27 block has size 32, so valid /27 blocks must start at multiples of 32 (.0, .32, .64...), never .16.",
    },
  ],
  notes: [
    {
      title: "Quick /24 subnet cheat sheet",
      list: [
        "/25 (255.255.255.128): 2 subnets, 128 IPs, 126 usable each.",
        "/26 (255.255.255.192): 4 subnets, 64 IPs, 62 usable each.",
        "/27 (255.255.255.224): 8 subnets, 32 IPs, 30 usable each.",
        "/28 (255.255.255.240): 16 subnets, 16 IPs, 14 usable each.",
      ],
    },
    {
      title: "Route aggregation (supernetting)",
      paragraphs: [
        "CIDR works in reverse too: two aligned contiguous blocks like 192.168.0.0/24 and 192.168.1.0/24 collapse into one 192.168.0.0/23 route, shrinking global BGP tables.",
      ],
    },
    {
      title: "Always check alignment first",
      paragraphs: [
        "If an engineering team asks for a block starting at .16 of size 32, they actually span two /28s (.16–.31 and .32–.47), not one /27.",
      ],
    },
  ],
  keywords: [
    "CIDR notation",
    "subnetting",
    "/25 /26 /27",
    "magic number 256",
    "bit boundary",
    "supernetting",
  ],
  related: [
    { path: "/networking/ipv4-addressing-and-classes", why: "Review binary octets and the 2^h - 2 usable host rule." },
    { path: "/networking/vlsm-subnet-design", why: "Mix /25, /28, and /30 subnets inside a single /24 block." },
    { path: "/networking/longest-prefix-match", why: "See how routers pick between overlapping CIDR prefixes." },
  ],
};
