import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  user1: [-10, 1.5],
  user2: [-10, 7.5],
  pop1: [-3, 1.5],
  pop2: [-3, 7.5],
  shield: [3.5, 4.5],
  origin: [10, 4.5],
};

type DrawOpts = {
  shielded?: boolean;
  originDown?: boolean;
  pop1Tone?: Tone;
  pop2Tone?: Tone;
  shieldTone?: Tone;
  originTone?: Tone;
  pulse?: ("pop1" | "pop2" | "shield" | "origin")[];
  packets?: Entity[];
  extra?: Entity[];
};

function draw({
  shielded = true,
  originDown = false,
  pop1Tone,
  pop2Tone,
  shieldTone = "done",
  originTone,
  pulse = [],
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "user1", piece: "phone", place: PLACES.user1, name: "London User" },
    { id: "user2", piece: "phone", place: PLACES.user2, name: "Paris User" },
    { id: "pop1", piece: "cache", place: PLACES.pop1, name: "London PoP", tone: pop1Tone, pulse: pulse.includes("pop1") },
    { id: "pop2", piece: "cache", place: PLACES.pop2, name: "Paris PoP", tone: pop2Tone, pulse: pulse.includes("pop2") },
    ...(shielded
      ? [{ id: "shield", piece: "cache" as const, place: PLACES.shield, name: "EU Origin Shield", tone: shieldTone, pulse: pulse.includes("shield") }]
      : []),
    {
      id: "origin",
      piece: "server",
      place: PLACES.origin,
      name: originDown ? "Origin (Down)" : "Origin Server",
      tone: originDown ? "muted" : originTone,
      down: originDown,
      pulse: pulse.includes("origin"),
    },
  ];

  const links: LinkSpec[] = [
    ["user1", "pop1", { tone: pop1Tone === "done" ? "done" : "base" }],
    ["user2", "pop2", { tone: pop2Tone === "done" ? "done" : "base" }],
    ...(shielded
      ? [
          ["pop1", "shield", { tone: pop1Tone === "active" ? ("active" as const) : ("base" as const) }] as LinkSpec,
          ["pop2", "shield", { tone: pop2Tone === "active" ? ("active" as const) : ("base" as const) }] as LinkSpec,
          ["shield", "origin", { tone: originDown ? ("muted" as const) : shieldTone === "active" ? ("active" as const) : ("base" as const) }] as LinkSpec,
        ]
      : [
          ["pop1", "origin", { tone: "active" as const }] as LinkSpec,
          ["pop2", "origin", { tone: "active" as const }] as LinkSpec,
        ]),
  ];

  return topology(nodes, links, [...packets, ...extra]);
}

const keyTable = (
  rows: { id: string; url: string; key: string; result: string; tone?: Tone }[],
) =>
  ruleTable("keys", [-4.5, 11.5], [
    { id: "hdr", cells: ["Request URL + Header", "Normalized Cache Key", "Lookup"], tone: "muted" },
    ...rows.map((r) => ({ id: r.id, cells: [r.url, r.key, r.result], tone: r.tone })),
  ]);

