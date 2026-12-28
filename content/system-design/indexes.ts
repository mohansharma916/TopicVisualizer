import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, count, counters, GAP, line, pointAt, readNumber, row, type LookName } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Worst-case steps for a full table scan vs. a balanced tree index lookup. */
export const scanReads = (rows: number) => rows;
export const indexReads = (rows: number) => Math.max(1, Math.ceil(Math.log2(rows)));
export const writeOps = (indexes: number) => 1 + indexes;

const ids = [42, 7, 91, 15, 63, 28, 84, 51];
const sortedIds = [...ids].sort((a, b) => a - b);

function drawTable(highlightPos: number[], tone: LookName = "active", pointerText?: string): Scene {
  const look = (pos: number): LookName => (highlightPos.includes(pos) ? tone : "waiting");
  const entities: Entity[] = [...row(ids, look)];
  if (pointerText && highlightPos.length === 1) {
    entities.push(pointAt("scan-ptr", highlightPos[0], pointerText, tone));
  }
  return { entities, focus: ids.map((_, i) => `n${i}`) };
}

const treePos: Record<string, Place> = {
  root: [0, 0],
  left: [-5, 4.5],
  right: [5, 4.5],
  leaf: [1.8, 9],
};

function drawIndexTree(active: ("root" | "left" | "right" | "leaf")[], found?: boolean): Scene {
  const toneOf = (id: "root" | "left" | "right" | "leaf") =>
    found && id === "leaf" ? "done" : active.includes(id) ? "active" : undefined;
  const entities: Entity[] = [
    ...machine("cache", "root", treePos.root, "index: < 50 | >= 50", { tone: toneOf("root") }),
    ...machine("cache", "left", treePos.left, "1..49", { tone: toneOf("left") }),
    ...machine("cache", "right", treePos.right, "50..99", { tone: toneOf("right") }),
    ...machine("database", "leaf", treePos.leaf, "row #51 (disk)", { tone: toneOf("leaf") }),
    line("root", "left"),
    line("root", "right"),
    line("right", "leaf"),
  ];
  if (found) {
    entities.push(message("hit51", "leaf", rightOf(treePos.leaf), { text: "51", tone: "done", from: "right", size: 0.78 }));
  }
  return { entities, focus: ["root", "left", "right", "leaf"] };
}

function drawWriteCost(indexCount: number): Scene {
  const app: Place = [-7.5, 6];
  const table: Place = [0, 2];
  const entities: Entity[] = [
    ...machine("server", "app", app, "app"),
    ...machine("database", "table", table, "main table", { tone: "done" }),
    line("app", "table"),
    message("w-main", "table", rightOf(table), { text: "row", tone: "done", from: "app", size: 0.78 }),
  ];
  for (let i = 0; i < indexCount; i++) {
    const idxPlace: Place = [0, 6.5 + i * 4.2];
    entities.push(
      ...machine("cache", `idx${i}`, idxPlace, `index ${i + 1}`, { tone: "active" }),
      line("app", `idx${i}`),
      message(`w-idx${i}`, `idx${i}`, leftOf(idxPlace), { text: "+1", tone: "active", from: "app", size: 0.78 }),
    );
  }
  return { entities, focus: ["app", "table"] };
}

