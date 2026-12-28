import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

export const pickDatabase = (needsJoins: boolean, writesPerSec: number) =>
  needsJoins && writesPerSec < 5000 ? "SQL" : !needsJoins && writesPerSec >= 5000 ? "NoSQL" : "SQL + Cache/Shards";

const places = {
  app: [-8.5, 6.6],
  sql: [0, 1.5],
  nosql0: [0, 10],
  nosql1: [6.5, 6.6],
  nosql2: [6.5, 13],
} satisfies Record<string, Place>;

type Picture = {
  kind: "sql" | "nosql" | "both";
  busy?: boolean;
  messages?: Entity[];
};

function draw({ kind, busy, messages = [] }: Picture): Scene {
  const entities: Entity[] = [...machine("server", "app", places.app, "app")];
  if (kind === "sql" || kind === "both") {
    entities.push(...machine("database", "sql", places.sql, "SQL (tables)", { tone: "done", load: busy ? 0.9 : undefined }), line("app", "sql"));
  }
  if (kind === "nosql" || kind === "both") {
    entities.push(
      ...machine("database", "nosql0", places.nosql0, "NoSQL shard 1", { tone: "done", nameBeside: true }),
      ...machine("database", "nosql1", places.nosql1, "NoSQL shard 2", { tone: "done", nameBeside: true }),
      ...machine("database", "nosql2", places.nosql2, "NoSQL shard 3", { tone: "done", nameBeside: true }),
      line("app", "nosql0"),
      line("app", "nosql1"),
      line("app", "nosql2"),
    );
  }
  return { entities: [...entities, ...messages], focus: ["app", kind === "nosql" ? "nosql0" : "sql"] };
}

const steps: Step[] = [
  {
    title: "One store does not fit every shape",
    text: "A bank ledger needs strict rules so money never vanishes between two accounts. A social app needs to save millions of messy, fast events across many disks. Choosing wrong hurts later.",
    scene: draw({ kind: "both" }),
    counters: counters({ Choices: "SQL or NoSQL" }),
  },
  {
    title: "SQL keeps neat tables and strict rules",
    text: "A relational (SQL) database stores rows in strict tables like users and orders, joined by IDs. It checks every rule (schema) before saving.",
    scene: draw({
      kind: "sql",
      messages: [message("tbl", "sql", rightOf(places.sql), { text: "rows", tone: "done", from: "app", size: 0.78 })],
    }),
    counters: counters({ Layout: "Fixed tables", Joins: "Built-in" }),
    lines: [0, 1],
  },
  {
    title: "ACID transfers happen all-or-nothing",
    text: "Moving \$20 from Ann to Bob updates two rows inside one ACID transaction. Either both succeed together or neither happens—even if power fails mid-step.",
    callout: { kind: "idea", text: "Need complex joins or strict multi-row transactions? Start with SQL." },
    scene: draw({
      kind: "sql",
      messages: [message("tx", "sql", leftOf(places.sql), { text: "ACID", tone: "done", from: "app", size: 0.78 })],
    }),
    counters: counters({ "Ann -20, Bob +20": "Atomic", Consistency: "Strict" }),
    lines: [1],
  },
  {
    title: "NoSQL drops joins to scale out easily",
    text: "NoSQL databases (document, key-value or wide-column) store whole objects together without cross-machine joins. Because items are independent, spreading them across shards is easy.",
    scene: draw({
      kind: "nosql",
      messages: [
        message("d0", "nosql0", leftOf(places.nosql0), { text: "doc", tone: "done", from: "app", size: 0.78 }),
        message("d1", "nosql1", leftOf(places.nosql1), { text: "doc", tone: "done", from: "app", size: 0.78 }),
      ],
    }),
    counters: counters({ Layout: "Documents / KV", Sharding: "Built-in" }),
    lines: [2, 3],
  },
  {
    title: "What each one gives up",
    text: "SQL struggles when writes outgrow one machine and cross-shard joins get slow. NoSQL duplicates data across documents, so changing a shared field means updating many places.",
    callout: { kind: "cost", text: "SQL optimizes for clean rules and joins; NoSQL optimizes for huge write scale and flexible shapes." },
    scene: draw({ kind: "both", busy: true }),
    counters: counters({ "SQL limit": "Single-writer scale", "NoSQL cost": "Duplicate data" }),
  },
  {
    title: "The whole idea",
    text: "Start with SQL when relationships, queries and strict transactions matter most. Reach for NoSQL when massive write throughput, flexible shapes, or simple key lookups across many machines dominate.",
    scene: draw({ kind: "both" }),
  },
];

