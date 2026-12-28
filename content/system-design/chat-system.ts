import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

/** Polling requests wasted per second vs. persistent WebSocket connections. */
export const pollRequestsPerMin = (users: number, intervalSec: number) => Math.round((users * 60) / intervalSec);

const places = {
  ann: [-10, 1.5],
  bob: [-10, 12],
  gw1: [-2.5, 1.5],
  gw2: [-2.5, 12],
  bus: [4, 6.6],
  db: [9.5, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  mode: "polling" | "single-ws" | "multi-ws";
  bobDown?: boolean;
  busy?: boolean;
  messages?: Entity[];
};

function draw({ mode, bobDown, busy, messages = [] }: Picture): Scene {
  const way = (from: string, to: string, flow?: number) => (flow === undefined ? line(from, to) : traffic(from, to, flow));
  const entities: Entity[] = [
    ...machine("phone", "ann", places.ann, "Ann"),
    ...machine("phone", "bob", places.bob, bobDown ? "Bob (offline)" : "Bob", { down: bobDown }),
    ...machine("server", "gw1", places.gw1, mode === "polling" ? "web server" : "chat server 1"),
    ...machine("database", "db", places.db, "message DB"),
    way("ann", "gw1", busy ? (mode === "polling" ? 2 : 0.7) : undefined),
  ];

  if (mode === "multi-ws") {
    entities.push(
      ...machine("server", "gw2", places.gw2, "chat server 2"),
      ...machine("balancer", "bus", places.bus, "pub/sub"),
      way("bob", "gw2", busy && !bobDown ? 0.7 : undefined),
      way("gw1", "bus"),
      way("gw2", "bus"),
      way("bus", "db"),
    );
  } else {
    entities.push(
      way("bob", "gw1", busy && !bobDown ? (mode === "polling" ? 2 : 0.7) : undefined),
      way("gw1", "db"),
    );
  }

  return { entities: [...entities, ...messages], focus: ["ann", "bob", "gw1", "db"] };
}

const steps: Step[] = [
  {
    title: "Polling wastes battery and servers",
    text: "In a naive chat app, Ann and Bob ask the server every second: “Any new messages?” Almost every reply says “no”, burning battery and flooding servers with empty checks.",
    scene: draw({
      mode: "polling",
      busy: true,
      messages: [
        message("p1", "gw1", leftOf(places.gw1), { text: "?", tone: "active", from: "ann", size: 0.78 }),
        message("p2", "bob", rightOf(places.bob), { text: "none", tone: "active", from: "gw1", size: 0.78 }),
      ],
    }),
    counters: counters({ "Polls / min (2 users)": 120, "Real chats": 0 }),
  },
  {
    title: "Keep one open pipe with WebSockets",
    text: "Upgrade to a persistent two-way WebSocket connection. Neither phone needs to keep asking—when a message arrives, the server pushes it straight down the open pipe.",
    callout: { kind: "idea", text: "One open WebSocket replaces thousands of empty “anything new?” polls." },
    scene: draw({
      mode: "single-ws",
      busy: true,
      messages: [message("ws", "ann", rightOf(places.ann), { text: "open", tone: "done", from: "gw1", size: 0.78 })],
    }),
    counters: counters({ "Empty polls": 0, "Delivery": "~10 ms" }),
    lines: [0],
  },
  {
    title: "Ann sends “hi” to Bob",
    text: "Ann sends “hi” up her WebSocket to chat server 1. The server saves it to the message database AND pushes it immediately down Bob's open connection.",
    scene: draw({
      mode: "single-ws",
      messages: [
        message("save", "db", leftOf(places.db), { text: "hi", tone: "done", from: "gw1", size: 0.78 }),
        message("push", "bob", rightOf(places.bob), { text: "hi", tone: "done", from: "gw1", size: 0.78 }),
      ],
    }),
    counters: counters({ "Saved": "Yes", "Bob sees": "hi (10 ms)" }),
    lines: [1, 2],
  },
  {
    title: "Two servers cannot see each other's sockets",
    text: "Millions of users need many chat servers. Ann connects to server 1, while Bob connects to server 2. Server 1 does not hold Bob's socket!",
    scene: draw({
      mode: "multi-ws",
      messages: [message("lost", "gw1", rightOf(places.gw1), { text: "?", tone: "active", from: "ann", size: 0.78 })],
    }),
    counters: counters({ "Ann at": "Server 1", "Bob at": "Server 2" }),
    lines: [3],
  },
  {
    title: "Route across servers with Pub/Sub",
    text: "Server 1 publishes “for Bob: hi” to a Pub/Sub topic (and saves it in the DB). Server 2, which holds Bob's connection, receives the event and pushes “hi” to Bob.",
    callout: { kind: "idea", text: "Each chat server subscribes to channels for the users currently connected to it." },
    scene: draw({
      mode: "multi-ws",
      messages: [
        message("pub", "bus", leftOf(places.bus), { text: "hi", tone: "done", from: "gw1", size: 0.78 }),
        message("deliver", "bob", rightOf(places.bob), { text: "hi", tone: "done", from: "gw2", size: 0.78 }),
      ],
    }),
    counters: counters({ Hops: "S1 -> PubSub -> S2", Wait: "~20 ms" }),
    lines: [3, 4],
  },
  {
    title: "What if Bob is offline?",
    text: "Bob is in a tunnel, so no server holds his socket. The message is still safe in the message database, and a push notification wakes Bob's phone. When Bob reconnects, he fetches missed messages.",
    callout: { kind: "watch-out", text: "Always save messages in durable storage before pushing, so offline users never lose chats." },
    scene: draw({
      mode: "multi-ws",
      bobDown: true,
      messages: [message("store", "db", leftOf(places.db), { text: "saved", tone: "done", from: "bus", size: 0.78 })],
    }),
    counters: counters({ Bob: "Offline", "Message": "Saved in DB" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Use persistent WebSockets for instant delivery without polling waste, save every message in a database for history and offline sync, and use Pub/Sub to route messages across chat servers.",
    scene: draw({ mode: "multi-ws", busy: true }),
  },
];

export const build: BuildSteps = (values) => {
  const users = readNumber(values.users, "Online users", 10, 100_000);
  const pollSec = readNumber(values.pollSec, "Poll interval", 1, 30);
  if (typeof users === "string") return { error: users };
  if (typeof pollSec === "string") return { error: pollSec };

  const polls = pollRequestsPerMin(users, pollSec);
  return {
    steps: [
      {
        title: `Polling sends ${polls.toLocaleString("en")} checks/min`,
        text: `With ${users.toLocaleString("en")} users polling every ${count(pollSec, "second")}, your servers handle ${polls.toLocaleString("en")} requests every minute even when nobody is typing.`,
        scene: draw({ mode: "polling", busy: true }),
        counters: counters({ "Polls / min": polls.toLocaleString("en"), "Poll every": `${pollSec}s` }),
      },
      {
        title: `WebSockets keep ${users.toLocaleString("en")} quiet pipes`,
        text: `Each user holds one open connection. Traffic only flows when someone sends a message—eliminating ${polls.toLocaleString("en")} empty polls per minute.`,
        scene: draw({
          mode: "multi-ws",
          busy: true,
          messages: [message("ws-ok", "bob", rightOf(places.bob), { text: "0 polls", tone: "done", from: "gw2", size: 0.78 })],
        }),
        counters: counters({ "Empty polls": 0, "Open sockets": users.toLocaleString("en") }),
        lines: [0, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "chat-system",
  title: "Chat System",
  seoTitle: "Design a Chat System Explained With Animations",
  description:
    "See why chat apps replace HTTP polling with WebSockets, route messages across servers with Pub/Sub, and store history for offline users.",
  intro:
    "A real-time chat system must deliver messages in milliseconds, handle users spread across thousands of servers, and sync history when someone goes offline. It combines WebSockets, Pub/Sub routing, and durable message storage.",
  code: [
    "keep WebSocket open per online user",
    "on message(from, to, text):",
    "  save (from, to, text, seq) to message_db",
    "  if to is online on another chat_server:",
    "    publish(user_channel[to], text)",
    "  else:",
    "    send push notification, sync on reconnect",
  ],
  steps,
  input: [
    { name: "users", label: "Online users, 10 to 100,000", value: "5000" },
    { name: "pollSec", label: "Poll interval if no WebSockets, 1 to 30s", value: "2" },
  ],
  questions: [
    {
      after: "Polling wastes battery and servers",
      ask: "Why do chat apps prefer WebSockets over polling every second?",
      options: [
        "WebSockets push new messages right away without millions of empty checks",
        "WebSockets never use a database",
        "HTTP cannot carry text messages",
      ],
      answer: 0,
      why: "Keeping one open connection lets the server push messages immediately when sent, saving huge bandwidth and battery.",
    },
    {
      after: "Two servers cannot see each other's sockets",
      ask: "Ann is connected to server 1 and Bob is on server 2. How does Ann's message reach Bob?",
      options: [
        "Ann must reconnect to server 2",
        "Server 1 publishes the message via Pub/Sub to server 2",
        "Bob polls server 1 every second",
      ],
      answer: 1,
      why: "A Pub/Sub layer routes messages across chat servers to whichever server currently holds Bob's socket.",
    },
  ],
  notes: [
    {
      title: "1-on-1 vs. large group chats",
      list: [
        "Small groups (under ~100 people): copy each message to each member's inbox channel.",
        "Huge channels (thousands of members): keep one shared channel log and let members read by cursor instead of copying 50,000 times.",
      ],
    },
    {
      title: "Keeping messages in order",
      paragraphs: [
        "Phone clocks drift, so never sort chat messages by the sender's clock. Assign a per-conversation sequence ID or server timestamp when saving to the message database.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Storing chat history only in memory on chat servers—restarting a server loses messages.",
        "Forgetting heartbeats (pings): mobile networks silently drop idle connections, so servers need quick pings to know who is truly online.",
      ],
    },
  ],
  keywords: ["chat architecture", "websocket", "long polling", "whatsapp", "slack", "pub sub", "system design interview"],
  related: [
    { path: "/system-design/pub-sub", why: "How messages jump from one chat server to another." },
    { path: "/system-design/sharding", why: "How billions of chat messages are split by conversation ID." },
  ],
};
