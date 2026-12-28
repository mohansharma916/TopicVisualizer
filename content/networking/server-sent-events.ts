import type { BuildSteps, Field, Lesson, Packet } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { connection, phoneToServer, story } from "../network";
import { http, textToHex } from "../packets";

const HOST = "stream.example";

const sseChunk = (lines: string[]): { name: string; fields: Field[] } => {
  const raw = `${lines.join("\n")}\n\n`;
  return {
    name: "SSE Stream",
    fields: [
      {
        name: "Event block",
        hex: textToHex(raw),
        value: lines.join(" | "),
        note: "UTF-8 fields separated by newlines and flushed on an empty line (0a 0a).",
      },
    ],
  };
};

function run(lastId = 42, retryMs = 3000, custom = false) {
  const { step, steps, exchange } = story(phoneToServer);
  const next = connection(443);
  let at = 0;

  const sendHttp = (
    from: "phone" | "server",
    short: string,
    first: string,
    headers: Record<string, string>,
    extra: { name: string; fields: Field[] }[] = [],
    lost = false,
  ): Packet => {
    const pkt: Packet = {
      from,
      to: from === "phone" ? "server" : "phone",
      at,
      short,
      info: first.replace(" HTTP/1.1", "").replace("HTTP/1.1 ", ""),
      ...(lost ? { lost: true } : {}),
      layers: next(from, [http(first, headers), ...extra]),
    };
    at += 40;
    return pkt;
  };

  const pushEvent = (short: string, info: string, lines: string[], lost = false): Packet => {
    const raw = `${lines.join("\n")}\n\n`;
    const pkt: Packet = {
      from: "server",
      to: "phone",
      at,
      short,
      info,
      ...(lost ? { lost: true } : {}),
      layers: next("server", [sseChunk(lines)]),
    };
    at += lost ? retryMs : 50;
    void raw;
    return pkt;
  };

  if (!custom) {
    step({
      title: "One-way live feeds over plain HTTP",
      text: "AI token streams, stock tickers, and live build logs only push from server to client. Server-Sent Events (SSE) avoid custom protocols by streaming events inside one ordinary HTTP response.",
      active: "phone",
      counters: counters({ Direction: "Server -> Client", API: "EventSource" }),
    });
  }

  step(
    {
      title: "Browser opens a text/event-stream GET",
      text: "Calling new EventSource(\"/events\") sends a regular HTTP GET with Accept: text/event-stream and Cache-Control: no-cache so proxies never serve a stale response.",
      field: "Accept",
      lines: [0, 1],
      counters: counters({ Request: "GET /events", Accept: "text/event-stream" }),
    },
    sendHttp("phone", "GET", "GET /events HTTP/1.1", {
      Host: HOST,
      Accept: "text/event-stream",
      "Cache-Control": "no-cache",
    }),
  );

  step(
    {
      title: "Server replies 200 OK and holds stream open",
      text: "Instead of a Content-Length header, the server responds 200 OK with Content-Type: text/event-stream and leaves the HTTP response open indefinitely using chunked transfer or HTTP/2 DATA.",
      callout: { kind: "idea", text: "SSE needs no 101 upgrade—every reverse proxy, CDN, and firewall already understands HTTP 200." },
      field: "Content-Type",
      lines: [2, 3],
      counters: counters({ Status: "200 OK", Encoding: "chunked / open" }),
    },
    sendHttp("server", "200", "HTTP/1.1 200 OK", {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Transfer-Encoding": "chunked",
    }),
  );

  step(
    {
      title: `Server pushes event id:${lastId}`,
      text: `The server writes plain UTF-8 lines: id: ${lastId}, retry: ${retryMs}, and data: tick=102. An empty line (\\n\\n) flushes the event to the browser's onmessage handler.`,
      field: "Event block",
      lines: [4, 5],
      counters: counters({ "Event ID": lastId, "Retry hint": `${retryMs} ms` }),
    },
    pushEvent(`id:${lastId}`, `SSE id:${lastId} data:tick=102`, [
      `id: ${lastId}`,
      `retry: ${retryMs}`,
      "data: tick=102",
    ]),
  );

  if (!custom) {
    step(
      {
        title: "Named events and : keepalive comments",
        text: "Adding event: alert routes to a custom listener, while lines starting with a colon (: ping) act as silent keepalives so idle NATs or proxies do not close the stream.",
        field: "Event block",
        lines: [4, 5],
        counters: counters({ Comment: ": ping (ignored)", Named: "event: alert" }),
      },
      pushEvent("alert", "SSE comment + named alert", [
        ": ping",
        "event: alert",
        `id: ${lastId + 1}`,
        "data: cpu=91%",
      ]),
    );
  }

  const droppedId = custom ? lastId + 1 : lastId + 2;
  step(
    {
      title: `Connection drops; event id:${droppedId} is lost`,
      text: `A Wi-Fi switch or proxy timeout kills the TCP connection mid-stream while id:${droppedId} is in flight. Unlike a raw fetch(), EventSource treats the drop as temporary.`,
      callout: { kind: "watch-out", text: "Reverse proxies with short read timeouts (e.g. 60s) will kill silent SSE streams without periodic : ping comments." },
      field: "Event block",
      lines: [6],
      counters: counters({ Status: "Socket lost", "Retry timer": `${retryMs} ms` }),
    },
    pushEvent(`id:${droppedId}`, `Dropped SSE id:${droppedId}`, [`id: ${droppedId}`, "data: tick=104"], true),
  );

  const resumeId = custom ? lastId : lastId + 1;
  step(
    {
      title: `Auto-reconnect with Last-Event-ID: ${resumeId}`,
      text: `After waiting ${retryMs} ms, EventSource automatically opens a new GET /events including the header Last-Event-ID: ${resumeId}. The server replays missed event ${droppedId} immediately.`,
      field: "Last-Event-ID",
      lines: [7, 8],
      counters: counters({ "Last-Event-ID": resumeId, Replayed: `id:${droppedId}` }),
    },
    sendHttp("phone", "RECON", "GET /events HTTP/1.1", {
      Host: HOST,
      Accept: "text/event-stream",
      "Last-Event-ID": String(resumeId),
    }),
    pushEvent(`id:${droppedId}`, `Replayed id:${droppedId}`, [`id: ${droppedId}`, "data: tick=104"]),
  );

  if (!custom) {
    step({
      title: "The whole idea",
      text: "SSE keeps a single HTTP 200 text/event-stream response open, pushing newline-delimited UTF-8 events with built-in retry timers and Last-Event-ID resume—giving simple one-way push without WebSocket complexity.",
      quiet: true,
      lines: [2, 4, 7],
      counters: counters({ Format: "UTF-8 text", Resume: "Last-Event-ID" }),
    });
  }

  return { steps, exchange };
}

