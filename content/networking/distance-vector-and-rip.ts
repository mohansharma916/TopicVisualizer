import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places = {
  r1: [-9, 3.5],
  r2: [-2, 3.5],
  r3: [5, 3.5],
  net: [11, 3.5],
} satisfies Record<string, Place>;

const links: LinkSpec[] = [
  ["r1", "r2"],
  ["r2", "r3"],
  ["r3", "net"],
];

function draw(
  {
    netDown = false,
    r1Tone,
    r2Tone,
    r3Tone,
    r2Pulse,
    r3Pulse,
    props = [],
  }: {
    netDown?: boolean;
    r1Tone?: Tone;
    r2Tone?: Tone;
    r3Tone?: Tone;
    r2Pulse?: boolean;
    r3Pulse?: boolean;
    props?: Entity[];
  } = {},
): Scene {
  const nodes: NodeSpec[] = [
    { id: "r1", piece: "router", place: places.r1, name: "R1", tone: r1Tone },
    { id: "r2", piece: "router", place: places.r2, name: "R2", tone: r2Tone, pulse: r2Pulse },
    { id: "r3", piece: "router", place: places.r3, name: "R3", tone: r3Tone, pulse: r3Pulse },
    { id: "net", piece: "server", place: places.net, name: netDown ? "10.9.0.0/24 (down)" : "10.9.0.0/24", down: netDown },
  ];
  return topology(nodes, links, props);
}

const hopTable = (h1: number | string, v1: string, h2: number | string, v2: string, h3: number | string, v3: string, tone?: Tone) =>
  ruleTable("dv", [-3, 11.5], [
    { id: "hdr", cells: ["Router", "Dest 10.9.0.0/24", "Via"], tone: "base" },
    { id: "r1", cells: ["R1", `${h1} hops`, v1], tone },
    { id: "r2", cells: ["R2", `${h2} hops`, v2], tone },
    { id: "r3", cells: ["R3", `${h3} hops`, v3], tone },
  ]);

