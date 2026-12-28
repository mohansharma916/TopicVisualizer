import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  user: [-10, 4],
  rec: [-3, 4],
  auth: [0, 0],
  eu: [8.5, 2],
  us: [8.5, 6],
};

function geoScene({
  userLabel = "EU User",
  recLabel = "ISP Resolver",
  euDown = false,
  usDown = false,
  euTone,
  usTone,
  authTone,
  recTone,
  userToEu = false,
  userToUs = false,
  props = [],
}: {
  userLabel?: string;
  recLabel?: string;
  euDown?: boolean;
  usDown?: boolean;
  euTone?: Tone;
  usTone?: Tone;
  authTone?: Tone;
  recTone?: Tone;
  userToEu?: boolean;
  userToUs?: boolean;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "user", piece: "phone", place: NODES.user, name: userLabel },
    { id: "rec", piece: "cache", place: NODES.rec, name: recLabel, tone: recTone },
    { id: "auth", piece: "server", place: NODES.auth, name: "GeoDNS Auth", tone: authTone },
    { id: "eu", piece: "server", place: NODES.eu, name: euDown ? "EU-West (Down)" : "EU-West .20", tone: euDown ? "muted" : euTone, down: euDown },
    { id: "us", piece: "server", place: NODES.us, name: usDown ? "US-East (Down)" : "US-East .10", tone: usDown ? "muted" : usTone, down: usDown },
  ];
  const links: LinkSpec[] = [
    ["user", "rec", { tone: recTone ?? "base", flow: 1 }],
    ["rec", "auth", { tone: authTone ?? "base", flow: authTone ? 1 : 0 }],
    ["user", "eu", { tone: euDown ? "active" : userToEu ? "done" : "muted", dashed: true, flow: userToEu ? 1 : 0 }],
    ["user", "us", { tone: usDown ? "active" : userToUs ? "done" : "muted", dashed: true, flow: userToUs ? 1 : 0 }],
  ];
  return topology(nodes, links, props);
}

const geoRows = (
  hl: Partial<Record<"eu" | "us" | "def", Tone>>,
  euStatus = "UP (w=80)",
  usStatus = "UP (w=20)",
  ttl = "60 s",
) =>
  ruleTable("geodns", [-5.2, 11.5], [
    { id: "hdr", cells: ["Client Subnet / ECS", "Region", "Answer IP", "Health / Weight", "TTL"], tone: "muted" },
    { id: "eu", cells: ["193.0.0.0/8 (EU)", "EU-West", "198.51.100.20", euStatus, ttl], tone: hl.eu },
    { id: "us", cells: ["198.51.0.0/16 (US)", "US-East", "198.51.100.10", usStatus, ttl], tone: hl.us },
    { id: "def", cells: ["0.0.0.0/0 (Global)", "Fallback", "198.51.100.10", "UP (default)", ttl], tone: hl.def },
  ]);

