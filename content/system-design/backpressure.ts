import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

/** One step of bounded queue backpressure: excess above capacity + processing is rejected with 429. */
export function backpressureStep(incoming: number, capacity: number, queueMax: number) {
  const accepted = Math.min(incoming, capacity + queueMax);
  const processed = Math.min(accepted, capacity);
  const queued = accepted - processed;
  const rejected = incoming - accepted;
  return { processed, queued, rejected };
}

const places = {
  phone: [-10, 6.6],
  gate: [-3.5, 6.6],
  worker: [5, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  bounded?: boolean;
  crashed?: boolean;
  overload?: boolean;
  queuedText?: string;
  rejectedText?: string;
  messages?: Entity[];
};

function draw({ bounded, crashed, overload, queuedText, rejectedText, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "fast callers"),
    ...machine("gate", "gate", places.gate, bounded ? "bounded queue" : "unbounded queue", {
      tone: rejectedText ? "active" : "done",
    }),
    ...machine("server", "worker", places.worker, crashed ? "worker (OOM crash!)" : "slow worker", {
      down: crashed,
      load: crashed ? undefined : overload ? 1 : 0.6,
      tone: overload && !bounded ? "active" : "done",
    }),
    traffic("phone", "gate", overload ? 2 : 0.8),
    traffic("gate", "worker", crashed ? 0.1 : 0.8),
  ];

  if (queuedText) {
    entities.push(message("q", "gate", rightOf(places.gate), { text: queuedText, tone: bounded ? "base" : "active", from: "phone", size: 0.78 }));
  }
  if (rejectedText) {
    entities.push(message("rej", "phone", rightOf(places.phone), { text: rejectedText, tone: "active", from: "gate", size: 0.78 }));
  }
  return { entities: [...entities, ...messages], focus: ["phone", "gate", "worker"] };
}

const steps: Step[] = [
  {
    title: "Producer runs faster than consumer",
    text: "Callers send 200 requests a second, while the worker can only process 100 a second. Something has to happen to the extra 100 every second.",
    scene: draw({ bounded: false, overload: true, queuedText: "+100/s" }),
    counters: counters({ Arriving: "200 / s", "Worker limit": "100 / s" }),
  },
  {
    title: "Unbounded queues eat all RAM and crash",
    text: "If the queue accepts everything without a limit, waiting items pile up into gigabytes until the server runs out of memory (OOM) and crashes—losing every queued item!",
    callout: { kind: "watch-out", text: "An unbounded queue does not prevent overload; it just turns slowness into an out-of-memory crash." },
    scene: draw({ bounded: false, crashed: true, overload: true }),
    counters: counters({ Memory: "100% (OOM!)", "Lost items": "All queued" }),
  },
  {
    title: "Cap the queue and push back early",
    text: "Give the queue a hard limit (say 50 slots). Once those 50 slots fill up, refuse new arrivals right at the door with HTTP 429 (“Too Many Requests — slow down”).",
    callout: { kind: "idea", text: "Backpressure means telling upstream callers to slow down instead of drowning." },
    scene: draw({ bounded: true, overload: true, queuedText: "50 / 50", rejectedText: "429" }),
    counters: counters({ "Queue cap": "50 / 50", Excess: "Rejected (429)" }),
    lines: [0, 1, 2],
  },
  {
    title: "The worker stays healthy at full speed",
    text: "Because the queue never overflows memory, the worker keeps churning smoothly at 100 items/sec without crashing or swapping disk.",
    scene: draw({ bounded: true, overload: true, queuedText: "50 / 50", rejectedText: "429" }),
    counters: counters({ Processed: "100 / s", "Worker health": "Stable" }),
    lines: [3, 4],
  },
  {
    title: "Callers react to backpressure signals",
    text: "Good callers see 429 (with a Retry-After header), pause briefly, or shed non-essential background work—letting the queue drain naturally.",
    scene: draw({
      bounded: true,
      queuedText: "10 / 50",
      messages: [message("calm", "worker", leftOf(places.worker), { text: "steady", tone: "done", from: "gate", size: 0.78 })],
    }),
    counters: counters({ Arriving: "90 / s", "Queue": "Draining" }),
  },
  {
    title: "What it costs: some requests are dropped",
    text: "Saying “429, try later” or dropping low-priority work means some requests fail right away—yet failing 20% cleanly is far better than crashing 100% of users.",
    callout: { kind: "cost", text: "Load shedding protects core availability by turning away excess load." },
    scene: draw({ bounded: true, overload: true, queuedText: "50 / 50", rejectedText: "shed" }),
  },
  {
    title: "The whole idea",
    text: "Never leave queues unbounded. Cap buffer sizes, return explicit slow-down signals (429 / Retry-After) when full, and shed low-priority load so the system stays alive under spikes.",
    scene: draw({ bounded: true, queuedText: "20 / 50" }),
  },
];

