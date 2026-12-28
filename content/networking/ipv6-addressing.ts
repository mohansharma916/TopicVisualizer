import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { wordRow } from "../networking";

const FULL = ["2001", "0db8", "0000", "0000", "0000", "ff00", "0042", "8329"];
const NO_ZERO = ["2001", "db8", "0", "0", "0", "ff00", "42", "8329"];
const COMPRESSED = ["2001", "db8", "::", "ff00", "42", "8329"];

function hexScene(
  hextets: { text: string; tone?: Tone }[],
  caption: string,
  extraRow?: { label: string; cells: { text: string; tone?: Tone }[] },
): Scene {
  const entities: Entity[] = [
    { kind: "label", id: "lbl-main", at: [-0.4, -0.8], text: caption },
    ...wordRow("addr", [0, 0], hextets, undefined, 0.55),
  ];
  if (extraRow) {
    entities.push(
      { kind: "label", id: "lbl-extra", at: [-0.4, 2.2], text: extraRow.label },
      ...wordRow("extra", [0, 3.0], extraRow.cells, undefined, 0.45),
    );
  }
  return { entities };
}

const stripLeading = (h: string) => h.replace(/^0+/, "") || "0";

/** Compresses an 8-hextet IPv6 list following RFC 5952 (longest run of >= 2 zeros, leftmost on tie). */
export function compressIpv6(groups: string[]) {
  const stripped = groups.map(stripLeading);
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  stripped.forEach((g, i) => {
    if (g === "0") {
      if (curStart === -1) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  });
  if (bestLen < 2) return { stripped, compressed: stripped.join(":"), runStart: -1, runLen: 0 };
  const left = stripped.slice(0, bestStart).join(":");
  const right = stripped.slice(bestStart + bestLen).join(":");
  return { stripped, compressed: `${left}::${right}`, runStart: bestStart, runLen: bestLen };
}

function scopeOf(firstHextet: string, fullStr: string) {
  const val = parseInt(firstHextet, 16);
  if (fullStr === "0000:0000:0000:0000:0000:0000:0000:0001") return "Loopback (::1/128)";
  if ((val & 0xe000) === 0x2000) return "Global Unicast (2000::/3)";
  if ((val & 0xffc0) === 0xfe80) return "Link-Local (fe80::/10)";
  if ((val & 0xfe00) === 0xfc00) return "Unique Local (fc00::/7)";
  if ((val & 0xff00) === 0xff00) return "Multicast (ff00::/8)";
  return "Reserved / Special";
}

const steps: Step[] = [
  {
    title: "IPv4 had 32 bits; IPv6 jumps to 128 bits",
    text: "IPv4 offers 4.3 billion addresses, forcing NAT workarounds. IPv6 expands each address to 128 bits: eight 16-bit groups (hextets) written in hexadecimal and separated by colons.",
    scene: hexScene(
      FULL.map((text) => ({ text })),
      "8 hextets x 16 bits = 128 bits",
    ),
    counters: counters({ Bits: 128, Hextets: 8, Space: "3.4 x 10^38" }),
  },
  {
    title: "Rule 1: drop leading zeros in each hextet",
    text: "Inside any 4-digit group, leading zeros add no value and can be omitted. So 0db8 becomes db8, 0042 becomes 42, and 0000 shrinks to a single 0. Trailing zeros stay.",
    scene: hexScene(
      NO_ZERO.map((text, i) => ({ text, tone: FULL[i] !== text ? "done" : undefined })),
      "Leading zeros removed",
      {
        label: "Before",
        cells: FULL.map((text, i) => ({ text, tone: FULL[i] !== NO_ZERO[i] ? "muted" : undefined })),
      },
    ),
    lines: [0, 1],
    counters: counters({ "0db8 ->": "db8", "0042 ->": "42", "0000 ->": "0" }),
  },
  {
    title: "Rule 2: collapse one run of zeros with ::",
    text: "When two or more consecutive hextets are zero, replace the longest run with a double colon (::). Here groups 3, 4, and 5 collapse, turning eight blocks into 2001:db8::ff00:42:8329.",
    callout: { kind: "idea", text: "RFC 5952 picks the longest zero run, or the leftmost run if two runs tie in length." },
    scene: hexScene(
      COMPRESSED.map((text) => ({ text, tone: text === "::" ? "done" : undefined })),
      "2001:db8::ff00:42:8329",
    ),
    lines: [2, 3],
    counters: counters({ Collapsed: "3 zero groups", Shorthand: "2001:db8::ff00:42:8329" }),
  },
  {
    title: "Double colon :: can appear only once",
    text: "Suppose an address has two zero gaps and you wrote 2001::ff00::1. A parser cannot tell whether the left :: holds 2 zeros and the right 3, or vice versa. Only one :: is legal.",
    callout: { kind: "watch-out", text: "Multiple :: makes expanding back to 8 hextets ambiguous, so parsers reject it." },
    scene: hexScene(
      [
        { text: "2001" },
        { text: "::", tone: "active" },
        { text: "ff00" },
        { text: "::", tone: "active" },
        { text: "1" },
      ],
      "INVALID: ambiguous expansion!",
    ),
    lines: [2],
    counters: counters({ "Left ::": "? groups", "Right ::": "? groups", Valid: "No" }),
  },
  {
    title: "A /64 splits network prefix and interface ID",
    text: "Almost every IPv6 LAN is a /64: the first 64 bits (4 hextets) form the network prefix (48-bit global routing + 16-bit subnet), and the last 64 bits identify the host interface.",
    scene: hexScene(
      NO_ZERO.map((text, i) => ({ text, tone: i < 4 ? "done" : "active" })),
      "Green = /64 Network Prefix | Red = 64-bit Interface ID",
    ),
    lines: [4, 5],
    counters: counters({ "Prefix bits": 64, "Host ID bits": 64, "Hosts/subnet": "2^64" }),
  },
  {
    title: "Global 2000::/3 vs Link-Local fe80::/10",
    text: "Global unicast addresses (2000::/3, starting with hex 2 or 3) route across the internet. Link-local addresses (fe80::/10) live on every interface for neighbor discovery and gateways, and routers never forward them.",
    callout: { kind: "idea", text: "One interface normally holds both: a fe80:: link-local address and a 2000::/3 global address." },
    scene: hexScene(
      [
        { text: "2001", tone: "done" },
        { text: "db8", tone: "done" },
        { text: "1", tone: "done" },
        { text: "::1", tone: "done" },
      ],
      "Global Unicast (2000::/3) vs Link-Local (fe80::/10)",
      {
        label: "Link-Local",
        cells: [
          { text: "fe80", tone: "active" },
          { text: "::", tone: "active" },
          { text: "1a2b", tone: "active" },
          { text: "ff:fe:5e6f", tone: "active" },
        ],
      },
    ),
    lines: [6, 7],
    counters: counters({ "2000::/3": "Internet routable", "fe80::/10": "Single link only" }),
  },
  {
    title: "The whole idea",
    text: "IPv6 uses 128 bits written as eight hex groups. Drop leading zeros, compress at most one run of zeros with ::, split subnets at /64, and separate link-local fe80:: traffic from global 2000::/3 addresses.",
    scene: hexScene(
      COMPRESSED.map((text, i) => ({ text, tone: i < 2 ? "done" : undefined })),
      "2001:db8::ff00:42:8329/64",
    ),
    counters: counters({ Format: "8 x 16-bit hex", "Standard LAN": "/64" }),
  },
];

export const build: BuildSteps = (values) => {
  const raw = values.addr.trim().toLowerCase();
  const parts = raw.split(":");
  if (parts.length !== 8 || parts.some((p) => !/^[0-9a-f]{1,4}$/.test(p))) {
    return { error: "Enter 8 colon-separated 4-hex-digit groups, e.g. 2001:0db8:0000:0000:0000:ff00:0042:8329." };
  }
  const padded = parts.map((p) => p.padStart(4, "0"));
  const { stripped, compressed, runStart, runLen } = compressIpv6(padded);
  const scope = scopeOf(padded[0], padded.join(":"));

  const compressedCells: { text: string; tone?: Tone }[] =
    runLen >= 2
      ? [
          ...stripped.slice(0, runStart).map((text) => ({ text })),
          { text: "::", tone: "done" as const },
          ...stripped.slice(runStart + runLen).map((text) => ({ text })),
        ]
      : stripped.map((text) => ({ text }));

  return {
    steps: [
      {
        title: "Strip leading zeros per hextet",
        text: `Drop leading zeros in all 8 groups: ${stripped.join(":")}. Trailing zeros inside a group are always preserved.`,
        scene: hexScene(
          stripped.map((text, i) => ({ text, tone: padded[i] !== text ? "done" : undefined })),
          stripped.join(":"),
        ),
        lines: [0, 1],
        counters: counters({ Expanded: padded.join(":"), Stripped: stripped.join(":") }),
      },
      {
        title: runLen >= 2 ? `Compress ${runLen} zero groups with ::` : "No contiguous zero run to compress",
        text:
          runLen >= 2
            ? `Collapse the longest run of ${runLen} zero groups into :: -> ${compressed}.`
            : `There are fewer than 2 adjacent zero groups, so :: is not used: ${compressed}.`,
        scene: hexScene(compressedCells, compressed),
        lines: [2, 3],
        counters: counters({ Compressed: compressed }),
      },
      {
        title: `Prefix /64 + Scope: ${scope}`,
        text: `First 4 groups (${stripped.slice(0, 4).join(":")}) form the /64 prefix; last 4 (${stripped.slice(4).join(":")}) are the Interface ID. Scope: ${scope}.`,
        scene: hexScene(
          stripped.map((text, i) => ({ text, tone: i < 4 ? "done" : "active" })),
          scope,
        ),
        lines: [4, 5, 6, 7],
        counters: counters({ Prefix: `${stripped.slice(0, 4).join(":")}::/64`, Scope: scope }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ipv6-addressing",
  title: "IPv6 128-Bit Addresses & Scopes",
  seoTitle: "IPv6 Addressing: Zero Compression, /64 & Scopes",
  description:
    "Master IPv6 128-bit hex notation, leading-zero removal, single :: compression, /64 prefix splits, and fe80:: vs 2000::/3 scopes.",
  intro:
    "IPv6 replaces 32-bit IPv4 addresses with 128-bit hexadecimal addresses grouped into eight 16-bit hextets. Knowing how to compress zeros, split /64 prefixes, and distinguish link-local from global scopes makes reading IPv6 networks effortless.",
  code: [
    "for each of 8 hextets:",
    "  strip leading '0's (keep at least 1 digit)",
    "find longest run of >= 2 '0' hextets",
    "replace that single run with '::'",
    "bits 0..63  -> /64 network prefix",
    "bits 64..127 -> interface ID",
    "if prefix in fe80::/10 -> link-local only",
    "if prefix in 2000::/3  -> global internet",
  ],
  steps,
  input: [{ name: "addr", label: "8-hextet IPv6 address", value: "2001:0db8:0000:0000:0000:ff00:0042:8329" }],
  questions: [
    {
      after: "Double colon :: can appear only once",
      ask: "Why is 2001::1::2 an invalid IPv6 address?",
      options: [
        "Because a parser cannot tell how many zero groups each :: represents",
        "Because 1 and 2 are odd numbers",
        "Because IPv6 addresses cannot contain more than four colons",
      ],
      answer: 0,
      why: "Expanding :: requires knowing 8 minus the remaining explicit groups; two :: makes the split ambiguous.",
    },
    {
      after: "Global 2000::/3 vs Link-Local fe80::/10",
      ask: "What does a router do with a packet whose destination is fe80::1?",
      options: [
        "Never forwards it off the local link",
        "Forwards it to the ISP's default gateway",
        "Translates it with NAT into 2000::/3",
      ],
      answer: 0,
      why: "fe80::/10 is link-local scope: valid only on a single L2 segment and never forwarded across routers.",
    },
  ],
  notes: [
    {
      title: "Canonical RFC 5952 Formatting",
      list: [
        "Use lowercase hex letters (a-f, never A-F)",
        "Do not use :: to shorten a single lone 0 hextet",
        "If two zero runs have equal length, compress the leftmost run",
      ],
    },
    {
      title: "Why Always /64 for Subnets?",
      paragraphs: [
        "Stateless Address Autoconfiguration (SLAAC) requires 64 bits for the Interface ID. Using smaller prefixes like /96 breaks SLAAC and standard hardware/OS assumptions.",
      ],
    },
    {
      title: "Key IPv6 Address Prefixes",
      list: [
        "::1/128 — Loopback (equivalent to 127.0.0.1)",
        "fe80::/10 — Link-local (mandatory on every IPv6 interface)",
        "fc00::/7 (usually fd00::/8) — Unique Local Addresses (private-like)",
        "2000::/3 — Global Unicast (internet-routable)",
        "ff00::/8 — Multicast (replaces IPv4 broadcast)",
      ],
    },
  ],
  keywords: ["IPv6", "zero compression", "hextet", "fe80", "2000::/3", "link-local", "/64 prefix"],
  related: [
    { path: "/networking/ipv6-slaac-and-ndp", why: "See how hosts auto-configure /64 global addresses and discover neighbors without ARP." },
    { path: "/networking/ipv4-addressing-and-classes", why: "Contrast IPv6 128-bit scopes with legacy 32-bit IPv4 addressing." },
    { path: "/networking/cidr-and-subnetting", why: "Review prefix-length notation like /64 and /10." },
  ],
};
