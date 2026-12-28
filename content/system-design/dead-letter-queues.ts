import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Splits a batch into normal processed jobs vs. poison pills sent to the DLQ. */
export function processWithDlq(totalJobs: number, poisonJobs: number, maxRetries: number) {
  const succeeded = Math.max(0, totalJobs - poisonJobs);
  const dlq = Math.min(totalJobs, poisonJobs);
  const wastedTries = dlq * maxRetries;
  return { succeeded, dlq, wastedTries };
}

const places = {
  shop: [-9.5, 6.6],
  main: [-2.5, 6.6],
  worker: [4.5, 2],
  dlq: [4.5, 11.2],
} satisfies Record<string, Place>;

type Picture = {
  hasDlq?: boolean;
  blocked?: boolean;
  poisonAt?: "main" | "worker" | "dlq";
  goodAt?: "main" | "worker";
  messages?: Entity[];
};

function draw({ hasDlq = true, blocked, poisonAt = "main", goodAt, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("server", "shop", places.shop, "producer"),
    ...machine("gate", "main", places.main, "main queue", { tone: blocked ? "active" : undefined }),
    ...machine("server", "worker", places.worker, blocked ? "worker (stuck!)" : "worker", {
      down: blocked,
      tone: goodAt === "worker" ? "done" : undefined,
      nameBeside: true,
    }),
    line("shop", "main"),
    line("main", "worker"),
  ];

  if (hasDlq) {
    entities.push(
      ...machine("database", "dlq", places.dlq, "dead letter queue", {
        tone: poisonAt === "dlq" ? "active" : undefined,
        nameBeside: true,
      }),
      line("main", "dlq"),
      line("worker", "dlq"),
    );
  }

  if (poisonAt) {
    const host = poisonAt;
    entities.push(
      message("bad", host, rightOf(places[host]), {
        text: "bad!",
        tone: "active",
        from: host === "main" ? "shop" : "main",
        size: 0.78,
      }),
    );
  }
  if (goodAt) {
    entities.push(
      message("good", goodAt, leftOf(places[goodAt]), {
        text: "ok",
        tone: "done",
        from: goodAt === "main" ? "shop" : "main",
        size: 0.78,
      }),
    );
  }

  return { entities: [...entities, ...messages], focus: ["shop", "main", "worker"] };
}