const steps: Step[] = [
  {
    title: "Routing by neighbor rumor",
    text: "Distance-vector protocols like RIP never share a full network map. Every 30 seconds each router broadcasts only its own table: (destination, hop count).",
    scene: draw({
      r3Tone: "done",
      props: hopTable("inf", "-", "inf", "-", 1, "direct"),
    }),
    counters: counters({ Protocol: "RIP (v2)", "Update timer": "30 s", "Infinity": "16 hops" }),
    lines: [0],
  },
  {
    title: "Bellman-Ford fills hop counts leftwards",
    text: "R3 advertises 10.9.0.0/24 at 1 hop. R2 adds 1 to get 2 hops via R3, then tells R1, which installs 3 hops via R2.",
    scene: draw({
      r1Tone: "done",
      r2Tone: "done",
      r3Tone: "done",
      props: [
        packetAt("adv1", "r1", "r2", rightOf(places.r1), "2 hops", { tone: "done" }),
        ...hopTable(3, "R2", 2, "R3", 1, "direct", "done"),
      ],
    }),
    counters: counters({ "R3 hops": 1, "R2 hops": 2, "R1 hops": 3 }),
    lines: [1, 2],
  },
  {
    title: "The link to 10.9.0.0/24 goes down",
    text: "R3 loses its direct connection to 10.9.0.0/24 and marks the route unreachable (16 hops = infinity in RIP). R2 has not heard the bad news yet.",
    scene: draw({
      netDown: true,
      r3Tone: "active",
      r3Pulse: true,
      props: hopTable(3, "R2", 2, "R3", 16, "down", "active"),
    }),
    counters: counters({ "R3 metric": "16 (inf)", "R2 metric": "2 (stale)" }),
    lines: [3],
  },
  {
    title: "Stale rumor triggers a routing loop",
    text: "Before R3 announces 16, R2 sends its periodic 2-hop advertisement back to R3. Having no topology map, R3 believes R2 has a path and installs 3 hops via R2!",
    callout: { kind: "watch-out", text: "R2 points to R3, and R3 now points back to R2—any packet for 10.9.0.0/24 bounces until TTL expires." },
    scene: draw({
      netDown: true,
      r2Tone: "active",
      r3Tone: "active",
      r2Pulse: true,
      r3Pulse: true,
      props: [
        packetAt("loop1", "r3", "r2", leftOf(places.r3), "2 hops!", { tone: "active" }),
        ...hopTable(3, "R2", 2, "R3", 3, "R2", "active"),
      ],
    }),
    counters: counters({ "R2 via": "R3 (2)", "R3 via": "R2 (3)", State: "Loop!" }),
    lines: [4],
  },
  {
    title: "Count-to-infinity climbs 4, 5, ..., 16",
    text: "Next cycle, R3 tells R2 '3 hops', so R2 updates to 4 via R3. Then R3 updates to 5 via R2. They count slowly all the way up to 16 before giving up.",
    scene: draw({
      netDown: true,
      r2Tone: "active",
      r3Tone: "active",
      props: [
        packetAt("loop2", "r2", "r3", rightOf(places.r2), "4..5..16", { tone: "active" }),
        ...hopTable(5, "R2", 4, "R3", 5, "R2", "active"),
      ],
    }),
    counters: counters({ "Counting": "4 -> 5 -> ... -> 16", Convergence: "Minutes" }),
    lines: [4],
  },
  {
    title: "Fix 1: Split Horizon silences loops",
    text: "Split Horizon rule: never advertise a route back out the same interface you learned it on. Because R2 learned 10.9.0.0/24 from R3, R2 withholds that route when talking to R3.",
    callout: { kind: "idea", text: "Split Horizon breaks two-router loops cleanly, though three-router triangles still need hold-down timers." },
    scene: draw({
      netDown: true,
      r2Tone: "done",
      r3Tone: "done",
      props: hopTable(3, "R2", 16, "withdrawn", 16, "down", "base"),
    }),
    counters: counters({ Rule: "Split Horizon", "R2 -> R3": "Suppressed" }),
    lines: [5],
  },
  {
    title: "Fix 2: Poison Reverse kills rumors fast",
    text: "Poison Reverse improves on silence: R2 explicitly advertises 10.9.0.0/24 back to R3 with metric 16 (poisoned), immediately wiping out any stale fallback.",
    scene: draw({
      netDown: true,
      r1Tone: "done",
      r2Tone: "done",
      r3Tone: "done",
      props: [
        packetAt("poison", "r3", "r2", leftOf(places.r3), "16 (poison)", { tone: "done" }),
        ...hopTable(16, "down", 16, "down", 16, "down", "done"),
      ],
    }),
    counters: counters({ Rule: "Poison Reverse", "R2 -> R3": "Metric 16" }),
    lines: [6],
  },
  {
    title: "RIP's 15-hop ceiling",
    text: "Because count-to-infinity requires a small infinity value, RIP caps valid paths at 15 hops (16 = unreachable). That makes RIP easy to configure on tiny labs but unusable on large WANs.",
    callout: { kind: "cost", text: "Hop count ignores link speed too: RIP prefers 1 slow 10 Mbps hop over 2 fast 100G hops." },
    scene: draw({
      r1Tone: "base",
      r2Tone: "base",
      r3Tone: "base",
      props: hopTable(3, "R2", 2, "R3", 1, "direct", "base"),
    }),
    counters: counters({ "Max valid hops": 15, "Unreachable": 16 }),
  },
  {
    title: "The whole idea",
    text: "Distance-vector routers trade hop-count vectors by neighbor rumor, risking count-to-infinity loops when a link drops. Split Horizon, Poison Reverse, and a 15-hop limit keep loops short. Switch to Live to break 10.9.0.0/24 yourself.",
    scene: draw({
      r1Tone: "done",
      r2Tone: "done",
      r3Tone: "done",
      props: hopTable(3, "R2", 2, "R3", 1, "direct", "done"),
    }),
    counters: counters({ Algorithm: "Bellman-Ford", "Loop guards": "Split Horizon + Poison" }),
  },
];

