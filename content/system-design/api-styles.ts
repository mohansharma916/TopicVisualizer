import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

export const restPayloadBytes = (items: number, fullRecordBytes = 800) => items * fullRecordBytes;
export const graphqlPayloadBytes = (items: number, fields: number) => items * fields * 30;
export const grpcPayloadBytes = (items: number, fields: number) => Math.round(items * fields * 10);

const places = {
  phone: [-9.5, 6.6],
  api: [-1, 6.6],
  users: [7, 1.8],
  posts: [7, 11.4],
} satisfies Record<string, Place>;

type Picture = {
  style: "rest" | "graphql" | "grpc";
  messages?: Entity[];
};

function draw({ style, messages = [] }: Picture): Scene {
  const apiName = style === "rest" ? "REST JSON" : style === "graphql" ? "GraphQL" : "gRPC binary";
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "client"),
    ...machine("server", "api", places.api, apiName, { tone: style === "rest" ? "base" : "done" }),
    ...machine("database", "users", places.users, "users"),
    ...machine("database", "posts", places.posts, "posts"),
    line("phone", "api"),
    line("api", "users"),
    line("api", "posts"),
  ];
  return { entities: [...entities, ...messages], focus: ["phone", "api", "users", "posts"] };
}

const steps: Step[] = [
  {
    title: "REST uses simple URLs for things",
    text: "In REST, each resource has a web address: GET /users/7 and GET /users/7/posts. It is simple, works with every browser cache, and is easy to read.",
    scene: draw({
      style: "rest",
      messages: [message("r1", "api", leftOf(places.api), { text: "/users", tone: "done", from: "phone", size: 0.78 })],
    }),
    counters: counters({ Style: "REST", Format: "Text JSON" }),
    lines: [0, 1],
  },
  {
    title: "REST can over-fetch or take extra trips",
    text: "A phone only wants a user's name and last 3 titles. REST either returns 25 unused fields (over-fetching) or forces 4 separate round trips to gather each piece.",
    scene: draw({
      style: "rest",
      messages: [
        message("big", "phone", rightOf(places.phone), { text: "8 KB", tone: "active", from: "api", size: 0.78 }),
      ],
    }),
    counters: counters({ "Round trips": "2 to 4", "Payload": "8,000 B" }),
    lines: [0, 1],
  },
  {
    title: "GraphQL lets the client ask once",
    text: "With GraphQL, the phone sends one query naming the exact fields it wants—name plus 3 post titles. The server gathers them in one reply with zero wasted fields.",
    callout: { kind: "idea", text: "GraphQL stops over-fetching and multi-trip waterfalls for complex screens." },
    scene: draw({
      style: "graphql",
      messages: [
        message("gql", "phone", rightOf(places.phone), { text: "450 B", tone: "done", from: "api", size: 0.78 }),
      ],
    }),
    counters: counters({ "Round trips": 1, "Payload": "450 B" }),
    lines: [2, 3],
  },
  {
    title: "gRPC speaks compact binary between servers",
    text: "For server-to-server calls inside your data centre, text JSON is slow to parse. gRPC uses tiny binary messages (Protocol Buffers) over HTTP/2—often 3× smaller and much faster.",
    callout: { kind: "idea", text: "Use REST for public APIs, GraphQL for rich UI screens, and gRPC between internal services." },
    scene: draw({
      style: "grpc",
      messages: [
        message("pb", "phone", rightOf(places.phone), { text: "150 B", tone: "done", from: "api", size: 0.78 }),
      ],
    }),
    counters: counters({ Format: "Binary Protobuf", Payload: "150 B" }),
    lines: [4, 5],
  },
  {
    title: "Compare payload sizes side by side",
    text: "Fetching 10 items with 2 fields each shows the trade-off: REST sends full records, GraphQL trims to asked fields, and gRPC packs them in binary.",
    scene: {
      entities: bars([
        { name: "gRPC", value: Math.round(grpcPayloadBytes(10, 2) / 100), label: `${grpcPayloadBytes(10, 2)} B` },
        { name: "GQL", value: Math.round(graphqlPayloadBytes(10, 2) / 100), label: `${graphqlPayloadBytes(10, 2)} B` },
        { name: "REST", value: Math.round(restPayloadBytes(10) / 100), label: `${restPayloadBytes(10)} B` },
      ]),
    },
    counters: counters({ REST: "8,000 B", GraphQL: "600 B", gRPC: "200 B" }),
  },
  {
    title: "What each style costs",
    text: "GraphQL queries can be expensive to protect against giant nested queries and harder to HTTP-cache by URL. gRPC cannot run directly in a browser without a proxy and is unreadable without a schema.",
    callout: { kind: "cost", text: "There is no single winner—pick based on who calls the API and how often." },
    scene: draw({ style: "graphql" }),
  },
  {
    title: "The whole idea",
    text: "REST wins for simple, cacheable public APIs; GraphQL lets mobile and web screens ask for exact nested shapes in one trip; gRPC gives internal services fast, typed binary speed.",
    scene: draw({ style: "grpc" }),
  },
];

