import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places = {
  src: [-9.5, 3.3],
  r1: [-1.5, 3.3],
  gw0: [8.5, 0],
  core: [8.5, 2.2],
  lan: [8.5, 4.4],
  dmz: [8.5, 6.6],
} satisfies Record<string, Place>;

const links: LinkSpec[] = [
  ["src", "r1"],
  ["r1", "gw0"],
  ["r1", "core"],
  ["r1", "lan"],
  ["r1", "dmz"],
];

type NextHop = "gw0" | "core" | "lan" | "dmz";

type RouteEntry = {
  id: string;
  prefix: string;
  ip: number;
  bits: number;
  hop: NextHop;
  range: string;
};

const ROUTES: RouteEntry[] = [
  { id: "r0", prefix: "0.0.0.0/0", ip: 0x00000000, bits: 0, hop: "gw0", range: "any IP" },
  { id: "r8", prefix: "10.0.0.0/8", ip: 0x0a000000, bits: 8, hop: "core", range: "10.0.0.0 - 10.255.255.255" },
  { id: "r24", prefix: "10.1.2.0/24", ip: 0x0a010200, bits: 24, hop: "lan", range: "10.1.2.0 - 10.1.2.255" },
  { id: "r28", prefix: "10.1.2.0/28", ip: 0x0a010200, bits: 28, hop: "dmz", range: "10.1.2.0 - 10.1.2.15" },
];

export function parseIpv4(raw: string): number | null {
  const parts = raw.trim().split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    num = ((num << 8) | n) >>> 0;
  }
  return num;
}

export function prefixMatches(ip: number, route: RouteEntry): boolean {
  if (route.bits === 0) return true;
  const mask = (0xffffffff << (32 - route.bits)) >>> 0;
  return (ip & mask) === (route.ip & mask);
}

export function lpmLookup(ip: number) {
  const matches = ROUTES.filter((r) => prefixMatches(ip, r));
  const best = matches.reduce((a, b) => (b.bits > a.bits ? b : a));
  return { matches, best };
}

function lpmTable(highlight?: Record<string, Tone>) {
  return ruleTable("lpm", [-3.5, 11.5], [
    { id: "hdr", cells: ["Prefix", "Fixed bits", "Next Hop"], tone: "base" },
    ...ROUTES.map((r) => ({
      id: r.id,
      cells: [r.prefix, `${r.bits} bits`, r.hop],
      tone: highlight?.[r.id],
    })),
  ]);
}

