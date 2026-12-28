import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places: Record<string, Place> = {
  as1: [-10, 3.5],
  as2: [-3, 1.5],
  as3: [4, 1.5],
  as4: [10, 3.5],
};

function internetScene({
  loopBack = false,
  failed = false,
  hijack = false,
  props = [],
}: {
  loopBack?: boolean;
  failed?: boolean;
  hijack?: boolean;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "as1", piece: "router", place: places.as1, name: "AS65001 (Origin)", tone: "done" },
    { id: "as2", piece: "router", place: places.as2, name: failed ? "AS65002 (Link down)" : "AS65002 (Transit)", tone: failed ? "muted" : "base", ...(failed ? { down: true } : {}) },
    { id: "as3", piece: "router", place: places.as3, name: hijack ? "AS65003 (Hijack!)" : "AS65003 (Transit)", tone: hijack ? "active" : "base", ...(hijack ? { pulse: true } : {}) },
    { id: "as4", piece: "router", place: places.as4, name: "AS65004 (Peer)", tone: "base" },
  ];
  const links: LinkSpec[] = [
    ["as1", "as2", { tone: failed ? "muted" : "done", flow: failed ? 0 : 1 }],
    ["as2", "as3", { tone: failed ? "muted" : "base", flow: failed ? 0 : 1 }],
    ["as3", "as4", { tone: hijack ? "active" : "base", flow: 1 }],
    ...(loopBack ? ([["as4", "as1", { dashed: true, tone: "active" }]] as LinkSpec[]) : []),
  ];
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "IGPs cannot scale to the whole internet",
    text: "OSPF works well inside one company, but the internet has 75,000 independent networks and ~950,000 IPv4 prefixes. Competing ISPs will not share internal topologies.",
    scene: internetScene(),
    counters: counters({ "Global ASNs": "~75,000", "IPv4 prefixes": "~950,000" }),
  },
  {
    title: "Group networks into Autonomous Systems",
    text: "Each organization or ISP is an Autonomous System identified by a unique ASN, like AS65001. BGP connects these independent islands without exposing internal links.",
    scene: internetScene({
      props: ruleTable("asn", [-2, 11.5], [
        { id: "h", cells: ["ASN", "Role", "Owned prefix"], tone: "muted" },
        { id: "r1", cells: ["AS65001", "Origin", "198.51.100.0/24"], tone: "done" },
        { id: "r2", cells: ["AS65002", "Transit ISP", "192.0.2.0/24"] },
      ]),
    }),
    counters: counters({ Origin: "AS65001", Prefix: "198.51.100.0/24" }),
    lines: [0],
  },
  {
    title: "Peers establish a TCP port 179 session",
    text: "Unlike OSPF multicast, BGP runs unicast over reliable TCP port 179. Border routers exchange OPEN messages and then keep the session alive with 60-second KEEPALIVEs.",
    callout: { kind: "idea", text: "Using TCP means BGP needs no custom retransmission protocol; TCP handles ordering and loss." },
    scene: internetScene({
      props: [packetAt("open", "as2", "as1", leftOf(places.as2), "TCP:179 OPEN", { tone: "done" })],
    }),
    counters: counters({ Transport: "TCP / 179", Keepalive: "60s" }),
    lines: [0, 1],
  },
  {
    title: "UPDATE announces prefix and AS_PATH",
    text: "AS65001 originates 198.51.100.0/24 and sends a BGP UPDATE to AS65002 with AS_PATH: [65001]. Each UPDATE carries reachability plus policy attributes.",
    scene: internetScene({
      props: [packetAt("u1", "as2", "as1", leftOf(places.as2), "[65001]", { tone: "done" })],
    }),
    counters: counters({ Prefix: "198.51.100.0/24", AS_PATH: "[65001]" }),
    lines: [2, 3],
  },
  {
    title: "Every AS prepends its own ASN",
    text: "When AS65002 forwards the route to AS65003, it prepends 65002. By AS65004, the UPDATE carries AS_PATH: [65003, 65002, 65001], recording the exact chain of networks.",
    scene: internetScene({
      props: [
        packetAt("u1", "as3", "as2", leftOf(places.as3), "[65002, 65001]", { tone: "base" }),
        packetAt("u2", "as4", "as3", leftOf(places.as4), "[65003,65002,65001]", { tone: "done" }),
      ],
    }),
    counters: counters({ "At AS65003": "[65002, 65001]", "At AS65004": "[65003, 65002, 65001]" }),
    lines: [3],
  },
  {
    title: "AS_PATH prevents inter-domain loops",
    text: "Suppose AS65004 advertises the route back to AS65001. AS65001 inspects AS_PATH, sees its own ASN 65001 already inside, and drops the UPDATE immediately.",
    callout: { kind: "idea", text: "One check on AS_PATH guarantees loop-free routing across 75,000 networks without global topology maps." },
    scene: internetScene({
      loopBack: true,
      props: [packetAt("loop", "as1", "as4", rightOf(places.as1), "drop: 65001 in path", { tone: "active", lost: true })],
    }),
    counters: counters({ Seen: "65001 in AS_PATH", Action: "Reject UPDATE" }),
    lines: [4],
  },
  {
    title: "Withdrawals pull dead routes fast",
    text: "BGP does not flood the whole table every 30 minutes. It sends incremental UPDATEs when routes appear, and explicit WITHDRAW messages when AS65002's link fails.",
    scene: internetScene({
      failed: true,
      props: [packetAt("wd", "as3", "as2", leftOf(places.as3), "WITHDRAW /24", { tone: "active" })],
    }),
    counters: counters({ Event: "AS65002 down", Message: "WITHDRAW 198.51.100.0/24" }),
    lines: [5],
  },
  {
    title: "BGP trusts announcements unless checked",
    text: "Plain BGP accepts any prefix an AS claims. If AS65003 mistakenly announces 198.51.100.0/24 as [65003], AS65004 sees a 1-hop path and sends traffic to the wrong AS.",
    callout: { kind: "watch-out", text: "BGP route leaks and hijacks happen when operators skip RPKI origin validation and prefix filters." },
    scene: internetScene({
      hijack: true,
      props: [packetAt("hj", "as4", "as3", leftOf(places.as4), "198.51.100.0/24 [65003]", { tone: "active" })],
    }),
    counters: counters({ Legitimate: "3 hops", Hijacked: "1 hop (wins!)" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "BGP peers over TCP/179 across Autonomous Systems, announcing IP prefixes with an AS_PATH list. Prepending each ASN stops loops, incremental withdrawals clear dead links, and RPKI guards trust.",
    scene: internetScene({
      props: [
        packetAt("ok", "as4", "as1", leftOf(places.as4), "198.51.100.0/24", { tone: "done" }),
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const prefix = values.prefix.trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(prefix)) {
    return { error: "Enter an IPv4 CIDR prefix like 203.0.113.0/24." };
  }
  const hops = readNumber(values.hops, "AS hops", 2, 4);
  if (typeof hops === "string") return { error: hops };

  const asns = Array.from({ length: hops }, (_, i) => 65101 + i);
  const hopPlaces: Place[] = asns.map((_, i) => [-9 + i * (18 / Math.max(1, hops - 1)), i % 2 === 0 ? 4 : 2]);
  const nodes: NodeSpec[] = asns.map((asn, i) => ({
    id: `as${i}`,
    piece: "router",
    place: hopPlaces[i],
    name: `AS${asn}`,
    tone: i === 0 ? "done" : "base",
  }));
  const links: LinkSpec[] = asns.slice(0, -1).map((_, i) => [`as${i}`, `as${i + 1}`, { tone: "done", flow: 1 }]);
  const fullChainLinks: LinkSpec[] = [...links, [`as${hops - 1}`, "as0", { dashed: true, tone: "active" }]];

  const propSteps: Step[] = asns.slice(1).map((asn, idx) => {
    const path = asns.slice(0, idx + 1).reverse();
    return {
      title: `AS${asn} receives ${path.length}-hop path`,
      text: `UPDATE for ${prefix} arrives at AS${asn} with AS_PATH [${path.join(", ")}]. Next it prepends ${asn}.`,
      scene: topology(nodes, links, [
        packetAt(`p${idx}`, `as${idx + 1}`, `as${idx}`, leftOf(hopPlaces[idx + 1]), `[${path.join(",")}]`, { tone: "done" }),
      ]),
      counters: counters({ Prefix: prefix, AS_PATH: `[${path.join(", ")}]`, Hops: count(path.length, "AS") }),
      lines: [2, 3],
    };
  });

  const fullPath = [...asns].reverse();
  return {
    steps: [
      {
        title: `Origin AS${asns[0]} announces ${prefix}`,
        text: `Over TCP port 179, AS${asns[0]} originates ${prefix} with AS_PATH [${asns[0]}] into a ${hops}-AS chain.`,
        scene: topology(nodes, links),
        counters: counters({ Prefix: prefix, Origin: `AS${asns[0]}`, "Chain length": hops }),
        lines: [0, 2],
      },
      ...propSteps,
      {
        title: `AS${asns[0]} rejects its own ASN`,
        text: `If AS${asns[hops - 1]} loops [${fullPath.join(", ")}] back, AS${asns[0]} sees ${asns[0]} in AS_PATH and drops the UPDATE.`,
        scene: topology(nodes, fullChainLinks, [
          packetAt("drop", "as0", `as${hops - 1}`, rightOf(hopPlaces[0]), `drop: ${asns[0]}`, { tone: "active", lost: true }),
        ]),
        counters: counters({ "Loop check": `Contains ${asns[0]}`, Action: "Dropped" }),
        lines: [4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "bgp-autonomous-systems",
  title: "BGP & Autonomous Systems",
  seoTitle: "BGP & Autonomous Systems: TCP/179 & AS_PATH",
  description:
    "Watch BGP peer over TCP port 179, announce IP prefixes with AS_PATH updates across Autonomous Systems, and block routing loops.",
  intro:
    "The internet is stitched together from tens of thousands of independent networks called Autonomous Systems (AS). BGP runs over TCP port 179 between border routers, advertising IP prefixes along with an AS_PATH list so every network picks policy-compliant, loop-free routes.",
  code: [
    "connect to neighbor over TCP port 179",
    "send OPEN, then KEEPALIVE every 60s",
    "announce prefix with AS_PATH = [my_asn]",
    "on UPDATE: prepend my_asn and forward",
    "if my_asn in AS_PATH: drop UPDATE (loop!)",
    "on link failure: send WITHDRAW for prefix",
    "verify origin ASN with RPKI before use",
  ],
  steps,
  input: [
    { name: "prefix", label: "IPv4 prefix", value: "203.0.113.0/24" },
    { name: "hops", label: "AS hops in chain, 2 to 4", value: "3" },
  ],
  questions: [
    {
      after: "Peers establish a TCP port 179 session",
      ask: "Why does BGP run over TCP port 179 instead of raw IP or UDP multicast like OSPF?",
      options: [
        "BGP peers can be multi-hop or across ISPs and rely on TCP for reliable, ordered delivery",
        "TCP automatically encrypts all routing tables",
        "IP routers cannot forward UDP packets",
      ],
      answer: 0,
      why: "TCP handles acknowledgements, ordering, and segmentation for massive routing tables without BGP reinventing reliability.",
    },
    {
      after: "AS_PATH prevents inter-domain loops",
      ask: "AS65002 receives an UPDATE with AS_PATH [65004, 65002, 65001]. What does AS65002 do?",
      options: [
        "Prepends 65002 again and forwards it",
        "Drops the UPDATE because 65002 is already in AS_PATH",
        "Sends a broadcast ARP query",
      ],
      answer: 1,
      why: "Finding its own ASN in AS_PATH proves the announcement looped back, so BGP discards it immediately.",
    },
  ],
  notes: [
    {
      title: "ASN ranges you will see",
      list: [
        "16-bit and 32-bit public ASNs (e.g. AS13335 Cloudflare, AS15169 Google) are assigned by RIRs like ARIN and RIPE.",
        "Private ASNs (64512–65534 and 4200000000–4294967294) are used internally or with single-homed customers and stripped before the public internet.",
      ],
    },
    {
      title: "Path-vector vs link-state",
      paragraphs: [
        "OSPF floods full topology maps so every router computes shortest paths. BGP is path-vector: it announces reachability for a prefix plus the ASes traversed, hiding internal router layouts and letting ISPs enforce business policy.",
      ],
    },
    {
      title: "BGP message types",
      list: [
        "OPEN: negotiates ASN, hold timer (typically 180s), and capabilities like 4-byte ASNs or IPv6.",
        "UPDATE: carries newly advertised prefixes (NLRI), path attributes, and withdrawn routes.",
        "KEEPALIVE: lightweight 19-byte heartbeat sent every 60s when no UPDATEs flow.",
        "NOTIFICATION: reports an error and immediately tears down the TCP session.",
      ],
    },
  ],
  keywords: ["BGP", "Autonomous System", "ASN", "AS_PATH", "TCP 179", "BGP UPDATE", "route withdrawal", "RPKI"],
  related: [
    { path: "/networking/ebgp-vs-ibgp", why: "Learn how BGP behaves differently across AS borders vs inside a single AS." },
    { path: "/networking/bgp-path-selection", why: "Follow the full tie-breaker pipeline beyond AS_PATH length." },
    { path: "/networking/rpki-and-route-origin", why: "See how cryptographic ROAs prevent BGP prefix hijacks." },
  ],
};