export const build: BuildSteps = (values) => {
  const lastId = readNumber(values.lastId, "Last event ID", 1, 90);
  if (typeof lastId === "string") return { error: lastId };
  const retryMs = readNumber(values.retryMs, "Retry delay (ms)", 500, 10000);
  if (typeof retryMs === "string") return { error: retryMs };
  return run(lastId, retryMs, true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "server-sent-events",
  title: "Server-Sent Events (SSE) Streams",
  seoTitle: "Server-Sent Events (SSE): text/event-stream & Last-Event-ID",
  description:
    "Explore SSE over HTTP: persistent text/event-stream responses, event formatting, automatic reconnect timers, and Last-Event-ID replay.",
  intro:
    "Server-Sent Events (SSE) let a server push live updates to a browser over an ordinary HTTP GET response. The browser's EventSource API automatically reconnects after drops and sends Last-Event-ID so missed messages can be replayed.",
  code: [
    "client: GET /events",
    "client: Accept: text/event-stream",
    "server: 200 OK, Content-Type: text/event-stream",
    "server: keep HTTP response body open",
    "server -> client: id:, event:, data:, retry:",
    "blank line (\\n\\n) dispatches event in browser",
    "on drop: wait retry ms, then reconnect",
    "client: GET /events + Last-Event-ID: <id>",
    "server: replay events after <id>",
  ],
  ...run(),
  input: [
    { name: "lastId", label: "Last received event ID (1-90)", value: "42" },
    { name: "retryMs", label: "Retry delay in ms (500-10000)", value: "3000" },
  ],
  questions: [
    {
      after: "Server pushes event id:42",
      ask: "How does the browser know a multi-line SSE event is complete and ready to dispatch?",
      options: [
        "When the server closes the TCP connection",
        "When it reads a blank line (two newlines, \\n\\n)",
        "When a 4-byte binary length prefix hits zero",
      ],
      answer: 1,
      why: "SSE frames events with UTF-8 field lines and uses an empty line to flush the buffered event to JS listeners.",
    },
    {
      after: "Auto-reconnect with Last-Event-ID: 43",
      ask: "How does EventSource tell the server where to resume after an unexpected disconnect?",
      options: [
        "It sends the Last-Event-ID HTTP request header on reconnect",
        "It appends a TCP SACK option with the event number",
        "It opens a WebSocket frame with Opcode 0x8",
      ],
      answer: 0,
      why: "The browser remembers the last id: field received and automatically sends it in the Last-Event-ID header when reconnecting.",
    },
  ],
  notes: [
    {
      title: "SSE vs WebSockets",
      list: [
        "SSE is unidirectional (server -> client); clients still use normal POST requests to send data back.",
        "SSE carries UTF-8 text only (binary payloads must be Base64-encoded), whereas WebSockets support raw binary frames.",
        "SSE works natively over HTTP/2 and HTTP/3 multiplexing with zero special upgrade handling.",
      ],
    },
    {
      title: "HTTP/1.1 6-Connection Limit",
      paragraphs: [
        "Over HTTP/1.1, browsers allow only ~6 concurrent TCP connections per origin—opening multiple SSE tabs can exhaust the pool. Running SSE over HTTP/2 or HTTP/3 multiplexes up to 100+ streams on one connection.",
      ],
    },
    {
      title: "Standard SSE Wire Fields",
      list: [
        "data: payload line (multiple data: lines are joined with \\n)",
        "id: sets the browser's Last-Event-ID cursor",
        "event: custom event type name (default is message)",
        "retry: integer milliseconds before auto-reconnecting",
      ],
    },
  ],
  keywords: ["Server-Sent Events", "SSE", "EventSource", "text/event-stream", "Last-Event-ID", "server push", "streaming"],
  related: [
    { path: "/networking/http", why: "Understand standard HTTP/1.1 headers and chunked responses that SSE builds upon." },
    { path: "/networking/websockets", why: "Compare one-way SSE with full-duplex bidirectional WebSocket framing." },
    { path: "/networking/http-2-multiplexing", why: "See why HTTP/2 eliminates the 6-connection browser limit for multiple SSE tabs." },
  ],
};
