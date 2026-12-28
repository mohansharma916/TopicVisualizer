import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Converts a positive integer ID into a compact Base-62 short code. */
export function encodeBase62(id: number): string {
  if (id === 0) return "0";
  let n = id;
  let out = "";
  while (n > 0) {
    out = ALPHABET[n % 62] + out;
    n = Math.floor(n / 62);
  }
  return out;
}

const places = {
  phone: [-10.5, 6.6],
  lb: [-4.8, 6.6],
  app: [0.8, 6.6],
  cache: [6.8, 1.5],
  db: [6.8, 11.7],
} satisfies Record<string, Place>;

type Picture = {
  hasCache?: boolean;
  cacheHit?: boolean;
  busy?: boolean;
  hotLink?: boolean;
  messages?: Entity[];
  code?: string;
};

function draw({ hasCache = true, cacheHit, busy, hotLink, messages = [], code }: Picture): Scene {
  const way = (from: string, to: string, flow?: number) => (flow === undefined ? line(from, to) : traffic(from, to, flow));
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "visitor"),
    ...machine("balancer", "lb", places.lb, "load balancer"),
    ...machine("server", "app", places.app, "shortener API", { load: hotLink ? 0.35 : undefined }),
    ...machine("database", "db", places.db, "sharded DB", { load: hotLink && !hasCache ? 1 : hotLink ? 0.05 : undefined }),
    way("phone", "lb", busy ? (hotLink ? 2 : 1) : undefined),
    way("lb", "app", busy ? (hotLink ? 2 : 1) : undefined),
    way("app", "db", busy && !cacheHit ? (hotLink && !hasCache ? 2 : 0.1) : undefined),
  ];
  if (hasCache) {
    entities.push(
      ...machine("cache", "cache", places.cache, "hot link cache", { tone: cacheHit ? "done" : undefined }),
      way("app", "cache", busy ? (hotLink ? 2 : 1) : undefined),
    );
    if (code) entities.push(message("cachedCode", "cache", rightOf(places.cache), { text: code, tone: "done", from: "app", size: 0.78 }));
  }
  return { entities: [...entities, ...messages], focus: ["phone", "lb", "app", "db"] };
}

const steps: Step[] = [
  {
    title: "Long links break and waste space",
    text: "A 95-character tracking link wraps awkwardly in SMS and social posts. We want a tiny 7-character link like go.ly/3d7K2 that opens the exact same page.",
    scene: draw({
      hasCache: false,
      messages: [message("long", "phone", rightOf(places.phone), { text: "95 ch", tone: "active", size: 0.78 })],
    }),
    counters: counters({ "Original": "95 chars", "Target": "7 chars" }),
  },
  {
    title: "62 symbols give trillions of codes",
    text: "Using 0–9, a–z and A–Z gives 62 characters per spot. Seven spots give 62⁷ = 3.5 trillion unique links—enough for 1,000 new links every second for 100 years.",
    callout: { kind: "idea", text: "Turn a unique integer ID (like 12,345,678) into Base-62 (PNFQ) so two users never get the same code." },
    scene: draw({
      hasCache: false,
      messages: [message("enc", "app", leftOf(places.app), { text: encodeBase62(12345678), tone: "done", from: "lb", size: 0.78 })],
    }),
    counters: counters({ "ID 12345678": encodeBase62(12345678), "7-char space": "3.5 trillion" }),
    lines: [0, 1],
  },
  {
    title: "Save the short code once",
    text: "When a user shortens a URL, the API turns the next unique ID into PNFQ, saves (PNFQ → long_url) in the sharded database, and hands back go.ly/PNFQ.",
    scene: draw({
      hasCache: false,
      messages: [message("save", "db", leftOf(places.db), { text: "PNFQ", tone: "done", from: "app", size: 0.78 })],
    }),
    counters: counters({ Writes: "1 / link", "Reads later": "100+ / link" }),
    lines: [1, 2],
  },
  {
    title: "Readers outnumber writers 100 to 1",
    text: "One link is created once, then clicked millions of times. If every click queried the database directly, viral links would quickly overload the database.",
    scene: draw({ hasCache: false, busy: true, hotLink: true }),
    counters: counters({ "Read : Write": "100 : 1", "DB load": "100%" }),
  },
  {
    title: "Put a cache in front of reads",
    text: "The first click looks up PNFQ in the database and stores it in a fast memory cache. The next million clicks hit the cache in 1 ms and never touch the database.",
    callout: { kind: "idea", text: "URL shorteners are read-heavy, so caching hot short codes absorbs almost all traffic." },
    scene: draw({ hasCache: true, cacheHit: true, busy: true, hotLink: true, code: "PNFQ" }),
    counters: counters({ "Cache hit": "1 ms", "DB load": "5%" }),
    lines: [3, 4, 5],
  },
  {
    title: "Send a redirect back to the browser",
    text: "The API replies with HTTP 302 (or 301) and Location: long_url, so the visitor's browser jumps straight to the real destination.",
    scene: draw({
      hasCache: true,
      cacheHit: true,
      code: "PNFQ",
      messages: [message("redir", "phone", rightOf(places.phone), { text: "302", tone: "done", from: "lb", size: 0.78 })],
    }),
    counters: counters({ Reply: "302 Found", Total: "~15 ms" }),
    lines: [6],
  },
  {
    title: "What it costs: 301 vs. 302 redirects",
    text: "301 (Permanent) lets browsers remember the link themselves—less server traffic, but you lose click analytics! 302 (Temporary) visits your server every time so you can count clicks.",
    callout: { kind: "cost", text: "Pick 301 for lowest server cost, or 302 when click tracking and link edits matter." },
    scene: draw({ hasCache: true, cacheHit: true, code: "PNFQ" }),
    counters: counters({ "301": "Browser caches", "302": "Counts clicks" }),
  },
  {
    title: "The whole idea",
    text: "Encode unique IDs into Base-62 for collision-free short codes, shard the database by short code, cache viral links in memory, and choose 301 or 302 based on analytics.",
    scene: draw({ hasCache: true, cacheHit: true, busy: true, code: "PNFQ" }),
  },
];

