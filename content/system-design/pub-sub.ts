import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, line, listing, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

const subNames = ["email", "stock", "stats"] as const;
const places = {
  phone: [-10, 6.6],
  shop: [-5.5, 6.6],
  broker: [0.5, 6.6],
  sub0: [7.5, 0.2],
  sub1: [7.5, 6.6],
  sub2: [7.5, 13],
} satisfies Record<string, Place>;

type SubId = "sub0" | "sub1" | "sub2";
const subIds: SubId[] = ["sub0", "sub1", "sub2"];

type Picture = {
  mode: "queue" | "direct" | "pubsub";
  down?: number[];
  messages?: Entity[];
  busy?: boolean;
  highlight?: number[];
  names?: string[];
  shopDown?: boolean;
  shopBusy?: boolean;
};

function draw({ mode, down = [], messages = [], busy, highlight = [], names, shopDown, shopBusy }: Picture): Scene {
  const way = (from: string, to: string, flow?: number) => (flow === undefined ? line(from, to) : traffic(from, to, flow));
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "customer"),
    ...machine("server", "shop", places.shop, "shop", { down: shopDown, tone: shopBusy ? "active" : undefined }),
    way("phone", "shop", busy ? 1 : undefined),
  ];

  const hub = mode === "direct" ? "shop" : "broker";
  if (mode === "queue") {
    entities.push(...machine("gate", "broker", places.broker, "plain queue"), way("shop", "broker", busy ? 1 : undefined));
  } else if (mode === "pubsub") {
    entities.push(...machine("balancer", "broker", places.broker, "topic: orders"), way("shop", "broker", busy ? 1 : undefined));
  }

  subIds.forEach((id, i) => {
    const isDown = down.includes(i);
    const label = names?.[i] ?? (isDown ? `${subNames[i]} (down)` : subNames[i]);
    entities.push(
      ...machine("server", id, places[id], label, {
        down: isDown,
        tone: highlight.includes(i) ? "done" : undefined,
        nameBeside: true,
      }),
      way(hub, id, busy && !isDown ? 1 : undefined),
    );
  });

  return { entities: [...entities, ...messages], focus: ["phone", "shop", "sub0", "sub2"] };
}

const eventAt = (id: string, to: SubId, from: string, text: string, tone: Tone = "done") =>
  message(id, to, leftOf(places[to]), { text, tone, from, size: 0.78 });