const steps: Step[] = [
  {
    title: "Rows sit in insertion order",
    text: "A database stores new users in the order they sign up. IDs like 42, 7, 91 and 15 sit jumbled across the table.",
    scene: drawTable([]),
    counters: counters({ Rows: ids.length, Indexes: 0 }),
  },
  {
    title: "Without an index, read every row",
    text: "Find user 51. Because the table is unsorted, the database checks 42, 7, 91, 15, 63, 28 and 84 before finally finding 51 at the end. This is a full table scan.",
    scene: drawTable([0, 1, 2, 3, 4, 5, 6, 7]),
    counters: counters({ Checked: "8 of 8 rows", "With 1M rows": "1,000,000" }),
    lines: [0, 1],
  },
  {
    title: "Keep a sorted map beside the table",
    text: "An index is a separate, sorted lookup structure (usually a B-tree) that stores only the key and where its full row lives on disk—like the index at the back of a book.",
    callout: { kind: "idea", text: "Do not sort the giant table; keep a small sorted tree of pointers." },
    scene: {
      entities: row(sortedIds, (i) => (sortedIds[i] === 51 ? "done" : "waiting")),
      focus: sortedIds.map((_, i) => `n${i}`),
    },
    counters: counters({ "Index order": "Sorted", "Table order": "Unchanged" }),
  },
  {
    title: "Walk down the tree in a few hops",
    text: "To find 51, start at the root: 51 is at least 50, so go right. Then jump straight to row #51 on disk. Only 3 hops instead of checking every row.",
    scene: drawIndexTree(["root", "right", "leaf"], true),
    counters: counters({ "Tree hops": 3, "Scan reads": 8 }),
    lines: [2, 3, 4],
  },
  {
    title: "Huge tables stay fast",
    text: "With 1,000,000 rows, a full scan reads 1,000,000 entries. A B-tree index finds the exact row in about 20 comparisons—50,000 times fewer reads.",
    scene: {
      entities: bars([
        { name: "tree", value: 20, label: "20 reads" },
        { name: "scan", value: 1000, label: "1,000,000" },
      ]),
    },
    counters: counters({ "Full scan": "1,000,000", "B-tree index": "~20" }),
    lines: [2, 3, 4],
  },
  {
    title: "What it costs: slower writes",
    text: "Every new row must be added to the main table AND inserted into every index on that table. With 3 indexes, one insert becomes 4 separate writes—and each index uses extra disk and memory.",
    callout: { kind: "cost", text: "Indexes speed up reads by slowing down writes and taking extra space." },
    scene: drawWriteCost(3),
    counters: counters({ Indexes: 3, "Writes per insert": 4 }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Add indexes on the columns you search and filter on most so lookups take a handful of hops instead of scanning the whole table. Keep only the indexes you truly read from.",
    scene: drawIndexTree(["root", "right", "leaf"], true),
    counters: counters({ "1M row scan": "1,000,000", "With index": "~20 reads" }),
  },
];

export const build: BuildSteps = (values) => {
  const rows = readNumber(values.rows, "Table rows", 10, 10_000_000);
  const indexes = readNumber(values.indexes, "Indexes", 0, 6);
  if (typeof rows === "string") return { error: rows };
  if (typeof indexes === "string") return { error: indexes };

  const scan = scanReads(rows);
  const idx = indexReads(rows);
  const writes = writeOps(indexes);

  return {
    steps: [
      {
        title: `Search ${rows.toLocaleString("en")} rows`,
        text:
          indexes === 0
            ? `With 0 indexes, finding one row scans up to ${scan.toLocaleString("en")} rows.`
            : `Without an index, a scan checks up to ${scan.toLocaleString("en")} rows. With an index, a B-tree checks about ${idx}.`,
        scene: {
          entities: bars([
            { name: "index", value: indexes === 0 ? 100 : Math.max(2, Math.round((idx / scan) * 100)), label: indexes === 0 ? "no index" : `${idx} reads` },
            { name: "scan", value: 100, label: `${scan.toLocaleString("en")}` },
          ]),
        },
        counters: counters({
          "Full scan": scan.toLocaleString("en"),
          "With index": indexes === 0 ? "N/A" : `~${idx}`,
        }),
        lines: indexes === 0 ? [0, 1] : [2, 3, 4],
      },
      {
        title: `Insert costs ${count(writes, "write")}`,
        text:
          indexes === 0
            ? "With no indexes, inserting a row writes only to the main table (1 write)."
            : `With ${count(indexes, "index", "indexes")}, every insert writes to the main table plus ${count(indexes, "index", "indexes")} (${writes} writes total).`,
        scene: drawWriteCost(Math.min(indexes, 3)),
        counters: counters({ Indexes: indexes, "Writes / insert": writes }),
        lines: [5, 6],
      },
    ],
  };
};

// Keep GAP imported cleanly for consistent kit usage if needed; remove if unused.
void GAP;

export const lesson: Lesson = {
  subject: "system-design",
  slug: "indexes",
  title: "Database Indexes",
  seoTitle: "Database Indexes Explained With Animations",
  description:
    "See how B-tree indexes turn million-row table scans into a handful of hops, and why adding too many indexes slows down writes.",
  intro:
    "A database index is a small sorted lookup structure kept beside a table so queries find matching rows in a few hops instead of scanning every record. It makes reads dramatically faster while making writes and storage slightly heavier.",
  code: [
    "without_index(target):",
    "  check every row in table       // O(n)",
    "with_index(target):",
    "  walk B-tree from root to leaf  // O(log n)",
    "  jump straight to row on disk",
    "insert(row):",
    "  write row to table + update every index",
  ],
  steps,
  input: [
    { name: "rows", label: "Table rows, 10 to 10,000,000", value: "1000000" },
    { name: "indexes", label: "Indexes on table, 0 to 6", value: "3" },
  ],
  questions: [
    {
      after: "Without an index, read every row",
      ask: "How does a B-tree index avoid checking every row in a million-row table?",
      options: [
        "It keeps a sorted tree of keys pointing straight to rows",
        "It deletes older rows automatically",
        "It compresses the disk drive",
      ],
      answer: 0,
      why: "Each step down the sorted B-tree rules out most of the table, reaching the row pointer in ~20 comparisons.",
    },
    {
      after: "Huge tables stay fast",
      ask: "Why not put an index on every single column in the table?",
      options: [
        "Databases allow only one index per table",
        "Every insert and update must also update every index",
        "Indexes break SELECT queries",
      ],
      answer: 1,
      why: "Each extra index adds write work and memory/disk overhead whenever rows are inserted or modified.",
    },
  ],
  notes: [
    {
      title: "When an index cannot help",
      list: [
        "Leading-wildcard text searches like '%smith' cannot use a normal sorted B-tree.",
        "Low-selectivity columns (like boolean active = true matching 95% of rows) are often faster to scan.",
        "Multi-column indexes work left-to-right: an index on (country, city) helps country queries, not city alone.",
      ],
    },
    {
      title: "B-tree vs. Hash index",
      paragraphs: [
        "B-tree indexes keep keys in sorted order, so they speed up both exact matches (=) and range queries (>, <, BETWEEN, ORDER BY). Hash indexes only handle exact equality (=), though in a single step.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Adding indexes without checking real slow queries first.",
        "Forgetting to index foreign-key columns used in frequent JOINs.",
      ],
    },
  ],
  keywords: ["database index", "b-tree", "full table scan", "query performance", "sql index", "write amplification"],
  related: [
    { path: "/algorithms/binary-search", why: "The same sorted-halving idea used inside a B-tree." },
    { path: "/system-design/replication", why: "How read-heavy databases scale beyond one indexed machine." },
  ],
};
