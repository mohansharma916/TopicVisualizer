import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Splits notifications by priority vs. opted-out users. */
export function notificationPlan(users: number, optOutPct: number) {
  const optedOut = Math.round((users * optOutPct) / 100);
  const delivered = Math.max(0, users - optedOut);
  return { delivered, optedOut };
}

const places = {
  app: [-10, 6.6],
  svc: [-4, 6.6],
  fastQ: [2.5, 1.5],
  bulkQ: [2.5, 11.7],
  sms: [9, 1.5],
  push: [9, 11.7],
} satisfies Record<string, Place>;

type Picture = {
  split?: boolean;
  fallback?: boolean;
  prefsChecked?: boolean;
  messages?: Entity[];
};

function draw({ split, fallback, prefsChecked, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("server", "app", places.app, "app triggers"),
    ...machine("gate", "svc", places.svc, prefsChecked ? "notify + prefs" : "notify service", { tone: "done" }),
    ...machine("server", "sms", places.sms, fallback ? "SMS (backup)" : "SMS provider", { tone: fallback ? "done" : undefined, nameBeside: true }),
    ...machine("server", "push", places.push, "Push (APNs/FCM)", { nameBeside: true }),
    line("app", "svc"),
  ];

  if (split) {
    entities.push(
      ...machine("gate", "fastQ", places.fastQ, "urgent queue (OTP)", { tone: "done", nameBeside: true }),
      ...machine("gate", "bulkQ", places.bulkQ, "promo queue", { nameBeside: true }),
      line("svc", "fastQ"),
      line("svc", "bulkQ"),
      line("fastQ", "sms"),
      line("bulkQ", "push"),
    );
  } else {
    entities.push(
      ...machine("gate", "bulkQ", places.bulkQ, "1 shared queue", { tone: "active" }),
      line("svc", "bulkQ"),
      line("bulkQ", "sms"),
      line("bulkQ", "push"),
    );
  }

  return { entities: [...entities, ...messages], focus: ["app", "svc", "sms", "push"] };
}

const steps: Step[] = [
  {
    title: "A promo blast traps login codes!",
    text: "Marketing sends 500,000 sale alerts into the same queue as login OTP codes. A user waiting for a 6-digit login code waits 15 minutes behind promo messages!",
    callout: { kind: "watch-out", text: "Never put urgent security alerts in the same queue as bulk marketing blasts." },
    scene: draw({
      split: false,
      messages: [message("stuck", "bulkQ", leftOf(places.bulkQ), { text: "OTP stuck", tone: "active", from: "svc", size: 0.78 })],
    }),
    counters: counters({ "Promo queued": "500,000", "OTP wait": "15 min!" }),
  },
  {
    title: "Separate queues by priority",
    text: "Create a dedicated urgent queue for OTPs and fraud alerts, and a separate bulk queue for promos. Workers drain the urgent queue immediately while promos trickle out at their own pace.",
    callout: { kind: "idea", text: "Separate lanes ensure bulk traffic never starves urgent messages." },
    scene: draw({
      split: true,
      messages: [message("otp", "sms", leftOf(places.sms), { text: "OTP", tone: "done", from: "fastQ", size: 0.78 })],
    }),
    counters: counters({ "OTP queue": "Empty (<1s)", "Promo queue": "Steady" }),
    lines: [0, 1, 2],
  },
  {
    title: "Check user preferences and quiet hours",
    text: "Before queuing, check user settings: did Ann opt out of promos, or is it 3 AM in her timezone? Respecting opt-outs avoids spam complaints and saves SMS fees.",
    scene: draw({ split: true, prefsChecked: true }),
    counters: counters({ OptedOut: "Skipped", "Quiet hours": "Delayed" }),
    lines: [3],
  },
  {
    title: "Rate-limit and deduplicate notifications",
    text: "Prevent bugs from texting someone 50 times in a row. Check a short deduplication key and cap alerts per user per hour before calling external providers.",
    scene: draw({
      split: true,
      prefsChecked: true,
      messages: [message("dedup", "svc", rightOf(places.svc), { text: "once", tone: "done", from: "app", size: 0.78 })],
    }),
    counters: counters({ "Duplicate events": "Blocked", "Cap": "Max 5 / hr" }),
    lines: [4],
  },
  {
    title: "Switch providers if one goes down",
    text: "SMS and push providers have outages too. Route urgent traffic across a primary and backup vendor—if provider A returns errors, fail over to provider B automatically.",
    scene: draw({ split: true, prefsChecked: true, fallback: true }),
    counters: counters({ "Vendor A": "Down", "Vendor B": "Delivering" }),
    lines: [5],
  },
  {
    title: "What it costs: tracking delivery & retries",
    text: "Sending a notification is async, so store a delivery log (sent, delivered, bounced) and retry failed sends safely without spamming the user twice on timeouts.",
    callout: { kind: "cost", text: "External providers fail and cost money per SMS, so logs, opt-outs and backups are essential." },
    scene: draw({ split: true, prefsChecked: true }),
  },
  {
    title: "The whole idea",
    text: "Split notification lanes by priority so urgent OTPs never wait behind promos, enforce opt-outs and rate limits before queuing, and keep backup providers ready for outages.",
    scene: draw({ split: true, prefsChecked: true }),
  },
];

