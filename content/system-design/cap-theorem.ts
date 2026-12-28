import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, line } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

const places = {
  alice: [-9, 1.5],
  bob: [-9, 12],
  nodeA: [2, 1.5],
  nodeB: [2, 12],
} satisfies Record<string, Place>;

type Picture = {
  valA: string;
  valB: string;
  toneA?: Tone;
  toneB?: Tone;
  partitioned?: boolean;
  labelA?: string;
  labelB?: string;
  messages?: Entity[];
  askA?: boolean;
  askB?: boolean;
};

function draw({
  valA,
  valB,
  toneA,
  toneB,
  partitioned,
  labelA,
  labelB,
  messages = [],
}: Picture): Scene {
  const entities: Entity[] = [
    ...machine("phone", "alice", places.alice, "writer (New York)"),
    ...machine("phone", "bob", places.bob, "reader (London)"),
    ...machine("database", "nodeA", places.nodeA, labelA ?? "DB A (New York)", { tone: toneA }),
    ...machine("database", "nodeB", places.nodeB, labelB ?? "DB B (London)", { tone: toneB }),
    line("alice", "nodeA"),
    line("bob", "nodeB"),
    line("nodeA", "nodeB", partitioned ? "muted" : "base"),
    message("stateA", "nodeA", rightOf(places.nodeA), { text: valA, tone: toneA ?? "done", size: 0.78 }),
    message("stateB", "nodeB", rightOf(places.nodeB), { text: valB, tone: toneB ?? "done", size: 0.78 }),
  ];

  if (partitioned) {
    entities.push({ kind: "label", id: "cut", at: [3.8, -0.4], text: "link cut" });
  }

  return { entities: [...entities, ...messages], focus: ["alice", "bob", "nodeA", "nodeB"] };
}

/** Simulates a read after a partition write under CP or AP policy. */
export function simulateCap(policy: "cp" | "ap", partitioned: boolean): { readStatus: "fresh" | "stale" | "error"; answer: string } {
  if (!partitioned) return { readStatus: "fresh", answer: "0" };
  return policy === "cp" ? { readStatus: "error", answer: "503" } : { readStatus: "stale", answer: "1" };
}

const steps: Step[] = [
  {
    title: "Two databases across an ocean",
    text: "A ticket site keeps one database in New York (DB A) and one in London (DB B) so local users get fast answers. One last ticket remains: seats = 1.",
    scene: draw({ valA: "1", valB: "1" }),
    counters: counters({ "DB A": "seats = 1", "DB B": "seats = 1" }),
  },
  {
    title: "When the link works, you get both",
    text: "A buyer in New York buys the last ticket (seats = 0). DB A copies the change across the network to DB B. Both stay consistent and available.",
    callout: { kind: "idea", text: "With a healthy network, you do not have to choose between consistency and availability." },
    scene: draw({
      valA: "0",
      valB: "0",
      toneA: "done",
      toneB: "done",
      messages: [message("sync", "nodeB", leftOf(places.nodeB), { text: "0", tone: "done", from: "nodeA", size: 0.78 })],
    }),
    counters: counters({ Network: "Connected", "Both DBs": "seats = 0" }),
    lines: [0, 1],
  },
  {
    title: "Then the network link breaks",
    text: "A cable is cut between New York and London. Both databases are still running, and local users can reach them—but DB A and DB B cannot talk. This is a partition.",
    scene: draw({ valA: "1", valB: "1", partitioned: true, toneA: "active", toneB: "active" }),
    counters: counters({ Network: "Partitioned", "DB A ↔ DB B": "Cut" }),
    lines: [2],
  },
  {
    title: "New York sells the ticket to 0",
    text: "Alice buys the ticket in New York, so DB A updates to seats = 0. Because the link is cut, DB B in London still thinks seats = 1.",
    scene: draw({
      valA: "0",
      valB: "1",
      partitioned: true,
      toneA: "done",
      toneB: "active",
      messages: [message("buy", "nodeA", leftOf(places.nodeA), { text: "0", tone: "done", from: "alice", size: 0.78 })],
    }),
    counters: counters({ "DB A": "seats = 0", "DB B": "seats = 1 (stale)" }),
    lines: [2],
  },
  {
    title: "Choice 1 (CP): refuse to guess",
    text: "Bob asks London if a seat is free. A CP system picks Consistency: since DB B cannot check with New York, it refuses to answer and returns an error.",
    callout: { kind: "idea", text: "CP = never lie, even if you have to say “unavailable”. Used by banks and ticket locks." },
    scene: draw({
      valA: "0",
      valB: "1",
      partitioned: true,
      toneA: "done",
      toneB: "active",
      labelB: "DB B (refuses)",
      messages: [message("err", "bob", rightOf(places.bob), { text: "err", tone: "active", from: "nodeB", size: 0.78 })],
    }),
    counters: counters({ Policy: "CP", "Bob sees": "Error (503)" }),
    lines: [3, 4],
  },
  {
    title: "Choice 2 (AP): answer with what you have",
    text: "An AP system picks Availability: DB B stays online and answers Bob with its local copy (seats = 1), even though that copy is now stale and could double-book!",
    callout: { kind: "watch-out", text: "AP keeps the lights on, but two users can see different truths until the link heals." },
    scene: draw({
      valA: "0",
      valB: "1",
      partitioned: true,
      toneA: "done",
      toneB: "base",
      labelB: "DB B (stale ok)",
      messages: [message("stale", "bob", rightOf(places.bob), { text: "1", tone: "active", from: "nodeB", size: 0.78 })],
    }),
    counters: counters({ Policy: "AP", "Bob sees": "1 (stale)" }),
    lines: [5, 6],
  },
  {
    title: "The link heals, and copies sync",
    text: "When the cable is fixed, DB A and DB B reconnect and merge what changed. An AP system may have to refund a double-booked order; a CP system never sold twice.",
    scene: draw({ valA: "0", valB: "0", toneA: "done", toneB: "done" }),
    counters: counters({ Network: "Healed", "Both DBs": "seats = 0" }),
  },
  {
    title: "The whole idea",
    text: "Networks between machines will eventually break (P). Only during a partition must you pick: refuse requests so everyone sees the exact same truth (CP), or keep answering with possibly stale data (AP).",
    scene: draw({ valA: "0", valB: "0", toneA: "done", toneB: "done" }),
  },
];

