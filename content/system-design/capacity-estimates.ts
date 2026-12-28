import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, counters, line, readNumber } from "../kit";
import { machine, message, rightOf, traffic, type Place } from "../machines";

/** Computes average QPS, peak QPS (3x), and daily GB from DAU and actions/day. */
export function estimateCapacity(dau: number, actionsPerUser: number, kbPerAction = 2) {
  const dailyRequests = dau * actionsPerUser;
  const avgQps = Math.max(1, Math.round(dailyRequests / 86_400));
  const peakQps = avgQps * 3;
  const dailyGb = Math.round(((dailyRequests * kbPerAction) / (1024 * 1024)) * 10) / 10;
  return { dailyRequests, avgQps, peakQps, dailyGb };
}

const places = {
  phone: [-9.5, 6.6],
  lb: [-3, 6.6],
  app: [3.5, 6.6],
  db: [9.5, 6.6],
} satisfies Record<string, Place>;

function drawFlow(qps: number, peak?: boolean): Scene {
  const rate = peak ? 2 : 0.8;
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "daily users"),
    ...machine("balancer", "lb", places.lb, "edge / LB", { tone: peak ? "active" : undefined }),
    ...machine("server", "app", places.app, "app servers", { load: peak ? 0.9 : 0.3, tone: peak ? "active" : "done" }),
    ...machine("database", "db", places.db, "storage"),
    traffic("phone", "lb", rate),
    traffic("lb", "app", rate),
    traffic("app", "db", rate * 0.5),
    message("qps", "lb", rightOf(places.lb), { text: `${qps}/s`, tone: peak ? "active" : "done", from: "phone", size: 0.78 }),
  ];
  return { entities, focus: ["phone", "lb", "app", "db"] };
}

const sample = estimateCapacity(1_000_000, 10, 2);

const steps: Step[] = [
  {
    title: "Guessing hardware in the dark fails",
    text: "Before buying servers or picking a database, you need rough numbers: how many requests arrive each second, how big peaks get, and how fast storage fills up.",
    scene: drawFlow(1),
    counters: counters({ "Daily users": "1,000,000", "Actions / day": "10 each" }),
  },
  {
    title: "Start with daily requests",
    text: "Multiply daily active users by actions per user. One million users making 10 requests each gives 10,000,000 requests in a day.",
    scene: drawFlow(116),
    counters: counters({ "Requests / day": "10,000,000" }),
    lines: [0],
  },
  {
    title: "Divide by ~100,000 seconds in a day",
    text: "A day has 86,400 seconds—often rounded to 100,000 in quick math. Ten million divided by 86,400 gives about 116 queries per second (QPS) on average.",
    callout: { kind: "idea", text: "86,400 seconds ≈ 10⁵ seconds makes mental division instant." },
    scene: drawFlow(sample.avgQps),
    counters: counters({ "Seconds / day": "86,400", "Average QPS": `${sample.avgQps} / s` }),
    lines: [1],
  },
  {
    title: "Plan for the 3× rush-hour peak",
    text: "Traffic never arrives evenly around the clock. Evening rush hour or a lunch sale often hits 2× to 3× the daily average—so size servers for ~348 QPS, not 116.",
    callout: { kind: "watch-out", text: "Designing only for average traffic crashes the site every evening." },
    scene: drawFlow(sample.peakQps, true),
    counters: counters({ Average: `${sample.avgQps} / s`, "Peak (3×)": `${sample.peakQps} / s` }),
    lines: [2],
  },
  {
    title: "Add up storage over years",
    text: "If each action saves 2 KB, 10M actions write ~19 GB per day—roughly 7 TB per year. Text fits easily; photos or video multiply storage by 1,000×.",
    scene: {
      entities: bars([
        { name: "day", value: 19, label: "19 GB/day" },
        { name: "month", value: 57, label: "570 GB/mo" },
        { name: "year", value: 100, label: "7 TB/yr" },
      ]),
    },
    counters: counters({ "Per day": "19 GB", "Per year": "~7 TB" }),
    lines: [3, 4],
  },
  {
    title: "Compare against what one box can do",
    text: "A single web server handles roughly 500–2,000 simple QPS and a few terabytes of SSD. At 348 peak QPS, two servers (for failover) handle traffic—no 50-shard cluster needed yet!",
    scene: {
      entities: [
        ...machine("server", "s1", places.app, "server 1", { load: 0.35, tone: "done" }),
        ...machine("database", "db", places.db, "1 DB + replica", { tone: "done" }),
        line("s1", "db"),
      ],
    },
    counters: counters({ "Peak QPS": sample.peakQps, "Needed servers": "2 (with spare)" }),
  },
  {
    title: "The whole idea",
    text: "Turn users into daily requests, divide by 86,400 for average QPS, multiply by 3 for peak, and estimate yearly storage. Rough math keeps you from under-sizing or over-engineering.",
    scene: drawFlow(sample.peakQps),
  },
];

