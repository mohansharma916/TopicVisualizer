import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, topology, wordRow, type LinkSpec, type NodeSpec, type Place } from "../networking";

const MAX_DEPTH = 6;
const MAX_ALIASES = 25;
const MAX_COST = 1000;

const NODES: Record<string, Place> = {
  client: [-10.5, 2],
  attacker: [-10.5, 6],
  gql: [-0.5, 4],
  db: [9, 4],
};

const LINKS: LinkSpec[] = [
  ["client", "gql"],
  ["attacker", "gql"],
  ["gql", "db", { dashed: true, tone: "done" }],
];

export function analyzeQuery(depth: number, aliases: number) {
  // Exponential resolver fan-out capped for display, assuming 2 edges per nested level.
  const fanout = aliases * 10 * 2 ** Math.max(0, depth - 1);
  const depthOk = depth <= MAX_DEPTH;
  const aliasOk = aliases <= MAX_ALIASES;
  const costOk = fanout <= MAX_COST;
  const allowed = depthOk && aliasOk && costOk;
  const reason = !depthOk
    ? `Depth ${depth} > limit ${MAX_DEPTH}`
    : !aliasOk
      ? `Aliases ${aliases} > limit ${MAX_ALIASES}`
      : !costOk
        ? `Cost ${fanout} > budget ${MAX_COST}`
        : `Depth ${depth}, aliases ${aliases}, cost ${fanout} within budget`;
  return { fanout, depthOk, aliasOk, costOk, allowed, reason };
}

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  down?: (keyof typeof NODES)[];
  gqlLoad?: number;
  dbLoad?: number;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  row?: { text: string; tone?: Tone }[];
  extra?: Entity[];
};