const steps: Step[] = [
  {
    title: "One order, three different jobs",
    text: "A customer places order 1. Three separate parts of the company care: email must send a receipt, stock must reserve the item, and stats must update the daily chart.",
    scene: draw({ mode: "direct", messages: [message("o1", "shop", rightOf(places.shop), { text: "1", from: "phone", size: 0.78 })] }),
    counters: counters({ Order: "#1", "Services waiting": 3 }),
  },
  {
    title: "Why a plain queue falls short",
    text: "With a regular message queue, only one worker takes each note and removes it. Email grabs order 1, so stock and stats never learn that the order happened.",
    callout: { kind: "watch-out", text: "A queue delivers each message to one worker. Pub/Sub delivers it to every subscriber." },
    scene: draw({
      mode: "queue",
      highlight: [0],
      messages: [eventAt("e1", "sub0", "broker", "1", "done")],
    }),
    counters: counters({ "Got order 1": "1 of 3" }),
  },
  {
    title: "Calling everyone directly is fragile",
    text: "What if the shop calls all three itself? Checkout waits for every service, and when stats stops responding, customers see an error and cannot buy anything.",
    scene: draw({
      mode: "direct",
      down: [2],
      shopDown: true,
      messages: [eventAt("fail", "sub2", "shop", "!", "active")],
    }),
    counters: counters({ Checkout: "Blocked" }),
  },
  {
    title: "Publish once to a topic",
    text: "Put a broker in the middle with a topic named orders. The shop publishes “order 1” once to the topic and answers the customer right away, without knowing who is listening.",
    callout: { kind: "idea", text: "Publishers send events to a topic, never to specific machines." },
    scene: draw({
      mode: "pubsub",
      messages: [
        message("pub1", "broker", leftOf(places.broker), { text: "1", tone: "done", from: "shop", size: 0.78 }),
        message("ok1", "phone", rightOf(places.phone), { text: "ok", tone: "done", from: "shop", size: 0.78 }),
      ],
    }),
    counters: counters({ "Published": 1, "Shop waits": "5 ms" }),
    lines: [0, 1, 2],
  },
  {
    title: "Every subscriber gets its own copy",
    text: "Email, stock and stats each subscribe to orders. The broker copies “order 1” and delivers one copy to each subscriber independently.",
    scene: draw({
      mode: "pubsub",
      highlight: [0, 1, 2],
      messages: subIds.map((id, i) => eventAt(`copy-${i}`, id, "broker", "1", "done")),
    }),
    counters: counters({ "Delivered": "3 of 3" }),
    lines: [3, 4],
  },
  {
    title: "Add a new team with zero shop changes",
    text: "Need a fraud checker later? Just subscribe it to the orders topic. The shop keeps publishing the exact same event without a single line of new code.",
    scene: draw({
      mode: "pubsub",
      names: ["email", "stock", "fraud (new)"],
      highlight: [2],
      messages: subIds.map((id, i) => eventAt(`n-${i}`, id, "broker", "2", "done")),
    }),
    counters: counters({ "Shop edits": 0, Subscribers: 3 }),
    lines: [3, 4],
  },
  {
    title: "What if one subscriber stops?",
    text: "Stats crashes. Email and stock keep getting every new order without slowing down. The broker holds stats's missed copies so it can catch up when it restarts.",
    callout: { kind: "cost", text: "If a subscriber stays down longer than the broker's retention window, old events expire." },
    scene: draw({
      mode: "pubsub",
      down: [2],
      highlight: [0, 1],
      messages: [
        eventAt("live0", "sub0", "broker", "3", "done"),
        eventAt("live1", "sub1", "broker", "3", "done"),
        message("held", "broker", leftOf(places.broker), { text: "3", tone: "active", from: "shop", size: 0.78 }),
      ],
    }),
    counters: counters({ Working: "2 of 3", "Held for stats": 1 }),
    lines: [4, 5],
  },
  {
    title: "The whole idea",
    text: "Publish each event once to a named topic. Every interested service subscribes and gets its own copy, isolated from slow or failed neighbors. Switch to Live and stop a subscriber yourself.",
    scene: draw({ mode: "pubsub", busy: true, highlight: [0, 1, 2] }),
  },
];

type LiveState = { published: number; delivered: number[]; pending: number[] };

/** One step in the live Pub/Sub cluster: 2 new orders arrive; live subscribers process up to 3. */
export function stepPubSub(state: LiveState, up: boolean[]): LiveState {
  const arriving = 2;
  const published = state.published + arriving;
  const delivered = [...state.delivered];
  const pending = state.pending.map((wait, i) => {
    const total = wait + arriving;
    if (!up[i]) return Math.min(total, 12);
    const done = Math.min(total, 3);
    delivered[i] += done;
    return total - done;
  });
  return { published, delivered, pending };
}

export const live: Live<LiveState> = {
  machines: subIds.map((id, i) => ({ id, name: subNames[i] })),
  every: 1.5,
  start: { published: 0, delivered: [0, 0, 0], pending: [0, 0, 0] },
  next: stepPubSub,
  show: (state, up) => {
    const down = up.flatMap((isUp, i) => (isUp ? [] : [i]));
    const title =
      down.length === 3
        ? "All subscribers are stopped"
        : down.length > 0
          ? `${listing(down.map((i) => subNames[i]))} stopped, others run`
          : state.pending.some((p) => p > 0)
            ? "Catching up on missed events"
            : "Every subscriber gets a copy";
    const text =
      down.length === 3
        ? "The shop still publishes orders, and the topic holds copies for later. Start a subscriber again."
        : down.length > 0
          ? "Notice that stopping one subscriber never slows down or blocks the healthy subscribers."
          : state.pending.some((p) => p > 0)
            ? "The restarted subscriber reads its held backlog until caught up."
            : "Two orders a second arrive at the topic, and each subscriber receives its own copy. Click any subscriber to stop it.";

    return {
      title,
      text,
      scene: draw({
        mode: "pubsub",
        down,
        busy: true,
        highlight: up.flatMap((isUp, i) => (isUp ? [i] : [])),
        messages: subIds.flatMap((id, i) =>
          up[i] && state.published > 0 ? [eventAt(`live-${id}-${state.published}`, id, "broker", String(state.published), "done")] : [],
        ),
      }),
      counters: counters({
        Published: state.published,
        ...Object.fromEntries(subNames.map((name, i) => [name, state.pending[i] > 0 ? `${state.delivered[i]} (${state.pending[i]} held)` : state.delivered[i]])),
      }),
      lines: [0, 3, 4],
    };
  },
};

