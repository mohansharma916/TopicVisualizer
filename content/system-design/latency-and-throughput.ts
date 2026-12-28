import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

/** Requests per second a pipeline with `workers` parallel lanes can finish if each takes `workMs`. */
export const throughput = (workers: number, workMs: number) => Math.round((workers * 1000) / workMs);

const places = {
  phone: [-9.5, 6.6],
  gate: [-3, 6.6],
  s0: [5.5, 1.5],
  s1: [5.5, 6.6],
  s2: [5.5, 11.7],
} satisfies Record<string, Place>;

function drawLanes(workers: number, busyRate: number, overload?: boolean): Scene {
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "customers"),
    ...machine("balancer", "gate", places.gate, "entry", { tone: overload ? "active" : undefined }),
    traffic("phone", "gate", busyRate),
  ];
  const ids = ["s0", "s1", "s2"] as const;
  for (let i = 0; i < workers; i++) {
    const id = ids[i];
    entities.push(
      ...machine("server", id, places[id], `lane ${i + 1}`, {
        load: overload ? 1 : 0.45,
        tone: overload ? "active" : "done",
        nameBeside: true,
      }),
      traffic("gate", id, busyRate / workers),
    );
  }
  return { entities, focus: ["phone", "gate", "s0"] };
}

const steps: Step[] = [
  {
    title: "Fast for one is not enough for many",
    text: "One checkout request finishes in 50 ms. That feels instant to one person—so one server can finish 20 of them per second.",
    scene: drawLanes(1, 0.5),
    counters: counters({ Latency: "50 ms", Throughput: "20 / s" }),
    lines: [0],
  },
  {
    title: "Two numbers tell different stories",
    text: "Latency is how long one request takes from start to finish. Throughput is how many requests the system finishes every second.",
    callout: { kind: "idea", text: "Think of a highway: latency is your driving time; throughput is cars passing per minute." },
    scene: {
      entities: [
        ...machine("phone", "phone", places.phone, "1 car = 50 ms"),
        ...machine("server", "s1", places.s1, "1 lane = 20 / s", { tone: "done" }),
        line("phone", "s1"),
        message("m1", "s1", leftOf(places.s1), { text: "50ms", tone: "done", from: "phone", size: 0.78 }),
      ],
    },
    counters: counters({ Latency: "50 ms (one)", Throughput: "20 / s (many)" }),
  },
  {
    title: "More traffic blows up latency too",
    text: "Suddenly 60 customers per second arrive at one lane that handles 20. Each new request sits behind a growing line, so wait time jumps from 50 ms to seconds!",
    scene: drawLanes(1, 2, true),
    counters: counters({ Arriving: "60 / s", Throughput: "20 / s", Latency: "Growing!" }),
  },
  {
    title: "Add lanes for higher throughput",
    text: "Run 3 servers side by side. Each request still takes 50 ms (same latency), yet total throughput triples to 60 requests per second—and the waiting line disappears.",
    scene: drawLanes(3, 1.4),
    counters: counters({ Latency: "50 ms", Throughput: "60 / s" }),
    lines: [1, 2],
  },
  {
    title: "Batching trades latency for throughput",
    text: "Writing 100 log lines together in one disk trip boosts throughput 10×, because you pay the disk seek once. The cost: the first line in the batch waits slightly longer.",
    callout: { kind: "cost", text: "Batching raises throughput while adding a small wait to individual items." },
    scene: {
      entities: bars([
        { name: "single", value: 20, label: "20 / s" },
        { name: "batch", value: 100, label: "200 / s" },
      ]),
    },
    counters: counters({ "Single write": "10 ms, 100/s", "Batched 10": "25 ms, 400/s" }),
    lines: [3, 4],
  },
  {
    title: "Tail latency hides behind averages",
    text: "If 99 requests finish in 40 ms and 1 slow query takes 2,000 ms, the average looks fine—yet 1 in 100 users waits two full seconds. Engineers track p95 and p99 instead of averages.",
    scene: {
      entities: [
        ...machine("server", "app", places.gate, "API"),
        ...machine("database", "db", places.s1, "DB"),
        line("app", "db"),
        message("fast", "app", leftOf(places.gate), { text: "40ms", tone: "done", from: "db", size: 0.78 }),
        message("slow", "app", rightOf(places.gate), { text: "2s", tone: "active", from: "db", size: 0.78 }),
      ],
    },
    counters: counters({ Average: "60 ms", "p99 (tail)": "2,000 ms" }),
  },
  {
    title: "The whole idea",
    text: "Measure both how fast one request is (latency, especially p99) and how many finish each second (throughput). Add parallel lanes or batching depending on which one is hurting.",
    scene: drawLanes(3, 1.2),
  },
];

