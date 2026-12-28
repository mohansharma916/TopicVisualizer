import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places: Record<string, Place> = {
  "user-tokyo": [-10, 1],
  "user-london": [-10, 4.5],
  "user-nyc": [-10, 8],
  "isp-tokyo": [-3, 1],
  "isp-london": [-3, 4.5],
  "isp-nyc": [-3, 8],
  "pop-tokyo": [5, 1],
  "pop-london": [5, 4.5],
  "pop-nyc": [5, 8],
};

type Region = "tokyo" | "london" | "nyc";
const regions: Region[] = ["tokyo", "london", "nyc"];
const labelOf: Record<Region, string> = { tokyo: "Tokyo", london: "London", nyc: "NYC" };
const rtt: Record<Region, Record<Region, number>> = {
  tokyo: { tokyo: 12, london: 190, nyc: 155 },
  london: { tokyo: 190, london: 9, nyc: 74 },
  nyc: { tokyo: 155, london: 74, nyc: 11 },
};

function nearestPop(user: Region, up: Record<Region, boolean>): Region | null {
  const candidates = regions.filter((r) => up[r]);
  if (candidates.length === 0) return null;
  return candidates.reduce((best, r) => (rtt[user][r] < rtt[user][best] ? r : best), candidates[0]);
}

function anycastScene({
  unicast = false,
  up = { tokyo: true, london: true, nyc: true },
  ddosLondon = false,
  flapTokyo = false,
  props = [],
}: {
  unicast?: boolean;
  up?: Record<Region, boolean>;
  ddosLondon?: boolean;
  flapTokyo?: boolean;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    ...regions.map((r): NodeSpec => ({
      id: `user-${r}`,
      piece: "phone",
      place: places[`user-${r}`],
      name: ddosLondon && r === "london" ? "EU Botnet + Users" : `${labelOf[r]} user`,
      tone: ddosLondon && r === "london" ? "active" : "base",
    })),
    ...regions.map((r): NodeSpec => ({
      id: `isp-${r}`,
      piece: "router",
      place: places[`isp-${r}`],
      name: `${labelOf[r]} ISP`,
      tone: flapTokyo && r === "tokyo" ? "active" : "base",
      ...(flapTokyo && r === "tokyo" ? { pulse: true } : {}),
    })),
    ...regions.map((r): NodeSpec => {
      if (unicast && r !== "nyc") {
        return { id: `pop-${r}`, piece: "server", place: places[`pop-${r}`], name: `${labelOf[r]} (none)`, tone: "muted", down: true };
      }
      const isUp = up[r];
      return {
        id: `pop-${r}`,
        piece: "server",
        place: places[`pop-${r}`],
        name: isUp ? `${labelOf[r]} PoP` : `${labelOf[r]} (Down)`,
        tone: !isUp ? "muted" : ddosLondon && r === "london" ? "active" : "done",
        ...(!isUp ? { down: true } : ddosLondon && r === "london" ? { pulse: true } : {}),
      };
    }),
  ];

  const links: LinkSpec[] = [];
  for (const r of regions) {
    const target = unicast ? "nyc" : flapTokyo && r === "tokyo" ? "nyc" : nearestPop(r, up);
    const hasRoute = target !== null;
    links.push([`user-${r}`, `isp-${r}`, { tone: ddosLondon && r === "london" ? "active" : hasRoute ? "done" : "muted", flow: hasRoute ? 1 : 0 }]);
    if (target) {
      const isLocal = target === r;
      links.push([
        `isp-${r}`,
        `pop-${target}`,
        {
          tone: flapTokyo && r === "tokyo" ? "active" : ddosLondon && target === "london" ? "active" : isLocal ? "done" : "base",
          flow: 1,
          ...(!isLocal ? { dashed: true } : {}),
        },
      ]);
    }
  }
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "One unicast server hurts distant users",
    text: "When 198.51.100.1 lives only in NYC, Tokyo users cross the Pacific (155 ms) and London crosses the Atlantic (74 ms). If NYC goes down, everyone loses service.",
    scene: anycastScene({
      unicast: true,
      props: [packetAt("u1", "pop-nyc", "isp-tokyo", leftOf(places["pop-nyc"]), "155 ms", { tone: "active" })],
    }),
    counters: counters({ "Tokyo RTT": "155 ms", "London RTT": "74 ms", "NYC RTT": "11 ms" }),
  },
  {
    title: "Announce the same prefix from three PoPs",
    text: "With IP Anycast, Tokyo, London, and NYC PoPs all announce the identical 198.51.100.0/24 prefix into BGP. One IP address now lives in three places at once.",
    callout: { kind: "idea", text: "Clients need zero special logic—they just send packets to 198.51.100.1 as usual." },
    scene: anycastScene(),
    counters: counters({ Prefix: "198.51.100.0/24", "Active PoPs": "Tokyo, London, NYC" }),
    lines: [0, 1],
  },
  {
    title: "BGP routes each user to the nearest PoP",
    text: "Each regional ISP picks the BGP route with the shortest AS_PATH. Tokyo ISP reaches Tokyo PoP in 12 ms, London hits London in 9 ms, NYC hits NYC in 11 ms.",
    scene: anycastScene({
      props: [
        packetAt("t1", "pop-tokyo", "isp-tokyo", leftOf(places["pop-tokyo"]), "12 ms", { tone: "done" }),
        packetAt("l1", "pop-london", "isp-london", leftOf(places["pop-london"]), "9 ms", { tone: "done" }),
        packetAt("n1", "pop-nyc", "isp-nyc", leftOf(places["pop-nyc"]), "11 ms", { tone: "done" }),
      ],
    }),
    counters: counters({ Tokyo: "12 ms", London: "9 ms", NYC: "11 ms" }),
    lines: [2],
  },
  {
    title: "When a PoP fails, BGP withdraws its route",
    text: "If the Tokyo PoP goes offline, its edge router drops BGP peering and withdraws 198.51.100.0/24. Tokyo ISP removes the dead local route.",
    scene: anycastScene({
      up: { tokyo: false, london: true, nyc: true },
      props: [packetAt("wd", "isp-tokyo", "user-tokyo", rightOf(places["isp-tokyo"]), "WITHDRAW", { tone: "active" })],
    }),
    counters: counters({ "Tokyo PoP": "Down", Action: "BGP WITHDRAW" }),
    lines: [3, 4],
  },
  {
    title: "Traffic fails over to the next nearest PoP",
    text: "Tokyo ISP immediately selects the next shortest BGP route—NYC PoP (155 ms)—without changing DNS or client configuration. Service stays online.",
    scene: anycastScene({
      up: { tokyo: false, london: true, nyc: true },
      props: [packetAt("fo", "pop-nyc", "isp-tokyo", leftOf(places["pop-nyc"]), "failover 155ms", { tone: "done" })],
    }),
    counters: counters({ "Tokyo user": "-> NYC PoP", Status: "Online" }),
    lines: [4],
  },
  {
    title: "DDoS floods stay contained at one edge",
    text: "A botnet in Europe floods 198.51.100.1. BGP keeps all European attack traffic inside the London PoP, leaving Tokyo and NYC completely unaffected.",
    callout: { kind: "idea", text: "Anycast spreads and isolates volumetric attacks across global scrubbing PoPs." },
    scene: anycastScene({
      ddosLondon: true,
      props: [packetAt("atk", "pop-london", "isp-london", leftOf(places["pop-london"]), "DDoS absorbed", { tone: "active" })],
    }),
    counters: counters({ London: "Absorbing flood", "Tokyo & NYC": "Clean" }),
    lines: [5],
  },
  {
    title: "BGP flaps mid-stream break stateful TCP",
    text: "Anycast routers do not track connections. If a BGP route flap shifts a Tokyo user from Tokyo PoP to NYC mid-download, NYC has no socket state and sends TCP RST.",
    callout: { kind: "watch-out", text: "UDP/DNS thrives on Anycast; long-lived TCP/HTTP needs stable BGP or consistent-hash proxies." },
    scene: anycastScene({
      flapTokyo: true,
      props: [packetAt("rst", "isp-tokyo", "pop-nyc", rightOf(places["isp-tokyo"]), "TCP RST!", { tone: "active", lost: true })],
    }),
    counters: counters({ Event: "Route flap", Result: "TCP RST" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Announce one IP prefix from globally distributed BGP PoPs. Every user naturally lands on the closest healthy edge, failed PoPs drain automatically, and floods stay local.",
    scene: anycastScene({
      props: [
        packetAt("ok1", "pop-tokyo", "isp-tokyo", leftOf(places["pop-tokyo"]), "12 ms", { tone: "done" }),
        packetAt("ok2", "pop-london", "isp-london", leftOf(places["pop-london"]), "9 ms", { tone: "done" }),
        packetAt("ok3", "pop-nyc", "isp-nyc", leftOf(places["pop-nyc"]), "11 ms", { tone: "done" }),
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const userRaw = values.userRegion.trim().toLowerCase();
  if (!regions.includes(userRaw as Region)) {
    return { error: "User region must be tokyo, london, or nyc." };
  }
  const downRaw = values.downPop.trim().toLowerCase();
  if (downRaw !== "none" && !regions.includes(downRaw as Region)) {
    return { error: "Failed PoP must be none, tokyo, london, or nyc." };
  }
  const user = userRaw as Region;
  const up: Record<Region, boolean> = {
    tokyo: downRaw !== "tokyo",
    london: downRaw !== "london",
    nyc: downRaw !== "nyc",
  };
  const chosen = nearestPop(user, up)!;

  return {
    steps: [
      {
        title: `Healthy Anycast from ${labelOf[user]}`,
        text: `All three PoPs announce 198.51.100.0/24. ${labelOf[user]} ISP picks ${labelOf[user]} PoP at ${rtt[user][user]} ms.`,
        scene: anycastScene({
          props: [packetAt("u-ok", `pop-${user}`, `isp-${user}`, leftOf(places[`pop-${user}`]), `${rtt[user][user]} ms`, { tone: "done" })],
        }),
        counters: counters({ Region: labelOf[user], PoP: labelOf[user], RTT: `${rtt[user][user]} ms` }),
        lines: [0, 2],
      },
      {
        title: downRaw === "none" ? "All PoPs stay online" : `${labelOf[downRaw as Region]} PoP fails`,
        text:
          downRaw === "none"
            ? `With no outage, ${labelOf[user]} continues using ${labelOf[chosen]} PoP at ${rtt[user][chosen]} ms.`
            : `${labelOf[downRaw as Region]} withdraws its BGP route. ${labelOf[user]} traffic now hits ${labelOf[chosen]} PoP in ${rtt[user][chosen]} ms.`,
        scene: anycastScene({
          up,
          props: [packetAt("u-fail", `pop-${chosen}`, `isp-${user}`, leftOf(places[`pop-${chosen}`]), `${rtt[user][chosen]} ms`, { tone: downRaw === user ? "active" : "done" })],
        }),
        counters: counters({ "Active PoP": labelOf[chosen], RTT: `${rtt[user][chosen]} ms` }),
        lines: downRaw === "none" ? [2] : [3, 4],
      },
    ],
  };
};

type AnycastState = { announced: boolean[]; timer: number[] };

export const live: Live<AnycastState> = {
  machines: [
    { id: "pop-tokyo", name: "Tokyo PoP" },
    { id: "pop-london", name: "London PoP" },
    { id: "pop-nyc", name: "NYC PoP" },
  ],
  every: 1.5,
  start: { announced: [true, true, true], timer: [0, 0, 0] },
  next: ({ announced, timer }, up) => {
    const nextTimer = up.map((isUp, i) => (isUp === announced[i] ? 0 : timer[i] + 1));
    const nextAnnounced = announced.map((was, i) => (nextTimer[i] >= 2 ? up[i] : was));
    return { announced: nextAnnounced, timer: nextTimer.map((t, i) => (nextAnnounced[i] !== announced[i] ? 0 : t)) };
  },
  show: ({ announced }, up) => {
    const upMap: Record<Region, boolean> = {
      tokyo: up[0] && announced[0],
      london: up[1] && announced[1],
      nyc: up[2] && announced[2],
    };
    const anyUp = regions.some((r) => upMap[r]);
    const withdrawing = up.some((isUp, i) => !isUp && announced[i]);
    const warming = up.some((isUp, i) => isUp && !announced[i]);

    const title = !anyUp
      ? "All three PoPs are offline"
      : withdrawing
        ? "PoP down, BGP withdrawing route"
        : warming
          ? "PoP recovering, BGP re-announcing"
          : up.every(Boolean)
            ? "All users hit their nearest PoP"
            : "Traffic rerouted to surviving PoPs";

    const text = !anyUp
      ? "No PoP is announcing 198.51.100.0/24. Every region drops traffic until you bring at least one PoP back online."
      : withdrawing
        ? "A stopped PoP still attracts packets until its BGP hold timer expires and the route is withdrawn."
        : warming
          ? "The recovered PoP is booting its BGP session and preparing to announce 198.51.100.0/24 again."
          : `Tokyo -> ${labelOf[nearestPop("tokyo", upMap)!]}, London -> ${labelOf[nearestPop("london", upMap)!]}, NYC -> ${labelOf[nearestPop("nyc", upMap)!]}. Toggle any PoP to test failover.`;

    return {
      title,
      text,
      scene: anycastScene({
        up: { tokyo: up[0], london: up[1], nyc: up[2] },
      }),
      counters: counters({
        "Tokyo user": upMap.tokyo ? "Tokyo (12ms)" : anyUp ? `${labelOf[nearestPop("tokyo", upMap)!]}` : "Down",
        "London user": upMap.london ? "London (9ms)" : anyUp ? `${labelOf[nearestPop("london", upMap)!]}` : "Down",
        "NYC user": upMap.nyc ? "NYC (11ms)" : anyUp ? `${labelOf[nearestPop("nyc", upMap)!]}` : "Down",
      }),
      lines: withdrawing ? [3, 4] : [2],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "anycast-routing",
  title: "IP Anycast Global Edge Routing",
  seoTitle: "IP Anycast Routing Explained: Global BGP PoPs",
  description:
    "See how Tokyo, London, and NYC PoPs announce the same IP via BGP so users hit the closest edge and traffic drains automatically on failure.",
  intro:
    "With IP Anycast, multiple data centers around the world announce the exact same IP prefix over BGP. Internet routers naturally steer each user to the topologically closest healthy Point of Presence (PoP), cutting latency and containing regional outages or DDoS floods.",
  code: [
    "assign 198.51.100.0/24 to every global PoP",
    "each PoP announces prefix to local BGP peers",
    "ISPs pick shortest AS_PATH -> nearest PoP",
    "if a PoP fails: withdraw its BGP route",
    "  ISPs shift users to next closest PoP",
    "volumetric attacks stay inside nearest PoP",
    "beware: mid-stream BGP flaps break TCP",
  ],
  steps,
  input: [
    { name: "userRegion", label: "User region: tokyo, london, or nyc", value: "tokyo" },
    { name: "downPop", label: "Failed PoP: none, tokyo, london, or nyc", value: "tokyo" },
  ],
  live: true,
  questions: [
    {
      after: "BGP routes each user to the nearest PoP",
      ask: "How do packets for 198.51.100.1 from Tokyo and London reach different servers without DNS returning different IPs?",
      options: [
        "Regional ISPs pick the shortest BGP AS_PATH to the nearest PoP announcing 198.51.100.0/24",
        "Switches broadcast every packet worldwide",
        "Clients rewrite the destination IP locally",
      ],
      answer: 0,
      why: "Every PoP announces the same prefix; each ISP's BGP table simply selects the closest announcement.",
    },
    {
      after: "BGP flaps mid-stream break stateful TCP",
      ask: "Why is UDP/DNS an easier fit for Anycast than long-lived stateful TCP downloads?",
      options: [
        "BGP cannot route TCP port 443",
        "A mid-connection BGP route change sends packets to a new PoP that lacks the TCP socket state",
        "DNS responses are encrypted with Anycast keys",
      ],
      answer: 1,
      why: "Single-packet UDP queries complete before routes change, whereas a mid-stream PoP shift breaks TCP state.",
    },
  ],
  notes: [
    {
      title: "Why Anycast needs at least a /24",
      paragraphs: [
        "Most internet backbones filter IPv4 prefixes longer than /24 (and IPv6 prefixes longer than /48). To announce an Anycast IP globally via BGP, operators must originate at least a full /24 block.",
      ],
    },
    {
      title: "Anycast vs GeoDNS",
      list: [
        "IP Anycast routes at Layer 3 using BGP; failover happens in seconds when BGP withdraws a route, with zero DNS caching lag.",
        "GeoDNS returns different unicast IPs per region at Layer 7, giving finer load-shedding control but suffering from stale DNS caches.",
      ],
    },
    {
      title: "Making TCP safe on Anycast",
      paragraphs: [
        "Modern CDNs terminate TCP and TLS at the Anycast edge and maintain stable BGP sessions, or share consistent-hashing state across servers inside each PoP so ECMP reshuffles do not reset active connections.",
      ],
    },
  ],
  keywords: ["IP Anycast", "BGP Anycast", "PoP", "edge routing", "DNS Anycast", "failover", "DDoS mitigation", "AS_PATH"],
  related: [
    { path: "/networking/bgp-autonomous-systems", why: "Understand the BGP UPDATE and WITHDRAW messages powering Anycast." },
    { path: "/networking/dns-anycast-and-doh", why: "See how root and recursive DNS resolvers use Anycast worldwide." },
    { path: "/system-design/cdn", why: "Explore how edge CDNs combine Anycast with caching and origin shields." },
  ],
};
