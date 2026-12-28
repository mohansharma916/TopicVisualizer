import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

const places = {
  phone: [-10, 6.6],
  lb: [-4.2, 6.6],
  s0: [2.5, 1.5],
  s1: [2.5, 11.7],
  store: [9, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  shared?: boolean;
  s0Down?: boolean;
  reqTo?: "s0" | "s1";
  messages?: Entity[];
  sessionAt?: "s0" | "store";
};

function draw({ shared, s0Down, reqTo = "s1", messages = [], sessionAt = "s0" }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "Ann"),
    ...machine("balancer", "lb", places.lb, "load balancer"),
    ...machine("server", "s0", places.s0, s0Down ? "server 1 (down)" : "server 1", { down: s0Down, nameBeside: true }),
    ...machine("server", "s1", places.s1, "server 2", { tone: reqTo === "s1" ? "done" : undefined, nameBeside: true }),
    line("phone", "lb"),
    line("lb", "s0"),
    line("lb", "s1"),
  ];

  if (shared) {
    entities.push(
      ...machine("cache", "store", places.store, "shared Redis", { tone: "done" }),
      line("s0", "store"),
      line("s1", "store"),
    );
    if (sessionAt === "store") {
      entities.push(message("sess", "store", rightOf(places.store), { text: "Ann", tone: "done", from: "s0", size: 0.78 }));
    }
  } else if (!s0Down) {
    entities.push(message("sess", "s0", rightOf(places.s0), { text: "Ann", tone: "active", size: 0.78 }));
  }

  return { entities: [...entities, ...messages], focus: ["phone", "lb", "s0", "s1"] };
}

const steps: Step[] = [
  {
    title: "Ann logs in on server 1",
    text: "Ann signs in. Server 1 saves “Ann is logged in, cart = 2 items” inside its own local memory (RAM). On one server, that works fine.",
    scene: draw({ reqTo: "s0", messages: [message("login", "s0", leftOf(places.s0), { text: "in", tone: "done", from: "lb", size: 0.78 })] }),
    counters: counters({ "Ann's login": "Server 1 RAM" }),
    lines: [0, 1],
  },
  {
    title: "Her next click lands on server 2",
    text: "The load balancer sends Ann's next click to server 2. Server 2 checks its own memory, finds nothing, and asks Ann to log in all over again!",
    callout: { kind: "watch-out", text: "Saving user state inside one server's memory makes horizontal scaling break." },
    scene: draw({ reqTo: "s1", messages: [message("who", "phone", rightOf(places.phone), { text: "401?", tone: "active", from: "lb", size: 0.78 })] }),
    counters: counters({ "Server 2 knows Ann": "No" }),
    lines: [0, 1],
  },
  {
    title: "Sticky sessions break on restarts",
    text: "You could tell the balancer to pin Ann to server 1 forever (sticky sessions). But when server 1 restarts for a deploy or crashes, Ann's cart still vanishes!",
    scene: draw({ s0Down: true, reqTo: "s1", messages: [message("lost", "phone", rightOf(places.phone), { text: "lost!", tone: "active", from: "lb", size: 0.78 })] }),
    counters: counters({ "Server 1": "Restarted", "Cart": "Lost" }),
  },
  {
    title: "Move state out to a shared store",
    text: "Keep all session and cart data in a shared fast store like Redis or a database. Now server 1 and server 2 hold nothing personal in their own memory.",
    callout: { kind: "idea", text: "A server is stateless when it keeps no client memory between requests." },
    scene: draw({ shared: true, sessionAt: "store", reqTo: "s0" }),
    counters: counters({ "Server RAM": "Empty", "Shared store": "Ann + cart" }),
    lines: [2, 3],
  },
  {
    title: "Now any server can answer any click",
    text: "Ann's next click lands on server 2. Server 2 reads her session from Redis in 1 ms and checks her out cleanly—even if server 1 just went down.",
    scene: draw({
      shared: true,
      s0Down: true,
      sessionAt: "store",
      reqTo: "s1",
      messages: [message("ok", "phone", rightOf(places.phone), { text: "ok", tone: "done", from: "lb", size: 0.78 })],
    }),
    counters: counters({ "Server 1": "Down", "Ann's checkout": "Works" }),
    lines: [2, 3, 4],
  },
  {
    title: "What it costs: one extra hop",
    text: "Every request must either read the shared store (+1 ms) or verify a signed token (like a JWT) sent by the browser. Still, a tiny lookup is cheap compared to effortless scaling.",
    callout: { kind: "cost", text: "Stateless servers pay a tiny network read (or token check) to gain painless scaling and deploys." },
    scene: draw({ shared: true, sessionAt: "store", reqTo: "s1" }),
    counters: counters({ "Extra hop": "~1 ms", "Scale out": "Anytime" }),
  },
  {
    title: "The whole idea",
    text: "Keep web servers stateless by moving user sessions, carts and uploaded files out to shared storage or signed tokens. Any server can crash, deploy, or multiply without users noticing.",
    scene: draw({ shared: true, sessionAt: "store", reqTo: "s1" }),
  },
];

