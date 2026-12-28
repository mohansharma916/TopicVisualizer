import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places: Record<string, Place> = {
  rir: [-10.5, 1.5],
  rtr: [-3, 1.5],
  edge: [-3, 5.5],
  transit: [4.5, 1.5],
  origin: [11, 1.5],
  hijack: [11, 6.2],
};

type VrpRow = {
  id: string;
  prefix: string;
  maxLen: number;
  asn: string;
  state: string;
  tone?: Tone;
};

function vrpTable(rows: VrpRow[]) {
  return ruleTable("vrp", [-2.5, 11.5], [
    { id: "hdr", cells: ["VRP Prefix", "MaxLen", "Origin ASN", "ROV State"], tone: "muted" },
    ...rows.map((r) => ({
      id: r.id,
      cells: [r.prefix, `/${r.maxLen}`, r.asn, r.state],
      ...(r.tone ? { tone: r.tone } : {}),
    })),
  ]);
}

function rpkiScene({
  rirTone = "base",
  rtrTone = "base",
  edgeTone = "base",
  originTone = "done",
  hijackTone = "base",
  hijackPulse = false,
  rtrDown = false,
  rtrLinkTone = "done",
  hijackLinkTone = "base",
  props = [],
}: {
  rirTone?: Tone;
  rtrTone?: Tone;
  edgeTone?: Tone;
  originTone?: Tone;
  hijackTone?: Tone;
  hijackPulse?: boolean;
  rtrDown?: boolean;
  rtrLinkTone?: Tone;
  hijackLinkTone?: Tone;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "rir", piece: "database", place: places.rir, name: "RIR Trust Anchor", tone: rirTone },
    { id: "rtr", piece: "server", place: places.rtr, name: rtrDown ? "Validator (Offline)" : "RPKI Validator", tone: rtrTone, ...(rtrDown ? { down: true } : {}) },
    { id: "edge", piece: "router", place: places.edge, name: "AS65004 Edge", tone: edgeTone },
    { id: "transit", piece: "router", place: places.transit, name: "AS65002 Transit", tone: "base" },
    { id: "origin", piece: "router", place: places.origin, name: "AS65001 Origin", tone: originTone },
    { id: "hijack", piece: "router", place: places.hijack, name: "AS65003 Peer", tone: hijackTone, ...(hijackPulse ? { pulse: true } : {}) },
  ];
  const links: LinkSpec[] = [
    ["rir", "rtr", { dashed: true, tone: rtrDown ? "muted" : "done", flow: rtrDown ? 0 : 1 }],
    ["rtr", "edge", { dashed: true, tone: rtrDown ? "muted" : rtrLinkTone, flow: rtrDown ? 0 : 1 }],
    ["origin", "transit", { tone: "done", flow: 1 }],
    ["transit", "edge", { tone: "done", flow: 1 }],
    ["hijack", "edge", { tone: hijackLinkTone, flow: hijackLinkTone === "active" ? 1 : 0 }],
  ];
  return topology(nodes, links, props);
}

export function evaluateRov(
  announcedPrefix: string,
  originAsn: number,
  vrpPrefix = "198.51.100.0/24",
  vrpMaxLen = 24,
  vrpAsn = 65001,
): { state: "Valid" | "Invalid" | "NotFound"; reason: string } {
  const len = Number(announcedPrefix.split("/")[1]);
  const covers = announcedPrefix.startsWith("198.51.100.") && len >= 24;
  if (!covers) {
    return { state: "NotFound", reason: `No VRP covers ${announcedPrefix}, so BGP accepts it as NotFound.` };
  }
  if (originAsn !== vrpAsn) {
    return { state: "Invalid", reason: `Origin AS${originAsn} mismatches ROA AS${vrpAsn} for ${vrpPrefix}.` };
  }
  if (len > vrpMaxLen) {
    return { state: "Invalid", reason: `Prefix length /${len} exceeds ROA maxLength /${vrpMaxLen}.` };
  }
  return { state: "Valid", reason: `Origin AS${originAsn} and /${len} <= /${vrpMaxLen} match ROA.` };
}