export const build: BuildSteps = (values) => {
  const raw = values.policy.trim().toLowerCase();
  if (raw !== "cp" && raw !== "ap") {
    return { error: "Type CP (consistency) or AP (availability)." };
  }
  const policy = raw as "cp" | "ap";
  const result = simulateCap(policy, true);

  return {
    steps: [
      {
        title: "Partition cuts New York from London",
        text: "Alice buys the last ticket at DB A (seats = 0), while DB B in London still holds seats = 1.",
        scene: draw({ valA: "0", valB: "1", partitioned: true, toneA: "done", toneB: "active" }),
        counters: counters({ "DB A": "0", "DB B": "1", Link: "Cut" }),
        lines: [2],
      },
      {
        title: policy === "cp" ? "CP refuses London reads" : "AP answers from London anyway",
        text:
          policy === "cp"
            ? "Because DB B cannot verify with DB A, it refuses Bob's request (503) so nobody buys a phantom ticket."
            : "Because DB B prioritizes availability, it answers Bob with seats = 1 (stale) rather than returning an error.",
        scene: draw({
          valA: "0",
          valB: "1",
          partitioned: true,
          toneA: "done",
          toneB: policy === "cp" ? "active" : "base",
          messages: [
            message("custom-res", "bob", rightOf(places.bob), {
              text: result.answer,
              tone: "active",
              from: "nodeB",
              size: 0.78,
            }),
          ],
        }),
        counters: counters({ Policy: policy.toUpperCase(), "Bob gets": result.answer }),
        lines: policy === "cp" ? [3, 4] : [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "cap-theorem",
  title: "CAP Theorem",
  seoTitle: "CAP Theorem Explained With Animations",
  description:
    "See what happens when a network partition splits two databases, and why a distributed system must choose between consistency (CP) and availability (AP).",
  intro:
    "The CAP theorem says that when a network break (Partition) separates two database nodes, the system cannot guarantee both fresh answers everywhere (Consistency) and an answer from every live node (Availability). Real systems pick which one gives way when links break.",
  code: [
    "if network_is_healthy:",
    "  sync writes, keep both C and A",
    "if network_partitioned:",
    "  if CP: refuse read/write on isolated side",
    "    return error  // never return stale data",
    "  if AP: serve local copy anyway",
    "    reconcile conflicts when healed",
  ],
  steps,
  input: [{ name: "policy", label: "Choice during partition: CP or AP", value: "CP" }],
  questions: [
    {
      after: "When the link works, you get both",
      ask: "When is a distributed database forced to choose between Consistency and Availability?",
      options: [
        "Always, even on a single server",
        "Only when a network partition separates the nodes",
        "Only when the disk is full",
      ],
      answer: 1,
      why: "While the network connects all nodes, updates sync cleanly so you get both C and A.",
    },
    {
      after: "Choice 1 (CP): refuse to guess",
      ask: "Which kind of feature usually prefers AP (staying available even if briefly stale) over CP?",
      options: [
        "Bank account balances and ticket inventory",
        "Social media view counts and shopping carts",
        "Password resets",
      ],
      answer: 1,
      why: "Showing a slightly old like count or letting a user add to a cart rarely causes harm, whereas refusing requests loses engagement.",
    },
  ],
  notes: [
    {
      title: "What the three letters mean",
      list: [
        "C — Consistency: every read sees the most recent write or an error.",
        "A — Availability: every request to a non-failing node gets a non-error response (without guaranteeing it is the newest).",
        "P — Partition tolerance: the system continues operating when network messages between nodes are dropped or delayed.",
      ],
    },
    {
      title: "Beyond CAP: PACELC",
      paragraphs: [
        "CAP only talks about rare network breaks, yet databases make trade-offs every millisecond too. Even without a partition (E for Else), systems trade Latency against Consistency (LC)—like asynchronous replication replying fast before replicas catch up.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Saying “we pick CA and skip P”—real networks drop packets and sever cables, so P is not optional across multiple machines.",
        "Applying one rule to the whole app: payments can be CP while analytics and feeds stay AP.",
      ],
    },
  ],
  keywords: ["cap theorem", "consistency", "availability", "partition tolerance", "cp vs ap", "pacelc", "distributed database"],
  related: [
    { path: "/system-design/replication", why: "See how replication lag creates stale reads even without a full cut." },
    { path: "/system-design/consistent-hashing", why: "How distributed databases spread keys across nodes." },
  ],
};
