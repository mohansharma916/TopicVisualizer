import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

const places = {
  phone: [-10, 6.6],
  gw: [-3.2, 6.6],
  users: [5.5, 1],
  orders: [5.5, 6.6],
  search: [5.5, 12.2],
} satisfies Record<string, Place>;

type Picture = {
  hasGateway?: boolean;
  blocked?: boolean;
  busy?: boolean;
  messages?: Entity[];
  routeTo?: "users" | "orders" | "search";
};

function draw({ hasGateway = true, blocked, busy, messages = [], routeTo }: Picture): Scene {
  const way = (from: string, to: string) => (busy ? traffic(from, to) : line(from, to));
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "mobile app"),
    ...machine("server", "users", places.users, "users service", { tone: routeTo === "users" ? "done" : undefined, nameBeside: true }),
    ...machine("server", "orders", places.orders, "orders service", { tone: routeTo === "orders" ? "done" : undefined, nameBeside: true }),
    ...machine("server", "search", places.search, "search service", { tone: routeTo === "search" ? "done" : undefined, nameBeside: true }),
  ];

  if (hasGateway) {
    entities.push(
      ...machine("gate", "gw", places.gw, "API gateway", { tone: blocked ? "active" : "done" }),
      way("phone", "gw"),
      way("gw", "users"),
      way("gw", "orders"),
      way("gw", "search"),
    );
  } else {
    entities.push(way("phone", "users"), way("phone", "orders"), way("phone", "search"));
  }

  return { entities: [...entities, ...messages], focus: ["phone", "users", "orders", "search"] };
}

const steps: Step[] = [
  {
    title: "Every service builds the same walls",
    text: "An app talks straight to three services: users, orders and search. Each team has to build its own login check, rate limit, SSL setup and logging—three times over!",
    scene: draw({ hasGateway: false, busy: true }),
    counters: counters({ "Auth checks": "3 copies", "Addresses": 3 }),
  },
  {
    title: "Phones hate chatting with ten addresses",
    text: "The mobile app must track three different URLs and make three separate connections just to load one screen. Moving one service breaks every client.",
    scene: draw({
      hasGateway: false,
      messages: [
        message("m1", "users", leftOf(places.users), { text: "auth?", from: "phone", size: 0.76 }),
        message("m2", "orders", leftOf(places.orders), { text: "auth?", from: "phone", size: 0.76 }),
      ],
    }),
    counters: counters({ "Client round trips": "Many", "Coupling": "High" }),
  },
  {
    title: "Put one front door in between",
    text: "An API gateway is a single front door for all services. The mobile app connects to one address (api.shop.com), and the gateway routes each path behind the scenes.",
    callout: { kind: "idea", text: "One front door handles cross-cutting rules once so services stay focused on business logic." },
    scene: draw({
      hasGateway: true,
      routeTo: "orders",
      messages: [message("r1", "orders", leftOf(places.orders), { text: "/orders", tone: "done", from: "gw", size: 0.78 })],
    }),
    counters: counters({ "Public address": 1, "Auth check": "Once at edge" }),
    lines: [0, 3, 4],
  },
  {
    title: "Check login and rate limits at the door",
    text: "Before any request touches orders or search, the gateway checks the user's token and enforces rate limits. Bad or abusive traffic stops right at the gate.",
    scene: draw({
      hasGateway: true,
      blocked: true,
      messages: [message("ban", "phone", rightOf(places.phone), { text: "429", tone: "active", from: "gw", size: 0.78 })],
    }),
    counters: counters({ "Abuse stopped": "At gateway", "Services hit": 0 }),
    lines: [1, 2],
  },
  {
    title: "Move or split services invisibly",
    text: "Later you split orders into billing and shipping. The gateway updates its internal routing table while the mobile app keeps calling the exact same URL.",
    scene: draw({ hasGateway: true, busy: true, routeTo: "search" }),
    counters: counters({ "App changes": 0 }),
    lines: [3, 4],
  },
  {
    title: "What it costs: one critical hop",
    text: "Every request passes through the gateway, adding ~1–3 ms. And if the gateway fails or gets misconfigured, the whole API goes dark—so run redundant gateways and keep heavy business logic out of them.",
    callout: { kind: "watch-out", text: "Never turn the API gateway into a giant spaghetti monolith of business rules." },
    scene: draw({ hasGateway: true, blocked: true }),
    counters: counters({ "Extra hop": "~2 ms", "Must be": "Redundant" }),
  },
  {
    title: "The whole idea",
    text: "Use an API gateway as one front door for routing, TLS, authentication and rate limiting. Clients stay simple, services stay clean, and internal moves stay hidden.",
    scene: draw({ hasGateway: true, busy: true }),
  },
];