export const build: BuildSteps = (values) => {
  const id = readNumber(values.id, "Link ID", 1, 999_999_999);
  const clicks = readNumber(values.clicks, "Clicks", 1, 10_000);
  if (typeof id === "string") return { error: id };
  if (typeof clicks === "string") return { error: clicks };

  const short = encodeBase62(id);
  const dbLookups = 1;
  const cacheHits = clicks - 1;

  return {
    steps: [
      {
        title: `ID ${id.toLocaleString("en")} becomes "${short}"`,
        text: `Converting ${id.toLocaleString("en")} into Base-62 produces the ${short.length}-character code "${short}" and saves it once in the database.`,
        scene: draw({
          hasCache: true,
          messages: [message("b-save", "db", leftOf(places.db), { text: short, tone: "done", from: "app", size: 0.78 })],
        }),
        counters: counters({ "Link ID": id.toLocaleString("en"), "Short code": short }),
        lines: [0, 1, 2],
      },
      {
        title: `${clicks.toLocaleString("en")} clicks hit 1 DB read`,
        text: `The first click fetches "${short}" from the database and caches it. The remaining ${cacheHits.toLocaleString("en")} clicks are answered from memory.`,
        scene: draw({ hasCache: true, cacheHit: true, busy: true, code: short }),
        counters: counters({ "DB reads": dbLookups, "Cache hits": cacheHits.toLocaleString("en") }),
        lines: [3, 4, 5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "url-shortener",
  title: "URL Shortener",
  seoTitle: "Design a URL Shortener Explained Visually",
  description:
    "See how a URL shortener combines Base-62 encoding, sharded storage, and hot-link caching to turn long links into fast millisecond redirects.",
  intro:
    "A URL shortener turns a long web address into a short 7-character code and redirects millions of clicks in milliseconds. It brings together unique ID generation, caching, sharding, and HTTP redirects in one compact system.",
  code: [
    "shorten(long_url):",
    "  code = base62(next_unique_id())",
    "  save (code -> long_url) in sharded_db",
    "redirect(code):",
    "  url = cache.get(code) or db.get(code)",
    "  cache.set(code, url)",
    "  return HTTP 302 -> url",
  ],
  steps,
  input: [
    { name: "id", label: "Unique ID, 1 to 999,999,999", value: "12345678" },
    { name: "clicks", label: "Clicks on this link, 1 to 10,000", value: "500" },
  ],
  questions: [
    {
      after: "Save the short code once",
      ask: "Why is a cache so effective for a URL shortener?",
      options: [
        "Most links are written once and read hundreds or millions of times",
        "Databases cannot store URLs longer than 10 characters",
        "Caches compress links to 1 byte",
      ],
      answer: 0,
      why: "A tiny read-heavy cache in memory handles popular links without waking the sharded database.",
    },
    {
      after: "Send a redirect back to the browser",
      ask: "Which redirect code lets you count every click on your own servers?",
      options: ["HTTP 301 (Permanent)", "HTTP 302 (Temporary)", "HTTP 404 (Not Found)"],
      answer: 1,
      why: "Browsers cache 301 permanently and skip your server next time; 302 asks your server on every click.",
    },
  ],
  notes: [
    {
      title: "Picking short codes without collisions",
      list: [
        "Random 7-char Base-62 strings: simple, though you must check the database for rare collisions.",
        "Distributed ID ranges + Base-62: each API server gets a slice of unique numbers (e.g., 1M IDs from ZooKeeper/Redis), so codes never collide without a DB check.",
      ],
    },
    {
      title: "Estimating scale",
      paragraphs: [
        "At 100 million new links per month (~40 writes/sec) and a 100:1 read ratio (~4,000 reads/sec), each 500-byte record uses only ~50 GB/month—easily fitting across a handful of shards with an in-memory cache.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Allowing users to shorten links to internal admin URLs or phishing sites without validation.",
        "Leaving out rate limiting on link creation so bots exhaust your ID space.",
      ],
    },
  ],
  keywords: ["url shortener", "base62", "tinyurl", "bitly", "301 vs 302", "system design interview", "redirect"],
  related: [
    { path: "/system-design/caching", why: "How the hot-link cache keeps viral links from melting the database." },
    { path: "/system-design/sharding", why: "How billions of short-code mappings split across databases." },
  ],
};
