import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places = {
  lan: [-9.5, 3.5],
  r1: [-3, 3.5],
  isp1: [4, 1],
  isp2: [4, 5.5],
  dst: [10.5, 3.5],
} satisfies Record<string, Place>;

const links: LinkSpec[] = [
  ["lan", "r1"],
  ["r1", "isp1"],
  ["r1", "isp2"],
  ["isp1", "dst"],
  ["isp2", "dst"],
];

type RibRow = { id: string; prefix: string; proto: string; ad: number; via: string; tone?: Tone };

function ribTable(rows: RibRow[]) {
  return ruleTable("rib", [-3, 11.5], [
    { id: "hdr", cells: ["Prefix", "Proto", "AD", "Next Hop"], tone: "base" },
    ...rows.map((r) => ({
      id: r.id,
      cells: [r.prefix, r.proto, String(r.ad), r.via],
      tone: r.tone,
    })),
  ]);
}

function draw(
  {
    isp1Down = false,
    r1Tone,
    isp1Tone,
    isp2Tone,
    dstTone,
    props = [],
  }: {
    isp1Down?: boolean;
    r1Tone?: Tone;
    isp1Tone?: Tone;
    isp2Tone?: Tone;
    dstTone?: Tone;
    props?: Entity[];
  } = {},
): Scene {
  const nodes: NodeSpec[] = [
    { id: "lan", piece: "phone", place: places.lan, name: "LAN" },
    { id: "r1", piece: "router", place: places.r1, name: "R1", tone: r1Tone },
    { id: "isp1", piece: "router", place: places.isp1, name: isp1Down ? "ISP-A (down)" : "ISP-A", tone: isp1Tone, down: isp1Down },
    { id: "isp2", piece: "router", place: places.isp2, name: "ISP-B", tone: isp2Tone },
    { id: "dst", piece: "server", place: places.dst, name: "10.50.0.10", tone: dstTone },
  ];
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "Two paths out, one routing table",
    text: "R1 connects to 10.50.0.0/24 through two providers: fast ISP-A and backup ISP-B. Every packet hitting R1 queries the Routing Information Base (RIB) to pick a next hop.",
    scene: draw({
      r1Tone: "base",
      props: [
        packetAt("p0", "r1", "lan", leftOf(places.r1), "10.50.0.10", { tone: "base" }),
        ...ribTable([{ id: "empty", prefix: "10.50.0.0/24", proto: "?", ad: 0, via: "?" }]),
      ],
    }),
    counters: counters({ Destination: "10.50.0.10", "Candidate paths": 2 }),
  },
  {
    title: "Static routes: manual entry, AD 1",
    text: "An engineer enters `ip route 10.50.0.0/24 via ISP-A`. Static routes stay fixed, consume no bandwidth or CPU for routing chatter, and get a top-priority Administrative Distance of 1.",
    scene: draw({
      r1Tone: "done",
      isp1Tone: "done",
      dstTone: "done",
      props: [
        packetAt("p1", "dst", "isp1", leftOf(places.dst), "via ISP-A", { tone: "done" }),
        ...ribTable([{ id: "s1", prefix: "10.50.0.0/24", proto: "Static", ad: 1, via: "ISP-A", tone: "done" }]),
      ],
    }),
    counters: counters({ Protocol: "Static", "Admin Distance": 1, "Next hop": "ISP-A" }),
    lines: [0, 1],
  },
  {
    title: "Dynamic routing discovers paths automatically",
    text: "Dynamic protocols like OSPF (AD 110) and eBGP (AD 20) continuously exchange topology updates, learning both ISP-A and ISP-B routes without anyone typing commands.",
    scene: draw({
      r1Tone: "base",
      isp1Tone: "done",
      isp2Tone: "done",
      props: ribTable([
        { id: "o1", prefix: "10.50.0.0/24", proto: "OSPF", ad: 110, via: "ISP-A", tone: "done" },
        { id: "o2", prefix: "10.50.0.0/24", proto: "OSPF", ad: 110, via: "ISP-B" },
      ]),
    }),
    counters: counters({ Protocol: "OSPF", "Admin Distance": 110, "Learned paths": 2 }),
    lines: [2],
  },
  {
    title: "Administrative Distance breaks protocol ties",
    text: "When Static (AD 1), BGP (AD 20), and OSPF (AD 110) all offer a route to 10.50.0.0/24, R1 installs the lowest Administrative Distance—Static wins over OSPF.",
    callout: { kind: "idea", text: "AD compares trustworthiness between routing sources; metric compares cost within the same protocol." },
    scene: draw({
      r1Tone: "done",
      isp1Tone: "done",
      props: ribTable([
        { id: "st", prefix: "10.50.0.0/24", proto: "Static", ad: 1, via: "ISP-A", tone: "done" },
        { id: "bg", prefix: "10.50.0.0/24", proto: "eBGP", ad: 20, via: "ISP-B", tone: "muted" },
        { id: "os", prefix: "10.50.0.0/24", proto: "OSPF", ad: 110, via: "ISP-B", tone: "muted" },
      ]),
    }),
    counters: counters({ Winner: "Static (AD 1)", Ignored: "eBGP (20), OSPF (110)" }),
    lines: [3, 4],
  },
  {
    title: "Static routes blackhole when ISP-A dies",
    text: "ISP-A fails upstream while R1's local port stays up. A plain static route (AD 1) stays stuck in the table, so R1 keeps throwing traffic into the dead ISP-A black hole.",
    callout: { kind: "watch-out", text: "Static routes do not verify end-to-end reachability unless paired with IP SLA tracking." },
    scene: draw({
      isp1Down: true,
      r1Tone: "active",
      props: [
        packetAt("drop", "isp1", "r1", leftOf(places.isp1), "DROP", { lost: true }),
        ...ribTable([
          { id: "st", prefix: "10.50.0.0/24", proto: "Static", ad: 1, via: "ISP-A", tone: "active" },
          { id: "os", prefix: "10.50.0.0/24", proto: "OSPF", ad: 110, via: "ISP-B", tone: "muted" },
        ]),
      ],
    }),
    counters: counters({ "Active route": "Static -> ISP-A", Result: "Blackhole drop" }),
    lines: [4],
  },
  {
    title: "Dynamic routing withdraws and fails over",
    text: "Without the stuck static route, OSPF detects missed Hellos on ISP-A, withdraws that path, and automatically promotes the backup OSPF route via ISP-B.",
    scene: draw({
      isp1Down: true,
      r1Tone: "done",
      isp2Tone: "done",
      dstTone: "done",
      props: [
        packetAt("failover", "dst", "isp2", leftOf(places.dst), "via ISP-B", { tone: "done" }),
        ...ribTable([
          { id: "os2", prefix: "10.50.0.0/24", proto: "OSPF", ad: 110, via: "ISP-B", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Active route": "OSPF -> ISP-B", Failover: "Automatic" }),
    lines: [5, 6],
  },
  {
    title: "Floating static route: manual backup via AD",
    text: "Want a manual backup without overriding OSPF? Set the static route's AD to 250. While OSPF (AD 110) is alive it wins; if OSPF vanishes, AD 250 floats to the top.",
    scene: draw({
      r1Tone: "done",
      isp1Tone: "done",
      props: ribTable([
        { id: "os", prefix: "10.50.0.0/24", proto: "OSPF", ad: 110, via: "ISP-A", tone: "done" },
        { id: "fl", prefix: "10.50.0.0/24", proto: "Static", ad: 250, via: "ISP-B", tone: "base" },
      ]),
    }),
    counters: counters({ Primary: "OSPF (AD 110)", Backup: "Floating static (250)" }),
    lines: [3, 4],
  },
  {
    title: "The whole idea",
    text: "Static routes give deterministic control (AD 1) with zero overhead, while dynamic protocols (OSPF, BGP) adapt automatically to link failures. Administrative Distance decides which source enters the routing table; toggle ISP-A in Live mode to test failover.",
    scene: draw({
      r1Tone: "done",
      isp1Tone: "done",
      dstTone: "done",
      props: ribTable([
        { id: "os", prefix: "10.50.0.0/24", proto: "OSPF", ad: 110, via: "ISP-A", tone: "done" },
        { id: "fl", prefix: "10.50.0.0/24", proto: "Static", ad: 250, via: "ISP-B" },
      ]),
    }),
    counters: counters({ "Static AD": 1, "eBGP AD": 20, "OSPF AD": 110 }),
  },
];

export const build: BuildSteps = ({ staticAd, ospfAd, ispAState }) => {
  const sAd = readNumber(staticAd, "Static AD", 1, 255);
  if (typeof sAd === "string") return { error: sAd };
  const oAd = readNumber(ospfAd, "OSPF AD", 1, 255);
  if (typeof oAd === "string") return { error: oAd };
  const state = ispAState.trim().toLowerCase();
  if (state !== "up" && state !== "down") return { error: "Enter up or down for ISP-A state." };

  const isp1Down = state === "down";
  const staticWins = sAd <= oAd;
  return {
    steps: [
      {
        title: `Compare Static (AD ${sAd}) vs OSPF (AD ${oAd})`,
        text: `R1 holds a static route via ISP-A (AD ${sAd}) and an OSPF route via ISP-B (AD ${oAd}). Lower Administrative Distance wins.`,
        scene: draw({
          isp1Down,
          r1Tone: "base",
          props: ribTable([
            { id: "s", prefix: "10.50.0.0/24", proto: "Static", ad: sAd, via: "ISP-A", tone: staticWins ? "done" : "muted" },
            { id: "o", prefix: "10.50.0.0/24", proto: "OSPF", ad: oAd, via: "ISP-B", tone: staticWins ? "muted" : "done" },
          ]),
        }),
        counters: counters({ "Static AD": sAd, "OSPF AD": oAd, Winner: staticWins ? "Static" : "OSPF" }),
        lines: [3, 4],
      },
      {
        title: staticWins && isp1Down ? "Static route hits ISP-A blackhole" : `Traffic succeeds via ${staticWins ? "ISP-A" : "ISP-B"}`,
        text:
          staticWins && isp1Down
            ? `Static (AD ${sAd}) beats OSPF (AD ${oAd}), but ISP-A is down! R1 keeps forwarding into the outage.`
            : staticWins
              ? `Static (AD ${sAd}) wins and ISP-A is healthy, so traffic reaches 10.50.0.10 via ISP-A.`
              : `OSPF (AD ${oAd}) beats floating static (AD ${sAd}), sending traffic cleanly via ISP-B.`,
        scene: draw({
          isp1Down,
          r1Tone: staticWins && isp1Down ? "active" : "done",
          isp1Tone: staticWins && !isp1Down ? "done" : undefined,
          isp2Tone: !staticWins ? "done" : undefined,
          dstTone: staticWins && isp1Down ? undefined : "done",
          props: [
            staticWins && isp1Down
              ? packetAt("res", "isp1", "r1", leftOf(places.isp1), "DROP", { lost: true })
              : packetAt("res", "dst", staticWins ? "isp1" : "isp2", leftOf(places.dst), "OK", { tone: "done" }),
            ...ribTable([
              { id: "s", prefix: "10.50.0.0/24", proto: "Static", ad: sAd, via: "ISP-A", tone: staticWins ? (isp1Down ? "active" : "done") : "muted" },
              { id: "o", prefix: "10.50.0.0/24", proto: "OSPF", ad: oAd, via: "ISP-B", tone: staticWins ? "muted" : "done" },
            ]),
          ],
        }),
        counters: counters({ Selected: staticWins ? "ISP-A" : "ISP-B", Result: staticWins && isp1Down ? "Dropped" : "Delivered" }),
        lines: staticWins && isp1Down ? [4] : [5, 6],
      },
    ],
  };
};

type FailoverState = {
  route: "isp1" | "isp2";
  holdTicks: number;
  delivered: number;
  dropped: number;
};

export const live: Live<FailoverState> = {
  machines: [{ id: "isp1", name: "ISP-A (fiber)" }],
  every: 1.5,
  start: { route: "isp1", holdTicks: 0, delivered: 0, dropped: 0 },
  next: (state, [isp1Up]) => {
    if (isp1Up) {
      return {
        route: "isp1",
        holdTicks: 0,
        delivered: state.delivered + 1,
        dropped: state.dropped,
      };
    }
    if (state.route === "isp1") {
      const nextHold = state.holdTicks + 1;
      if (nextHold >= 2) {
        return { route: "isp2", holdTicks: 0, delivered: state.delivered, dropped: state.dropped + 1 };
      }
      return { route: "isp1", holdTicks: nextHold, delivered: state.delivered, dropped: state.dropped + 1 };
    }
    return { route: "isp2", holdTicks: 0, delivered: state.delivered + 1, dropped: state.dropped };
  },
  show: (state, [isp1Up]) => {
    const down = !isp1Up;
    const blackholing = down && state.route === "isp1";
    const title = blackholing
      ? "ISP-A down: waiting on OSPF dead timer"
      : down
        ? "OSPF failed over to ISP-B (AD 110)"
        : "Primary path healthy via ISP-A";
    const text = blackholing
      ? "ISP-A stopped answering. Until OSPF detects missed Hellos and withdraws the route, packets drop."
      : down
        ? "Dynamic routing withdrew ISP-A and installed ISP-B. Traffic flows cleanly; bring ISP-A up to fail back."
        : "Both links are healthy; OSPF routes across ISP-A while keeping ISP-B ready as backup.";
    return {
      title,
      text,
      scene: draw({
        isp1Down: down,
        r1Tone: blackholing ? "active" : "done",
        isp1Tone: !down ? "done" : undefined,
        isp2Tone: down && !blackholing ? "done" : undefined,
        dstTone: blackholing ? undefined : "done",
        props: [
          blackholing
            ? packetAt("live-pkt", "isp1", "r1", leftOf(places.isp1), "DROP", { lost: true })
            : packetAt("live-pkt", "dst", state.route, leftOf(places.dst), "OK", { tone: "done" }),
          ...ribTable([
            {
              id: "os1",
              prefix: "10.50.0.0/24",
              proto: "OSPF",
              ad: 110,
              via: "ISP-A",
              tone: down && !blackholing ? "muted" : blackholing ? "active" : "done",
            },
            {
              id: "os2",
              prefix: "10.50.0.0/24",
              proto: "OSPF",
              ad: 110,
              via: "ISP-B",
              tone: down && !blackholing ? "done" : "muted",
            },
          ]),
        ],
      }),
      counters: counters({
        "Active via": state.route === "isp1" ? "ISP-A" : "ISP-B",
        Delivered: state.delivered,
        Dropped: state.dropped,
      }),
      lines: blackholing ? [4] : [5, 6],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "static-vs-dynamic-routing",
  title: "Static vs Dynamic Routing Tables",
  seoTitle: "Static vs Dynamic Routing: Admin Distance & Failover",
  description:
    "Compare static routes, OSPF, and BGP inside a router's RIB, see how Administrative Distance picks winners, and test link failover live.",
  intro:
    "Routers combine manually entered static routes with paths learned by dynamic protocols like OSPF and BGP. Administrative Distance ranks how trustworthy each source is, while dynamic protocols automatically withdraw dead paths when links fail.",
  code: [
    "static: admin enters prefix -> next_hop",
    "  lowest Admin Distance (AD = 1), no updates",
    "dynamic: OSPF (AD 110) / eBGP (AD 20) sync",
    "RIB selection: install lowest AD candidate",
    "if static next_hop fails: traffic blackholes",
    "if dynamic peer fails: withdraw, use backup",
    "floating static: set AD > dynamic for backup",
  ],
  steps,
  live: true,
  input: [
    { name: "staticAd", label: "Static route AD (1-255)", value: "1" },
    { name: "ospfAd", label: "OSPF route AD (1-255)", value: "110" },
    { name: "ispAState", label: "ISP-A link (up or down)", value: "up" },
  ],
  questions: [
    {
      after: "Administrative Distance breaks protocol ties",
      ask: "A router learns 10.50.0.0/24 from OSPF (AD 110, cost 10) and eBGP (AD 20, 3 AS hops). Which enters the routing table?",
      options: [
        "OSPF, because its cost 10 is smaller than 20",
        "eBGP, because AD 20 is lower than AD 110",
        "Both equally via ECMP",
      ],
      answer: 1,
      why: "Administrative Distance is compared before protocol metrics; lower AD (20 < 110) wins.",
    },
    {
      after: "Static routes blackhole when ISP-A dies",
      ask: "Why is a floating static route configured with AD 250 instead of AD 1?",
      options: [
        "To stay inactive while OSPF (AD 110) is healthy, and take over only if OSPF disappears",
        "To double forwarding speed across fiber links",
        "Because static routes cannot use AD 1 on WAN interfaces",
      ],
      answer: 0,
      why: "Giving the backup static route AD 250 lets OSPF (AD 110) win normally and activates the static route only when OSPF loses all routes.",
    },
  ],
  notes: [
    {
      title: "Standard Administrative Distances (Cisco / industry convention)",
      list: [
        "Connected interface: AD 0",
        "Static route: AD 1",
        "eBGP: AD 20 | OSPF: AD 110 | IS-IS: AD 115 | RIP: AD 120 | iBGP: AD 200",
      ],
    },
    {
      title: "When to pick static vs dynamic",
      list: [
        "Static: single-homed branch stubs, default gateways, or predictable management subnets.",
        "Dynamic (OSPF, IS-IS, BGP): multi-homed links, redundant spine-leaf fabrics, and WAN failover.",
      ],
    },
    {
      title: "Administrative Distance vs Metric",
      paragraphs: [
        "Administrative Distance compares different routing protocols (Static vs OSPF vs BGP) and is local to one router. Metrics (like OSPF cost or RIP hop count) only compare competing paths learned by the same protocol.",
      ],
    },
  ],
  keywords: ["static routing", "dynamic routing", "administrative distance", "rib", "floating static route", "ospf", "failover"],
  related: [
    { path: "/networking/longest-prefix-match", why: "How a router picks among installed prefixes of different lengths." },
    { path: "/networking/ospf-link-state", why: "How OSPF floods link states to compute dynamic shortest paths." },
    { path: "/networking/ecmp-multipath", why: "What happens when two dynamic paths tie on both AD and metric." },
  ],
};