const steps: Step[] = [
  {
    title: "One static A record adds ocean latency",
    text: "If `app.example.com` always answers with a single US-East IP (`198.51.100.10`), a browser in Frankfurt crosses the Atlantic (95 ms RTT) even though an EU-West cluster sits 12 ms away.",
    scene: geoScene({
      usTone: "active",
      userToUs: true,
      props: [
        packetAt("s1-us", "us", "user", leftOf(NODES.us), "95 ms RTT", { tone: "active" }),
        ...geoRows({ us: "active" }, "Unused", "100% traffic", "3600 s"),
      ],
    }),
    counters: counters({ "EU->US RTT": "95 ms", "EU-West": "Idle" }),
  },
  {
    title: "Round-robin DNS balances load, not distance",
    text: "Returning both IPs `[.10, .20]` in rotating order splits traffic 50/50 without checking geography. Half of EU visitors still get sent to Virginia at 95 ms.",
    scene: geoScene({
      euTone: "done",
      usTone: "active",
      userToEu: true,
      userToUs: true,
      props: [
        packetAt("s2-a", "rec", "auth", rightOf(NODES.rec), "[.10, .20]", { tone: "base" }),
        ...geoRows({ eu: "base", us: "base" }, "50% blind", "50% blind", "300 s"),
      ],
    }),
    lines: [0],
    counters: counters({ Mode: "Round-robin", "EU hit rate": "Only 50%" }),
  },
  {
    title: "GeoDNS matches resolver subnet to region",
    text: "An authoritative GeoDNS server inspects the source subnet in its lookup table and tailors each DNS answer: European resolvers receive `198.51.100.20` (12 ms), while US resolvers receive `.10`.",
    scene: geoScene({
      authTone: "done",
      euTone: "done",
      userToEu: true,
      props: [
        packetAt("s3-ans", "rec", "auth", rightOf(NODES.rec), "A -> .20", { tone: "done" }),
        packetAt("s3-go", "eu", "user", leftOf(NODES.eu), "12 ms!", { tone: "done" }),
        ...geoRows({ eu: "done" }),
      ],
    }),
    lines: [1, 2],
    counters: counters({ Match: "193.0.0.0/8", Answer: "198.51.100.20", RTT: "12 ms" }),
  },
  {
    title: "EDNS Client Subnet fixes public resolvers",
    text: "If an EU user sends DNS to a remote public resolver PoP, GeoDNS sees the resolver's IP instead of the user's! EDNS Client Subnet (ECS, RFC 7871) attaches the user's truncated `/24` prefix.",
    callout: { kind: "idea", text: "Truncating to /24 preserves region accuracy for GeoDNS while avoiding exposing exact user IPs." },
    scene: geoScene({
      recLabel: "Public DNS (ECS)",
      recTone: "done",
      authTone: "done",
      euTone: "done",
      userToEu: true,
      props: [
        packetAt("s4-ecs", "auth", "rec", leftOf(NODES.auth), "ECS 193.1.2.0/24", { tone: "done" }),
        ...geoRows({ eu: "done" }),
      ],
    }),
    lines: [1],
    counters: counters({ Extension: "EDNS0 ECS", Prefix: "/24 masked", Accuracy: "Regional" }),
  },
  {
    title: "Weighted records split traffic for canaries",
    text: "Weighted DNS assigns percentage shares across healthy endpoints—for example 80% to EU-v1 and 20% to a canary or smaller US pool—letting operators shift load gradually across regions.",
    scene: geoScene({
      authTone: "done",
      euTone: "done",
      usTone: "base",
      userToEu: true,
      props: [
        packetAt("s5-w", "rec", "auth", rightOf(NODES.rec), "w=80% EU", { tone: "done" }),
        ...geoRows({ eu: "done", us: "base" }, "UP (w=80)", "UP (w=20)", "60 s"),
      ],
    }),
    lines: [3, 4],
    counters: counters({ "EU weight": "80%", "US weight": "20%" }),
  },
  {
    title: "Health checks drop failed regions cleanly",
    text: "Active health probes hit each endpoint every 5 s. When EU-West stops responding, GeoDNS removes `.20` from its answer pool and immediately answers fresh queries with healthy US-East `.10`.",
    scene: geoScene({
      authTone: "active",
      euDown: true,
      usTone: "done",
      userToUs: true,
      props: [
        packetAt("s6-fo", "rec", "auth", rightOf(NODES.rec), "Failover .10", { tone: "active" }),
        ...geoRows({ eu: "active", us: "done" }, "DOWN (0%)", "UP (failover)", "60 s"),
      ],
    }),
    lines: [5],
    counters: counters({ "EU-West": "Unhealthy", "New answers": "US-East .10" }),
  },
  {
    title: "Stale TTL caches lag during failover",
    text: "Wait: if the old `.20` record carried `TTL = 3600s` (1 hour), ISP resolvers and browsers keep returning the dead `.20` IP until their timer hits zero! Short 30–60 s TTLs bound outage lag.",
    callout: { kind: "cost", text: "Dropping TTL from 3600 s to 30 s slashes failover lag, but multiplies authoritative DNS QPS up to 120x." },
    scene: geoScene({
      recTone: "active",
      euDown: true,
      userToEu: true,
      props: [
        packetAt("s7-stale", "eu", "user", leftOf(NODES.eu), "cached .20!", { lost: true }),
        ...geoRows({ eu: "active" }, "DOWN (stale!)", "UP", "3540 s left"),
      ],
    }),
    lines: [6],
    counters: counters({ "Cached IP": ".20 (dead!)", "TTL left": "3540 s", Failover: "Blocked by cache" }),
  },
  {
    title: "The whole idea",
    text: "GeoDNS + EDNS Client Subnet maps users to their nearest healthy region, weighted routing splits load cleanly, and low TTLs trade higher DNS query volume for faster failover.",
    scene: geoScene({
      authTone: "done",
      euTone: "done",
      userToEu: true,
      props: [
        packetAt("s8-ok", "eu", "user", leftOf(NODES.eu), "12 ms EU", { tone: "done" }),
        ...geoRows({ eu: "done" }, "UP (w=80)", "UP (w=20)", "60 s"),
      ],
    }),
    counters: counters({ Routing: "ECS + Weight", "Failover lag": "<= TTL" }),
  },
];

