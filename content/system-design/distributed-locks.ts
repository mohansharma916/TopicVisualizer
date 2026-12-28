import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Checks whether a lock lease expires during a GC/network pause, risking two writers. */
export const leaseExpiredDuringPause = (leaseMs: number, pauseMs: number) => pauseMs >= leaseMs;

const places = {
  w1: [-9, 2],
  w2: [-9, 11.2],
  lock: [-0.5, 6.6],
  db: [8, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  owner?: "w1" | "w2" | "both";
  w1Down?: boolean;
  fenced?: boolean;
  messages?: Entity[];
};

function draw({ owner, w1Down, fenced, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("server", "w1", places.w1, w1Down ? "worker 1 (paused)" : "worker 1", {
      down: w1Down,
      tone: owner === "both" ? "active" : owner === "w1" ? "done" : undefined,
      nameBeside: true,
    }),
    ...machine("server", "w2", places.w2, "worker 2", {
      tone: owner === "both" ? "active" : owner === "w2" ? "done" : undefined,
      nameBeside: true,
    }),
    ...machine("cache", "lock", places.lock, fenced ? "lock + fencing token" : "lock service (Redis)", {
      tone: owner === "both" ? "active" : "done",
    }),
    ...machine("database", "db", places.db, fenced ? "storage (checks token)" : "shared storage"),
    line("w1", "lock"),
    line("w2", "lock"),
    line("lock", "db"),
    line("w1", "db"),
    line("w2", "db"),
  ];
  return { entities: [...entities, ...messages], focus: ["w1", "w2", "lock", "db"] };
}

const steps: Step[] = [
  {
    title: "Two workers grab the same seat at once",
    text: "One concert seat remains. Worker 1 and Worker 2 both read “seats = 1” at the same time, and both sell it! We need only one worker at a time to touch that seat.",
    scene: draw({
      owner: "both",
      messages: [
        message("b1", "db", leftOf(places.db), { text: "sell!", tone: "active", from: "w1", size: 0.78 }),
      ],
    }),
    counters: counters({ "Active holders": "2 (Conflict!)" }),
  },
  {
    title: "Take turns with a distributed lock",
    text: "Put a shared lock manager (like Redis or etcd) in front. Worker 1 acquires lock “seat-7” before editing storage; Worker 2 asks for the lock, gets “busy”, and waits.",
    callout: { kind: "idea", text: "Only the worker holding the lock may edit the resource." },
    scene: draw({
      owner: "w1",
      messages: [
        message("l1", "lock", leftOf(places.lock), { text: "locked", tone: "done", from: "w1", size: 0.78 }),
      ],
    }),
    counters: counters({ Lock: "Held by W1", "W2": "Waits" }),
    lines: [0, 1],
  },
  {
    title: "What if the lock holder crashes?",
    text: "Worker 1 grabs the lock and then crashes before releasing it. Without a time limit, Worker 2 would wait forever and seat 7 stays frozen!",
    scene: draw({ owner: "w1", w1Down: true }),
    counters: counters({ "W1": "Crashed", "Lock released": "Never!" }),
  },
  {
    title: "Use a lease (TTL) so locks expire automatically",
    text: "Give every lock a time limit—a lease (say 5 seconds). If Worker 1 crashes or stops renewing its heartbeat, the lock expires automatically so Worker 2 can step in.",
    scene: draw({
      owner: "w2",
      w1Down: true,
      messages: [message("l2", "lock", leftOf(places.lock), { text: "TTL ok", tone: "done", from: "w2", size: 0.78 })],
    }),
    counters: counters({ "Lease TTL": "5,000 ms", "New holder": "Worker 2" }),
    lines: [1, 2],
  },
  {
    title: "What it costs: a long pause brings both back!",
    text: "Suppose Worker 1 freezes for 7 seconds (longer than the 5s lease!), wakes up thinking it still holds the lock, and writes—while Worker 2 ALSO holds the new lock!",
    callout: { kind: "watch-out", text: "A lease alone cannot stop a slow, zombie worker from writing after its lock expired." },
    scene: draw({
      owner: "both",
      messages: [
        message("zombie", "db", leftOf(places.db), { text: "stale!", tone: "active", from: "w1", size: 0.78 }),
      ],
    }),
    counters: counters({ "W1 pause": "7,000 ms", "Lease": "5,000 ms", Conflict: "Yes!" }),
  },
  {
    title: "Stop zombie writers with fencing tokens",
    text: "Have the lock give out an increasing token number: Worker 1 got #33, then Worker 2 got #34. Storage rejects #33 because it already saw #34!",
    callout: { kind: "idea", text: "Fencing tokens let storage itself reject late writes from expired lock holders." },
    scene: draw({
      owner: "w2",
      fenced: true,
      messages: [
        message("ok34", "db", rightOf(places.db), { text: "tok 34", tone: "done", from: "w2", size: 0.78 }),
      ],
    }),
    counters: counters({ "W1 token": "33 (rejected)", "W2 token": "34 (ok)" }),
    lines: [3, 4, 5],
  },
  {
    title: "The whole idea",
    text: "Coordinate mutually exclusive work across machines with leases (TTLs) so crashed workers never deadlock, and attach monotonic fencing tokens so storage rejects stale zombie writers.",
    scene: draw({ owner: "w2", fenced: true }),
  },
];

export const build: BuildSteps = (values) => {
  const leaseMs = readNumber(values.leaseMs, "Lease TTL ms", 500, 30_000);
  const pauseMs = readNumber(values.pauseMs, "Worker pause ms", 100, 60_000);
  if (typeof leaseMs === "string") return { error: leaseMs };
  if (typeof pauseMs === "string") return { error: pauseMs };

  const expired = leaseExpiredDuringPause(leaseMs, pauseMs);
  return {
    steps: [
      {
        title: `W1 holds lease (${leaseMs} ms), pauses ${pauseMs} ms`,
        text: expired
          ? `Because ${pauseMs} ms >= ${leaseMs} ms, W1's lease expires mid-pause and W2 acquires token #34.`
          : `Because ${pauseMs} ms < ${leaseMs} ms, W1 wakes up before the lease expires and finishes safely with token #33.`,
        scene: draw({ owner: expired ? "both" : "w1", fenced: true }),
        counters: counters({ "Lease TTL": `${leaseMs} ms`, Pause: `${pauseMs} ms`, Expired: expired ? "Yes" : "No" }),
        lines: [1, 2],
      },
      {
        title: expired ? "Fencing token #33 rejected safely!" : "W1 writes cleanly under #33",
        text: expired
          ? "When W1 wakes up and writes with old token #33, storage sees #34 already ran and safely rejects W1's stale write."
          : "Storage accepts token #33, W1 finishes, and releases the lock cleanly for W2.",
        scene: draw({ owner: expired ? "w2" : "w1", fenced: true }),
        counters: counters({ "Data corrupt": "0 (safe)", "Winner": expired ? "W2 (#34)" : "W1 (#33)" }),
        lines: [3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "distributed-locks",
  title: "Distributed Locks & Leases",
  seoTitle: "Distributed Locks & Fencing Tokens Explained",
  description:
    "See how distributed locks stop two workers from colliding, why TTL leases prevent deadlocks, and how fencing tokens block stale writers.",
  intro:
    "When multiple machines must take turns modifying one shared resource, a distributed lock grants exclusive access to one worker at a time. Adding lease TTLs prevents deadlocks after crashes, while fencing tokens stop slow zombie writers.",
  code: [
    "lock, token = lock_mgr.acquire(key, ttl=5s)",
    "if not lock: wait_and_retry()",
    "// storage checks monotonic token:",
    "on write(key, value, token):",
    "  if token < last_token[key]: return REJECT",
    "  last_token[key] = token; save(value)",
  ],
  steps,
  input: [
    { name: "leaseMs", label: "Lock lease TTL, 500 to 30,000 ms", value: "5000" },
    { name: "pauseMs", label: "Worker 1 pause duration, 100 to 60,000 ms", value: "7000" },
  ],
  questions: [
    {
      after: "What if the lock holder crashes?",
      ask: "Why do distributed locks always include an expiration time (lease / TTL)?",
      options: [
        "So a crashed worker cannot hold the lock forever and deadlock everyone else",
        "To encrypt the database",
        "To make locks run without a network",
      ],
      answer: 0,
      why: "Without a TTL lease, a process that dies before unlocking permanently freezes the resource.",
    },
    {
      after: "What it costs: a long pause brings both back!",
      ask: "How do fencing tokens stop an expired “zombie” worker from overwriting newer data?",
      options: [
        "Storage rejects any write carrying a smaller token number than one it already accepted",
        "The zombie worker deletes itself",
        "Redis blocks TCP packets permanently",
      ],
      answer: 0,
      why: "Checking a monotonically increasing token at the storage layer guarantees stale lock holders cannot corrupt state.",
    },
  ],
  notes: [
    {
      title: "Correctness vs. efficiency locks",
      list: [
        "Efficiency lock (avoid doing duplicate work twice): a quick Redis SET NX EX lock is fine if a rare double-run only wastes a little CPU.",
        "Correctness lock (money, inventory, leader): must use fencing tokens checked by storage, or an atomic database transaction / consensus store (etcd/ZooKeeper).",
      ],
    },
    {
      title: "Prefer database transactions when possible",
      paragraphs: [
        "If everything lives in one SQL database, `UPDATE seats SET count = count - 1 WHERE id = 7 AND count > 0` is simpler and safer than an external distributed lock.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Unlocking without checking ownership—if W1's lease expired and W2 acquired it, W1 deleting the key accidentally unlocks W2's lock!",
        "Choosing a lease TTL shorter than normal garbage-collection or network pauses.",
      ],
    },
  ],
  keywords: ["distributed lock", "lease", "fencing token", "redlock", "etcd", "mutex", "split brain"],
  related: [
    { path: "/system-design/consensus-and-leader-election", why: "Consensus systems like etcd provide safe monotonic fencing tokens." },
    { path: "/system-design/idempotency", why: "Another safeguard against duplicate work from retries." },
  ],
};
