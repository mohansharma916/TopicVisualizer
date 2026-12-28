import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

export const EDGE_MS = 15;
export const ORIGIN_MS = 180;

/** Average wait in milliseconds for a given edge cache hit rate (0 to 1). */
export const averageWait = (hitRate: number, originMs = ORIGIN_MS, edgeMs = EDGE_MS) =>
  hitRate * edgeMs + (1 - hitRate) * (edgeMs + originMs);

const places = {
  origin: [6.5, 6.6],
  london: [-1, 1.2],
  tokyo: [-1, 12],
  userVa: [6.5, 13.4],
  userUk: [-8.5, 1.2],
  userJp: [-8.5, 12],
} satisfies Record<string, Place>;

type NodeId = keyof typeof places;
type Picture = {
  edges?: boolean;
  cached?: ("london" | "tokyo")[];
  stale?: boolean;
  originLoad?: number;
  flow?: Partial<Record<"uk" | "jp" | "va" | "lonOrigin" | "tokOrigin", number>>;
  messages?: Entity[];
  active?: NodeId;
};

function draw({ edges, cached = [], stale, originLoad, flow = {}, messages = [], active }: Picture): Scene {
  const way = (from: string, to: string, rate?: number) => (rate === undefined ? line(from, to) : traffic(from, to, rate));
  const entities: Entity[] = [
    ...machine("server", "origin", places.origin, "origin, Virginia", { load: originLoad, tone: active === "origin" ? "active" : undefined }),
    ...machine("phone", "userUk", places.userUk, "London user"),
    ...machine("phone", "userJp", places.userJp, "Tokyo user"),
  ];

  if (!edges) {
    entities.push(
      ...machine("phone", "userVa", places.userVa, "Virginia user"),
      way("userVa", "origin", flow.va),
      way("userUk", "origin", flow.uk),
      way("userJp", "origin", flow.jp),
    );
  } else {
    entities.push(
      ...machine("cache", "london", places.london, "London edge", { tone: cached.includes("london") ? "done" : undefined }),
      ...machine("cache", "tokyo", places.tokyo, "Tokyo edge", { tone: stale ? "active" : cached.includes("tokyo") ? "done" : undefined }),
      way("userUk", "london", flow.uk),
      way("userJp", "tokyo", flow.jp),
      way("london", "origin", flow.lonOrigin),
      way("tokyo", "origin", flow.tokOrigin),
    );
    if (cached.includes("london")) entities.push(message("copyUk", "london", rightOf(places.london), { text: "img", tone: "done", from: "origin" }));
    if (cached.includes("tokyo")) entities.push(message("copyJp", "tokyo", rightOf(places.tokyo), { text: stale ? "old" : "img", tone: stale ? "active" : "done", from: "origin" }));
  }

  return { entities: [...entities, ...messages], focus: ["origin", "userUk", "userJp"] };
}

const ask = (id: string, to: NodeId, from: NodeId) => message(id, to, leftOf(places[to]), { text: "?", from });
const reply = (id: string, to: NodeId, from: NodeId, text: string, tone: Tone = "done") =>
  message(id, to, rightOf(places[to]), { text, tone, from });