const steps: Step[] = [
  {
    title: "A broken message arrives in the queue",
    text: "Order #4 has corrupt JSON—a “poison pill”. The worker picks it up, crashes while parsing it, and never says “done”, so the queue puts #4 right back at the front!",
    scene: draw({ hasDlq: false, blocked: true, poisonAt: "worker" }),
    counters: counters({ "Bad job": "#4", "Retries": "Forever!" }),
  },
  {
    title: "One poison pill blocks every healthy job",
    text: "Orders #5, #6 and #7 are totally valid, yet the worker keeps crashing on #4 over and over in an endless loop. Good orders starve behind it.",
    callout: { kind: "watch-out", text: "Infinite retries on a broken payload stall the entire queue and waste CPU." },
    scene: draw({ hasDlq: false, blocked: true, poisonAt: "worker", goodAt: "main" }),
    counters: counters({ Waiting: "5, 6, 7 (stuck)", "Done": 0 }),
  },
  {
    title: "Count retries up to a limit",
    text: "Track how many times each message has been tried (`attempts`). Maybe #4 failed because of a momentary database blip—so let the worker retry up to 3 times.",
    scene: draw({ hasDlq: true, poisonAt: "worker" }),
    counters: counters({ "Attempt": "2 of 3" }),
    lines: [0, 1, 2],
  },
  {
    title: "Move repeat failures to a Dead Letter Queue",
    text: "After 3 failed attempts, stop retrying! Move #4 aside into a separate Dead Letter Queue (DLQ) and clear it from the main queue.",
    callout: { kind: "idea", text: "A DLQ quarantines broken messages so healthy work keeps flowing." },
    scene: draw({ hasDlq: true, poisonAt: "dlq", goodAt: "worker" }),
    counters: counters({ "Main queue": "Clear", DLQ: "#4 saved" }),
    lines: [3, 4],
  },
  {
    title: "Healthy orders finish right away",
    text: "Orders #5, #6 and #7 flow cleanly through the worker with zero delay, while an alert notifies an engineer to inspect #4 in the DLQ.",
    scene: draw({ hasDlq: true, poisonAt: "dlq", goodAt: "worker" }),
    counters: counters({ Processed: "5, 6, 7", "In DLQ": 1 }),
    lines: [1, 2],
  },
  {
    title: "Inspect, fix the bug, and replay",
    text: "An engineer checks the DLQ, spots a missing field bug in the parser, ships a fix, and replays #4 back into the main queue—so even that order is never lost!",
    scene: draw({ hasDlq: true, goodAt: "worker" }),
    counters: counters({ "In DLQ": 0, Replayed: "#4 ok" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Cap how many times a failing message can retry, then route repeat failures to a Dead Letter Queue. Healthy jobs stay unblocked, and bad messages are preserved to debug and replay.",
    scene: draw({ hasDlq: true, poisonAt: "dlq", goodAt: "worker" }),
  },
];

export const build: BuildSteps = (values) => {
  const total = readNumber(values.total, "Total messages", 2, 100);
  const poison = readNumber(values.poison, "Poison messages", 0, 20);
  const retries = readNumber(values.retries, "Max retries", 1, 5);
  if (typeof total === "string") return { error: total };
  if (typeof poison === "string") return { error: poison };
  if (typeof retries === "string") return { error: retries };
  if (poison > total) return { error: "Poison messages cannot exceed total messages." };

  const res = processWithDlq(total, poison, retries);
  return {
    steps: [
      {
        title: `${total} jobs (${poison} broken, max ${retries} tries)`,
        text: `The worker retries broken jobs up to ${count(retries, "time")} (${res.wastedTries} retry attempts) before isolating them.`,
        scene: draw({ hasDlq: true, poisonAt: poison > 0 ? "worker" : undefined, goodAt: "main" }),
        counters: counters({ Total: total, "Max retries": retries }),
        lines: [0, 1, 2],
      },
      {
        title: `${res.succeeded} finished, ${res.dlq} moved to DLQ`,
        text:
          res.dlq > 0
            ? `All ${res.succeeded} healthy messages finish cleanly while ${count(res.dlq, "poison message")} sit safely in the DLQ for inspection.`
            : `All ${res.succeeded} messages succeeded cleanly with 0 entries sent to the DLQ.`,
        scene: draw({ hasDlq: true, poisonAt: res.dlq > 0 ? "dlq" : undefined, goodAt: "worker" }),
        counters: counters({ Succeeded: res.succeeded, "In DLQ": res.dlq }),
        lines: [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "dead-letter-queues",
  title: "Dead Letter Queues",
  seoTitle: "Dead Letter Queues (DLQ) Explained Visually",
  description:
    "See how one poison-pill message stalls a worker queue forever, and how Dead Letter Queues isolate failures so healthy jobs keep moving.",
  intro:
    "A single corrupt message can crash a worker over and over, blocking thousands of good jobs behind it. A Dead Letter Queue (DLQ) catches messages after a few failed retries so healthy traffic keeps flowing and bad messages can be fixed and replayed.",
  code: [
    "on message(msg):",
    "  if try_process(msg): ack(msg)",
    "  else if msg.attempts < MAX_RETRIES:",
    "    requeue_with_delay(msg)",
    "  else:",
    "    move_to_dlq(msg)  // alert & inspect",
  ],
  steps,
  input: [
    { name: "total", label: "Total messages, 2 to 100", value: "25" },
    { name: "poison", label: "Broken (poison) messages, 0 to 20", value: "2" },
    { name: "retries", label: "Max retries before DLQ, 1 to 5", value: "3" },
  ],
  questions: [
    {
      after: "One poison pill blocks every healthy job",
      ask: "Why not just delete a message on its very first failure instead of using a DLQ?",
      options: [
        "Temporary glitches would permanently lose customer orders, and bugs would go unseen",
        "Deleting a message crashes the broker",
        "DLQs make messages run twice as fast",
      ],
      answer: 0,
      why: "Retrying a few times saves transient errors, and keeping permanent failures in a DLQ preserves data for debugging and replay.",
    },
    {
      after: "Move repeat failures to a Dead Letter Queue",
      ask: "After fixing the bug that caused messages to land in the DLQ, what should you do?",
      options: [
        "Leave them in the DLQ forever",
        "Replay those DLQ messages back through the main queue",
        "Shut down the worker",
      ],
      answer: 1,
      why: "Replaying fixed DLQ messages recovers the failed customer work cleanly.",
    },
  ],
  notes: [
    {
      title: "Setting up a healthy DLQ",
      list: [
        "Alert immediately when the DLQ depth rises above zero—a silent DLQ is just a slower way to lose data.",
        "Store the error message and stack trace alongside the failed payload so debugging is fast.",
        "Avoid retrying immediately in a tight loop; add a short delay between the 3 retries.",
      ],
    },
    {
      title: "Order-sensitive queues",
      paragraphs: [
        "In strictly ordered queues (like per-user FIFO partitions), moving one bad item to a DLQ must be weighed carefully if later messages depend on that failed step.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Infinite retries with no DLQ.",
        "Having a DLQ with no monitoring or replay script.",
      ],
    },
  ],
  keywords: ["dead letter queue", "dlq", "poison pill", "message queue", "retries", "sqs", "kafka"],
  related: [
    { path: "/system-design/message-queues", why: "How workers take and confirm normal messages from a queue." },
    { path: "/system-design/retries-and-circuit-breakers", why: "When to stop retrying a broken downstream dependency." },
  ],
};