export const build: BuildSteps = (values) => {
  const workMs = readNumber(values.workMs, "Time per request", 5, 1000);
  const workers = readNumber(values.workers, "Parallel servers", 1, 12);
  if (typeof workMs === "string") return { error: workMs };
  if (typeof workers === "string") return { error: workers };

  const perSec = throughput(workers, workMs);
  const single = throughput(1, workMs);
  return {
    steps: [
      {
        title: `One server: ${workMs} ms, ${single} req/s`,
        text: `If each request takes ${workMs} ms of work, one server finishes ${single} requests every second.`,
        scene: drawLanes(1, 0.7),
        counters: counters({ Latency: `${workMs} ms`, "1 server": `${single} / s` }),
        lines: [0],
      },
      {
        title: `${workers} servers: ${perSec} req/s`,
        text: `Each request still takes ${workMs} ms, while ${workers} parallel servers finish ${perSec} requests per second.`,
        scene: drawLanes(Math.min(workers, 3), 1.2),
        counters: counters({ Latency: `${workMs} ms`, Throughput: `${perSec} / s` }),
        lines: [1, 2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "latency-and-throughput",
  title: "Latency and Throughput",
  seoTitle: "Latency vs Throughput Explained With Animations",
  description:
    "Understand the difference between latency and throughput, why queues blow up latency under overload, and why p99 matters more than averages.",
  intro:
    "Latency is how long a single request takes, while throughput is how many requests the system completes per second. Both matter: adding servers boosts throughput without making one request faster, while queues at saturation ruin both.",
  code: [
    "single_lane_rps = 1000 / work_ms",
    "parallel_rps = lanes * single_lane_rps",
    "// latency stays work_ms while queue == 0",
    "batch_rps = batch_size * (1000 / batch_ms)",
    "// batching adds wait for early items",
  ],
  steps,
  input: [
    { name: "workMs", label: "Time per request, 5 to 1000 ms", value: "50" },
    { name: "workers", label: "Parallel servers, 1 to 12", value: "4" },
  ],
  questions: [
    {
      after: "Two numbers tell different stories",
      ask: "You add 3 more identical servers behind a load balancer. What happens to a single uncontested request's latency?",
      options: [
        "It becomes 4 times faster",
        "It stays roughly the same, while total throughput quadruples",
        "Throughput drops to zero",
      ],
      answer: 1,
      why: "Adding parallel lanes lets more requests run at once, but each individual request still takes the same work time.",
    },
    {
      after: "Batching trades latency for throughput",
      ask: "Why do engineers track p99 latency instead of just the average?",
      options: [
        "Averages hide slow outliers that hurt real users",
        "p99 is always smaller than the average",
        "Averages cannot be measured on servers",
      ],
      answer: 0,
      why: "One very slow request in 100 barely moves the mean, yet 1% of users (or many chained calls) suffer badly.",
    },
  ],
  notes: [
    {
      title: "Little's Law in plain words",
      paragraphs: [
        "Average items in a system = Arrival rate × Average time spent inside. If 100 requests/sec arrive and each takes 0.2 seconds, 20 requests are in flight at any moment.",
      ],
    },
    {
      title: "How to improve each one",
      list: [
        "Lower latency: move data closer (CDN/cache), cut network round trips, add database indexes, run independent calls in parallel.",
        "Raise throughput: scale out horizontally, batch writes, move slow work to queues.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Reporting only mean latency during incidents when p99 has exploded.",
        "Running servers at 95% CPU—tiny bursts immediately create long queues and high latency.",
      ],
    },
  ],
  keywords: ["latency", "throughput", "p99", "tail latency", "littles law", "rps", "qps", "batching"],
  related: [
    { path: "/system-design/how-a-request-travels", why: "See where latency comes from inside a single request." },
    { path: "/system-design/load-balancing", why: "How parallel servers share work to increase throughput." },
  ],
};
