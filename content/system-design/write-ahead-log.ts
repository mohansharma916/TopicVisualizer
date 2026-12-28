import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Simulates how many committed writes survive a crash with vs. without a WAL. */
export const walSurviving = (writes: number, withWal: boolean, crashBeforeFlush: boolean) =>
  !crashBeforeFlush ? writes : withWal ? writes : 0;

const places = {
  app: [-9, 6.6],
  ram: [-1.5, 2],
  wal: [-1.5, 11.2],
  disk: [7.5, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  hasWal?: boolean;
  crashed?: boolean;
  ramVal?: string;
  walVal?: string;
  diskVal?: string;
  messages?: Entity[];
};

function draw({ hasWal = true, crashed, ramVal, walVal, diskVal, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("server", "app", places.app, "app"),
    ...machine("cache", "ram", places.ram, crashed ? "RAM (wiped)" : "RAM buffer", {
      down: crashed,
      tone: ramVal ? "done" : undefined,
    }),
    ...machine("database", "disk", places.disk, "B-tree on disk", { tone: diskVal ? "done" : undefined }),
    line("app", "ram"),
    line("ram", "disk"),
  ];

  if (hasWal) {
    entities.push(
      ...machine("database", "wal", places.wal, "append-only WAL", { tone: walVal ? "done" : undefined }),
      line("app", "wal"),
      line("wal", "disk"),
    );
    if (walVal) entities.push(message("w-val", "wal", rightOf(places.wal), { text: walVal, tone: "done", from: "app", size: 0.78 }));
  }

  if (ramVal && !crashed) entities.push(message("r-val", "ram", rightOf(places.ram), { text: ramVal, tone: "done", from: "app", size: 0.78 }));
  if (diskVal) entities.push(message("d-val", "disk", rightOf(places.disk), { text: diskVal, tone: "done", from: hasWal ? "wal" : "ram", size: 0.78 }));

  return { entities: [...entities, ...messages], focus: ["app", "ram", "disk"] };
}

const steps: Step[] = [
  {
    title: "Updating disk pages directly is slow",
    text: "Updating a user balance inside a B-tree means jumping to random spots across the disk. Doing random disk seeks on every single write makes a database slow.",
    scene: draw({ hasWal: false }),
    counters: counters({ "Random disk write": "Slow (~5 ms)" }),
  },
  {
    title: "Buffer in RAM—and lose it on a crash",
    text: "Keeping changes in RAM is fast, and flushes to disk later. But if the power goes out before flushing, every “ok” the database gave is wiped out forever!",
    callout: { kind: "watch-out", text: "Never say “saved” if the change only lives in volatile RAM." },
    scene: draw({ hasWal: false, crashed: true }),
    counters: counters({ Power: "Lost", "RAM data": "Gone" }),
  },
  {
    title: "Write ahead to an append-only log",
    text: "Before changing any table page, append one short line (“set Ann = 50”) to the end of a file on disk called the Write-Ahead Log (WAL). Sequential appends are 10×–100× faster than random updates.",
    callout: { kind: "idea", text: "Appending to the end of one file is both fast and safe on disk." },
    scene: draw({ hasWal: true, ramVal: "50", walVal: "50" }),
    counters: counters({ WAL: "Appended on disk", RAM: "Updated" }),
    lines: [0, 1, 2],
  },
  {
    title: "Say “ok” as soon as WAL is synced",
    text: "Once the WAL entry hits disk, the database replies “ok” to the app right away—while updating the slow B-tree pages lazily in the background.",
    scene: draw({
      hasWal: true,
      ramVal: "50",
      walVal: "50",
      messages: [message("ok", "app", leftOf(places.app), { text: "ok", tone: "done", from: "wal", size: 0.78 })],
    }),
    counters: counters({ Client: "Sees ok", "B-tree": "Flush queued" }),
    lines: [2, 3],
  },
  {
    title: "Crash? Replay the log on restart",
    text: "Power fails and wipes RAM! When the machine boots back up, it reads the WAL from the last checkpoint and replays “set Ann = 50” into the B-tree. Nothing committed is lost.",
    scene: draw({ hasWal: true, crashed: true, walVal: "50", diskVal: "50" }),
    counters: counters({ RAM: "Wiped", "Replayed from WAL": "50" }),
    lines: [4, 5],
  },
  {
    title: "What it costs: checkpoints & disk cleanup",
    text: "You cannot let the log grow forever, or restarts take hours. Periodically the database flushes dirty pages to disk (a checkpoint) and trims old WAL segments.",
    callout: { kind: "cost", text: "Every write happens twice (once to WAL, later to data pages) and needs periodic checkpointing." },
    scene: draw({ hasWal: true, ramVal: "50", walVal: "50", diskVal: "50" }),
    counters: counters({ Checkpoint: "Synced", "Old WAL": "Trimmed" }),
  },
  {
    title: "The whole idea",
    text: "Write every change sequentially to an append-only log on disk before updating data structures in RAM. You get fast writes, crash durability, and clean recovery.",
    scene: draw({ hasWal: true, ramVal: "50", walVal: "50", diskVal: "50" }),
  },
];

export const build: BuildSteps = (values) => {
  const writes = readNumber(values.writes, "Committed writes", 1, 20);
  if (typeof writes === "string") return { error: writes };

  return {
    steps: [
      {
        title: `${count(writes, "write")} appended to WAL`,
        text: `All ${writes} updates are written sequentially to the WAL on disk and updated in RAM before a crash hits.`,
        scene: draw({ hasWal: true, ramVal: `${writes}x`, walVal: `${writes}x` }),
        counters: counters({ "WAL entries": writes, "RAM buffered": writes }),
        lines: [0, 1, 2],
      },
      {
        title: `Crash! All ${writes} recovered from WAL`,
        text: `RAM is wiped by the crash, yet replaying the WAL restores all ${walSurviving(writes, true, true)} committed writes to the B-tree (vs. 0 without a WAL).`,
        scene: draw({ hasWal: true, crashed: true, walVal: `${writes}x`, diskVal: `${writes}x` }),
        counters: counters({ "With WAL": `${writes} saved`, "Without WAL": "0 saved" }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "write-ahead-log",
  title: "Write-Ahead Log (WAL)",
  seoTitle: "Write-Ahead Log (WAL) Explained Visually",
  description:
    "See how databases combine fast sequential disk appends with crash durability by logging every change before touching B-tree pages.",
  intro:
    "A Write-Ahead Log (WAL) records every database change at the end of a sequential disk file before applying it to main tables. Appending is fast, and if power fails, replaying the log recovers every committed change.",
  code: [
    "on commit(change):",
    "  append change to WAL file on disk",
    "  update fast in-memory pages",
    "  return ok",
    "on crash_restart():",
    "  replay WAL entries since last checkpoint",
  ],
  steps,
  input: [{ name: "writes", label: "Committed writes before crash, 1 to 20", value: "6" }],
  questions: [
    {
      after: "Write ahead to an append-only log",
      ask: "Why is writing to a WAL much faster than updating the B-tree directly on disk?",
      options: [
        "Appending sequentially to one file avoids slow random disk seeks",
        "WAL files stay in browser cookies",
        "WAL skips saving data to disk altogether",
      ],
      answer: 0,
      why: "Sequential appends write in one continuous stream, whereas B-tree pages live scattered across the disk.",
    },
    {
      after: "Crash? Replay the log on restart",
      ask: "Why does a database take periodic checkpoints?",
      options: [
        "To delete user tables",
        "To flush clean pages to disk so old WAL files can be trimmed and restarts stay fast",
        "To turn off durability",
      ],
      answer: 1,
      why: "Checkpoints guarantee older changes are safely inside the main data files, keeping WAL replay short on crash recovery.",
    },
  ],
  notes: [
    {
      title: "WAL powers replication too",
      paragraphs: [
        "Because the WAL already captures every change in exact commit order, databases like PostgreSQL stream those same WAL records straight to read replicas!",
      ],
    },
    {
      title: "fsync matters",
      list: [
        "Writing to a file often stops in the OS page cache unless the database calls fsync() to force it onto physical storage.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Turning off WAL fsync for benchmark speed and losing committed orders on a power outage.",
        "Letting long-running transactions hold WAL retention until the disk fills up.",
      ],
    },
  ],
  keywords: ["write ahead log", "wal", "durability", "acid", "crash recovery", "postgres", "checkpoint"],
  related: [
    { path: "/system-design/replication", why: "Replicas often stay up to date by streaming the primary's WAL." },
    { path: "/system-design/indexes", why: "The B-tree structures that WAL protects from half-written crashes." },
  ],
};