function draw({ activeHop, r1Tone, props = [] }: { activeHop?: NextHop; r1Tone?: Tone; props?: Entity[] } = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "src", piece: "phone", place: places.src, name: "sender" },
    { id: "r1", piece: "router", place: places.r1, name: "router", tone: r1Tone },
    { id: "gw0", piece: "server", place: places.gw0, name: "gw0 (/0)", tone: activeHop === "gw0" ? "done" : undefined },
    { id: "core", piece: "server", place: places.core, name: "core (/8)", tone: activeHop === "core" ? "done" : undefined },
    { id: "lan", piece: "server", place: places.lan, name: "lan (/24)", tone: activeHop === "lan" ? "done" : undefined },
    { id: "dmz", piece: "server", place: places.dmz, name: "dmz (/28)", tone: activeHop === "dmz" ? "done" : undefined },
  ];
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "Four routes match the same IP",
    text: "A packet arrives for 10.1.2.12. Notice it matches all four rows in the router's table: 0.0.0.0/0, 10.0.0.0/8, 10.1.2.0/24, and 10.1.2.0/28. Which next hop wins?",
    scene: draw({
      r1Tone: "base",
      props: [
        packetAt("p0", "r1", "src", leftOf(places.r1), "10.1.2.12", { tone: "base" }),
        ...lpmTable(),
      ],
    }),
    counters: counters({ "Dest IP": "10.1.2.12", "Matching rows": "4 of 4" }),
    lines: [0],
  },
  {
    title: "Table order does not decide IP routing",
    text: "Unlike a firewall that stops at the first matching rule, an IP router ignores row order. Even with 0.0.0.0/0 sitting at row 1, it keeps scanning for a tighter match.",
    callout: { kind: "idea", text: "Always compare prefix lengths—never assume a router reads routes top-to-bottom like an ACL." },
    scene: draw({
      r1Tone: "active",
      props: lpmTable({ r0: "base", r8: "base", r24: "base", r28: "base" }),
    }),
    counters: counters({ "Rule order": "Ignored", Decision: "Longest mask" }),
    lines: [1],
  },
  {
    title: "Row 1: 0.0.0.0/0 matches (0 fixed bits)",
    text: "0.0.0.0/0 fixes zero leading bits, so every IPv4 packet matches it. It acts as the last-resort default gateway (gw0) with specificity 0.",
    scene: draw({
      activeHop: "gw0",
      props: lpmTable({ r0: "done" }),
    }),
    counters: counters({ Candidate: "0.0.0.0/0", "Best so far": "/0 (gw0)" }),
    lines: [1, 2, 3],
  },
  {
    title: "Row 2: 10.0.0.0/8 matches (8 fixed bits)",
    text: "10.0.0.0/8 checks the first 8 bits (10.*). Because 10.1.2.12 starts with 10 and 8 > 0, core (/8) replaces gw0 as the best match so far.",
    scene: draw({
      activeHop: "core",
      props: lpmTable({ r0: "muted", r8: "done" }),
    }),
    counters: counters({ Candidate: "10.0.0.0/8", "Best so far": "/8 (core)" }),
    lines: [2, 3],
  },
  {
    title: "Row 3: 10.1.2.0/24 matches (24 fixed bits)",
    text: "10.1.2.0/24 locks the first three octets (10.1.2.0 - 10.1.2.255). 10.1.2.12 fits, and 24 > 8, so lan (/24) takes the lead.",
    scene: draw({
      activeHop: "lan",
      props: lpmTable({ r0: "muted", r8: "muted", r24: "done" }),
    }),
    counters: counters({ Candidate: "10.1.2.0/24", "Best so far": "/24 (lan)" }),
    lines: [2, 3],
  },
  {
    title: "Row 4: 10.1.2.0/28 wins (28 fixed bits)",
    text: "10.1.2.0/28 covers only 10.1.2.0 - 10.1.2.15—including .12! Because 28 is longer than 24, 8, and 0, the router forwards 10.1.2.12 to dmz.",
    scene: draw({
      activeHop: "dmz",
      r1Tone: "done",
      props: [
        packetAt("p-dmz", "dmz", "r1", leftOf(places.dmz), "-> dmz", { tone: "done" }),
        ...lpmTable({ r0: "muted", r8: "muted", r24: "muted", r28: "done" }),
      ],
    }),
    counters: counters({ Winner: "10.1.2.0/28", "Next hop": "dmz" }),
    lines: [3, 4],
  },
  {
    title: "Now try 10.1.2.99: /28 misses!",
    text: "10.1.2.99 falls outside 10.1.2.0 - 10.1.2.15, so /28 does not match. The router falls back to the next longest matching prefix: 10.1.2.0/24 -> lan.",
    scene: draw({
      activeHop: "lan",
      r1Tone: "done",
      props: [
        packetAt("p-lan", "lan", "r1", leftOf(places.lan), "10.1.2.99", { tone: "done" }),
        ...lpmTable({ r0: "muted", r8: "muted", r24: "done", r28: "active" }),
      ],
    }),
    counters: counters({ "Dest IP": "10.1.2.99", Winner: "10.1.2.0/24 (lan)" }),
    lines: [2, 3, 4],
  },
  {
    title: "The whole idea",
    text: "Longest Prefix Match compares all matching routes and always selects the one with the most fixed network bits (/28 beats /24 beats /8 beats /0), regardless of row order. Hardware routers do this in one cycle using TCAM.",
    scene: draw({
      activeHop: "dmz",
      r1Tone: "done",
      props: lpmTable({ r0: "muted", r8: "muted", r24: "muted", r28: "done" }),
    }),
    counters: counters({ Lookup: "Longest prefix", Hardware: "TCAM / trie" }),
  },
];