export const build: BuildSteps = ({ chainLen, splitHorizon }) => {
  const hops = readNumber(chainLen, "Router chain length", 2, 5);
  if (typeof hops === "string") return { error: hops };
  const sh = splitHorizon.trim().toLowerCase();
  if (sh !== "on" && sh !== "off") return { error: "Enter on or off for Split Horizon." };

  const shOn = sh === "on";
  return {
    steps: [
      {
        title: `Converged across ${hops} routers`,
        text: `10.9.0.0/24 sits behind R3 (1 hop). Each router upstream adds 1 hop, reaching ${hops} hops at the far end.`,
        scene: draw({
          r1Tone: "done",
          r2Tone: "done",
          r3Tone: "done",
          props: hopTable(hops, "R2", Math.max(2, hops - 1), "R3", 1, "direct", "done"),
        }),
        counters: counters({ "Chain routers": hops, "Edge hops": hops }),
        lines: [0, 1, 2],
      },
      {
        title: shOn ? "Link drops: Split Horizon blocks loop" : "Link drops: count-to-infinity loop",
        text: shOn
          ? "When 10.9.0.0/24 fails, R2 does not echo the stale path back to R3. All routers converge cleanly to 16 (unreachable)."
          : "With Split Horizon off, R2 sends its stale hop count back to R3. R2 and R3 bounce increments all the way to 16.",
        scene: draw({
          netDown: true,
          r2Tone: shOn ? "done" : "active",
          r3Tone: shOn ? "done" : "active",
          r2Pulse: !shOn,
          r3Pulse: !shOn,
          props: [
            packetAt("b-pkt", "r3", "r2", leftOf(places.r3), shOn ? "16 (poison)" : "loop +1!", { tone: shOn ? "done" : "active" }),
            ...hopTable(shOn ? 16 : 6, shOn ? "down" : "R2", shOn ? 16 : 5, shOn ? "down" : "R3", shOn ? 16 : 6, shOn ? "down" : "R2", shOn ? "done" : "active"),
          ],
        }),
        counters: counters({ "Split Horizon": shOn ? "ON" : "OFF", Outcome: shOn ? "Clean 16" : "Counting to 16" }),
        lines: shOn ? [5, 6] : [4],
      },
    ],
  };
};

type DvState = {
  m1: number;
  m2: number;
  m3: number;
};

