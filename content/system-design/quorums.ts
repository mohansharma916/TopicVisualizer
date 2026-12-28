import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** True when write quorum W + read quorum R overlaps at least 1 replica among N. */
export const hasOverlap = (n: number, w: number, r: number) => w + r > n;

const places = {
  app: [-8.5, 6.6],
  r0: [3.5, 0.5],
  r1: [3.5, 6.6],
  r2: [3.5, 12.7],
} satisfies Record<string, Place>;

const rIds = ["r0", "r1", "r2"] as const;

type Picture = {
  values: [string, string, string];
  tones?: [Tone | undefined, Tone | undefined, Tone | undefined];
  down?: number[];
  messages?: Entity[];
};

function draw({ values, tones = [undefined, undefined, undefined], down = [], messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("server", "app", places.app, "coordinator"),
    ...rIds.flatMap((id, i) => [
      ...machine("database", id, places[id], down.includes(i) ? `node ${i + 1} (down)` : `node ${i + 1}`, {
        down: down.includes(i),
        tone: tones[i],
        nameBeside: true,
      }),
      line("app", id, down.includes(i) ? "muted" : "base"),
      message(`val-${id}`, id, rightOf(places[id]), { text: values[i], tone: tones[i], size: 0.78 }),
    ]),
  ];
  return { entities: [...entities, ...messages], focus: ["app", "r0", "r2"] };
}

const steps: Step[] = [
  {
    title: "No single primary—write to several copies",
    text: "In a leaderless database (like Dynamo or Cassandra), there is no single primary. A coordinator sends writes and reads directly to N replicas—here N = 3.",
    scene: draw({ values: ["v1", "v1", "v1"] }),
    counters: counters({ "Replicas (N)": 3 }),
  },
  {
    title: "Wait for W = 2 replicas on a write",
    text: "The price changes to v2. Instead of waiting for all 3 replicas (which stalls if one is slow), the coordinator counts success once W = 2 nodes confirm.",
    scene: draw({
      values: ["v2", "v2", "v1"],
      tones: ["done", "done", "active"],
      messages: [
        message("w0", "r0", leftOf(places.r0), { text: "v2", tone: "done", from: "app", size: 0.78 }),
        message("w1", "r1", leftOf(places.r1), { text: "v2", tone: "done", from: "app", size: 0.78 }),
      ],
    }),
    counters: counters({ "Write (W)": "2 of 3", "Node 3": "Still v1" }),
    lines: [0, 1],
  },
  {
    title: "Reading from only 1 can return stale data",
    text: "If a reader asks only R = 1 replica and happens to hit node 3, it gets v1! Because W + R = 2 + 1 = 3, the write set and read set do not have to overlap.",
    callout: { kind: "watch-out", text: "When W + R ≤ N, a read can miss every node that received the latest write." },
    scene: draw({
      values: ["v2", "v2", "v1"],
      tones: ["done", "done", "active"],
      messages: [message("stale", "app", rightOf(places.app), { text: "v1?", tone: "active", from: "r2", size: 0.78 })],
    }),
    counters: counters({ "W + R": "2 + 1 = 3", Overlap: "Not guaranteed" }),
    lines: [2],
  },
  {
    title: "Make W + R > N so sets must overlap",
    text: "Ask R = 2 replicas on every read. Now W + R = 2 + 2 = 4 > 3! By the pigeonhole rule, at least 1 of the 2 nodes you read MUST hold v2.",
    callout: { kind: "idea", text: "Pick the newest version among the R replies, and repair any stale replica in the background." },
    scene: draw({
      values: ["v2", "v2", "v1"],
      tones: ["done", "done", "base"],
      messages: [
        message("r-ok", "app", rightOf(places.app), { text: "v2!", tone: "done", from: "r1", size: 0.78 }),
      ],
    }),
    counters: counters({ "W + R": "2 + 2 = 4 > 3", "Guaranteed fresh": "Yes" }),
    lines: [3, 4, 5],
  },
  {
    title: "Survive a slow or broken node too",
    text: "With N = 3, W = 2 and R = 2, node 3 can crash completely and both reads and writes still succeed immediately without losing freshness.",
    scene: draw({ values: ["v2", "v2", "v1"], tones: ["done", "done", undefined], down: [2] }),
    counters: counters({ "Node 3": "Down", "Reads & Writes": "Still work" }),
  },
  {
    title: "What it costs: tuning speed vs. freshness",
    text: "Want super-fast writes (W = 1)? Then reads must ask all R = N nodes, which breaks if even one node is down. Balanced quorums like W = 2, R = 2 keep both fast and fault-tolerant.",
    callout: { kind: "cost", text: "Higher W or R trades latency and availability for stronger consistency." },
    scene: draw({ values: ["v2", "v2", "v2"], tones: ["done", "done", "done"] }),
  },
  {
    title: "The whole idea",
    text: "With N replicas, ensure W + R > N so every read overlaps with at least one node from the latest write. You get strong freshness without needing all N nodes online.",
    scene: draw({ values: ["v2", "v2", "v1"], tones: ["done", "done", "base"] }),
  },
];