export const build: BuildSteps = ({ destIp }) => {
  const ip = parseIpv4(destIp);
  if (ip === null) return { error: "Enter a valid IPv4 address such as 10.1.2.12 or 8.8.8.8." };

  const { matches, best } = lpmLookup(ip);
  const cleanIp = destIp.trim();
  const matchHighlights = Object.fromEntries(
    ROUTES.map((r) => [r.id, matches.includes(r) ? ("base" as const) : ("muted" as const)]),
  );
  const winHighlights = Object.fromEntries(
    ROUTES.map((r) => [r.id, r.id === best.id ? ("done" as const) : matches.includes(r) ? ("muted" as const) : ("active" as const)]),
  );

  return {
    steps: [
      {
        title: `Check which prefixes match ${cleanIp}`,
        text: `Comparing ${cleanIp} bitwise against all 4 prefixes: ${matches.map((m) => m.prefix).join(", ")} match (${matches.length} of 4).`,
        scene: draw({
          r1Tone: "base",
          props: [
            packetAt("u0", "r1", "src", leftOf(places.r1), cleanIp, { tone: "base" }),
            ...lpmTable(matchHighlights),
          ],
        }),
        counters: counters({ "Dest IP": cleanIp, Matches: matches.length }),
        lines: [0, 1, 2],
      },
      {
        title: `Winner: ${best.prefix} -> ${best.hop}`,
        text: `Among the ${matches.length} matching routes, ${best.prefix} fixes the most bits (${best.bits}), so the packet forwards to ${best.hop}.`,
        scene: draw({
          activeHop: best.hop,
          r1Tone: "done",
          props: [
            packetAt("u1", best.hop, "r1", leftOf(places[best.hop]), `-> ${best.hop}`, { tone: "done" }),
            ...lpmTable(winHighlights),
          ],
        }),
        counters: counters({ Winner: best.prefix, "Fixed bits": best.bits, "Next hop": best.hop }),
        lines: [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "longest-prefix-match",
  title: "Longest Prefix Match Lookups",
  seoTitle: "Longest Prefix Match (LPM) Routing Explained Visually",
  description:
    "Compare 0.0.0.0/0, 10.0.0.0/8, 10.1.2.0/24, and 10.1.2.0/28 in a forwarding table and test any IPv4 address to see which route wins.",
  intro:
    "A single destination IP often matches multiple overlapping routes—from a /0 default gateway down to a /28 subnet. Longest Prefix Match ignores table order and picks the matching route with the most fixed network bits.",
  code: [
    "best = null",
    "for each (prefix, mask_bits, next_hop) in FIB:",
    "  if (dest_ip & mask(mask_bits)) == prefix:",
    "    if best == null or mask_bits > best.bits:",
    "      best = (prefix, mask_bits, next_hop)",
  ],
  steps,
  input: [{ name: "destIp", label: "Destination IPv4 address", value: "10.1.2.12" }],
  questions: [
    {
      after: "Table order does not decide IP routing",
      ask: "If 0.0.0.0/0 is row 1 of the routing table and 10.1.2.0/24 is row 4, where does 10.1.2.50 go?",
      options: [
        "To gw0 (0.0.0.0/0), because row 1 matches first",
        "To lan (10.1.2.0/24), because /24 is longer than /0",
        "The router drops it as ambiguous",
      ],
      answer: 1,
      why: "IP forwarding always picks the longest matching prefix (/24 > /0), never the first row.",
    },
    {
      after: "Now try 10.1.2.99: /28 misses!",
      ask: "Where does a packet to 10.9.9.9 get forwarded using our four-row table?",
      options: ["gw0 (/0)", "core (/8)", "lan (/24)"],
      answer: 1,
      why: "10.9.9.9 matches 0.0.0.0/0 and 10.0.0.0/8 (not 10.1.2.*), so /8 wins over /0.",
    },
  ],
  notes: [
    {
      title: "CIDR ranges in this example",
      list: [
        "0.0.0.0/0: 0.0.0.0 - 255.255.255.255 (default route)",
        "10.0.0.0/8: 10.0.0.0 - 10.255.255.255 (16.7M addresses)",
        "10.1.2.0/24: 10.1.2.0 - 10.1.2.255 (256 addresses)",
        "10.1.2.0/28: 10.1.2.0 - 10.1.2.15 (16 addresses)",
      ],
    },
    {
      title: "How routers run LPM at line rate",
      list: [
        "Hardware switches use TCAM (Ternary Content-Addressable Memory) sorted longest-prefix-first to match in one clock cycle.",
        "Software routers use compressed radix tries (such as Linux DXR / LC-trie) to skip linear scans.",
      ],
    },
    {
      title: "LPM vs Firewall ACLs",
      paragraphs: [
        "Firewalls and NAT rules use first-match semantics, so putting an overly broad rule on top shadows everything below. IP routing tables use most-specific match, so /32 host routes always beat /24 and /0 routes regardless of insertion order.",
      ],
    },
  ],
  keywords: ["longest prefix match", "lpm", "routing table", "fib", "cidr", "subnet mask", "default route", "tcam"],
  related: [
    { path: "/networking/cidr-and-subnetting", why: "How slash prefixes like /24 and /28 define network bits." },
    { path: "/networking/static-vs-dynamic-routing", why: "How routes enter the table before LPM picks among them." },
    { path: "/security/firewalls", why: "Contrast IP LPM with top-to-bottom first-match firewall rules." },
  ],
};