const steps: Step[] = [
  {
    title: "Distance slows every file down",
    text: `A shop keeps its photos on one server in Virginia. A local user gets a photo in ${EDGE_MS} ms. Someone in Tokyo waits ${ORIGIN_MS} ms just for signals to cross the ocean and back.`,
    scene: draw({ messages: [reply("rVa", "userVa", "origin", "15ms"), reply("rJp", "userJp", "origin", "180ms", "active")] }),
    counters: counters({ Virginia: `${EDGE_MS} ms`, Tokyo: `${ORIGIN_MS} ms` }),
  },
  {
    title: "One origin carries the whole world",
    text: "When thousands of people open pages at once, every large image and video travels all the way from Virginia. The origin's network pipe fills up, and everyone waits.",
    scene: draw({ originLoad: 1, flow: { va: 1, uk: 1.4, jp: 1.8 }, active: "origin" }),
    counters: counters({ "Origin load": "100%", "Tokyo wait": `${ORIGIN_MS} ms` }),
  },
  {
    title: "Put edge caches near the users",
    text: "Rent small cache servers in cities around the world, like London and Tokyo. Together these edge servers form a Content Delivery Network, or CDN.",
    callout: { kind: "idea", text: "Move the files closer to the reader instead of sending every reader across an ocean." },
    scene: draw({ edges: true }),
    counters: counters({ "Edge locations": 2, Origin: 1 }),
    lines: [0],
  },
  {
    title: "The first request is a miss",
    text: `A user in Tokyo asks for a photo. The Tokyo edge does not have it yet, so it fetches the file once from Virginia (${ORIGIN_MS + EDGE_MS} ms) and keeps a copy.`,
    scene: draw({ edges: true, cached: ["tokyo"], messages: [ask("req1", "origin", "tokyo")] }),
    counters: counters({ "Tokyo edge": "Miss", "First wait": `${ORIGIN_MS + EDGE_MS} ms` }),
    lines: [1, 3, 4],
  },
  {
    title: "The next visitors get a local hit",
    text: `The next person in Tokyo asks for the same photo. The Tokyo edge already has it and replies in ${EDGE_MS} ms. Nothing crosses the ocean.`,
    scene: draw({ edges: true, cached: ["tokyo"], messages: [reply("hitJp", "userJp", "tokyo", "15ms")] }),
    counters: counters({ "Tokyo edge": "Hit", "Next waits": `${EDGE_MS} ms` }),
    lines: [1, 2],
  },
  {
    title: "Origin traffic drops sharply",
    text: "With London and Tokyo answering 90% of requests locally, only misses reach Virginia. The origin stays quiet, and pages load fast everywhere.",
    scene: draw({
      edges: true,
      cached: ["london", "tokyo"],
      originLoad: 0.15,
      flow: { uk: 1.4, jp: 1.8, lonOrigin: 0.15, tokOrigin: 0.2 },
    }),
    counters: counters({ "Edge hit rate": "90%", "Origin load": "15%" }),
    lines: [2, 3],
  },
  {
    title: "What it costs: stale copies",
    text: "The shop updates its logo on the origin, but Tokyo's edge still hands out the old copy until its time-to-live (TTL) expires or the shop purges it.",
    callout: { kind: "watch-out", text: "Use versioned filenames like logo-v2.png, or send a purge when a file changes." },
    scene: draw({
      edges: true,
      cached: ["london", "tokyo"],
      stale: true,
      messages: [reply("oldLogo", "userJp", "tokyo", "old", "active")],
    }),
    counters: counters({ Origin: "v2", "Tokyo edge": "v1 (stale)" }),
    lines: [4],
  },
  {
    title: "The whole idea",
    text: "Keep copies of images, video and static files on edge servers near users. Pay the long trip once on a miss, serve thousands of hits fast locally, and version filenames for clean updates.",
    scene: draw({
      edges: true,
      cached: ["london", "tokyo"],
      originLoad: 0.15,
      flow: { uk: 1.2, jp: 1.4, lonOrigin: 0.15, tokOrigin: 0.15 },
    }),
  },
];