export const build: BuildSteps = (values) => {
  const n = readNumber(values.n, "Replicas (N)", 3, 5);
  const w = readNumber(values.w, "Write quorum (W)", 1, 5);
  const r = readNumber(values.r, "Read quorum (R)", 1, 5);
  if (typeof n === "string") return { error: n };
  if (typeof w === "string") return { error: w };
  if (typeof r === "string") return { error: r };
  if (w > n || r > n) return { error: `W and R cannot be greater than N (${n}).` };

  const overlap = hasOverlap(n, w, r);
  const minOverlap = Math.max(0, w + r - n);
  return {
    steps: [
      {
        title: `Write to ${w} of ${n}, read from ${r} of ${n}`,
        text: `Checking W + R against N: ${w} + ${r} = ${w + r}, compared to N = ${n}.`,
        scene: draw({ values: ["v2", "v2", "v1"], tones: ["done", "base", overlap ? "done" : "active"] }),
        counters: counters({ "W + R": `${w} + ${r} = ${w + r}`, N: n }),
        lines: [0, 3],
      },
      {
        title: overlap ? `Overlap of ${count(minOverlap, "node")} — fresh!` : "No overlap — stale reads possible!",
        text: overlap
          ? `Because ${w + r} > ${n}, at least ${count(minOverlap, "replica")} in every read has the newest write.`
          : `Because ${w + r} ≤ ${n}, a read of ${r} nodes can miss all ${w} updated replicas and return old data.`,
        scene: draw({
          values: ["v2", "v2", "v1"],
          tones: overlap ? ["done", "done", "base"] : ["done", "done", "active"],
          messages: [
            message("q-res", "app", rightOf(places.app), {
              text: overlap ? "v2" : "v1?",
              tone: overlap ? "done" : "active",
              from: overlap ? "r0" : "r2",
              size: 0.78,
            }),
          ],
        }),
        counters: counters({ "Min overlap": minOverlap, Fresh: overlap ? "Guaranteed" : "Not guaranteed" }),
        lines: overlap ? [3, 4, 5] : [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "quorums",
  title: "Quorums (W + R > N)",
  seoTitle: "Database Quorums (W + R > N) Explained Visually",
  description:
    "See how leaderless databases guarantee fresh reads without waiting for every replica by keeping write quorum W plus read quorum R greater than N.",
  intro:
    "In leaderless replication, writes go to W of N replicas and reads ask R of N replicas. As long as W + R > N, the read and write groups must share at least one machine that holds the newest value.",
  code: [
    "write(key, val): send to N, wait for W acks",
    "read(key): ask R replicas",
    "// stale possible if W + R <= N",
    "// guaranteed overlap if W + R > N:",
    "if W + R > N:",
    "  pick reply with highest version",
  ],
  steps,
  input: [
    { name: "n", label: "Replicas N, 3 to 5", value: "3" },
    { name: "w", label: "Write quorum W, 1 to 5", value: "2" },
    { name: "r", label: "Read quorum R, 1 to 5", value: "2" },
  ],
  questions: [
    {
      after: "Reading from only 1 can return stale data",
      ask: "You have N = 5 replicas and want fast writes with W = 2. What is the smallest R that guarantees reading the newest write?",
      options: ["R = 2", "R = 3", "R = 4"],
      answer: 2,
      why: "We need W + R > N, so 2 + R > 5 means R must be at least 4.",
    },
    {
      after: "Make W + R > N so sets must overlap",
      ask: "When you read from R replicas and get two different versions (v1 and v2), how does the coordinator choose?",
      options: [
        "Pick the one with the higher version/timestamp and heal the stale node",
        "Pick a random one",
        "Delete both copies",
      ],
      answer: 0,
      why: "Every write carries a version/timestamp, so the coordinator returns the newest one and triggers read repair on the older copy.",
    },
  ],
  notes: [
    {
      title: "Read repair and hinted handoff",
      list: [
        "Read repair: when a coordinator sees node 3 returned v1 while node 1 returned v2, it writes v2 back to node 3 asynchronously.",
        "Sloppy quorums & hinted handoff: if home nodes are unreachable, temporary neighbors hold writes and hand them back when the node returns.",
      ],
    },
    {
      title: "Common quorum setups for N = 3",
      list: [
        "W = 2, R = 2: balanced reads & writes, survives 1 down node.",
        "W = 3, R = 1: ultra-fast reads, but writes break if any node is down.",
        "W = 1, R = 3: ultra-fast writes, slow reads.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Assuming W + R > N guarantees strict ordering under concurrent conflicting writes—timestamps or vector clocks are still needed to resolve ties.",
      ],
    },
  ],
  keywords: ["quorum", "w + r > n", "dynamo", "cassandra", "leaderless replication", "read repair"],
  related: [
    { path: "/system-design/replication", why: "Compare leaderless quorums with primary-replica copying." },
    { path: "/system-design/cap-theorem", why: "How quorums behave when a network partition cuts nodes apart." },
  ],
};