export const build: BuildSteps = (values) => {
  const dau = readNumber(values.dau, "Daily users", 1000, 100_000_000);
  const actions = readNumber(values.actions, "Actions per user", 1, 500);
  if (typeof dau === "string") return { error: dau };
  if (typeof actions === "string") return { error: actions };

  const est = estimateCapacity(dau, actions, 2);
  return {
    steps: [
      {
        title: `${est.dailyRequests.toLocaleString("en")} requests/day`,
        text: `${dau.toLocaleString("en")} users × ${actions} actions = ${est.dailyRequests.toLocaleString("en")} daily requests, averaging ${est.avgQps.toLocaleString("en")} QPS.`,
        scene: drawFlow(est.avgQps),
        counters: counters({ "Daily reqs": est.dailyRequests.toLocaleString("en"), "Avg QPS": est.avgQps }),
        lines: [0, 1],
      },
      {
        title: `Peak ${est.peakQps.toLocaleString("en")} QPS · ${est.dailyGb} GB/day`,
        text: `Allowing a 3× peak means handling ${est.peakQps.toLocaleString("en")} QPS and storing about ${est.dailyGb} GB per day (at 2 KB/action).`,
        scene: drawFlow(est.peakQps, true),
        counters: counters({ "Peak QPS": est.peakQps.toLocaleString("en"), "Storage / day": `${est.dailyGb} GB` }),
        lines: [2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "capacity-estimates",
  title: "Capacity Estimates",
  seoTitle: "Back-of-the-Envelope Capacity Estimates",
  description:
    "Learn quick back-of-the-envelope math to turn daily users into average QPS, 3x peak traffic, and yearly storage needs.",
  intro:
    "Capacity estimation turns product numbers like daily active users into engineering targets: queries per second, peak bursts, bandwidth, and disk space. Rough order-of-magnitude math guides every architecture choice before writing code.",
  code: [
    "daily_reqs = daily_users * actions_per_user",
    "avg_qps = daily_reqs / 86400   // ~100,000 s",
    "peak_qps = avg_qps * 3",
    "daily_bytes = daily_reqs * bytes_per_item",
    "yearly_tb = (daily_bytes * 365) / 1e12",
  ],
  steps,
  input: [
    { name: "dau", label: "Daily active users, 1,000 to 100M", value: "2000000" },
    { name: "actions", label: "Actions per user per day, 1 to 500", value: "15" },
  ],
  questions: [
    {
      after: "Divide by ~100,000 seconds in a day",
      ask: "Why do engineers multiply average QPS by 2 or 3 when sizing servers?",
      options: [
        "Traffic concentrates during peak hours rather than staying flat all night",
        "Databases lose half of all packets",
        "There are 300,000 seconds in a day",
      ],
      answer: 0,
      why: "Users are awake in waves and promotions create bursts, so peak QPS is several times higher than the 24-hour average.",
    },
    {
      after: "Add up storage over years",
      ask: "100 million requests/day each storing 1 KB needs roughly how much storage per day?",
      options: ["100 MB", "100 GB", "100 TB"],
      answer: 1,
      why: "10⁸ × 10³ bytes = 10¹¹ bytes ≈ 100 GB per day.",
    },
  ],
  notes: [
    {
      title: "Handy powers of 10",
      list: [
        "1 thousand (10³) bytes = 1 KB · 1 million (10⁶) = 1 MB.",
        "1 billion (10⁹) bytes = 1 GB · 1 trillion (10¹²) = 1 TB.",
        "1 day = 86,400 seconds (~10⁵ s) · 1 month ≈ 2.6M seconds · 1 year ≈ 31.5M seconds.",
      ],
    },
    {
      title: "Read vs. write traffic",
      paragraphs: [
        "Always estimate reads and writes separately. A social network or URL shortener often has 50–100 reads for every 1 write, which points immediately toward caching and read replicas.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using exact 4-decimal arithmetic during estimates—round cleanly to 1 or 2 significant digits.",
        "Forgetting replication factor (3× disk for 3 copies) and backups when sizing storage.",
      ],
    },
  ],
  keywords: ["back of the envelope", "qps", "dau", "capacity planning", "storage estimate", "bandwidth"],
  related: [
    { path: "/system-design/latency-and-throughput", why: "Translate your QPS estimate into server lanes." },
    { path: "/system-design/sharding", why: "What to do when your yearly TB estimate outgrows one database." },
  ],
};