export const build: BuildSteps = (values) => {
  const originMs = readNumber(values.originMs, "Origin trip", 20, 1000);
  const hitPct = readNumber(values.hitPct, "Hit rate", 0, 99);
  if (typeof originMs === "string") return { error: originMs };
  if (typeof hitPct === "string") return { error: hitPct };
  const hitRate = hitPct / 100;
  const avg = Math.round(averageWait(hitRate, originMs, EDGE_MS));
  const saved = Math.max(0, originMs - avg);

  return {
    steps: [
      {
        title: `Origin trip is ${originMs} ms`,
        text: `Without a CDN, every user across the ocean waits ${originMs} ms for each file from Virginia.`,
        scene: draw({ originLoad: 0.9, flow: { jp: 1.6, uk: 1.3 }, active: "origin" }),
        counters: counters({ "Without CDN": `${originMs} ms` }),
      },
      {
        title: `First miss pays ${originMs + EDGE_MS} ms`,
        text: `The Tokyo edge fetches the file once from Virginia and saves it for ${count(1, "copy")}.`,
        scene: draw({ edges: true, cached: ["tokyo"], messages: [ask("m1", "origin", "tokyo")] }),
        counters: counters({ "Miss wait": `${originMs + EDGE_MS} ms` }),
        lines: [1, 3, 4],
      },
      {
        title: `${hitPct}% of requests hit the edge`,
        text: `${hitPct} out of 100 visitors get the file in ${EDGE_MS} ms from Tokyo. Average wait drops from ${originMs} ms to ${avg} ms (saving ${saved} ms each).`,
        scene: draw({
          edges: true,
          cached: ["london", "tokyo"],
          originLoad: Math.max(0.05, 1 - hitRate),
          flow: { jp: 1.6, uk: 1.3, tokOrigin: Math.max(0.08, 1 - hitRate), lonOrigin: Math.max(0.08, 1 - hitRate) },
        }),
        counters: counters({ "With CDN": `${avg} ms avg`, Saved: `${saved} ms` }),
        lines: [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "cdn",
  title: "CDN",
  seoTitle: "CDNs Explained With Animations",
  description:
    "See how a Content Delivery Network caches files near users to cut latency across oceans, shrink origin load, and manage stale copies.",
  intro:
    "A Content Delivery Network (CDN) keeps copies of images, scripts and videos on edge servers close to users around the world. Instead of crossing an ocean for every file, most visitors get an answer in milliseconds from a nearby city.",
  code: [
    "on request(file) at edge_server:",
    "  if file in edge_cache and not expired:",
    "    return cached copy   // fast local hit",
    "  file = fetch from origin_server",
    "  store file in edge_cache with ttl",
    "  return file",
  ],
  steps,
  input: [
    { name: "originMs", label: "Ocean trip to origin, 20 to 1000 ms", value: "180" },
    { name: "hitPct", label: "Edge hit rate, 0 to 99%", value: "90" },
  ],
  questions: [
    {
      after: "The first request is a miss",
      ask: "A second visitor in Tokyo asks for the same photo a second later. What happens?",
      options: ["It crosses the ocean again", "The Tokyo edge answers locally in ~15 ms", "Virginia deletes its copy"],
      answer: 1,
      why: "The first miss warmed the Tokyo edge cache, so subsequent requests are fast local hits.",
    },
    {
      after: "Origin traffic drops sharply",
      ask: "You replace logo.png on the origin, but users in Tokyo still see the old logo. Why?",
      options: [
        "The edge copy's TTL has not expired yet",
        "The origin cannot send files to Tokyo",
        "CDNs only store video",
      ],
      answer: 0,
      why: "Edges serve their cached copy until its TTL expires or you purge it. Versioned URLs like logo-v2.png avoid stale waits.",
    },
  ],
  notes: [
    {
      title: "Pull vs. push CDNs",
      list: [
        "Pull CDN: the edge fetches a file from your origin the first time someone asks for it. Zero extra deploy steps, ideal for websites.",
        "Push CDN: you upload files straight to the CDN ahead of time. Good for huge video libraries that change rarely.",
      ],
    },
    {
      title: "Keeping files fresh without slowing down",
      list: [
        "Versioned filenames (app.a8f2c.js) let you cache for a whole year because a new release gets a new URL.",
        "Short TTLs or cache purging for HTML and mutable assets so updates appear within seconds.",
        "Cache-Control headers tell both browsers and CDN edges exactly how long a file may be reused.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Caching private user pages on a public edge so one customer sees another's account.",
        "Forgetting to forward query strings or compression headers when they change the response.",
        "Setting no origin shield, letting a cache miss storm across 50 edges hit the origin all at once.",
      ],
    },
  ],
  keywords: ["content delivery network", "edge server", "cache hit", "cache miss", "ttl", "purge", "latency", "static assets"],
  related: [
    { path: "/system-design/caching", why: "The same hit-and-miss idea inside your own data centre." },
    { path: "/system-design/how-a-request-travels", why: "Why physical distance across oceans sets a floor on latency." },
  ],
};
