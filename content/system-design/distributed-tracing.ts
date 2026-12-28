import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Total latency across chained spans, and the bottleneck share of the slowest span. */
export function traceSummary(spanMs: number[]) {
  const total = spanMs.reduce((a, b) => a + b, 0);
  const slowestMs = Math.max(...spanMs);
  const slowestIdx = spanMs.indexOf(slowestMs);
  const sharePct = Math.round((slowestMs / Math.max(1, total)) * 100);
  return { total, slowestIdx, slowestMs, sharePct };
}

const places = {
  phone: [-10.5, 6.6],
  gw: [-5, 6.6],
  orders: [0.5, 6.6],
  inv: [6, 2],
  db: [6, 11.2],
  collector: [11, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  withTrace?: boolean;
  slow?: "gw" | "orders" | "inv" | "db";
  messages?: Entity[];
};

function draw({ withTrace = true, slow, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "user"),
    ...machine("gate", "gw", places.gw, "gateway", { tone: slow === "gw" ? "active" : undefined }),
    ...machine("server", "orders", places.orders, "orders", { tone: slow === "orders" ? "active" : undefined }),
    ...machine("server", "inv", places.inv, "inventory", { tone: slow === "inv" ? "active" : undefined, nameBeside: true }),
    ...machine("database", "db", places.db, "slow DB", { tone: slow === "db" ? "active" : "done", nameBeside: true }),
    line("phone", "gw"),
    line("gw", "orders"),
    line("orders", "inv"),
    line("orders", "db"),
  ];
  if (withTrace) {
    entities.push(
      ...machine("cache", "collector", places.collector, "trace viewer", { tone: "done" }),
      line("inv", "collector"),
      line("db", "collector"),
    );
  }
  return { entities: [...entities, ...messages], focus: ["phone", "gw", "orders", "db"] };
}

const steps: Step[] = [
  {
    title: "Checkout takes 400 ms—who is slow?",
    text: "A user clicks Buy and waits 400 ms. Four separate services helped: gateway, orders, inventory and the database. Looking at each server's logs separately reveals nothing—millions of lines mix together.",
    scene: draw({ withTrace: false }),
    counters: counters({ "Total wait": "400 ms", Logs: "4 separate piles" }),
  },
  {
    title: "Give every request one Trace ID at the door",
    text: "When a request arrives at the gateway, stamp it with a unique trace_id (like t9a4) and pass that ID in every downstream HTTP or queue header.",
    callout: { kind: "idea", text: "One shared trace_id ties together every log, query and hop for a single user request." },
    scene: draw({
      withTrace: true,
      messages: [message("tid", "gw", rightOf(places.gw), { text: "t9a4", tone: "done", from: "phone", size: 0.78 })],
    }),
    counters: counters({ "Trace ID": "t9a4", Services: 4 }),
    lines: [0, 1],
  },
  {
    title: "Each step records a timed span",
    text: "Every service records a “span” with (trace_id, service, start, duration) and sends it asynchronously to a trace collector: gateway 15 ms, orders 35 ms, inventory 40 ms, DB 310 ms.",
    scene: draw({
      withTrace: true,
      slow: "db",
      messages: [
        message("sp1", "collector", leftOf(places.collector), { text: "spans", tone: "done", from: "db", size: 0.78 }),
      ],
    }),
    counters: counters({ Gateway: "15 ms", Orders: "35 ms", DB: "310 ms" }),
    lines: [2, 3, 4],
  },
  {
    title: "A waterfall immediately shows the culprit",
    text: "Line up the spans under trace t9a4. The database accounts for 310 ms out of 400 ms (78% of the whole wait)! Fixing the slow query cuts checkout in half.",
    scene: {
      entities: bars([
        { name: "gw", value: 15, label: "15 ms" },
        { name: "ord", value: 35, label: "35 ms" },
        { name: "inv", value: 40, label: "40 ms" },
        { name: "db", value: 310, label: "310 ms" },
      ]),
    },
    counters: counters({ Bottleneck: "DB (310 ms)", Share: "78%" }),
    lines: [4],
  },
  {
    title: "Spotting errors across ten hops too",
    text: "If inventory fails on 1% of requests, filtering traces by status = error shows the exact upstream order request and database query that triggered it.",
    scene: draw({ withTrace: true, slow: "inv" }),
    counters: counters({ "Error trace": "t9a4", "Failed span": "inventory" }),
  },
  {
    title: "What it costs: sampling keeps overhead tiny",
    text: "Recording and storing 100% of spans at 50,000 QPS costs huge storage. Production systems sample 1%–5% of normal traces while keeping 100% of slow or errored traces.",
    callout: { kind: "cost", text: "Tail-based or smart sampling captures every error without drowning your collector." },
    scene: draw({ withTrace: true }),
    counters: counters({ "Normal traces": "1–5% kept", "Errors / slow": "100% kept" }),
  },
  {
    title: "The whole idea",
    text: "Stamp each incoming request with a Trace ID, propagate it across every service and queue, and emit timed spans. You instantly turn blind guesswork into exact waterfall timelines.",
    scene: draw({ withTrace: true, slow: "db" }),
  },
];