const steps: Step[] = [
  {
    title: "Unshielded misses hammer the origin",
    text: "Without a shield, London and Paris PoPs maintain separate empty caches. When a viral video drops, both PoPs miss at once and send duplicate 50 MB fetches to your origin server.",
    scene: draw({
      shielded: false,
      pop1Tone: "active",
      pop2Tone: "active",
      originTone: "active",
      pulse: ["origin"],
      packets: [
        packetAt("m1", "origin", "pop1", leftOf(PLACES.origin, 0), "MISS /vid", { tone: "active" }),
        packetAt("m2", "origin", "pop2", leftOf(PLACES.origin, 1), "MISS /vid", { tone: "active" }),
      ],
    }),
    counters: counters({ "Edge PoPs": 2, "Origin fetches": 2 }),
  },
  {
    title: "Edge PoPs serve repeat local hits",
    text: "Once London PoP caches /vid.mp4 with Cache-Control: max-age=3600, nearby users hit London PoP directly in 8 ms. The request never leaves the metro edge or touches origin.",
    scene: draw({
      pop1Tone: "done",
      packets: [
        packetAt("hit1", "user1", "pop1", rightOf(PLACES.user1), "HIT 8ms", { tone: "done" }),
      ],
    }),
    counters: counters({ "London PoP": "HIT (8 ms)", "Origin RPS": 0 }),
    lines: [0, 1],
  },
  {
    title: "Cache keys split or unify entries",
    text: "A CDN identifies stored objects by a Cache Key: usually host + path + selected query params. Stripping tracking parameters like utm_source collapses two distinct URLs into one shared cache HIT.",
    callout: { kind: "idea", text: "Ignoring marketing query params raises cache hit ratio dramatically without breaking pages." },
    scene: draw({
      pop1Tone: "done",
      pop2Tone: "done",
      packets: [
        packetAt("k1", "pop1", "user1", leftOf(PLACES.pop1), "?v=2&utm=fb", { tone: "done" }),
        packetAt("k2", "pop2", "user2", leftOf(PLACES.pop2), "?v=2&utm=x", { tone: "done" }),
      ],
      extra: keyTable([
        { id: "r1", url: "/hero.png?v=2&utm=fb", key: "cdn.ex/hero.png?v=2", result: "Store #1", tone: "done" },
        { id: "r2", url: "/hero.png?v=2&utm=x", key: "cdn.ex/hero.png?v=2", result: "HIT #1", tone: "done" },
      ]),
    }),
    counters: counters({ "Stripped param": "utm_*", "Cache entries": 1 }),
    lines: [2],
  },
  {
    title: "Regional Origin Shield collapses misses",
    text: "Insert an EU Origin Shield tier between edge PoPs and origin. When London and Paris both miss on a cold asset, the Shield coalesces identical in-flight misses into one origin fetch.",
    callout: { kind: "idea", text: "Request collapsing (singleflight) turns N simultaneous edge misses into 1 origin trip." },
    scene: draw({
      pop1Tone: "active",
      pop2Tone: "active",
      shieldTone: "done",
      packets: [
        packetAt("s1", "shield", "pop1", leftOf(PLACES.shield, 0), "miss 1", { tone: "active" }),
        packetAt("s2", "shield", "pop2", leftOf(PLACES.shield, 1), "coalesced", { tone: "done" }),
        packetAt("s3", "origin", "shield", leftOf(PLACES.origin), "1 fetch", { tone: "done" }),
      ],
    }),
    counters: counters({ "PoP misses": 2, "Origin fetches": "1 (shielded)" }),
    lines: [3, 4],
  },
  {
    title: "Stale-while-revalidate hides refresh lag",
    text: "When max-age expires, the next London user still receives the stale file in 9 ms while London PoP asynchronously refreshes from Origin Shield in the background.",
    scene: draw({
      pop1Tone: "done",
      shieldTone: "active",
      packets: [
        packetAt("swr1", "user1", "pop1", rightOf(PLACES.user1), "stale 9ms", { tone: "done" }),
        packetAt("swr2", "shield", "pop1", leftOf(PLACES.shield), "async reval", { tone: "active" }),
      ],
    }),
    counters: counters({ "User wait": "9 ms", Revalidation: "Background" }),
    lines: [5],
  },
  {
    title: "Cache poisoning via unkeyed headers",
    text: "If origin reflects X-Forwarded-Host into a script URL without adding that header to the Cache Key, an attacker can poison the shared cache key so every user loads the evil URL.",
    callout: { kind: "watch-out", text: "Any request header that changes the response body must be included in Vary or the Cache Key." },
    scene: draw({
      pop1Tone: "active",
      pulse: ["pop1"],
      packets: [
        packetAt("pois", "pop1", "user1", leftOf(PLACES.pop1), "XFH: evil", { tone: "active" }),
      ],
      extra: keyTable([
        { id: "p1", url: "/app.js + XFH:evil", key: "cdn.ex/app.js", result: "POISONED!", tone: "active" },
        { id: "p2", url: "/app.js (victim)", key: "cdn.ex/app.js", result: "Gets evil!", tone: "active" },
      ]),
    }),
    counters: counters({ "Unkeyed input": "X-Forwarded-Host", Impact: "Stored XSS" }),
    lines: [6],
  },
  {
    title: "Origin down: serve stale-if-error",
    text: "When the origin server crashes with 502, Cache-Control: stale-if-error=86400 lets the Origin Shield and edge PoPs keep serving the last good cached object instead of failing users.",
    callout: { kind: "cost", text: "Stale fallback keeps reads online during outages, though writes and uncached paths still fail." },
    scene: draw({
      originDown: true,
      pop1Tone: "done",
      pop2Tone: "done",
      shieldTone: "done",
      packets: [
        packetAt("sie1", "user1", "pop1", rightOf(PLACES.user1), "200 stale", { tone: "done" }),
        packetAt("sie2", "user2", "pop2", rightOf(PLACES.user2), "200 stale", { tone: "done" }),
      ],
    }),
    counters: counters({ Origin: "502 Down", "Edge status": "200 (stale-if-error)" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Place edge PoPs close to users, normalize cache keys to maximize safe sharing, and put a regional Origin Shield in front of origin to collapse concurrent misses and survive outages.",
    scene: draw({
      pop1Tone: "done",
      pop2Tone: "done",
      shieldTone: "done",
      packets: [
        packetAt("ok1", "user1", "pop1", rightOf(PLACES.user1), "HIT 8ms", { tone: "done" }),
        packetAt("ok2", "user2", "pop2", rightOf(PLACES.user2), "HIT 11ms", { tone: "done" }),
      ],
    }),
    counters: counters({ "Edge offload": "> 95%", "Shield gain": "N misses -> 1" }),
  },
];

export const build: BuildSteps = (values) => {
  const pops = readNumber(values.pops, "Missing edge PoPs", 1, 3);
  if (typeof pops === "string") return { error: pops };
  const shieldRaw = values.shield.trim().toLowerCase();
  if (shieldRaw !== "on" && shieldRaw !== "off") {
    return { error: "Origin Shield must be on or off." };
  }
  const shielded = shieldRaw === "on";
  const originFetches = shielded ? 1 : pops;

  const popNames = ["pop1", "pop2", "user1"].slice(0, pops);
  const missPackets: Entity[] = shielded
    ? [
        ...popNames.slice(0, Math.min(2, pops)).map((p, i) =>
          packetAt(`m-${p}`, "shield", p === "user1" ? "pop1" : p, leftOf(PLACES.shield, i), i === 0 ? "miss" : "coalesce", {
            tone: i === 0 ? "active" : "done",
          }),
        ),
        packetAt("m-orig", "origin", "shield", leftOf(PLACES.origin), "1 fetch", { tone: "done" }),
      ]
    : [
        packetAt("m-p1", "origin", "pop1", leftOf(PLACES.origin, 0), "miss 1", { tone: "active" }),
        ...(pops >= 2 ? [packetAt("m-p2", "origin", "pop2", leftOf(PLACES.origin, 1), `${pops} fetches`, { tone: "active" })] : []),
      ];

  return {
    steps: [
      {
        title: `${pops} edge PoPs miss on a cold object`,
        text: `${pops} edge PoPs simultaneously receive requests for a cold asset with Origin Shield turned ${shielded ? "ON" : "OFF"}.`,
        scene: draw({
          shielded,
          pop1Tone: "active",
          pop2Tone: pops >= 2 ? "active" : "base",
          packets: [
            packetAt("u1", "pop1", "user1", leftOf(PLACES.pop1), "GET /img", { tone: "active" }),
            ...(pops >= 2 ? [packetAt("u2", "pop2", "user2", leftOf(PLACES.pop2), "GET /img", { tone: "active" })] : []),
          ],
        }),
        counters: counters({ "Missing PoPs": pops, "Origin Shield": shielded ? "ON" : "OFF" }),
        lines: [0, 3],
      },
      {
        title: `Origin receives ${originFetches} ${originFetches === 1 ? "fetch" : "fetches"}`,
        text: shielded
          ? `The regional Origin Shield collapses all ${pops} concurrent misses into a single origin fetch, then fans the cached response back out.`
          : `Without Origin Shield, all ${pops} edge PoPs forward duplicate misses straight to origin at the exact same instant.`,
        scene: draw({
          shielded,
          pop1Tone: shielded ? "done" : "active",
          pop2Tone: pops >= 2 ? (shielded ? "done" : "active") : "base",
          shieldTone: shielded ? "done" : "muted",
          originTone: shielded ? "done" : "active",
          pulse: shielded ? [] : ["origin"],
          packets: missPackets,
        }),
        counters: counters({ "PoP misses": pops, "Origin fetches": originFetches }),
        lines: shielded ? [3, 4] : [0],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "cdn-edge-routing",
  title: "CDN PoPs, Origin Shield & Cache Keys",
  seoTitle: "CDN PoPs, Origin Shield & Cache Keys Explained",
  description:
    "See how CDN edge PoPs serve cache HITs, normalize cache keys, and collapse duplicate misses through a regional Origin Shield.",
  intro:
    "A Content Delivery Network places edge Points of Presence (PoPs) milliseconds from users so most reads never cross the internet. When edge caches miss or expire, normalized cache keys and a regional Origin Shield collapse duplicate fetches before they overwhelm your origin server.",
  code: [
    "key = normalize(host, path, allow_params)",
    "if edge_pop.has_fresh(key): return HIT",
    "strip_params(utm_*, fbclid) -> higher HIT%",
    "on edge_miss: forward to origin_shield",
    "shield.coalesce(key) -> 1 origin fetch",
    "stale-while-revalidate: serve + bg refresh",
    "include Vary headers in key (no poison)",
    "stale-if-error: serve cached on 502/503",
  ],
  steps,
  input: [
    { name: "pops", label: "PoPs missing simultaneously (1-3)", value: "2" },
    { name: "shield", label: "Origin Shield (on or off)", value: "on" },
  ],
  questions: [
    {
      after: "Cache keys split or unify entries",
      ask: "Why do CDNs strip query parameters like utm_source or fbclid from the Cache Key?",
      options: [
        "To let multiple tracking URLs share one cached copy instead of creating duplicate misses",
        "Because HTTP forbids query strings on GET requests",
        "To encrypt the URL before reaching the browser",
      ],
      answer: 0,
      why: "Tracking parameters usually do not change the asset bytes, so stripping them avoids splitting the cache across identical files.",
    },
    {
      after: "Regional Origin Shield collapses misses",
      ask: "What happens when 20 edge PoPs miss on the exact same uncached file behind an Origin Shield?",
      options: [
        "All 20 requests hit the origin database simultaneously",
        "The Origin Shield coalesces them into 1 origin fetch and shares the response",
        "The CDN returns 503 until one PoP finishes warming",
      ],
      answer: 1,
      why: "Request collapsing at the Origin Shield tier holds concurrent misses for the same cache key and issues one upstream fetch.",
    },
  ],
  notes: [
    {
      title: "Cache-Control directives that matter",
      list: [
        "s-maxage=3600: shared CDN cache TTL, separate from browser max-age.",
        "stale-while-revalidate=60: serve an expired object immediately while refreshing asynchronously.",
        "stale-if-error=86400: survive origin 5xx outages using the last cached copy.",
      ],
    },
    {
      title: "Request collapsing (singleflight)",
      paragraphs: [
        "Without request collapsing, a cold 4K video or cache purge creates a thundering herd of identical origin requests. An Origin Shield concentrates misses in one regional cache tier so duplicate in-flight requests wait on a single upstream fetch.",
      ],
    },
    {
      title: "Vary and Cache Key hygiene",
      paragraphs: [
        "Every header or cookie that changes the response (such as Accept-Encoding or Authorization) belongs in the Cache Key or Vary header. Leaving an influential header unkeyed risks cache poisoning across users.",
      ],
    },
  ],
  keywords: ["cdn", "origin shield", "cache key", "edge pop", "request collapsing", "stale-while-revalidate", "cache poisoning", "vary"],
  related: [
    { path: "/system-design/cdn", why: "High-level system design tradeoffs of pull vs push CDNs." },
    { path: "/networking/anycast-routing", why: "How BGP Anycast routes users to the nearest CDN edge PoP." },
    { path: "/networking/http", why: "HTTP Cache-Control, ETag, and 304 Not Modified headers." },
  ],
};