const steps: Step[] = [
  {
    title: "BGP trusts any origin ASN by default",
    text: "AS65001 legitimately owns 198.51.100.0/24 (2 hops away). When AS65003 falsely announces the same prefix with a 1-hop path, AS65004 accepts the hijack and diverts traffic.",
    scene: rpkiScene({
      hijackTone: "active",
      hijackPulse: true,
      hijackLinkTone: "active",
      rtrLinkTone: "muted",
      props: [
        packetAt("bad1", "edge", "hijack", rightOf(places.edge), "198.51.100.0/24 [65003]", { tone: "active" }),
      ],
    }),
    counters: counters({ Legitimate: "2 hops (AS65001)", Hijack: "1 hop (wins!)" }),
    lines: [3],
  },
  {
    title: "A ROA signs prefix-to-ASN authority",
    text: "In RPKI, AS65001 logs into its Regional Internet Registry (ARIN or RIPE) and signs a Route Origin Authorization: 198.51.100.0/24, maxLength /24, allowed origin AS65001.",
    callout: { kind: "idea", text: "A ROA authorizes an origin ASN only—it does not verify the intermediate AS_PATH hops." },
    scene: rpkiScene({
      rirTone: "done",
      rtrTone: "done",
      props: [
        packetAt("roa", "rtr", "rir", leftOf(places.rtr), "Signed ROA /24", { tone: "done" }),
        ...vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen: 24, asn: "AS65001", state: "Signed", tone: "done" }]),
      ],
    }),
    counters: counters({ Prefix: "198.51.100.0/24", MaxLength: "/24", "Origin ASN": "AS65001" }),
    lines: [0],
  },
  {
    title: "Validators verify certs and build VRPs",
    text: "Routers do not parse X.509 certificates directly. Your local RPKI Relying Party validator fetches ROAs via RRDP, verifies signatures up to the RIR trust anchor, and outputs clean VRP records.",
    scene: rpkiScene({
      rirTone: "done",
      rtrTone: "done",
      props: vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen: 24, asn: "AS65001", state: "Verified VRP", tone: "done" }]),
    }),
    counters: counters({ Transport: "RRDP / HTTPS", Output: "VRP cache" }),
    lines: [1],
  },
  {
    title: "RTR streams VRPs to border routers",
    text: "Using the RPKI-to-Router (RTR) protocol over TCP port 323, the validator streams compact (prefix, maxLen, ASN) tuples into AS65004's memory for fast BGP lookups.",
    scene: rpkiScene({
      rtrTone: "done",
      edgeTone: "done",
      props: [
        packetAt("rtr-sync", "edge", "rtr", leftOf(places.edge), "RTR VRP sync", { tone: "done" }),
        ...vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen: 24, asn: "AS65001", state: "In RIB cache", tone: "done" }]),
      ],
    }),
    counters: counters({ Protocol: "RTR (TCP 323)", "Router CPU": "Zero crypto" }),
    lines: [2],
  },
  {
    title: "Valid: origin ASN and length match",
    text: "AS65001's announcement [65002, 65001] for 198.51.100.0/24 arrives. Origin AS65001 matches the VRP and /24 <= maxLength /24, so ROV marks the route Valid.",
    scene: rpkiScene({
      edgeTone: "done",
      props: [
        packetAt("good", "edge", "transit", rightOf(places.edge), "AS65001 -> Valid", { tone: "done" }),
        ...vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen: 24, asn: "AS65001", state: "Valid", tone: "done" }]),
      ],
    }),
    counters: counters({ "Origin check": "65001 == 65001", Verdict: "Valid" }),
    lines: [3, 4, 6, 7],
  },
  {
    title: "Invalid: wrong ASN hijack is dropped",
    text: "AS65003 announces 198.51.100.0/24 with origin AS65003. A covering VRP exists, but 65003 != 65001. Route Origin Validation marks it Invalid and drops it before best-path selection.",
    scene: rpkiScene({
      hijackTone: "active",
      hijackPulse: true,
      hijackLinkTone: "active",
      edgeTone: "done",
      props: [
        packetAt("drop1", "edge", "hijack", rightOf(places.edge), "DROP: Invalid", { lost: true }),
        ...vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen: 24, asn: "AS65001", state: "Invalid (65003)", tone: "active" }]),
      ],
    }),
    counters: counters({ Announced: "AS65003 /24", Verdict: "Invalid (Dropped)" }),
    lines: [4, 6, 8],
  },
  {
    title: "MaxLength blocks /25 sub-prefix hijacks",
    text: "What if AS65003 announces a more-specific 198.51.100.0/25—even spoofing AS65001 in AS_PATH? Because /25 exceeds ROA maxLength /24, ROV still marks it Invalid and drops it.",
    callout: { kind: "watch-out", text: "Setting maxLength too loose (like /24 for a /20 ROA) leaves unannounced /24s vulnerable to forged-origin leaks." },
    scene: rpkiScene({
      hijackTone: "active",
      hijackLinkTone: "active",
      edgeTone: "done",
      props: [
        packetAt("drop2", "edge", "hijack", rightOf(places.edge), "DROP: /25 > /24", { lost: true }),
        ...vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen: 24, asn: "AS65001", state: "Invalid (/25)", tone: "active" }]),
      ],
    }),
    counters: counters({ Announced: "/25", MaxLength: "/24", Verdict: "Invalid (Dropped)" }),
    lines: [6, 8],
  },
  {
    title: "NotFound: unsigned prefixes still pass",
    text: "If AS65003 announces 203.0.113.0/24 and no VRP covers it, ROV returns NotFound. Routers still accept NotFound routes (below Valid) so unsigned networks stay reachable during RPKI adoption.",
    scene: rpkiScene({
      hijackTone: "base",
      props: [
        packetAt("nf", "edge", "hijack", rightOf(places.edge), "203.0.113.0/24", { tone: "base" }),
        ...vrpTable([
          { id: "v1", prefix: "198.51.100.0/24", maxLen: 24, asn: "AS65001", state: "Valid", tone: "done" },
          { id: "v2", prefix: "203.0.113.0/24", maxLen: 24, asn: "none", state: "NotFound", tone: "base" },
        ]),
      ],
    }),
    counters: counters({ Covering_VRP: "None", Verdict: "NotFound (Accepted)" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "RPKI lets prefix owners cryptographically bind IP prefixes and maxLength to an origin ASN in signed ROAs. Validators stream VRPs via RTR so BGP routers drop Invalid hijacks automatically.",
    scene: rpkiScene({
      rirTone: "done",
      rtrTone: "done",
      edgeTone: "done",
      props: [
        packetAt("ok", "edge", "transit", rightOf(places.edge), "Valid only", { tone: "done" }),
        ...vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen: 24, asn: "AS65001", state: "Protected", tone: "done" }]),
      ],
    }),
  },
];