export const build: BuildSteps = (values) => {
  const users = readNumber(values.users, "Users targeted", 10, 1_000_000);
  const optOutPct = readNumber(values.optOutPct, "Opt-out %", 0, 90);
  if (typeof users === "string") return { error: users };
  if (typeof optOutPct === "string") return { error: optOutPct };

  const plan = notificationPlan(users, optOutPct);
  return {
    steps: [
      {
        title: `Check preferences for ${users.toLocaleString("en")} users`,
        text: `With ${optOutPct}% opted out, ${plan.optedOut.toLocaleString("en")} notifications are skipped before touching a queue or provider.`,
        scene: draw({ split: true, prefsChecked: true }),
        counters: counters({ Targeted: users.toLocaleString("en"), Skipped: plan.optedOut.toLocaleString("en") }),
        lines: [3, 4],
      },
      {
        title: `Queue ${count(plan.delivered, "delivery", "deliveries")} cleanly`,
        text: `${plan.delivered.toLocaleString("en")} promo alerts enter the bulk queue while urgent OTP codes stay instant in their own priority lane.`,
        scene: draw({ split: true, prefsChecked: true, messages: [message("b-ok", "push", leftOf(places.push), { text: "sent", tone: "done", from: "bulkQ", size: 0.78 })] }),
        counters: counters({ Queued: plan.delivered.toLocaleString("en"), "OTP delay": "< 1 s" }),
        lines: [0, 1, 2, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "notification-system",
  title: "Notification System",
  seoTitle: "Design a Notification System Visually",
  description:
    "See how scalable notification systems isolate urgent OTPs from bulk blasts, enforce opt-outs and rate limits, and handle provider failovers.",
  intro:
    "A notification system sends push alerts, emails and SMS messages across millions of users without letting marketing blasts delay urgent login codes. Priority lanes, preference checks and backup vendors keep delivery fast and polite.",
  code: [
    "on notify(user, kind, msg):",
    "  if kind == 'OTP': queue = urgent_queue",
    "  else: queue = bulk_queue",
    "  if opted_out(user) or rate_limited(user): skip",
    "  dedupe(msg.id)",
    "  send_via_primary_or_backup(queue)",
  ],
  steps,
  input: [
    { name: "users", label: "Users targeted, 10 to 1,000,000", value: "50000" },
    { name: "optOutPct", label: "Opt-out percentage, 0 to 90%", value: "20" },
  ],
  questions: [
    {
      after: "A promo blast traps login codes!",
      ask: "How do you prevent a million marketing emails from delaying 6-digit login OTPs?",
      options: [
        "Put urgent OTPs and bulk promos in separate priority queues and workers",
        "Delete marketing emails whenever someone logs in",
        "Send OTPs without a queue directly from the database",
      ],
      answer: 0,
      why: "Dedicated high-priority queues and workers ensure urgent codes bypass bulk backlogs immediately.",
    },
    {
      after: "Check user preferences and quiet hours",
      ask: "Why should preference checks and rate limits run BEFORE pushing onto the provider workers?",
      options: [
        "It prevents wasted queue work and avoids paying providers for blocked messages",
        "Workers cannot read user IDs",
        "Providers refuse encrypted JSON",
      ],
      answer: 0,
      why: "Filtering early drops opted-out and duplicate messages before they consume queue space or SMS/API quotas.",
    },
  ],
  notes: [
    {
      title: "Four essential building blocks",
      list: [
        "Templates: keep text and translations separate from application code.",
        "Preference store: per-channel (email, SMS, push) and per-category opt-in flags.",
        "Priority queues + DLQ: separate OTP/transactional from marketing, with dead-letter queues for hard bounces.",
        "Provider abstraction: pluggable adapters for Twilio/SNS/APNs/FCM so failover is automatic.",
      ],
    },
    {
      title: "Avoiding duplicate sends",
      paragraphs: [
        "Use an idempotency key per notification event so a retried worker never texts a customer the same alert twice.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Calling third-party email/SMS APIs synchronously inside checkout.",
        "Hardcoding a single SMS provider with no backup when carrier routes degrade.",
      ],
    },
  ],
  keywords: ["notification system", "push notifications", "sms otp", "priority queue", "apns", "fcm", "system design"],
  related: [
    { path: "/system-design/message-queues", why: "The underlying queues that decouple sending from API requests." },
    { path: "/system-design/dead-letter-queues", why: "How bounced or malformed alerts are quarantined safely." },
  ],
};
