import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber, thousands } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  ispA: [-9.5, 5],
  transit: [0, 0],
  ixp: [0, 5.5],
  rs: [0, 10],
  cdn: [9.5, 5],
};

type DrawOpts = {
  ixpDown?: boolean;
  transitDown?: boolean;
  noIxp?: boolean;
  noRs?: boolean;
  transitTone?: Tone;
  ixpTone?: Tone;
  transitFlow?: number;
  ixpFlow?: number;
  pulse?: ("ispA" | "transit" | "ixp" | "cdn")[];
  packets?: Entity[];
  extra?: Entity[];
};

function draw({
  ixpDown = false,
  transitDown = false,
  noIxp = false,
  noRs = false,
  transitTone,
  ixpTone,
  transitFlow,
  ixpFlow,
  pulse = [],
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const tTone: Tone = transitDown ? "muted" : transitTone ?? (transitFlow ? "active" : "base");
  const iTone: Tone = ixpDown ? "muted" : ixpTone ?? (ixpFlow ? "done" : "base");

  const nodes: NodeSpec[] = [
    { id: "ispA", piece: "router", place: PLACES.ispA, name: "Eyeball ISP (AS64501)", pulse: pulse.includes("ispA") },
    {
      id: "transit",
      piece: "router",
      place: PLACES.transit,
      name: transitDown ? "Tier-1 (Down)" : "Tier-1 Transit",
      tone: tTone,
      down: transitDown,
      pulse: pulse.includes("transit"),
    },
    ...(!noIxp
      ? [
          {
            id: "ixp",
            piece: "balancer" as const,
            place: PLACES.ixp,
            name: ixpDown ? "IXP Fabric (Down)" : "City IXP Switch",
            tone: iTone,
            down: ixpDown,
            pulse: pulse.includes("ixp"),
          },
        ]
      : []),
    ...(!noIxp && !noRs
      ? [{ id: "rs", piece: "gate" as const, place: PLACES.rs, name: "IXP Route Server", tone: ixpDown ? ("muted" as const) : ("done" as const) }]
      : []),
    { id: "cdn", piece: "server", place: PLACES.cdn, name: "Video CDN (AS64502)", pulse: pulse.includes("cdn") },
  ];

  const links: LinkSpec[] = [
    ["ispA", "transit", { tone: tTone, flow: transitDown ? undefined : transitFlow }],
    ["transit", "cdn", { tone: tTone, flow: transitDown ? undefined : transitFlow }],
    ...(!noIxp
      ? [
          ["ispA", "ixp", { tone: iTone, flow: ixpDown ? undefined : ixpFlow }] as LinkSpec,
          ["ixp", "cdn", { tone: iTone, flow: ixpDown ? undefined : ixpFlow }] as LinkSpec,
          ...(!noRs ? [["ixp", "rs", { dashed: true, tone: ixpDown ? ("muted" as const) : ("done" as const) }] as LinkSpec] : []),
        ]
      : []),
  ];

  return topology(nodes, links, [...packets, ...extra]);
}

const bgpTable = (ixpActive = true, transitActive = false) =>
  ruleTable("bgp", [-4, 12.2], [
    { id: "hdr", cells: ["Route Path", "Local-Pref", "Cost / Mbps", "Status"], tone: "muted" },
    {
      id: "ixp",
      cells: ["City IXP (Direct)", "200", "$0 (peer)", ixpActive ? "Best" : "Down"],
      tone: ixpActive ? "done" : "active",
    },
    {
      id: "tr",
      cells: ["Tier-1 Transit", "100", "$0.50/Mbps", transitActive ? "Failover" : "Backup"],
      tone: transitActive ? "active" : undefined,
    },
  ]);

const steps: Step[] = [
  {
    title: "Paying transit to reach a neighbor in town",
    text: "Eyeball ISP and Video CDN sit in the same city, yet neither connects directly. Packets trombone through an upstream Tier-1 ISP hundreds of kilometers away—and both networks pay per Mbps.",
    scene: draw({
      noIxp: true,
      transitFlow: 1.4,
      transitTone: "active",
      packets: [
        packetAt("tr1", "transit", "ispA", leftOf(PLACES.transit), "42 ms", { tone: "active" }),
        packetAt("tr2", "cdn", "transit", leftOf(PLACES.cdn), "$0.50/M", { tone: "active" }),
      ],
    }),
    counters: counters({ Path: "Via Tier-1", Latency: "42 ms", "Transit fee": "Both pay" }),
  },
  {
    title: "Transit tiers and settlement-free core",
    text: "Tier-1 networks reach the entire global internet via settlement-free peering with each other, paying nobody. Tier-2 and regional ISPs buy upstream transit from Tier-1s to reach distant prefixes.",
    callout: { kind: "idea", text: "Customer pays provider; peers exchange only their own customer routes for free." },
    scene: draw({
      noIxp: true,
      transitFlow: 1,
      packets: [packetAt("dfz", "transit", "ispA", leftOf(PLACES.transit), "Full DFZ", { tone: "done" })],
    }),
    counters: counters({ "Tier-1": "0 upstream", "Tier-2": "Buys transit" }),
    lines: [0, 1],
  },
  {
    title: "Plug into a local IXP Ethernet switch",
    text: "An Internet Exchange Point (IXP) is a neutral Layer-2 switch fabric in a carrier hotel. Paying a flat port fee lets Eyeball ISP and Video CDN exchange local traffic at $0 per Mbps.",
    scene: draw({
      noRs: true,
      ixpFlow: 1.2,
      ixpTone: "done",
      packets: [
        packetAt("ix1", "ixp", "ispA", leftOf(PLACES.ixp), "100G port", { tone: "done" }),
        packetAt("ix2", "cdn", "ixp", leftOf(PLACES.cdn), "3 ms!", { tone: "done" }),
      ],
    }),
    counters: counters({ "IXP hop": "Layer-2 switch", Latency: "3 ms" }),
    lines: [2, 3],
  },
  {
    title: "Route server replaces N-squared BGP sessions",
    text: "With 300 members at an IXP, building bilateral eBGP sessions with everyone is painful. Each member opens one eBGP session to the IXP Route Server, which reflects routes cleanly.",
    callout: { kind: "idea", text: "The route server stays out of the data plane—packets still flow directly switch-port to switch-port." },
    scene: draw({
      ixpTone: "done",
      packets: [
        packetAt("rs1", "rs", "ixp", rightOf(PLACES.rs), "eBGP", { tone: "done" }),
      ],
    }),
    counters: counters({ "BGP sessions": "1 to RS", "Data path": "Direct L2" }),
    lines: [4],
  },
  {
    title: "Local-Pref 200 steers traffic onto the IXP",
    text: "Eyeball ISP tags IXP peer routes with BGP Local-Pref 200 and transit routes with 100. Outbound traffic picks the IXP automatically, slashing latency from 42 ms to 3 ms and cutting transit bills.",
    scene: draw({
      ixpFlow: 1.5,
      ixpTone: "done",
      packets: [packetAt("lp", "cdn", "ixp", leftOf(PLACES.cdn), "LP 200", { tone: "done" })],
      extra: bgpTable(true, false),
    }),
    counters: counters({ "Chosen path": "IXP (LP 200)", Savings: "$0 / Mbps" }),
    lines: [5],
  },
  {
    title: "Asymmetry, paid peering, and hot-potato",
    text: "If an eyeball ISP dumps 90% inbound video and sends little out, large peers may demand paid peering or de-peer. Meanwhile, hot-potato routing hands off packets at the earliest exit to save backbone haul.",
    callout: { kind: "watch-out", text: "Peering is only settlement-free when both sides gain roughly balanced value." },
    scene: draw({
      ixpFlow: 1.3,
      ixpTone: "active",
      pulse: ["ixp"],
      packets: [
        packetAt("asym", "ispA", "ixp", rightOf(PLACES.ispA), "9:1 ratio!", { tone: "active" }),
      ],
      extra: bgpTable(true, false),
    }),
    counters: counters({ Ratio: "9:1 inbound", Risk: "De-peering" }),
    lines: [6],
  },
  {
    title: "IXP fabric outage fails back to transit",
    text: "If the IXP switch fails, BGP drops the LP 200 peer paths and instantly converges onto the Tier-1 transit route (LP 100). Packets stay reachable, though latency and transit spend climb.",
    callout: { kind: "cost", text: "Always keep enough transit headroom to absorb peak IXP traffic during maintenance." },
    scene: draw({
      ixpDown: true,
      transitFlow: 1.4,
      transitTone: "active",
      packets: [packetAt("fo", "cdn", "transit", leftOf(PLACES.cdn), "LP 100 failover", { tone: "active" })],
      extra: bgpTable(false, true),
    }),
    counters: counters({ IXP: "Down", Failover: "Tier-1 (LP 100)" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Buy upstream transit for global reachability, then peer directly over local IXP switch fabrics using a route server and higher BGP Local-Pref so local traffic stays fast and cheap.",
    scene: draw({
      ixpFlow: 1.4,
      ixpTone: "done",
      packets: [packetAt("fin", "cdn", "ixp", leftOf(PLACES.cdn), "3 ms peer", { tone: "done" })],
      extra: bgpTable(true, false),
    }),
    counters: counters({ Local: "IXP (3 ms)", Global: "Tier-1 transit" }),
  },
];

type IxpState = { tick: number };

export const live: Live<IxpState> = {
  machines: [
    { id: "ixp", name: "City IXP Switch" },
    { id: "transit", name: "Tier-1 Transit" },
  ],
  every: 1.5,
  start: { tick: 0 },
  next: (s) => ({ tick: s.tick + 1 }),
  show: (_s, [ixpUp, transitUp]) => {
    if (!ixpUp && !transitUp) {
      return {
        title: "Both IXP and transit are down",
        text: "Neither the local IXP switch nor Tier-1 transit is reachable. Eyeball ISP is isolated from Video CDN until one path recovers.",
        scene: draw({ ixpDown: true, transitDown: true, extra: bgpTable(false, false) }),
        counters: counters({ Reachability: "Isolated", Path: "None" }),
      };
    }
    if (!ixpUp) {
      return {
        title: "IXP down: traffic shifts to paid Tier-1",
        text: "BGP withdraws LP 200 IXP routes and fails over to Tier-1 transit (LP 100). Reachability holds, at higher latency and per-Mbps cost.",
        scene: draw({ ixpDown: true, transitFlow: 1.4, transitTone: "active", extra: bgpTable(false, true) }),
        counters: counters({ Path: "Tier-1 (LP 100)", Latency: "42 ms" }),
        lines: [7],
      };
    }
    if (!transitUp) {
      return {
        title: "Transit down: local IXP peers still flow",
        text: "Global transit is offline, but local IXP peering stays healthy. Video CDN remains reachable in 3 ms while distant non-IXP networks drop.",
        scene: draw({ transitDown: true, ixpFlow: 1.4, ixpTone: "done", extra: bgpTable(true, false) }),
        counters: counters({ "Local IXP": "Up (3 ms)", "Global DFZ": "Down" }),
        lines: [2, 5],
      };
    }
    return {
      title: "IXP preferred over transit (LP 200)",
      text: "Both links are up. Eyeball ISP steers local CDN traffic over the settlement-free IXP fabric while keeping Tier-1 transit for global routes.",
      scene: draw({ ixpFlow: 1.4, ixpTone: "done", transitFlow: 0.4, extra: bgpTable(true, false) }),
      counters: counters({ "Local path": "IXP ($0/M)", Backup: "Tier-1 (LP 100)" }),
      lines: [5],
    };
  },
};

export const build: BuildSteps = (values) => {
  const gbps = readNumber(values.gbps, "Peering traffic in Gbps", 1, 500);
  if (typeof gbps === "string") return { error: gbps };
  const cents = readNumber(values.centsPerMbps, "Transit rate in cents per Mbps", 1, 500);
  if (typeof cents === "string") return { error: cents };

  const mbps = gbps * 1000;
  const transitBill = Math.round((mbps * cents) / 100);
  const ixpPortFee = gbps <= 10 ? 500 : gbps <= 100 ? 1500 : 4000;
  const savings = transitBill - ixpPortFee;

  return {
    steps: [
      {
        title: `Send ${gbps} Gbps via paid transit`,
        text: `At $${(cents / 100).toFixed(2)}/Mbps, shipping ${thousands(mbps)} Mbps through upstream transit costs $${thousands(transitBill)}/month and crosses extra hops.`,
        scene: draw({
          noIxp: true,
          transitFlow: 1.4,
          transitTone: "active",
          packets: [packetAt("b1", "cdn", "transit", leftOf(PLACES.cdn), `$${thousands(transitBill)}/mo`, { tone: "active" })],
        }),
        counters: counters({ Traffic: `${gbps} Gbps`, "Transit cost": `$${thousands(transitBill)}/mo` }),
        lines: [0, 1],
      },
      {
        title: `Offload onto an IXP port ($${thousands(ixpPortFee)}/mo)`,
        text:
          savings > 0
            ? `Moving ${gbps} Gbps to a flat-rate IXP port ($${thousands(ixpPortFee)}/mo) saves $${thousands(savings)}/month while dropping latency.`
            : `At ${gbps} Gbps and $${(cents / 100).toFixed(2)}/Mbps, transit ($${thousands(transitBill)}/mo) is still close to the IXP port fee ($${thousands(ixpPortFee)}/mo), though IXP still cuts latency.`,
        scene: draw({
          ixpFlow: 1.4,
          ixpTone: "done",
          packets: [packetAt("b2", "cdn", "ixp", leftOf(PLACES.cdn), `$${thousands(ixpPortFee)}/mo`, { tone: "done" })],
          extra: bgpTable(true, false),
        }),
        counters: counters({ "IXP port": `$${thousands(ixpPortFee)}/mo`, "Net savings": `$${thousands(Math.max(0, savings))}/mo` }),
        lines: [2, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ixp-and-peering",
  title: "IXPs, Transit Tiers & Settlement Peering",
  seoTitle: "IXPs, Transit Tiers & Settlement-Free Peering",
  description:
    "Compare paid upstream IP transit with local IXP peering fabrics, route servers, and BGP Local-Pref steering when links fail.",
  intro:
    "Networks either buy IP transit from an upstream provider for global reachability or peer directly with neighbors to swap local traffic. Internet Exchange Points (IXPs) let hundreds of networks meet on one shared Layer-2 switch fabric, cutting latency and transit bills.",
  code: [
    "tier1_peers: settlement-free full DFZ",
    "buy_transit(upstream): global reach, $/Mbps",
    "connect_ixp(port_fee): flat local fabric",
    "exchange customer prefixes at $0/Mbps",
    "session(ixp_route_server) -> N peers at once",
    "set BGP LOCAL_PREF: peer(200) > transit(100)",
    "watch traffic_ratio for paid-peering rules",
    "on ixp_failure: withdraw -> transit backup",
  ],
  steps,
  live: true,
  input: [
    { name: "gbps", label: "Local traffic offloaded in Gbps (1-500)", value: "40" },
    { name: "centsPerMbps", label: "Transit price in cents/Mbps (1-500)", value: "50" },
  ],
  questions: [
    {
      after: "Route server replaces N-squared BGP sessions",
      ask: "What is the role of an IXP Route Server?",
      options: [
        "It forwards every data packet between member networks at Layer 3",
        "It distributes BGP control-plane routes so members avoid opening N-squared peerings",
        "It assigns public IPv4 addresses via DHCP",
      ],
      answer: 1,
      why: "Members hold one eBGP session to the Route Server to learn peer prefixes, while data packets cross the L2 IXP switch directly.",
    },
    {
      after: "Local-Pref 200 steers traffic onto the IXP",
      ask: "Why do ISPs assign BGP Local-Pref 200 to IXP peer routes and 100 to transit routes?",
      options: [
        "To force outbound traffic onto free direct peering before paid upstream transit",
        "Because higher Local-Pref values mean lower priority in BGP",
        "To advertise IXP prefixes to Tier-1 customers",
      ],
      answer: 0,
      why: "BGP chooses the highest Local-Pref first, preferring free local IXP paths over paid transit whenever both exist.",
    },
  ],
  notes: [
    {
      title: "Customer, peer, and provider relationships",
      list: [
        "Transit (customer -> provider): you pay per Mbps and receive the full internet routing table.",
        "Settlement-free peering: two networks swap only their own and their customers' routes at zero traffic cost.",
        "Paid peering: one side pays the other for direct interconnection when traffic ratios are heavily skewed.",
      ],
    },
    {
      title: "Hot-potato vs cold-potato routing",
      paragraphs: [
        "In hot-potato routing, a network exits a packet to its peer at the closest IXP to save its own backbone capacity. Content providers sometimes use cold-potato routing (higher MED or selective announcements) to carry video closer to users on their own backbone.",
      ],
    },
    {
      title: "PeeringDB and port sizing",
      paragraphs: [
        "Before interconnecting, networks check PeeringDB to find shared IXPs, ASN peering policies (Open, Selective, Restrictive), and whether 10G, 100G, or 400G ports are available.",
      ],
    },
  ],
  keywords: ["ixp", "peering", "ip transit", "tier 1", "bgp local-pref", "route server", "settlement-free peering", "peeringdb"],
  related: [
    { path: "/networking/bgp-path-selection", why: "How BGP compares Local-Pref, AS_PATH, and MED to pick the best route." },
    { path: "/networking/bgp-autonomous-systems", why: "How ASNs exchange prefixes over TCP port 179." },
    { path: "/networking/anycast-routing", why: "How CDNs combine IXP peering with BGP Anycast PoPs." },
  ],
};