export const live: Live<DvState> = {
  machines: [{ id: "net", name: "10.9.0.0/24" }],
  every: 1.5,
  start: { m1: 3, m2: 2, m3: 1 },
  next: (s, [netUp]) => {
    if (netUp) {
      const m3 = 1;
      const m2 = s.m3 < 16 ? Math.min(16, s.m3 + 1) : 2;
      const m1 = s.m2 < 16 ? Math.min(16, s.m2 + 1) : 16;
      return { m1, m2, m3 };
    }
    const m3 = 16;
    const m2 = s.m3 >= 16 ? 16 : s.m3 + 1;
    const m1 = s.m2 >= 16 ? 16 : s.m2 + 1;
    return { m1, m2, m3 };
  },
  show: (s, [netUp]) => {
    const down = !netUp;
    const allDown = s.m1 === 16 && s.m2 === 16 && s.m3 === 16;
    const allUp = s.m1 === 3 && s.m2 === 2 && s.m3 === 1;
    const title = down
      ? allDown
        ? "All routers marked 10.9.0.0/24 unreachable (16)"
        : "Poison Reverse propagating metric 16..."
      : allUp
        ? "Distance-vector table converged (3, 2, 1)"
        : "Bellman-Ford propagating 1-hop route...";
    const text = down
      ? "R3 lost 10.9.0.0/24 and set metric 16; Split Horizon with Poison Reverse stops any bounce back."
      : "10.9.0.0/24 is online; each hop adds +1 to R3's advertised vector until R1 learns 3 hops.";
    return {
      title,
      text,
      scene: draw({
        netDown: down,
        r1Tone: allUp ? "done" : allDown ? "muted" : "base",
        r2Tone: s.m2 <= 2 ? "done" : down ? "active" : "base",
        r3Tone: netUp ? "done" : "active",
        props: hopTable(
          s.m1,
          s.m1 < 16 ? "R2" : "down",
          s.m2,
          s.m2 < 16 ? "R3" : "down",
          s.m3,
          s.m3 < 16 ? "direct" : "down",
          allUp ? "done" : allDown ? "muted" : "active",
        ),
      }),
      counters: counters({ "R1": s.m1, "R2": s.m2, "R3": s.m3 }),
      lines: down ? [5, 6] : [1, 2],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "distance-vector-and-rip",
  title: "Distance Vector Routing & Loops",
  seoTitle: "Distance Vector Routing, RIP & Count-to-Infinity Loops",
  description:
    "See how RIP routers exchange hop-count vectors, why link drops trigger count-to-infinity loops, and how Split Horizon and Poison Reverse stop them.",
  intro:
    "Distance-vector protocols like RIP learn routes strictly by neighbor rumor: each router shares its distance vector of hop counts without seeing the whole map. When a link fails, Split Horizon and Poison Reverse prevent stale rumors from creating count-to-infinity loops.",
  code: [
    "every 30s: send (dest, my_hops) to neighbors",
    "on vector (dest, h) from neighbor N:",
    "  cost = min(16, h + 1); keep shortest",
    "on link failure: set metric = 16 (infinity)",
    "loop risk: neighbor echoes stale route (+1)",
    "split horizon: do not advertise back to sender",
    "poison reverse: advertise back with metric = 16",
  ],
  steps,
  live: true,
  input: [
    { name: "chainLen", label: "Router chain length (2-5)", value: "3" },
    { name: "splitHorizon", label: "Split Horizon (on or off)", value: "on" },
  ],
  questions: [
    {
      after: "Count-to-infinity climbs 4, 5, ..., 16",
      ask: "Why does count-to-infinity happen in pure distance-vector routing?",
      options: [
        "Routers flood full link-state databases too quickly",
        "Each router sees only neighbor hop counts, not whether that neighbor routes back through itself",
        "Ethernet switches drop broadcast frames",
      ],
      answer: 1,
      why: "Without a full topology map, R3 cannot tell that R2's 2-hop path actually depends on R3 itself.",
    },
    {
      after: "Fix 2: Poison Reverse kills rumors fast",
      ask: "What does R2 send back to R3 under Poison Reverse if R2 learned a route from R3?",
      options: [
        "Nothing at all",
        "The route with metric 16 (unreachable)",
        "The route with metric 0",
      ],
      answer: 1,
      why: "Poison Reverse advertises the route back to its source with metric 16 so the source immediately knows not to loop through R2.",
    },
  ],
  notes: [
    {
      title: "RIP key parameters",
      list: [
        "Algorithm: Bellman-Ford (distance vector).",
        "Metric: hop count only, max 15 hops (16 = infinity / unreachable).",
        "Transport: UDP port 520, multicast 224.0.0.9 (RIPv2), Administrative Distance 120.",
      ],
    },
    {
      title: "Loop prevention toolkit",
      list: [
        "Split Horizon: suppress routes back out the interface they were learned from.",
        "Poison Reverse: send learned routes back with metric 16 instead of suppressing them.",
        "Hold-down timer: ignore worse or equal updates for a cooldown after a route disappears.",
        "Triggered updates: broadcast failures immediately instead of waiting for the 30-second timer.",
      ],
    },
    {
      title: "Why link-state replaced RIP",
      paragraphs: [
        "Even with Split Horizon and Poison Reverse, multi-router loops can linger during complex failures and 30-second timers converge slowly. Protocols like OSPF flood link maps so every router computes loop-free paths independently.",
      ],
    },
  ],
  keywords: ["distance vector", "rip", "bellman ford", "count to infinity", "split horizon", "poison reverse", "routing loop"],
  related: [
    { path: "/networking/ospf-link-state", why: "How OSPF replaces neighbor rumors with a full Link-State Database." },
    { path: "/networking/static-vs-dynamic-routing", why: "How dynamic protocols compare with manual static routes." },
    { path: "/networking/traceroute-and-ttl", why: "How IP TTL prevents packets caught in a routing loop from living forever." },
  ],
};