// Keep `line` import clean if needed.
void line;

export const build: BuildSteps = (values) => {
  const incoming = readNumber(values.incoming, "Incoming req/s", 10, 2000);
  const capacity = readNumber(values.capacity, "Worker capacity/s", 10, 1000);
  const queueMax = readNumber(values.queueMax, "Queue limit", 5, 500);
  if (typeof incoming === "string") return { error: incoming };
  if (typeof capacity === "string") return { error: capacity };
  if (typeof queueMax === "string") return { error: queueMax };

  const res = backpressureStep(incoming, capacity, queueMax);
  return {
    steps: [
      {
        title: `${incoming}/s arrives, worker handles ${capacity}/s`,
        text: `With capacity ${capacity}/s and a bounded queue of ${queueMax}, the system accepts up to ${capacity + queueMax} items without overflowing RAM.`,
        scene: draw({
          bounded: true,
          overload: incoming > capacity,
          queuedText: `${res.queued}/${queueMax}`,
          rejectedText: res.rejected > 0 ? `${res.rejected}x 429` : undefined,
        }),
        counters: counters({ Processed: res.processed, Queued: res.queued, "Rejected 429": res.rejected }),
        lines: [0, 1, 2, 3],
      },
      {
        title: res.rejected > 0 ? `Shed ${res.rejected} excess requests safely` : "All requests fit inside budget",
        text:
          res.rejected > 0
            ? `Returning 429 to ${res.rejected} excess requests prevents an OOM crash while keeping ${res.processed} requests/s finishing cleanly.`
            : `No backpressure needed right now—all ${incoming} requests are processed or buffered safely.`,
        scene: draw({
          bounded: true,
          overload: res.rejected > 0,
          queuedText: `${res.queued}/${queueMax}`,
          rejectedText: res.rejected > 0 ? "429" : undefined,
        }),
        counters: counters({ "Worker health": "Stable", "429 sent": res.rejected }),
        lines: [1, 2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "backpressure",
  title: "Backpressure",
  seoTitle: "Backpressure & Load Shedding Explained Visually",
  description:
    "See why unbounded queues crash under overload, and how bounded buffers, 429 signals, and load shedding keep systems stable.",
  intro:
    "Backpressure happens when a slow downstream service tells fast callers to slow down instead of letting queues grow until memory runs out. Bounded buffers and 429 rejections keep servers healthy under heavy spikes.",
  code: [
    "on enqueue(req):",
    "  if queue.length >= MAX_QUEUE:",
    "    return 429 Too Many Requests",
    "  queue.push(req)",
    "worker processes at steady rate",
  ],
  steps,
  input: [
    { name: "incoming", label: "Incoming req/s, 10 to 2000", value: "300" },
    { name: "capacity", label: "Worker capacity/s, 10 to 1000", value: "100" },
    { name: "queueMax", label: "Max queue slots, 5 to 500", value: "50" },
  ],
  questions: [
    {
      after: "Unbounded queues eat all RAM and crash",
      ask: "Why is a bounded queue that rejects requests better than an unlimited queue?",
      options: [
        "It prevents out-of-memory crashes and keeps latency bounded for accepted requests",
        "Bounded queues automatically make the database 10x faster",
        "Unlimited queues never drop messages",
      ],
      answer: 0,
      why: "Accepting work you cannot finish in time wastes memory and makes every caller wait until timeout before crashing.",
    },
    {
      after: "Cap the queue and push back early",
      ask: "What HTTP status tells a caller that a server is applying backpressure?",
      options: ["200 OK", "429 Too Many Requests (with Retry-After)", "404 Not Found"],
      answer: 1,
      why: "429 / 503 with Retry-After tells clients to back off rather than hammering harder.",
    },
  ],
  notes: [
    {
      title: "Three ways to handle excess load",
      list: [
        "Slow down the sender (TCP flow control, reactive streams, blocking bounded queues).",
        "Reject early at the edge (HTTP 429 / 503 load shedding).",
        "Drop low-priority items first (keep paid checkouts running, drop analytics or thumbnail previews).",
      ],
    },
    {
      title: "Avoid LIFO starvation or stale timeouts",
      paragraphs: [
        "If a request already waited 10 seconds in a queue and the caller hung up after 3 seconds, drop expired items before doing wasted work on them.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using an unbounded in-memory queue inside a worker service.",
        "Retrying immediately on 429 without respecting Retry-After or backoff.",
      ],
    },
  ],
  keywords: ["backpressure", "load shedding", "bounded queue", "429", "oom", "overload protection"],
  related: [
    { path: "/system-design/message-queues", why: "How queues smooth short bursts when consumers can catch up." },
    { path: "/system-design/retries-and-circuit-breakers", why: "How callers behave responsibly when a service pushes back." },
  ],
};
