import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNames, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

const catalog: { word: string; weight: number }[] = [
  { word: "system", weight: 950 },
  { word: "sync", weight: 420 },
  { word: "syntax", weight: 310 },
  { word: "search", weight: 880 },
  { word: "server", weight: 760 },
  { word: "sort", weight: 640 },
];

/** Top K suggestions matching `prefix`, ordered by popularity weight. */
export function topMatches(prefix: string, limit: number, list = catalog): string[] {
  const clean = prefix.trim().toLowerCase();
  if (!clean) return [];
  return list
    .filter(({ word }) => word.startsWith(clean))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit)
    .map(({ word }) => word);
}

const places = {
  phone: [-10, 6.6],
  cdn: [-3.5, 6.6],
  trie: [3.5, 2],
  db: [3.5, 11.2],
  builder: [9.5, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  mode: "db" | "trie";
  cached?: boolean;
  messages?: Entity[];
};

function draw({ mode, cached, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "user typing"),
    ...machine("cache", "cdn", places.cdn, cached ? "edge / cache (5ms)" : "API", { tone: cached ? "done" : undefined }),
    line("phone", "cdn"),
  ];

  if (mode === "db") {
    entities.push(
      ...machine("database", "db", places.db, "full SQL table", { tone: "active" }),
      line("cdn", "db"),
    );
  } else {
    entities.push(
      ...machine("cache", "trie", places.trie, "prefix trie (RAM)", { tone: "done" }),
      ...machine("server", "builder", places.builder, "offline ranker"),
      line("cdn", "trie"),
      line("builder", "trie"),
    );
  }

  return { entities: [...entities, ...messages], focus: ["phone", "cdn", mode === "db" ? "db" : "trie"] };
}

const steps: Step[] = [
  {
    title: "Every keystroke fires a query",
    text: "A user types “s”, then “y”, then “s”. Searching a billion-row SQL database with `LIKE 'sys%'` on every single keystroke is far too slow—suggestions must appear within 50 ms.",
    scene: draw({
      mode: "db",
      messages: [message("sql", "db", leftOf(places.db), { text: "LIKE%", tone: "active", from: "cdn", size: 0.78 })],
    }),
    counters: counters({ Prefix: "sys", "SQL wait": "450 ms (too slow)" }),
  },
  {
    title: "Store prefixes in an in-memory Trie",
    text: "Keep a Trie (prefix tree) in RAM where each step down spells one more letter: s → y → s. Finding all matching words starts right at the “sys” node without scanning unrelated words.",
    callout: { kind: "idea", text: "A Trie jumps straight to a prefix in O(length of prefix) steps—usually 3–5 hops." },
    scene: draw({
      mode: "trie",
      messages: [message("hit", "trie", leftOf(places.trie), { text: "sys", tone: "done", from: "cdn", size: 0.78 })],
    }),
    counters: counters({ Hops: 3, "Lookup": "2 ms" }),
    lines: [0, 1],
  },
  {
    title: "Pre-cache the Top 5 right inside each node",
    text: "Walking all children below “s” could still touch millions of words. Instead, store the pre-sorted Top 5 most popular searches right on each Trie node: “s” already holds [system, search, server...].",
    scene: draw({
      mode: "trie",
      messages: [message("top", "trie", rightOf(places.trie), { text: "top 5", tone: "done", from: "builder", size: 0.78 })],
    }),
    counters: counters({ "Lookups per char": "O(1) list read", Speed: "< 5 ms" }),
    lines: [1, 2],
  },
  {
    title: "Wait briefly while typing (debounce)",
    text: "Wait ~100 ms after a keystroke before sending, and cache popular prefixes like “s” or “sy” at the edge/browser. Fast typers skip wasted requests, and hot prefixes never wake backend servers.",
    scene: draw({
      mode: "trie",
      cached: true,
      messages: [message("edge", "phone", rightOf(places.phone), { text: "5 ms", tone: "done", from: "cdn", size: 0.78 })],
    }),
    counters: counters({ Debounce: "100 ms", "Edge hit": "5 ms" }),
    lines: [3],
  },
  {
    title: "Update weights offline, not per search",
    text: "Do not rebuild the Trie on every single search! Log searches to a stream, count popularity every 15 minutes (or hourly) offline, build the updated Trie, and swap it in cleanly.",
    scene: draw({ mode: "trie", cached: true }),
    counters: counters({ "Live reads": "Zero writes", "Trie refresh": "Every 15 min" }),
    lines: [4, 5],
  },
  {
    title: "What it costs: RAM & shard by prefix",
    text: "Storing Top 5 lists on millions of prefixes takes gigabytes of RAM. Once a single Trie outgrows one server's memory, shard by first letters (a–m on shard 1, n–z on shard 2).",
    callout: { kind: "cost", text: "Pre-computing Top K on each node trades RAM and slightly delayed freshness for < 10 ms speed." },
    scene: draw({ mode: "trie", cached: true }),
  },
  {
    title: "The whole idea",
    text: "Use a prefix Trie with pre-computed Top K results on every node, debounce keystrokes and cache hot prefixes at the edge, and refresh search rankings asynchronously offline.",
    scene: draw({ mode: "trie", cached: true }),
  },
];