export const build: BuildSteps = (values) => {
  const joinsRaw = values.joins.trim().toLowerCase();
  if (joinsRaw !== "yes" && joinsRaw !== "no") {
    return { error: "Type yes or no for whether you need multi-table joins and transactions." };
  }
  const writes = readNumber(values.writes, "Writes per second", 1, 500_000);
  if (typeof writes === "string") return { error: writes };

  const needsJoins = joinsRaw === "yes";
  const pick = pickDatabase(needsJoins, writes);
  return {
    steps: [
      {
        title: `Recommended: ${pick}`,
        text:
          pick === "SQL"
            ? `At ${writes.toLocaleString("en")} writes/s with joins needed, a single SQL database (plus replicas) handles everything cleanly.`
            : pick === "NoSQL"
              ? `With ${writes.toLocaleString("en")} writes/s and no complex joins, NoSQL shards writes effortlessly across machines.`
              : `With ${writes.toLocaleString("en")} writes/s AND strict joins, use sharded SQL or keep money in SQL while offloading high-volume logs to NoSQL.`,
        scene: draw({ kind: pick === "SQL" ? "sql" : pick === "NoSQL" ? "nosql" : "both" }),
        counters: counters({ Joins: joinsRaw, "Writes / s": writes.toLocaleString("en"), Pick: pick }),
        lines: pick === "SQL" ? [0, 1] : [2, 3],
      },
      {
        title: "Plan around what changes later",
        text: `Remember: ${pick === "SQL" ? "adding read replicas and a cache carries SQL very far before sharding." : "denormalize carefully so your most common reads take a single lookup."}`,
        scene: draw({ kind: pick === "SQL" ? "sql" : pick === "NoSQL" ? "nosql" : "both" }),
        counters: counters({ Pick: pick }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "sql-vs-nosql",
  title: "SQL vs. NoSQL",
  seoTitle: "SQL vs NoSQL Explained With Animations",
  description:
    "Compare relational SQL tables and ACID transactions against NoSQL documents and key-value stores, and see when each scales best.",
  intro:
    "SQL databases store structured tables with strict rules and multi-row transactions. NoSQL databases trade joins and rigid schemas for effortless horizontal sharding and huge write scale.",
  code: [
    "// SQL: strict schema, joins, ACID",
    "BEGIN; UPDATE acct SET bal=bal-20; COMMIT;",
    "// NoSQL: whole doc, easy sharding",
    "put(key='order:9', doc={user, items})",
  ],
  steps,
  input: [
    { name: "joins", label: "Need multi-table joins? (yes or no)", value: "yes" },
    { name: "writes", label: "Peak writes per second, 1 to 500,000", value: "800" },
  ],
  questions: [
    {
      after: "ACID transfers happen all-or-nothing",
      ask: "Which workload is the clearest fit for a relational SQL database?",
      options: [
        "Banking transfers and order billing with strict balances",
        "Raw clickstream logs at 200,000 events/sec",
        "Temporary cached thumbnails",
      ],
      answer: 0,
      why: "Multi-row ACID guarantees and relational integrity protect financial and core transactional data.",
    },
    {
      after: "NoSQL drops joins to scale out easily",
      ask: "Why is sharding across 20 machines usually easier in NoSQL than in SQL?",
      options: [
        "NoSQL never writes to disk",
        "NoSQL avoids cross-machine joins and stores self-contained items by key",
        "SQL cannot run on Linux",
      ],
      answer: 1,
      why: "When every read fetches one self-contained document by key, splitting data across shards needs no cross-network joins.",
    },
  ],
  notes: [
    {
      title: "Four common NoSQL families",
      list: [
        "Key-Value (Redis, DynamoDB): fastest lookup by one key.",
        "Document (MongoDB): JSON-like documents with flexible fields.",
        "Wide-Column (Cassandra): huge time-series and write-heavy logs.",
        "Graph (Neo4j): friend-of-friend traversals with many hops.",
      ],
    },
    {
      title: "NewSQL bridges both",
      paragraphs: [
        "Modern distributed SQL databases (like Spanner or CockroachDB) offer SQL tables and ACID transactions across shards using consensus, trading slightly higher write latency for global consistency.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Picking NoSQL “because it scales” when the app actually has highly relational data and 50 writes/sec.",
        "Using SQL with no indexes or giant cross-table scans and blaming SQL instead of the missing index.",
      ],
    },
  ],
  keywords: ["sql vs nosql", "relational", "acid", "document store", "dynamodb", "postgres", "cassandra"],
  related: [
    { path: "/system-design/indexes", why: "How SQL and NoSQL both stay fast as tables grow." },
    { path: "/system-design/sharding", why: "How data splits across machines when one database fills up." },
  ],
};