export const build: BuildSteps = (values) => {
  const region = values.userRegion.trim().toLowerCase();
  const ttlSec = readNumber(values.ttlSec, "DNS TTL in seconds", 10, 3600);
  const euHealth = values.euHealth.trim().toLowerCase();
  if (region !== "eu" && region !== "us") return { error: "User region must be eu or us." };
  if (typeof ttlSec === "string") return { error: ttlSec };
  if (euHealth !== "up" && euHealth !== "down") return { error: "EU-West health must be up or down." };

  const euUp = euHealth === "up";
  const target = region === "eu" && euUp ? "eu" : "us";
  const ip = target === "eu" ? "198.51.100.20" : "198.51.100.10";
  const rtt = region === "eu" ? (euUp ? 12 : 95) : 14;

  return {
    steps: [
      {
        title: `GeoDNS lookup for ${region.toUpperCase()} (${euUp ? "EU healthy" : "EU down"})`,
        text: `GeoDNS checks ECS subnet for ${region.toUpperCase()} and server health. It returns ${ip} (${target.toUpperCase()}) with TTL = ${ttlSec} s.`,
        scene: geoScene({
          userLabel: `${region.toUpperCase()} User`,
          authTone: "done",
          euDown: !euUp,
          euTone: target === "eu" ? "done" : undefined,
          usTone: target === "us" ? "done" : undefined,
          userToEu: target === "eu",
          userToUs: target === "us",
          props: [
            packetAt("b-ans", "rec", "auth", rightOf(NODES.rec), ip, { tone: "done" }),
            ...geoRows(
              { [region]: euUp ? "done" : "active", ...(region === "eu" && !euUp ? { us: "done" } : {}) },
              euUp ? "UP (w=80)" : "DOWN (0%)",
              "UP (w=20)",
              `${ttlSec} s`,
            ),
          ],
        }),
        counters: counters({ Region: region.toUpperCase(), Answer: ip, TTL: `${ttlSec} s` }),
        lines: euUp ? [1, 2] : [5],
      },
      {
        title: euUp ? `Traffic lands in ${rtt} ms` : `Cache lag worst case: ${ttlSec} s`,
        text: euUp
          ? `Clients connect to ${ip} in ${rtt} ms. If ${target.toUpperCase()} fails next, resolvers cache that stale IP for up to ${ttlSec} s.`
          : `New queries reach US-East (${ip}) at ${rtt} ms, but any resolver still holding a cached .20 answer stalls up to ${ttlSec} s.`,
        scene: geoScene({
          userLabel: `${region.toUpperCase()} User`,
          euDown: !euUp,
          euTone: target === "eu" ? "done" : undefined,
          usTone: target === "us" ? "done" : undefined,
          userToEu: target === "eu",
          userToUs: target === "us",
          props: [
            packetAt("b-go", target, "user", leftOf(NODES[target]), `${rtt} ms`, { tone: "done" }),
            ...geoRows(
              { [region]: euUp ? "done" : "active" },
              euUp ? "UP (w=80)" : "DOWN (0%)",
              "UP (w=20)",
              `${ttlSec} s`,
            ),
          ],
        }),
        counters: counters({ Target: target.toUpperCase(), RTT: `${rtt} ms`, "Max cache lag": `${ttlSec} s` }),
        lines: [6],
      },
    ],
  };
};