export const build: BuildSteps = (values) => {
  const items = readNumber(values.items, "Items", 1, 50);
  const fields = readNumber(values.fields, "Fields needed", 1, 10);
  if (typeof items === "string") return { error: items };
  if (typeof fields === "string") return { error: fields };

  const rest = restPayloadBytes(items);
  const gql = graphqlPayloadBytes(items, fields);
  const grpc = grpcPayloadBytes(items, fields);

  return {
    steps: [
      {
        title: `Fetch ${count(items, "item")}, ${count(fields, "field")}`,
        text: `REST sends full objects (~${rest.toLocaleString("en")} B). GraphQL trims to ${gql.toLocaleString("en")} B, and gRPC binary packs it to ~${grpc.toLocaleString("en")} B.`,
        scene: {
          entities: bars([
            { name: "gRPC", value: Math.max(2, Math.round((grpc / rest) * 100)), label: `${grpc} B` },
            { name: "GQL", value: Math.max(4, Math.round((gql / rest) * 100)), label: `${gql} B` },
            { name: "REST", value: 100, label: `${rest} B` },
          ]),
        },
        counters: counters({ REST: `${rest} B`, GraphQL: `${gql} B`, gRPC: `${grpc} B` }),
        lines: [0, 2, 4],
      },
      {
        title: "Match the style to the caller",
        text: `With ${items} items, GraphQL saves ${Math.max(0, rest - gql).toLocaleString("en")} B for mobile screens, while gRPC saves ${Math.max(0, rest - grpc).toLocaleString("en")} B between backend services.`,
        scene: draw({ style: "grpc" }),
        counters: counters({ "GQL saved": `${Math.max(0, rest - gql)} B`, "gRPC saved": `${Math.max(0, rest - grpc)} B` }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "api-styles",
  title: "API Styles: REST, GraphQL & gRPC",
  seoTitle: "REST vs GraphQL vs gRPC Explained Visually",
  description:
    "Compare REST, GraphQL and gRPC side by side: round trips, payload sizes, caching, and when each fits public vs. internal APIs.",
  intro:
    "APIs can exchange data as resource URLs (REST), flexible queries (GraphQL), or compact binary calls (gRPC). Each trades simplicity and caching against payload size, round trips and speed.",
  code: [
    "// REST: fixed shapes per URL",
    "GET /users/7   -> { id, name, bio, ... }",
    "// GraphQL: ask for exact fields once",
    "query { user(id:7) { name posts { title } } }",
    "// gRPC: typed binary over HTTP/2",
    "service Users { rpc GetUser(Id) returns (U); }",
  ],
  steps,
  input: [
    { name: "items", label: "List items returned, 1 to 50", value: "10" },
    { name: "fields", label: "Fields actually needed, 1 to 10", value: "2" },
  ],
  questions: [
    {
      after: "REST can over-fetch or take extra trips",
      ask: "Which problem does GraphQL solve directly for mobile screens?",
      options: [
        "Fetching nested user + post fields in one request with zero unused fields",
        "Encrypting passwords without TLS",
        "Storing binary video inside URLs",
      ],
      answer: 0,
      why: "A single GraphQL query asks for the exact fields across related types, avoiding extra round trips and unused bytes.",
    },
    {
      after: "gRPC speaks compact binary between servers",
      ask: "Why is gRPC popular for internal service-to-service calls rather than public browser APIs?",
      options: [
        "Browsers cannot run HTTP/2",
        "Binary Protobuf is compact and fast, though harder to inspect and needs a proxy for browsers",
        "gRPC only works on UDP",
      ],
      answer: 1,
      why: "Typed Protobuf schemas and HTTP/2 multiplexing excel inside data centres, while REST/GraphQL remain easier for browsers and external partners.",
    },
  ],
  notes: [
    {
      title: "Quick rule of thumb",
      list: [
        "Public API or heavy CDN/browser caching → REST.",
        "Mobile/web app pulling deeply nested views → GraphQL (or REST + BFF).",
        "High-throughput microservice-to-microservice calls → gRPC.",
      ],
    },
    {
      title: "Beware the N+1 problem in GraphQL",
      paragraphs: [
        "A GraphQL query asking for 20 posts and each post's author can accidentally run 1 + 20 separate database queries unless you batch them with a DataLoader.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Adopting GraphQL for a simple 3-endpoint CRUD app where plain REST is faster to build and cache.",
        "Allowing unbounded recursive GraphQL queries without depth or cost limits.",
      ],
    },
  ],
  keywords: ["rest", "graphql", "grpc", "protobuf", "over-fetching", "api design", "http2"],
  related: [
    { path: "/system-design/api-gateway", why: "The front door that often translates public REST/GraphQL into internal gRPC." },
    { path: "/networking/http", why: "The request-and-response protocol underneath all three styles." },
  ],
};