export const build: BuildSteps = (values) => {
  const servers = readNumber(values.servers, "Servers", 2, 6);
  const requests = readNumber(values.requests, "Requests", 2, 20);
  if (typeof servers === "string") return { error: servers };
  if (typeof requests === "string") return { error: requests };

  const missesWithoutStore = requests - Math.ceil(requests / servers);
  return {
    steps: [
      {
        title: `Stateful: ${missesWithoutStore} misses across ${servers} servers`,
        text: `If Ann's login lives only in server 1's RAM, round-robin sends ${missesWithoutStore} of ${count(requests, "request")} to servers that do not recognize her.`,
        scene: draw({ reqTo: "s1", messages: [message("st-err", "phone", rightOf(places.phone), { text: `${missesWithoutStore}x err`, tone: "active", from: "lb", size: 0.78 })] }),
        counters: counters({ Servers: servers, "Auth misses": missesWithoutStore }),
      },
      {
        title: `Stateless: 0 misses across ${servers} servers`,
        text: `With shared Redis holding Ann's session, all ${requests} requests succeed no matter which of the ${servers} servers catches them.`,
        scene: draw({ shared: true, sessionAt: "store", reqTo: "s1", messages: [message("st-ok", "phone", rightOf(places.phone), { text: `${requests}x ok`, tone: "done", from: "lb", size: 0.78 })] }),
        counters: counters({ Servers: servers, "Auth misses": 0 }),
        lines: [2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "stateless-services",
  title: "Stateless Services",
  seoTitle: "Stateless vs Stateful Services Explained Visually",
  description:
    "See why storing sessions in server RAM breaks load balancing and deploys, and how shared state or tokens make servers stateless.",
  intro:
    "A stateless server remembers nothing about a user in its own local memory between requests. Moving sessions, carts and files into shared stores lets you add, restart or replace servers anytime without kicking anyone out.",
  code: [
    "// stateful (breaks when scaling out):",
    "local_ram[session_id] = user",
    "// stateless (any server can answer):",
    "user = shared_redis.get(session_id)",
    "return handle(request, user)",
  ],
  steps,
  input: [
    { name: "servers", label: "Servers, 2 to 6", value: "3" },
    { name: "requests", label: "Requests from Ann, 2 to 20", value: "9" },
  ],
  questions: [
    {
      after: "Her next click lands on server 2",
      ask: "Why are “sticky sessions” (pinning a user to one server) still fragile?",
      options: [
        "If that server restarts or crashes, the user's session is still lost",
        "Sticky sessions double the database size",
        "Browsers refuse sticky sessions",
      ],
      answer: 0,
      why: "Sticky sessions also prevent even load distribution and break whenever you deploy or replace a server.",
    },
    {
      after: "Move state out to a shared store",
      ask: "Which kind of data must NOT be kept only on one web server's local disk?",
      options: [
        "Temporary math variables inside one request",
        "Uploaded user photos and login sessions",
        "The compiled program code itself",
      ],
      answer: 1,
      why: "Uploaded files and login sessions belong in shared object storage or a shared database/cache so every server can reach them.",
    },
  ],
  notes: [
    {
      title: "Two ways to make auth stateless",
      list: [
        "Shared session store (Redis/DB): tiny session cookie points to a fast central lookup; easy to revoke immediately on logout.",
        "Signed token (JWT): user ID and expiry are signed inside the token itself, so servers verify the signature without a store lookup (harder to revoke early).",
      ],
    },
    {
      title: "Stateful parts still exist—just isolated",
      paragraphs: [
        "Every application still has state! The trick is pushing state into specialized stateful layers (databases, Redis, S3 object storage) so the application tier stays disposable and stateless.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Saving uploaded files into /tmp or ./uploads on an auto-scaled container, then wondering why half of images 404.",
        "Running in-memory cron jobs on every stateless replica so emails get sent 5 times.",
      ],
    },
  ],
  keywords: ["stateless", "stateful", "sticky sessions", "shared session", "redis", "auto scaling", "horizontal scaling"],
  related: [
    { path: "/system-design/load-balancing", why: "Load balancers assume any healthy server can handle any request." },
    { path: "/security/sessions", why: "How session IDs and cookies stay secure." },
  ],
};
