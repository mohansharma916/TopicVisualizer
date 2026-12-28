import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

/** Seconds to crawl `pages` on `hosts` when waiting `delaySec` between requests per host. */
export const crawlDurationSec = (pages: number, hosts: number, delaySec: number) =>
  Math.ceil(pages / hosts) * delaySec;

const places = {
  frontier: [-9.5, 6.6],
  fetcher: [-3, 6.6],
  siteA: [4.5, 1.5],
  siteB: [4.5, 11.7],
  seen: [10.5, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  dedupe?: boolean;
  polite?: boolean;
  overload?: boolean;
  messages?: Entity[];
};

function draw({ dedupe = true, polite = true, overload, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("gate", "frontier", places.frontier, "URL frontier"),
    ...machine("server", "fetcher", places.fetcher, "crawler", { tone: polite ? "done" : "active" }),
    ...machine("server", "siteA", places.siteA, overload ? "site A (blocked!)" : "site A", {
      down: overload,
      tone: overload ? "active" : undefined,
      nameBeside: true,
    }),
    ...machine("server", "siteB", places.siteB, "site B", { nameBeside: true }),
    line("frontier", "fetcher"),
    traffic("fetcher", "siteA", overload ? 2.4 : 0.4),
    traffic("fetcher", "siteB", 0.4),
  ];

  if (dedupe) {
    entities.push(
      ...machine("cache", "seen", places.seen, "seen URLs", { tone: "done" }),
      line("fetcher", "seen"),
      line("seen", "frontier"),
    );
  }

  return { entities: [...entities, ...messages], focus: ["frontier", "fetcher", "siteA", "siteB"] };
}

const steps: Step[] = [
  {
    title: "Start with seed URLs and follow links",
    text: "A search engine discovers pages starting from a few seed addresses in a URL frontier queue. A fetcher downloads a page, extracts its links, and feeds them back.",
    scene: draw({
      dedupe: false,
      messages: [message("seed", "fetcher", leftOf(places.fetcher), { text: "seed", tone: "done", from: "frontier", size: 0.78 })],
    }),
    counters: counters({ Frontier: "Seed URLs", Fetched: 1 }),
    lines: [0, 1],
  },
  {
    title: "Without deduplication, crawl in circles forever",
    text: "Page A links to Page B, and Page B links right back to Page A! Without tracking which URLs were already visited, the crawler spins in endless loops and wastes bandwidth.",
    callout: { kind: "watch-out", text: "The web is a graph with cycles—never enqueue a URL without checking if you already saw it." },
    scene: draw({
      dedupe: false,
      messages: [message("loop", "frontier", rightOf(places.frontier), { text: "A↔B!", tone: "active", from: "fetcher", size: 0.78 })],
    }),
    counters: counters({ "Seen check": "None", "Loops": "Infinite" }),
  },
  {
    title: "Check a Seen set before adding new links",
    text: "Keep a Seen set (or Bloom filter + disk store) of normalized URLs. Only links never seen before go back into the URL frontier.",
    callout: { kind: "idea", text: "Normalize URLs first (lowercase host, strip #fragments) so duplicates don't slip past." },
    scene: draw({
      dedupe: true,
      messages: [message("uniq", "seen", leftOf(places.seen), { text: "new?", tone: "done", from: "fetcher", size: 0.78 })],
    }),
    counters: counters({ "Seen filter": "Active", Loops: 0 }),
    lines: [2, 3],
  },
  {
    title: "Do not hammer one website (politeness)",
    text: "If 50 crawler workers pull 50 pages from Site A in one second, Site A thinks it is under attack and blocks your crawler!",
    scene: draw({ dedupe: true, polite: false, overload: true }),
    counters: counters({ "Site A rate": "50 / s", Result: "Blocked (429)" }),
  },
  {
    title: "Use per-host queues and respect robots.txt",
    text: "Group the frontier by website host, read each site's robots.txt rules, and wait (say 1 second) between requests to the same site while crawling many other sites in parallel.",
    callout: { kind: "idea", text: "Crawl fast across millions of different hosts while staying gentle to each single host." },
    scene: draw({ dedupe: true, polite: true }),
    counters: counters({ "Per host": "1 req / s", "Across sites": "Fast" }),
    lines: [4, 5],
  },
  {
    title: "What it costs: scale & trap pages",
    text: "Billions of URLs require gigabytes for the Seen set (often a Bloom filter + sharded key-value store), plus limits on infinite calendar or session-ID URLs (“crawler traps”).",
    callout: { kind: "cost", text: "A crawler needs URL-depth caps and trap detection so infinite dynamic links never fill the frontier." },
    scene: draw({ dedupe: true, polite: true }),
  },
  {
    title: "The whole idea",
    text: "Feed links from a per-host URL frontier, obey robots.txt and politeness delays per website, deduplicate normalized URLs with a Seen store, and guard against crawler traps.",
    scene: draw({ dedupe: true, polite: true }),
  },
];

export const build: BuildSteps = (values) => {
  const pages = readNumber(values.pages, "Pages to crawl", 10, 10_000);
  const hosts = readNumber(values.hosts, "Distinct websites", 1, 100);
  if (typeof pages === "string") return { error: pages };
  if (typeof hosts === "string") return { error: hosts };

  const delaySec = 1;
  const duration = crawlDurationSec(pages, hosts, delaySec);
  const oneHostDuration = crawlDurationSec(pages, 1, delaySec);

  return {
    steps: [
      {
        title: `Crawl ${count(pages, "page")} across ${count(hosts, "host")}`,
        text: `With a polite 1-second wait per website, crawling all ${pages} pages from 1 single site would take ${oneHostDuration} seconds.`,
        scene: draw({ dedupe: true, polite: true }),
        counters: counters({ Pages: pages, "1 host time": `${oneHostDuration}s` }),
        lines: [4, 5],
      },
      {
        title: `Parallel across ${hosts} hosts: ${duration}s`,
        text: `Because per-host queues crawl ${hosts} separate sites simultaneously without overloading any single site, the crawl finishes in ~${duration} seconds.`,
        scene: draw({ dedupe: true, polite: true }),
        counters: counters({ Hosts: hosts, "Parallel time": `${duration}s` }),
        lines: [2, 3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "web-crawler",
  title: "Web Crawler",
  seoTitle: "Design a Web Crawler Explained With Animations",
  description:
    "See how web crawlers manage URL frontiers, deduplicate cycles with a Seen store, and stay polite per host while crawling fast in parallel.",
  intro:
    "A web crawler systematically downloads pages, extracts links and discovers the web without looping forever or crashing small websites. Per-host politeness queues, robots.txt rules and URL deduplication make large-scale crawling safe.",
  code: [
    "frontier.push(seed_urls)",
    "while url = frontier.pop_polite_host():",
    "  if not allowed_by_robots(url): continue",
    "  html = fetch(url); parse_and_index(html)",
    "  for link in extract_links(html):",
    "    if link not in seen: frontier.push(link)",
  ],
  steps,
  input: [
    { name: "pages", label: "Pages to crawl, 10 to 10,000", value: "200" },
    { name: "hosts", label: "Distinct websites, 1 to 100", value: "20" },
  ],
  questions: [
    {
      after: "Without deduplication, crawl in circles forever",
      ask: "Why does a crawler normalize URLs (like stripping #section) before checking its Seen set?",
      options: [
        "So two links pointing to the same page are not crawled twice",
        "To make links shorter for SMS",
        "So browsers can open HTTPS",
      ],
      answer: 0,
      why: "Without normalization, page.html#top and page.html#bottom look different and waste duplicate crawls.",
    },
    {
      after: "Do not hammer one website (politeness)",
      ask: "How can a crawler download thousands of pages per second without knocking over small blogs?",
      options: [
        "Use per-host queues with a politeness delay while crawling many different hosts in parallel",
        "Ignore robots.txt and use 1,000 threads on one domain",
        "Only crawl pages at midnight",
      ],
      answer: 0,
      why: "Per-host spacing keeps every single domain gentle while spreading total throughput across thousands of domains.",
    },
  ],
  notes: [
    {
      title: "Prioritizing important pages",
      list: [
        "Put a priority queue in front of per-host queues so high-authority news and homepages refresh more often than obscure archive links.",
      ],
    },
    {
      title: "Detecting duplicate content too",
      paragraphs: [
        "Even different URLs can serve identical content. Hashing page content (or SimHash for near-duplicates) prevents indexing mirror sites repeatedly.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "DNS lookups blocking workers—run a local caching DNS resolver since crawlers resolve millions of hosts.",
        "Falling into infinite URL traps like /calendar/2099/12/31 or generated query parameters.",
      ],
    },
  ],
  keywords: ["web crawler", "url frontier", "politeness", "robots.txt", "deduplication", "search engine", "system design"],
  related: [
    { path: "/algorithms/breadth-first-search", why: "Crawling follows links outward layer by layer like BFS." },
    { path: "/system-design/bloom-filters", why: "How crawlers check billions of Seen URLs in compact RAM." },
  ],
};