type GeoState = { tick: number; cachedIp: ".20" | ".10"; ttlLeft: number };

export const live: Live<GeoState> = {
  machines: [
    { id: "eu", name: "EU-West .20" },
    { id: "us", name: "US-East .10" },
  ],
  every: 1,
  start: { tick: 0, cachedIp: ".20", ttlLeft: 4 },
  next(state, [euUp, usUp]) {
    const tick = state.tick + 1;
    const ttl = state.ttlLeft - 1;
    if (ttl > 0) return { tick, cachedIp: state.cachedIp, ttlLeft: ttl };
    // Cache expired: resolver re-queries GeoDNS auth for EU user
    const nextIp: ".20" | ".10" = euUp ? ".20" : usUp ? ".10" : state.cachedIp;
    return { tick, cachedIp: nextIp, ttlLeft: 4 };
  },
  show(state, [euUp, usUp]) {
    const bothDown = !euUp && !usUp;
    const stale = (state.cachedIp === ".20" && !euUp) || (state.cachedIp === ".10" && !usUp);

    const title = bothDown
      ? "Both regions down: service unreachable"
      : stale
        ? `Stale TTL cache sends EU user to dead ${state.cachedIp}`
        : state.cachedIp === ".20"
          ? "GeoDNS routes EU user to EU-West .20"
          : "Failover complete: EU user routed to US-East .10";

    const text = bothDown
      ? "Both EU-West and US-East are offline. Bring either region back online to restore DNS answers."
      : stale
        ? `Health checks already saw the outage, but ISP Resolver still has ${state.ttlLeft} s left on its cached ${state.cachedIp} record.`
        : `ISP Resolver serves ${state.cachedIp} (TTL ${state.ttlLeft} s). Toggle EU-West off to watch cache lag vs failover.`;

    return {
      title,
      text,
      scene: geoScene({
        euDown: !euUp,
        usDown: !usUp,
        euTone: state.cachedIp === ".20" && euUp ? "done" : undefined,
        usTone: state.cachedIp === ".10" && usUp ? "done" : undefined,
        recTone: stale ? "active" : "done",
        userToEu: state.cachedIp === ".20",
        userToUs: state.cachedIp === ".10",
        props: geoRows(
          { eu: !euUp ? "active" : state.cachedIp === ".20" ? "done" : undefined, us: !usUp ? "active" : state.cachedIp === ".10" ? "done" : undefined },
          euUp ? "UP (w=80)" : "DOWN",
          usUp ? "UP (w=20)" : "DOWN",
          `${state.ttlLeft} s`,
        ),
      }),
      counters: counters({
        "Cached IP": state.cachedIp,
        "TTL left": `${state.ttlLeft} s`,
        Status: bothDown ? "Outage" : stale ? "Stale cache!" : "Healthy",
      }),
      lines: stale ? [6] : [1, 2],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "dns-load-balancing",
  title: "GeoDNS, Weighted Routing & TTL",
  seoTitle: "GeoDNS, Weighted Routing & DNS TTL Cache Lag",
  description:
    "Learn how GeoDNS maps EDNS Client Subnet prefixes to regional IPs, splits traffic by weight, and why cached DNS TTLs delay failover.",
  intro:
    "Before a browser opens TCP, DNS decides which data center receives the connection. GeoDNS inspects EDNS Client Subnet prefixes and health checks to return the closest healthy regional IP, while weighted records split canary traffic—and TTL timers determine how long stale cached answers linger during an outage.",
  code: [
    "round_robin(ips) // ignores user location",
    "subnet = pkt.edns_client_subnet ?? pkt.src_ip",
    "pool = geo_table.longest_match(subnet)",
    "healthy = [ep for ep in pool if ep.up]",
    "return weighted_pick(healthy), ttl=60",
    "// on health fail: remove ep from healthy",
    "// stale caches still use ep until ttl == 0",
  ],
  steps,
  live: true,
  input: [
    { name: "userRegion", label: "User region: eu or us", value: "eu" },
    { name: "ttlSec", label: "DNS record TTL in seconds (10 to 3600)", value: "60" },
    { name: "euHealth", label: "EU-West health: up or down", value: "down" },
  ],
  questions: [
    {
      after: "EDNS Client Subnet fixes public resolvers",
      ask: "Why does GeoDNS often miss the mark when a user switches from their local ISP resolver to a centralized public resolver?",
      options: [
        "Without EDNS Client Subnet, GeoDNS only sees the resolver's IP, which may be in another region",
        "Public resolvers strip the domain name before querying authoritative servers",
        "GeoDNS only works over TCP port 443",
      ],
      answer: 0,
      why: "Authoritative servers see the recursive resolver's source IP unless EDNS0 Client Subnet (RFC 7871) forwards the user's truncated /24 prefix.",
    },
    {
      after: "Stale TTL caches lag during failover",
      ask: "EU-West crashes at t=0, and GeoDNS removes its IP by t=5 s. Why do some users still fail to connect 20 minutes later?",
      options: [
        "Their resolvers cached the old IP under a 3600 s TTL and will not re-query until it expires",
        "BGP cannot route traffic to US-East once EU-West fails",
        "Browsers ignore DNS answers shorter than 4 bytes",
      ],
      answer: 0,
      why: "DNS is pull-based and cached by resolvers and OS stubs; authoritative changes cannot push invalidations to existing caches before TTL hits 0.",
    },
  ],
  notes: [
    {
      title: "GeoDNS vs IP Anycast",
      list: [
        "GeoDNS operates at Layer 7 in DNS answers: great for weighted canary splits and steering traffic away from overloaded clusters, but slow to fail over due to TTL caching.",
        "IP Anycast operates at Layer 3 in BGP: failover happens in seconds without DNS cache lag, but lacks fine-grained weighted splits.",
      ],
    },
    {
      title: "Why TTL=0 is rarely a good idea",
      paragraphs: [
        "Setting TTL=0 forces recursive resolvers to query your authoritative servers on every request, multiplying DNS traffic, adding lookup latency on every page load, and risking outages if your DNS provider hiccups. Most production services use 30–60 s for active failover records.",
      ],
    },
    {
      title: "Browsers and OS stub caches ignore tiny TTLs",
      paragraphs: [
        "Some enterprise resolvers and legacy client stubs clamp very low TTLs (e.g., treating TTL=5 s as 60 s) to protect themselves from query storms, and browsers keep their own in-memory socket/DNS cache.",
      ],
    },
  ],
  keywords: ["GeoDNS", "DNS load balancing", "weighted routing", "DNS TTL", "EDNS Client Subnet", "ECS", "failover", "round-robin DNS"],
  related: [
    { path: "/networking/anycast-routing", why: "Compare DNS-based regional steering with BGP Layer-3 Anycast." },
    { path: "/networking/dns-anycast-and-doh", why: "Trace the full recursive lookup chain behind each DNS query." },
    { path: "/system-design/load-balancing", why: "Pair global DNS routing with L4/L7 regional load balancers." },
  ],
};