export const build: BuildSteps = (values) => {
  const services = readNumber(values.services, "Backend services", 2, 20);
  const requests = readNumber(values.requests, "Requests", 10, 10_000);
  if (typeof services === "string") return { error: services };
  if (typeof requests === "string") return { error: requests };

  return {
    steps: [
      {
        title: `Without gateway: ${services} separate walls`,
        text: `Each of ${services} services maintains its own auth, rate limits and SSL certs, and clients talk to ${services} endpoints.`,
        scene: draw({ hasGateway: false, busy: true }),
        counters: counters({ "Duplicate auth stacks": services, "Public endpoints": services }),
      },
      {
        title: `With gateway: 1 door for ${services} services`,
        text: `All ${requests.toLocaleString("en")} requests enter 1 gateway, which verifies auth once and routes cleanly to your ${services} services.`,
        scene: draw({ hasGateway: true, busy: true, routeTo: "orders" }),
        counters: counters({ "Public endpoints": 1, "Auth stacks": 1 }),
        lines: [0, 1, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "api-gateway",
  title: "API Gateway",
  seoTitle: "API Gateway Explained With Animations",
  description:
    "See how an API gateway unifies routing, authentication and rate limiting in front of microservices, and the risks of putting too much inside it.",
  intro:
    "An API gateway sits between clients and your internal services as a single front door. It handles shared chores—like TLS, authentication, rate limiting and routing—in one place so every backend service stays simple.",
  code: [
    "on request(req) at gateway:",
    "  if not valid_token(req): return 401",
    "  if over_rate_limit(req): return 429",
    "  target = route_table.match(req.path)",
    "  return forward(target, req)",
  ],
  steps,
  input: [
    { name: "services", label: "Backend services, 2 to 20", value: "5" },
    { name: "requests", label: "Incoming requests, 10 to 10,000", value: "500" },
  ],
  questions: [
    {
      after: "Put one front door in between",
      ask: "Which job belongs naturally in an API gateway?",
      options: [
        "Verifying auth tokens and enforcing rate limits before forwarding",
        "Computing tax rules and storing user passwords",
        "Replacing the primary database",
      ],
      answer: 0,
      why: "Gateways handle cross-cutting edge rules (routing, auth, throttling), leaving domain logic inside the services.",
    },
    {
      after: "Move or split services invisibly",
      ask: "What happens if your single API gateway crashes?",
      options: [
        "Nothing, clients skip it automatically",
        "All external API traffic stops, so you must run multiple gateway instances",
        "The database restarts",
      ],
      answer: 1,
      why: "Because every request flows through the gateway, it must be deployed redundantly across machines/zones.",
    },
  ],
  notes: [
    {
      title: "Load balancer vs. API gateway",
      paragraphs: [
        "A load balancer mostly spreads connections across identical copies of one service. An API gateway understands HTTP paths, headers, auth tokens and per-user rate limits, routing /users to one service and /orders to another.",
      ],
    },
    {
      title: "Backend for Frontend (BFF)",
      list: [
        "Sometimes teams run separate gateways for mobile apps vs. web browsers so each client receives just the compact data shape it needs.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Putting complex database joins or business workflows inside the gateway, creating a bottleneck.",
        "Running only one gateway instance (single point of failure).",
      ],
    },
  ],
  keywords: ["api gateway", "reverse proxy", "microservices", "routing", "authentication", "bff"],
  related: [
    { path: "/system-design/load-balancing", why: "How traffic is shared once it reaches a service." },
    { path: "/security/rate-limiting", why: "How the gateway stops floods before they hit your backend." },
  ],
};