export const build: BuildSteps = (values) => {
  const events = readNumber(values.events, "Events", 1, 10);
  const subs = readNumber(values.subscribers, "Subscribers", 1, 3);
  if (typeof events === "string") return { error: events };
  if (typeof subs === "string") return { error: subs };
  const activeNames = subNames.slice(0, subs);

  return {
    steps: [
      {
        title: `Publish ${count(events, "event")}`,
        text: `The shop sends ${count(events, "event")} to the topic once, instead of calling ${count(subs, "service")} separately.`,
        scene: draw({
          mode: "pubsub",
          messages: [message("b0", "broker", leftOf(places.broker), { text: String(events), tone: "done", from: "shop", size: 0.78 })],
        }),
        counters: counters({ Published: events, Copies: 0 }),
        lines: [0, 1],
      },
      {
        title: `${events * subs} deliveries made`,
        text: `Each of ${listing(activeNames)} receives all ${count(events, "event")} independently (${events} × ${subs} = ${events * subs} total deliveries).`,
        scene: draw({
          mode: "pubsub",
          highlight: activeNames.map((_, i) => i),
          messages: activeNames.map((_, i) => eventAt(`d-${i}`, subIds[i], "broker", String(events), "done")),
        }),
        counters: counters({ Published: events, Delivered: events * subs }),
        lines: [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "pub-sub",
  title: "Pub/Sub",
  seoTitle: "Publish-Subscribe (Pub/Sub) Explained Visually",
  description:
    "See how Publish-Subscribe lets one event reach many independent services through a topic, without coupling or slowdowns when one fails.",
  intro:
    "In Publish-Subscribe (Pub/Sub), a sender publishes an event once to a named topic instead of calling each listener directly. Every subscribed service receives its own independent copy, so teams can add or restart listeners without touching the sender.",
  code: [
    "publish(topic, event):",
    "  append event to topic",
    "  return ok to caller",
    "for each subscriber of topic:",
    "  deliver copy of event",
    "  keep offset until subscriber confirms",
  ],
  steps,
  input: [
    { name: "events", label: "Events published, 1 to 10", value: "4" },
    { name: "subscribers", label: "Subscribers, 1 to 3", value: "3" },
  ],
  live: true,
  questions: [
    {
      after: "Why a plain queue falls short",
      ask: "Three services share one plain message queue. Order 1 arrives. How many get it?",
      options: ["All three", "Only one", "None of them"],
      answer: 1,
      why: "A plain queue gives each message to a single worker and removes it once done.",
    },
    {
      after: "Every subscriber gets its own copy",
      ask: "Stats crashes while email and stock are running. What happens to email and stock?",
      options: ["Both stop too", "They keep getting every new order", "They receive stats's messages instead"],
      answer: 1,
      why: "Each subscriber has its own independent copy and offset, so one failure never stops the others.",
    },
  ],
  notes: [
    {
      title: "Queue vs. Pub/Sub",
      list: [
        "Queue (point-to-point): one message is handled once by one worker—great for background jobs like resizing a photo or sending one email.",
        "Pub/Sub (fan-out): one event is copied to every interested subscriber—great for broadcasting “order placed” or “user signed up” to many systems.",
        "Many systems combine both: a Pub/Sub topic fans out into one queue per team, so each team can scale its own workers.",
      ],
    },
    {
      title: "Ordering and duplicate delivery",
      paragraphs: [
        "Like queues, most Pub/Sub brokers promise at-least-once delivery: if a subscriber confirms slowly or restarts, it may receive the same event twice. Subscribers should handle repeated events safely (idempotency).",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Publishing huge blobs instead of small event IDs, flooding every subscriber's network.",
        "Letting one subscriber's retention expire during an outage without monitoring lag.",
        "Assuming events across different partitions arrive in strict global order.",
      ],
    },
  ],
  keywords: ["publish subscribe", "topic", "fan out", "event driven", "kafka", "sns", "broker", "decoupling"],
  related: [
    { path: "/system-design/message-queues", why: "When one job should be done once by a single worker instead of copied to all." },
    { path: "/system-design/retries-and-circuit-breakers", why: "How services protect themselves when a downstream dependency slows down." },
  ],
};