function draw({
  green = [],
  red = [],
  pulse = [],
  down = [],
  gqlLoad,
  dbLoad,
  pkt,
  row,
  extra = [],
}: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: NODES.client, name: "Legit Client", tone: toneOf("client") },
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "gql", piece: "server", place: NODES.gql, name: "GraphQL API", tone: toneOf("gql"), pulse: pulse.includes("gql"), ...(gqlLoad !== undefined ? { load: gqlLoad } : {}) },
    { id: "db", piece: "database", place: NODES.db, name: "App Database", tone: toneOf("db"), pulse: pulse.includes("db"), down: down.includes("db"), ...(dbLoad !== undefined ? { load: dbLoad } : {}) },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(row ? wordRow("ast", [-5.4, 11.5], row) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "GraphQL schemas naturally contain cycles",
    text: "In GraphQL, User has friends: [User] and posts: [Post], while Post has author: User. Clients love fetching nested objects in one round trip—but cyclic edges create unbounded query graphs.",
    scene: draw({
      green: ["client", "gql", "db"],
      gqlLoad: 0.15,
      dbLoad: 0.2,
      pkt: { id: "g0", host: "gql", from: "client", text: "user{name}", tone: "done" },
      row: [
        { text: "User.friends", tone: "done" },
        { text: "-> [User]", tone: "base" },
        { text: "Post.author -> User", tone: "base" },
      ],
    }),
    counters: counters({ "HTTP requests": 1, "Query depth": 2 }),
  },
  {
    title: "Attack 1: Circular nested depth bomb",
    text: "An attacker sends one small POST /graphql query nesting friends { posts { author { friends ... } } } 12 levels deep. A 400-byte payload expands into millions of recursive resolver steps.",
    scene: draw({
      pulse: ["attacker"],
      gqlLoad: 0.65,
      pkt: { id: "g1", host: "gql", from: "attacker", text: "depth=12!", tone: "active" },
      row: [
        { text: "friends { posts {", tone: "active" },
        { text: "author { friends {", tone: "active" },
        { text: "x12 Depth Bomb", tone: "active" },
      ],
    }),
    counters: counters({ "Payload size": "420 B", "AST Depth": "12 levels" }),
    lines: [0, 1],
  },
  {
    title: "N+1 fan-out crashes the database",
    text: "Without limits, each level multiplies SQL queries exponentially (e.g. 20^6 = 64 million rows). HTTP rate limiters see just 1 request, while the GraphQL CPU hits 100% and the database collapses.",
    callout: { kind: "watch-out", text: "Per-HTTP-request rate limiting cannot stop GraphQL DoS because one request holds thousands of resolvers." },
    scene: draw({
      red: ["gql", "db"],
      down: ["db"],
      pulse: ["gql"],
      gqlLoad: 1,
      pkt: { id: "g2", host: "db", from: "gql", text: "100k SQL!", tone: "active" },
      row: [
        { text: "1 HTTP POST", tone: "base" },
        { text: "-> 100,000+ SQL", tone: "active" },
        { text: "DB Pool Exhausted!", tone: "active" },
      ],
    }),
    counters: counters({ "HTTP RPM": "1 (under limit)", "DB status": "Down (OOM/CPU)" }),
  },
  {
    title: "Attack 2: Alias batching multiplies work",
    text: "Even if you cap depth at 2, attackers send 500 aliases in one document: a0: search(q:\"a\") a1: search(q:\"b\") ... GraphQL runs search() 500 times in parallel inside one HTTP call.",
    scene: draw({
      red: ["gql"],
      pulse: ["attacker", "gql"],
      gqlLoad: 0.95,
      dbLoad: 0.95,
      pkt: { id: "g3", host: "gql", from: "attacker", text: "500 aliases", tone: "active" },
      row: [
        { text: "a0: search()", tone: "active" },
        { text: "a1: search() ... a499", tone: "active" },
        { text: "Depth=2, 500x Cost!", tone: "active" },
      ],
    }),
    counters: counters({ Depth: "2 (shallow!)", Aliases: "500x amplification" }),
  },
  {
    title: "Introspection maps the whole attack surface",
    text: "When __schema introspection is enabled in production, attackers automatically enumerate every type, cyclic edge, and heavy resolver to build worst-case depth and batching payloads.",
    scene: draw({
      pulse: ["attacker"],
      pkt: { id: "g4", host: "gql", from: "attacker", text: "__schema?", tone: "active" },
      row: [
        { text: "{ __schema { types", tone: "active" },
        { text: "{ fields } } }", tone: "active" },
        { text: "Prod Leak", tone: "active" },
      ],
    }),
    counters: counters({ Introspection: "Enabled", "Recon time": "1 query" }),
  },
  {
    title: "Fix 1: Depth & alias limits before execution",
    text: "Parse the query AST and reject documents before any resolver runs if depth > MAX_DEPTH (e.g. 6) or aliasCount > MAX_ALIASES (e.g. 25). Also cap array batching (POST [{query}, ...]).",
    scene: draw({
      green: ["gql", "db"],
      gqlLoad: 0.1,
      dbLoad: 0.1,
      pkt: { id: "g5", host: "gql", from: "attacker", text: "Blocked AST", tone: "done", lost: true },
      row: [
        { text: "depth <= 6", tone: "done" },
        { text: "aliases <= 25", tone: "done" },
        { text: "Pre-Execution Reject", tone: "done" },
      ],
    }),
    counters: counters({ "Max depth": MAX_DEPTH, "Max aliases": MAX_ALIASES }),
    lines: [0, 1, 2, 3],
  },
  {
    title: "Fix 2: Cost analysis & DataLoader batching",
    text: "Assign weights to list fields multiplied by pagination arguments (first: 100) and reject queries exceeding a complexity budget. Wrap DB resolvers in DataLoader to deduplicate N+1 queries into one WHERE id IN (...).",
    callout: { kind: "idea", text: "Static query cost stops shallow alias bombs while DataLoader shrinks legitimate nested fan-out." },
    scene: draw({
      green: ["client", "gql", "db"],
      gqlLoad: 0.25,
      dbLoad: 0.2,
      pkt: { id: "g6", host: "db", from: "gql", text: "WHERE id IN", tone: "done" },
      row: [
        { text: "Cost <= 1000", tone: "done" },
        { text: "first <= 50", tone: "done" },
        { text: "DataLoader Batch", tone: "done" },
      ],
    }),
    counters: counters({ Budget: MAX_COST, "SQL queries": "Batched (N+1 fixed)" }),
    lines: [4, 5, 6],
  },
  {
    title: "Fix 3: Persisted queries & query timeouts",
    text: "For first-party apps, replace arbitrary query strings in production with Persisted Queries (SHA-256 allowlisted hashes), disable introspection, and enforce resolver timeouts plus HTTP query-cost rate limits.",
    callout: { kind: "cost", text: "Persisted queries lock out arbitrary AST bombs entirely, though public third-party GraphQL APIs still need dynamic cost limits." },
    scene: draw({
      green: ["client", "gql", "db"],
      gqlLoad: 0.15,
      dbLoad: 0.15,
      pkt: { id: "g7", host: "gql", from: "client", text: "sha256:9f2a", tone: "done" },
      row: [
        { text: "Persisted Hash", tone: "done" },
        { text: "Introspection Off", tone: "done" },
        { text: "Timeout 3s", tone: "done" },
      ],
    }),
    counters: counters({ Allowlist: "Persisted hashes", Introspection: "Disabled" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "GraphQL lets callers choose query shapes, turning cyclic schemas and aliases into amplification DoS. Reject deep, aliased, or high-cost ASTs before execution, batch DB lookups with DataLoader, and prefer persisted queries.",
    scene: draw({
      green: ["client", "gql", "db"],
      gqlLoad: 0.15,
      dbLoad: 0.15,
      row: [
        { text: "Depth & Alias Cap", tone: "done" },
        { text: "Cost Budget", tone: "done" },
        { text: "DataLoader + APQ", tone: "done" },
      ],
    }),
    lines: [2, 3, 4, 5, 6, 7],
  },
];

export const build: BuildSteps = (values) => {
  const depth = readNumber(values.depth ?? "", "Depth", 1, 12);
  if (typeof depth === "string") return { error: depth };
  const aliases = readNumber(values.aliases ?? "", "Aliases", 1, 200);
  if (typeof aliases === "string") return { error: aliases };

  const res = analyzeQuery(depth, aliases);

  return {
    steps: [
      {
        title: `Parse AST: depth=${depth}, aliases=${aliases}`,
        text: `Client sends a GraphQL document with nesting depth ${depth} and ${aliases} field aliases. Static analyzer inspects the AST before any resolver executes.`,
        scene: draw({
          gqlLoad: 0.25,
          pkt: { id: "b0", host: "gql", from: "attacker", text: `d=${depth}, a=${aliases}`, tone: res.allowed ? "base" : "active" },
          row: [
            { text: `Depth: ${depth}/${MAX_DEPTH}`, tone: res.depthOk ? "done" : "active" },
            { text: `Aliases: ${aliases}/${MAX_ALIASES}`, tone: res.aliasOk ? "done" : "active" },
            { text: `Est Cost: ${res.fanout}`, tone: res.costOk ? "done" : "active" },
          ],
        }),
        counters: counters({ Depth: depth, Aliases: aliases, "Estimated cost": res.fanout }),
        lines: [0, 1],
      },
      {
        title: res.allowed ? "Query passes pre-execution limits" : "Pre-execution guard rejects query",
        text: res.allowed
          ? `Depth (${depth}), aliases (${aliases}), and cost (${res.fanout}) all fit inside budgets. DataLoader batches child SQL lookups safely.`
          : `Blocked before execution: ${res.reason}. Zero database queries run, keeping CPU and connection pools flat.`,
        scene: draw({
          green: ["gql", "db"],
          gqlLoad: res.allowed ? 0.35 : 0.08,
          dbLoad: res.allowed ? 0.3 : 0.05,
          pkt: {
            id: "b1",
            host: res.allowed ? "db" : "gql",
            from: res.allowed ? "gql" : "attacker",
            text: res.allowed ? "Batched SQL" : "400 Rejected",
            tone: "done",
            lost: !res.allowed,
          },
          row: [
            { text: res.allowed ? "Within Budget" : "Blocked Pre-Exec", tone: "done" },
            { text: res.reason, tone: "done" },
          ],
        }),
        counters: counters({ Decision: res.allowed ? "Execute (batched)" : "Reject 400", "DB impact": res.allowed ? "Bounded" : "0 queries" }),
        lines: res.allowed ? [5, 6] : [2, 3, 4],
      },
      {
        title: res.allowed ? "Bounded response returned safely" : "Database remains healthy at 5% load",
        text: res.allowed
          ? "Response completes cleanly under complexity budget and timeout without starving other tenants."
          : "Legitimate clients continue using the API smoothly while the amplification bomb is stopped at the parser.",
        scene: draw({
          green: ["client", "gql", "db"],
          gqlLoad: 0.12,
          dbLoad: 0.08,
          pkt: { id: "b2", host: "gql", from: "client", text: "Legit 200 OK", tone: "done" },
          row: [
            { text: "DB Healthy", tone: "done" },
            { text: "No N+1 Storm", tone: "done" },
          ],
        }),
        counters: counters({ Outcome: res.allowed ? "200 OK" : "DoS Stopped", "DB Load": "Healthy" }),
        lines: [6, 7],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "graphql-security",
  title: "GraphQL Depth Bombs & Batching DoS",
  seoTitle: "GraphQL Security: Depth Bombs & Alias Batching DoS",
  description:
    "See how circular GraphQL queries and alias batching crash databases behind HTTP rate limits, and how depth, cost, and DataLoader stop DoS.",
  intro:
    "GraphQL exposes a cyclic object graph where clients choose the exact shape and depth of each query. Attackers abuse deep nesting and alias batching to turn a single HTTP request into millions of database calls unless depth, alias, and complexity limits run before execution.",
  code: [
    "function validateQuery(ast) {",
    "  const { depth, aliases, cost } = walk(ast);",
    "  if (depth > 6) throw 'Max depth';",
    "  if (aliases > 25) throw 'Max aliases';",
    "  if (cost > 1000) throw 'Cost exceeded';",
    "}",
    "// Plus DataLoader batching for N+1 SQL",
    "// & Persisted Queries + no introspection",
  ],
  steps,
  input: [
    { name: "depth", label: "Nesting depth (1 to 12)", value: "8" },
    { name: "aliases", label: "Alias count (1 to 200)", value: "50" },
  ],
  questions: [
    {
      after: "Attack 2: Alias batching multiplies work",
      ask: "You set a strict max query depth of 2. Can an attacker still cause a GraphQL DoS?",
      options: [
        "No, depth 2 bounds every query to two fields",
        "Yes, by packing hundreds of expensive aliases or array batch items into one shallow HTTP request",
        "Only if HTTPS is disabled",
      ],
      answer: 1,
      why: "Alias and batching attacks multiply resolver calls horizontally at depth 1 or 2.",
    },
    {
      after: "Fix 2: Cost analysis & DataLoader batching",
      ask: "When must depth and query-complexity validation run to protect the database?",
      options: [
        "After resolvers finish, before serializing JSON",
        "On the parsed AST before any resolver executes",
        "Only inside SQL stored procedures",
      ],
      answer: 1,
      why: "Validating the AST pre-execution rejects expensive queries before a single resolver or SQL call fires.",
    },
  ],
  notes: [
    {
      title: "Four layers of GraphQL DoS defense",
      list: [
        "Depth limiting: reject cyclic nesting beyond 5–7 levels.",
        "Alias & array-batch caps: bound horizontal amplification inside a single request.",
        "Query cost analysis: weight list fields by pagination size (first/limit) and deduct from per-user cost rate limits.",
        "Persisted Queries (APQ/allowlist) + disabled introspection in production.",
      ],
    },
    {
      title: "Preventing N+1 with DataLoader",
      paragraphs: [
        "Even legitimate depth-3 queries trigger N+1 SQL queries if each child resolver queries the database individually. DataLoader batches keys within one event-loop tick into a single batched SQL query.",
      ],
    },
    {
      title: "Don't forget GraphQL authorization",
      paragraphs: [
        "Authorization belongs inside domain services or field resolvers—never only at the /graphql HTTP route—so nested edges like user.friends.privateEmail cannot leak across object boundaries.",
      ],
    },
  ],
  keywords: [
    "graphql security",
    "depth limit",
    "alias batching",
    "query cost analysis",
    "n+1 problem",
    "dataloader",
    "persisted queries",
  ],
  related: [
    { path: "/security/rate-limiting", why: "Why token-bucket limits must count query cost rather than raw HTTP requests." },
    { path: "/system-design/api-gateway", why: "Where edge gateways enforce timeouts, payload size, and persisted query allowlists." },
    { path: "/security/access-control", why: "Why authorization checks must also guard nested GraphQL objects." },
  ],
};