export const build: BuildSteps = (values) => {
  const gw = readNumber(values.gw, "Gateway ms", 1, 2000);
  const api = readNumber(values.api, "Orders API ms", 1, 2000);
  const db = readNumber(values.db, "Database ms", 1, 5000);
  if (typeof gw === "string") return { error: gw };
  if (typeof api === "string") return { error: api };
  if (typeof db === "string") return { error: db };

  const names = ["gw", "api", "db"];
  const spans = [gw, api, db];
  const summary = traceSummary(spans);
  const bottleneck = names[summary.slowestIdx];

  return {
    steps: [
      {
        title: `Total trace: ${summary.total} ms across 3 spans`,
        text: `Gateway (${gw} ms) + Orders API (${api} ms) + Database (${db} ms) add up to ${summary.total} ms under one Trace ID.`,
        scene: {
          entities: bars([
            { name: "gw", value: gw, label: `${gw} ms` },
            { name: "api", value: api, label: `${api} ms` },
            { name: "db", value: db, label: `${db} ms` },
          ]),
        },
        counters: counters({ "Total": `${summary.total} ms`, Spans: 3 }),
        lines: [0, 1, 2, 3],
      },
      {
        title: `Bottleneck: ${bottleneck} (${summary.sharePct}%)`,
        text: `${bottleneck} alone takes ${summary.slowestMs} ms—${summary.sharePct}% of the entire request. Optimizing ${bottleneck} yields the biggest speedup.`,
        scene: draw({ withTrace: true, slow: bottleneck === "gw" ? "gw" : bottleneck === "api" ? "orders" : "db" }),
        counters: counters({ Bottleneck: bottleneck, Share: `${summary.sharePct}%` }),
        lines: [4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "distributed-tracing",
  title: "Distributed Tracing",
  seoTitle: "Distributed Tracing Explained With Animations",
  description:
    "See how trace IDs and timed spans connect logs across microservices into clear waterfalls that pinpoint slow queries and cascading errors.",
  intro:
    "When one user click fans out across ten services, separate server logs cannot show where time went. Distributed tracing passes one Trace ID along every hop and collects timed spans into a single end-to-end timeline.",
  code: [
    "at gateway: trace_id = new_id()",
    "forward header: traceparent = trace_id",
    "at each service(span):",
    "  t0 = now(); run_work()",
    "  emit(trace_id, span, now() - t0)",
  ],
  steps,
  input: [
    { name: "gw", label: "Gateway span ms, 1 to 2000", value: "15" },
    { name: "api", label: "Orders API span ms, 1 to 2000", value: "45" },
    { name: "db", label: "Database span ms, 1 to 5000", value: "290" },
  ],
  questions: [
    {
      after: "Give every request one Trace ID at the door",
      ask: "What breaks if one microservice forgets to forward the trace header to the database or next service?",
      options: [
        "Downstream spans start a brand-new trace ID and disappear from the waterfall",
        "The request fails with HTTP 500",
        "The database deletes the table",
      ],
      answer: 0,
      why: "Every hop must propagate the same trace context header (like W3C traceparent) so all spans link into one tree.",
    },
    {
      after: "A waterfall immediately shows the culprit",
      ask: "Why do high-traffic systems sample only a small percentage of healthy traces?",
      options: [
        "To save storage and collector bandwidth while still keeping 100% of errors and slow traces",
        "Because spans cannot be collected on weekdays",
        "Sampling speeds up SQL queries directly",
      ],
      answer: 0,
      why: "Capturing every fast 200 OK request at massive QPS costs more than the app itself; keeping 100% of failures and outliers gives full debugging power.",
    },
  ],
  notes: [
    {
      title: "The three pillars of observability",
      list: [
        "Metrics: aggregate numbers over time (requests/sec, error %, p99 latency)—tells you THAT something is wrong.",
        "Traces: end-to-end timelines for single requests—tells you WHERE it is slow or failing.",
        "Logs: detailed lines for a specific event (tagged with trace_id)—tells you WHY it failed.",
      ],
    },
    {
      title: "OpenTelemetry standard",
      paragraphs: [
        "Most modern teams use OpenTelemetry SDKs and the standard W3C traceparent HTTP header so gateways, Go/Python/Node services, queues, and databases share the same trace automatically.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Forgetting to pass trace context across async message queues (break the link between producer and worker).",
        "Logging without trace_id, leaving engineers grepping by timestamp across 20 machines.",
      ],
    },
  ],
  keywords: ["distributed tracing", "opentelemetry", "trace id", "spans", "observability", "waterfall", "bottleneck"],
  related: [
    { path: "/system-design/latency-and-throughput", why: "Understand p99 tail latency that tracing helps debug." },
    { path: "/system-design/api-gateway", why: "Where incoming requests receive their Trace ID." },
  ],
};