export const build: BuildSteps = ({ prefix, originAsn, maxLength }) => {
  const cleanPrefix = prefix.trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(cleanPrefix)) {
    return { error: "Enter an IPv4 CIDR prefix like 198.51.100.0/24 or 198.51.100.0/25." };
  }
  const asn = readNumber(originAsn, "Announced Origin ASN", 1, 4294967294);
  if (typeof asn === "string") return { error: asn };
  const maxLen = readNumber(maxLength, "ROA MaxLength", 8, 32);
  if (typeof maxLen === "string") return { error: maxLen };

  const prefixLen = Number(cleanPrefix.split("/")[1]);
  if (prefixLen < 1 || prefixLen > 32) return { error: "Prefix length must be between /1 and /32." };
  if (maxLen < 24) return { error: "ROA maxLength must be at least /24 for 198.51.100.0/24." };

  const verdict = evaluateRov(cleanPrefix, asn, "198.51.100.0/24", maxLen, 65001);
  const verdictTone: Tone = verdict.state === "Valid" ? "done" : verdict.state === "Invalid" ? "active" : "base";

  return {
    steps: [
      {
        title: `ROA VRP loaded (maxLength /${maxLen})`,
        text: `AS65001 signed a ROA for 198.51.100.0/24 (maxLength /${maxLen}, origin AS65001). The validator streams this VRP over RTR to AS65004.`,
        scene: rpkiScene({
          rirTone: "done",
          rtrTone: "done",
          edgeTone: "done",
          props: vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen, asn: "AS65001", state: "Loaded", tone: "done" }]),
        }),
        counters: counters({ "ROA Prefix": "198.51.100.0/24", MaxLength: `/${maxLen}`, "ROA ASN": "AS65001" }),
        lines: [0, 1, 2],
      },
      {
        title: `Receive ${cleanPrefix} from AS${asn}`,
        text: `A BGP UPDATE arrives at AS65004 announcing ${cleanPrefix} with rightmost origin AS${asn}. ROV checks the local VRP cache.`,
        scene: rpkiScene({
          edgeTone: "base",
          props: [
            packetAt("in", "edge", "hijack", rightOf(places.edge), `${cleanPrefix} [${asn}]`, { tone: verdictTone }),
            ...vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen, asn: "AS65001", state: "Checking...", tone: "base" }]),
          ],
        }),
        counters: counters({ Announced: cleanPrefix, Origin: `AS${asn}` }),
        lines: [3, 4],
      },
      {
        title: `ROV result: ${verdict.state}`,
        text: verdict.reason,
        scene: rpkiScene({
          edgeTone: verdictTone === "active" ? "done" : verdictTone,
          hijackTone: verdict.state === "Invalid" ? "active" : "base",
          hijackLinkTone: verdict.state === "Invalid" ? "active" : "base",
          props: [
            packetAt("res", "edge", "hijack", rightOf(places.edge), verdict.state === "Invalid" ? "DROP: Invalid" : verdict.state, {
              tone: verdictTone,
              lost: verdict.state === "Invalid",
            }),
            ...vrpTable([{ id: "v1", prefix: "198.51.100.0/24", maxLen, asn: "AS65001", state: verdict.state, tone: verdictTone }]),
          ],
        }),
        counters: counters({ Verdict: verdict.state, Action: verdict.state === "Invalid" ? "Drop route" : "Allow into RIB" }),
        lines: verdict.state === "Valid" ? [6, 7] : verdict.state === "Invalid" ? [6, 8] : [5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "rpki-and-route-origin",
  title: "RPKI ROAs Stopping BGP Hijacks",
  seoTitle: "RPKI & Route Origin Validation (ROA): Stop BGP Hijacks",
  description:
    "See how cryptographic RPKI ROAs bind IP prefixes to origin ASNs, sync via RTR to routers, and make BGP drop Invalid hijacked announcements.",
  intro:
    "Plain BGP has no built-in proof that an Autonomous System actually owns the IP prefix it announces. RPKI solves route origin hijacks with cryptographically signed Route Origin Authorizations (ROAs), letting border routers reject Invalid announcements before installing them.",
  code: [
    "sign ROA: (prefix, maxLen, origin_asn)",
    "validator verifies certs -> VRP table",
    "push VRPs to router over RTR (TCP 323)",
    "on BGP UPDATE(prefix, as_path):",
    "  origin = as_path.last",
    "  if no VRP covers prefix: return NotFound",
    "  if VRP.asn == origin and len <= maxLen:",
    "    return Valid",
    "  return Invalid  # drop route!",
  ],
  steps,
  input: [
    { name: "prefix", label: "Announced prefix", value: "198.51.100.0/25" },
    { name: "originAsn", label: "Origin ASN", value: "65003" },
    { name: "maxLength", label: "ROA maxLength (24 to 26)", value: "24" },
  ],
  questions: [
    {
      after: "RTR streams VRPs to border routers",
      ask: "Why do RPKI validators run off-router and send VRPs via RTR instead of routers validating X.509 certificates directly?",
      options: [
        "Routers offload heavy crypto and RRDP polling to validators and store tiny VRP tuples",
        "X.509 certificates cannot encode IPv4 prefixes",
        "RTR automatically encrypts all user traffic",
      ],
      answer: 0,
      why: "Offloading certificate chain validation to Relying Party software keeps router control-plane CPU low and memory compact.",
    },
    {
      after: "MaxLength blocks /25 sub-prefix hijacks",
      ask: "A ROA covers 198.51.100.0/24 with maxLength /24 for AS65001. AS65001 announces 198.51.100.0/25. What is its ROV state?",
      options: ["Valid, because the origin ASN matches", "Invalid, because /25 exceeds maxLength /24", "NotFound"],
      answer: 1,
      why: "Both origin ASN and prefix length <= maxLength must hold; /25 exceeds /24, so ROV marks it Invalid.",
    },
    {
      after: "NotFound: unsigned prefixes still pass",
      ask: "Why do Tier-1 networks drop Invalid routes while still accepting NotFound routes?",
      options: [
        "Because NotFound means the prefix owner hasn't published a ROA yet",
        "Because NotFound is cryptographically stronger than Valid",
        "Because BGP only checks /32 host routes",
      ],
      answer: 0,
      why: "Dropping NotFound routes would blackhole networks that have not yet created ROAs; dropping Invalid safely stops conflicts with signed ROAs.",
    },
  ],
  notes: [
    {
      title: "Valid, Invalid, and NotFound",
      list: [
        "Valid: at least one covering VRP matches both the origin ASN and prefix length <= maxLength.",
        "Invalid: a covering VRP exists, but every covering VRP mismatches the origin ASN or violates maxLength. Drop immediately!",
        "NotFound: no covering VRP exists in the RPKI repository. Treated as normal unsigned BGP.",
      ],
    },
    {
      title: "What RPKI ROAs do NOT stop (ASPA)",
      paragraphs: [
        "ROAs only validate the origin ASN at the end of AS_PATH. A sophisticated attacker could forge an AS_PATH ending in the legitimate origin ([65003, 65001]) to look Valid. Newer RPKI extensions like ASPA (Autonomous System Provider Authorization) validate customer-provider links along the full path.",
      ],
    },
    {
      title: "Validator resilience & stale caches",
      paragraphs: [
        "Operators run at least two redundant RPKI validators (such as Routinator or rpki-client) per region. If validators go offline temporarily, routers keep existing VRPs until the RTR expire timer runs out, then gracefully fall back toward NotFound rather than blackholing traffic.",
      ],
    },
  ],
  keywords: ["RPKI", "ROA", "Route Origin Validation", "BGP hijack", "VRP", "RTR", "maxLength", "ASPA"],
  related: [
    { path: "/networking/bgp-autonomous-systems", why: "Review how BGP UPDATEs and AS_PATH propagate across Autonomous Systems." },
    { path: "/networking/bgp-path-selection", why: "See how Valid routes interact with LocalPref and AS_PATH tie-breakers." },
    { path: "/security/digital-signatures", why: "Understand the asymmetric signatures backing RPKI trust anchors." },
  ],
};
