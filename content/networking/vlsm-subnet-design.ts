import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { windowSlots, wordRow } from "../networking";

function vlsmScene(
  plan: { text: string; tone?: Tone }[],
  slots: { text: string; tone?: Tone; height?: number; pulse?: boolean }[],
): Scene {
  return {
    entities: [
      ...wordRow("plan", [-3.5, 8.2], plan),
      ...windowSlots("pool", [-5.5, 11.5], slots),
    ],
  };
}

const steps: Step[] = [
  {
    title: "Fixed subnetting wastes huge blocks",
    text: "A branch needs 100 LAN hosts, 10 DMZ servers, and a 2-router link. Fixed /25 subnets would need 3 x 128 = 384 IPs—more than an entire /24 holds!",
    scene: vlsmScene(
      [
        { text: "LAN: 100", tone: "done" },
        { text: "DMZ: 10", tone: "base" },
        { text: "P2P: 2", tone: "base" },
      ],
      [
        { text: "LAN /25", tone: "done", height: 0.8 },
        { text: "DMZ /25!", tone: "active", height: 0.8, pulse: true },
        { text: "P2P /25!", tone: "active", height: 0.8, pulse: true },
      ],
    ),
    counters: counters({ Needed: "112 IPs", "Fixed /25s": "384 IPs (overflow!)" }),
  },
  {
    title: "VLSM fits all three inside one /24",
    text: "Variable-Length Subnet Masking (VLSM) cuts different-sized subnets from the same /24 pool. Each team gets the smallest power-of-two block that fits its hosts.",
    scene: vlsmScene(
      [{ text: "10.1.0.0/24 (256 IPs)", tone: "done" }],
      [
        { text: "LAN /25", tone: "done", height: 0.82 },
        { text: "DMZ /28", tone: "done", height: 0.65 },
        { text: "P2P /30", tone: "done", height: 0.5 },
        { text: "Free 108", tone: "base", height: 0.72 },
      ],
    ),
    counters: counters({ Used: "148 / 256", Saved: "108 IPs free" }),
    lines: [0, 1],
  },
  {
    title: "Rule 1: allocate the largest subnet first",
    text: "Sort requirements descending: 100 hosts first. Since 2^6 - 2 = 62 is too small, pick h = 7 (2^7 - 2 = 126). A /25 takes .0 through .127.",
    scene: vlsmScene(
      [
        { text: "1st: LAN (100)", tone: "active" },
        { text: "-> /25 (126 usable)", tone: "done" },
      ],
      [
        { text: ".0-.127", tone: "done", height: 0.85 },
        { text: ".128-.255", tone: "base", height: 0.55 },
      ],
    ),
    counters: counters({ LAN: "10.1.0.0/25", Range: ".0–.127" }),
    lines: [1, 2],
  },
  {
    title: "Next, carve /28 for the 10-host DMZ",
    text: "From free .128–.255, 10 DMZ hosts need h = 4 bits (2^4 - 2 = 14 usable). A /28 block (size 16) aligns cleanly at .128 through .143.",
    scene: vlsmScene(
      [
        { text: "2nd: DMZ (10)", tone: "active" },
        { text: "-> /28 (14 usable)", tone: "done" },
      ],
      [
        { text: "LAN /25", tone: "base", height: 0.78 },
        { text: ".128-.143", tone: "done", height: 0.85 },
        { text: ".144-.255", tone: "base", height: 0.52 },
      ],
    ),
    counters: counters({ DMZ: "10.1.0.128/28", Range: ".128–.143" }),
    lines: [2, 3],
  },
  {
    title: "Carve /30 for the 2-router P2P link",
    text: "A router-to-router link needs just 2 host IPs, so h = 2 (2^2 - 2 = 2). The /30 (255.255.255.252) takes .144–.147: .144 net, .145 R1, .146 R2, .147 bcast.",
    scene: vlsmScene(
      [
        { text: "3rd: P2P (2)", tone: "active" },
        { text: "-> /30 (2 usable)", tone: "done" },
      ],
      [
        { text: "LAN /25", tone: "base", height: 0.78 },
        { text: "DMZ /28", tone: "base", height: 0.65 },
        { text: ".144-.147", tone: "done", height: 0.85 },
        { text: "Free 108", tone: "base", height: 0.55 },
      ],
    ),
    counters: counters({ P2P: "10.1.0.144/30", Mask: ".252" }),
    lines: [3, 4],
  },
  {
    title: "Unused space stays clean for growth",
    text: "Addresses .148–.255 (108 IPs) stay unallocated in valid CIDR chunks—such as a /26 (.192–.255) and a /27 (.160–.191)—ready for future VLANs.",
    callout: { kind: "idea", text: "Always leave headroom inside dynamic subnets like LANs before locking prefixes." },
    scene: vlsmScene(
      [{ text: "108 IPs preserved", tone: "done" }],
      [
        { text: "LAN .0/25", tone: "base", height: 0.78 },
        { text: "DMZ .128/28", tone: "base", height: 0.65 },
        { text: "P2P .144/30", tone: "base", height: 0.5 },
        { text: ".160/27", tone: "done", height: 0.7 },
        { text: ".192/26", tone: "done", height: 0.75 },
      ],
    ),
    counters: counters({ Allocated: "148 IPs", Remaining: "108 IPs" }),
    lines: [5],
  },
  {
    title: "Wrong order fragments the address pool",
    text: "Allocating the /30 at .0–.3 first ruins the entire .0–.127 half for a /25! The LAN gets pushed to .128, stranding .4–.127 in fragmented pieces.",
    callout: { kind: "watch-out", text: "Allocating small blocks first breaks power-of-two alignment for big blocks." },
    scene: vlsmScene(
      [
        { text: "Bad order: /30 first!", tone: "active" },
        { text: ".4-.127 stranded", tone: "active" },
      ],
      [
        { text: "P2P .0/30", tone: "active", height: 0.55, pulse: true },
        { text: "Gap 124!", tone: "active", height: 0.45, pulse: true },
        { text: "LAN .128/25", tone: "base", height: 0.8 },
      ],
    ),
    counters: counters({ "Blocked": ".0–.127 /25", "Fragmented": "124 IPs" }),
    lines: [1],
  },
  {
    title: "The whole idea",
    text: "Sort subnet sizes largest-first, choose the smallest prefix where 2^h - 2 >= hosts, and pack aligned blocks sequentially so zero address space is wasted.",
    scene: vlsmScene(
      [
        { text: "1. Sort desc", tone: "done" },
        { text: "2. Pick 2^h-2", tone: "done" },
        { text: "3. Pack aligned", tone: "done" },
      ],
      [
        { text: "/25 LAN", tone: "done", height: 0.82 },
        { text: "/28 DMZ", tone: "done", height: 0.68 },
        { text: "/30 P2P", tone: "done", height: 0.52 },
      ],
    ),
    counters: counters({ Result: "Right-sized IPv4" }),
  },
];