export const build: BuildSteps = (values) => {
  const words = readNames(values.prefix, 1, 1);
  if (typeof words === "string") return { error: "Enter a short 1 to 4 letter prefix like s or sy." };
  const limit = readNumber(values.limit, "Max suggestions", 1, 5);
  if (typeof limit === "string") return { error: limit };

  const prefix = words[0].toLowerCase();
  const matches = topMatches(prefix, limit);

  return {
    steps: [
      {
        title: `Walk Trie to "${prefix}" (${prefix.length} hops)`,
        text: `Starting at the root, follow ${count(prefix.length, "letter")} (${prefix.split("").join(" -> ")}) in RAM.`,
        scene: draw({
          mode: "trie",
          cached: true,
          messages: [message("walk", "trie", leftOf(places.trie), { text: prefix, tone: "done", from: "cdn", size: 0.78 })],
        }),
        counters: counters({ Prefix: prefix, Hops: prefix.length }),
        lines: [0, 1],
      },
      {
        title: matches.length > 0 ? `Return top ${matches.length}: ${matches.join(", ")}` : `No cached words start with "${prefix}"`,
        text:
          matches.length > 0
            ? `The pre-computed list at "${prefix}" returns [${matches.join(", ")}] immediately without sorting on the fly.`
            : `In our small sample dictionary [system, search, server, sort, sync, syntax], nothing starts with "${prefix}". Try "s" or "sy"!`,
        scene: draw({
          mode: "trie",
          cached: true,
          messages: [message("ans", "phone", rightOf(places.phone), { text: matches[0] ?? "none", tone: matches.length ? "done" : "active", from: "cdn", size: 0.78 })],
        }),
        counters: counters({ Matches: matches.length, "Top hit": matches[0] ?? "none" }),
        lines: [1, 2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "search-autocomplete",
  title: "Search Autocomplete",
  seoTitle: "Design Search Autocomplete Explained Visually",
  description:
    "See how search autocomplete replies in under 50 ms using prefix Tries with pre-computed Top K results, debouncing, and offline ranking.",
  intro:
    "Search autocomplete must suggest the best matches on every keystroke in under 50 ms. Storing pre-ranked Top K results at each node of an in-memory prefix Trie turns expensive database scans into instant lookups.",
  code: [
    "on autocomplete(prefix):",
    "  node = trie.find(prefix)     // O(len)",
    "  return node.top_k            // pre-sorted",
    "// browser debounces 100ms + edge caches hot",
    "every 15 min offline:",
    "  rebuild_trie_from_logs(); hot_swap(trie)",
  ],
  steps,
  input: [
    { name: "prefix", label: "Prefix to test (try s or sy)", value: "sy" },
    { name: "limit", label: "Max suggestions, 1 to 5", value: "3" },
  ],
  questions: [
    {
      after: "Store prefixes in an in-memory Trie",
      ask: "Why store the Top 5 suggestions directly on each Trie node instead of walking every child word on each keystroke?",
      options: [
        "Short prefixes like 's' match millions of words—reading a pre-sorted list takes O(1) time",
        "Tries cannot store more than 5 words total",
        "Walking children requires SQL joins",
      ],
      answer: 0,
      why: "Without pre-computed Top K lists, typing just 'a' or 's' would traverse huge subtrees under tight 50 ms budgets.",
    },
    {
      after: "Wait briefly while typing (debounce)",
      ask: "Why update the Trie offline every 15 minutes instead of on every user search?",
      options: [
        "Keeping live read structures lock-free makes autocomplete ultra-fast and safe",
        "Tries cannot change once built in software",
        "Users never notice new trends within hours",
      ],
      answer: 0,
      why: "Separating fast read-only Trie lookups from periodic offline aggregation prevents lock contention during heavy read traffic.",
    },
  ],
  notes: [
    {
      title: "Filtering bad suggestions",
      list: [
        "Filter offensive or disallowed terms when building the Trie offline so runtime lookups stay O(len).",
      ],
    },
    {
      title: "Sharding by prefix",
      paragraphs: [
        "Instead of splitting uniformly, monitor traffic per prefix: 's' gets far more queries than 'z', so shard ranges by real query volume (e.g., 'a-c', 'd-f', ..., 's', ...).",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Querying a relational DB with LIKE '%term%' on every keystroke.",
        "Forgetting browser debouncing and HTTP caching for 1- and 2-letter prefixes.",
      ],
    },
  ],
  keywords: ["autocomplete", "typeahead", "trie", "prefix tree", "top k", "debounce", "system design interview"],
  related: [
    { path: "/algorithms/trie", why: "Learn how a prefix Trie works step by step inside memory." },
    { path: "/system-design/caching", why: "Why caching hot short prefixes absorbs most keystrokes." },
  ],
};