function fitBlock(hosts: number) {
  let h = 2;
  while (2 ** h - 2 < hosts) h++;
  return { prefix: 32 - h, size: 2 ** h, usable: 2 ** h - 2 };
}

export const build: BuildSteps = ({ lan, dmz }) => {
  const lanHosts = readNumber(lan, "LAN hosts", 1, 126);
  if (typeof lanHosts === "string") return { error: lanHosts };
  const dmzHosts = readNumber(dmz, "DMZ hosts", 1, 62);
  if (typeof dmzHosts === "string") return { error: dmzHosts };

  const items = [
    { name: "LAN", hosts: lanHosts, ...fitBlock(lanHosts) },
    { name: "DMZ", hosts: dmzHosts, ...fitBlock(dmzHosts) },
    { name: "P2P", hosts: 2, ...fitBlock(2) },
  ].sort((a, b) => b.size - a.size);

  let cursor = 0;
  const allocated = items.map((item) => {
    const start = cursor;
    cursor += item.size;
    return { ...item, start, end: cursor - 1 };
  });
  const free = 256 - cursor;

  return {
    steps: [
      {
        title: "Sort requirements largest-first",
        text: `Sorted sizes: ${allocated.map((a) => `${a.name} (${a.hosts} hosts -> /${a.prefix})`).join(", ")}. Largest blocks always go first for alignment.`,
        scene: vlsmScene(
          allocated.map((a) => ({ text: `${a.name} /${a.prefix}`, tone: "done" })),
          allocated.map((a) => ({ text: `${a.size} IPs`, tone: "done", height: a.size >= 64 ? 0.82 : a.size >= 16 ? 0.65 : 0.5 })),
        ),
        counters: counters({ First: `${allocated[0].name} /${allocated[0].prefix}`, Total: `${cursor} / 256` }),
        lines: [1, 2],
      },
      {
        title: `Pack blocks sequentially from .0 to .${cursor - 1}`,
        text: allocated.map((a) => `${a.name}: .${a.start}–.${a.end} (/${a.prefix})`).join("; ") + ".",
        scene: vlsmScene(
          [{ text: `Used ${cursor} of 256`, tone: "done" }],
          [
            ...allocated.map((a) => ({
              text: `${a.name} .${a.start}`,
              tone: "done" as const,
              height: a.size >= 64 ? 0.82 : a.size >= 16 ? 0.65 : 0.5,
            })),
            { text: `Free ${free}`, tone: "base", height: 0.6 },
          ],
        ),
        counters: counters({ Used: cursor, Free: free }),
        lines: [3, 4],
      },
      {
        title: `${free} addresses remain free for growth`,
        text: `All three subnets fit inside 10.1.0.0/24 with zero overlap, leaving .${cursor}–.255 (${free} IPs) available for future expansion.`,
        scene: vlsmScene(
          [
            { text: `Next free: .${cursor}`, tone: "active" },
            { text: `${free} IPs open`, tone: "done" },
          ],
          [
            ...allocated.map((a) => ({ text: `/${a.prefix}`, tone: "base" as const, height: 0.65 })),
            { text: `.${cursor}-.255`, tone: "done", height: 0.78 },
          ],
        ),
        counters: counters({ "Next free": `.${cursor}`, Remaining: free }),
        lines: [5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "vlsm-subnet-design",
  title: "VLSM Variable-Length Subnets",
  seoTitle: "VLSM Subnetting Design: Right-Size LAN, DMZ & P2P Blocks",
  description:
    "Design efficient IPv4 plans with VLSM: sort needs largest-first and pack /25 LAN, /28 DMZ, and /30 P2P subnets inside one /24 without fragmentation.",
  intro:
    "Variable-Length Subnet Masking (VLSM) cuts different-sized subnets from one parent block. A 100-host LAN, 10-host DMZ, and 2-router link each take only the IPv4 addresses they need.",
  code: [
    "sort subnets by host_count descending",
    "for each subnet:",
    "  pick smallest h where (2**h - 2) >= hosts",
    "  prefix = 32 - h; size = 2**h",
    "  take block [cursor, cursor + size)",
    "  cursor += size",
  ],
  steps,
  input: [
    { name: "lan", label: "LAN hosts needed (1 to 126)", value: "100" },
    { name: "dmz", label: "DMZ hosts needed (1 to 62)", value: "10" },
  ],
  questions: [
    {
      after: "Rule 1: allocate the largest subnet first",
      ask: "Why must VLSM allocate the largest subnet before smaller ones?",
      options: [
        "Routers only learn /25 prefixes first",
        "Large blocks need strict alignment (.0 or .128) that small blocks placed early would break",
        "Smaller masks use more RAM in switches",
      ],
      answer: 1,
      why: "A /25 must start at .0 or .128. Putting a /30 at .0–.3 blocks .0–.127 and fragments the pool.",
    },
    {
      after: "Carve /30 for the 2-router P2P link",
      ask: "Why is /30 (4 addresses) the classic VLSM choice for a point-to-point router link?",
      options: [
        "It gives 2^2 - 2 = 2 usable host IPs for the two router interfaces",
        "It gives 4 usable host IPs for four routers",
        "OSPF only runs over /30 masks",
      ],
      answer: 0,
      why: "Subtracting network and broadcast from 4 addresses leaves exactly 2 usable IPs—one for each router end.",
    },
  ],
  notes: [
    {
      title: "VLSM sizing recipe",
      list: [
        "1. Add ~20–30% growth buffer to dynamic LANs, then sort all subnets largest-to-smallest.",
        "2. Pick the smallest power of two >= hosts + 2.",
        "3. Advance the cursor strictly by block size; every block automatically stays aligned.",
      ],
    },
    {
      title: "Routing protocols must carry masks",
      paragraphs: [
        "VLSM requires classless routing protocols (OSPF, EIGRP, BGP, RIPv2) that advertise the prefix length alongside every network. Legacy classful RIPv1 failed with VLSM because it stripped masks.",
      ],
    },
    {
      title: "Cloud VPCs use VLSM too",
      paragraphs: [
        "In AWS/GCP, carving a /16 VPC into /20 app subnets, /24 DB subnets, and /28 NAT subnets is pure VLSM—leaving clean /20 blocks free for new availability zones.",
      ],
    },
  ],
  keywords: [
    "VLSM",
    "variable length subnet mask",
    "subnet design",
    "/30 point-to-point",
    "IPv4 planning",
    "subnet fragmentation",
  ],
  related: [
    { path: "/networking/cidr-and-subnetting", why: "Master single-prefix /25, /26, and /27 binary boundaries." },
    { path: "/networking/ipv4-addressing-and-classes", why: "Review why 2^h - 2 determines every block's capacity." },
    { path: "/networking/ospf-areas-and-dr", why: "See how classless OSPF advertises VLSM subnets." },
  ],
};
