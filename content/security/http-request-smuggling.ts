import type { BuildSteps, Exchange, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { http, tcpPacket } from "../packets";

type Mode = "cl-te" | "te-cl" | "strict";

const NODES: Record<string, Place> = {
  attacker: [-10.5, 2],
  victim: [-10.5, 6],
  proxy: [-0.5, 4],
  backend: [9, 4],
};

const LINKS: LinkSpec[] = [
  ["attacker", "proxy"],
  ["victim", "proxy"],
  ["proxy", "backend", { dashed: true, tone: "done" }],
];

const IP_OF: Record<string, string> = {
  attacker: "198.51.100.77",
  victim: "198.51.100.25",
  proxy: "203.0.113.10",
  backend: "10.0.1.50",
};

function makeHttpPacket(
  id: number,
  from: string,
  to: string,
  at: number,
  short: string,
  first: string,
  headers: Record<string, string>,
  body = "",
  lost = false,
): Packet {
  const layers = tcpPacket(
    { from: IP_OF[from], to: IP_OF[to], fromPort: 52000 + id, toPort: 80, id },
    { seq: 1000 + id * 120, ack: 4000 + id * 60, flags: ["PSH", "ACK"] },
    [http(first, headers, body)],
  );
  return {
    from,
    to,
    at,
    short,
    info: first.replace(" HTTP/1.1", "").replace("HTTP/1.1 ", ""),
    layers,
    ...(lost ? { lost: true } : {}),
  };
}

function draw({
  green = [],
  red = [],
  pulse = [],
  pkt,
  slots,
  extra = [],
}: {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  slots?: { text: string; tone?: Tone; height?: number; pulse?: boolean }[];
  extra?: Entity[];
} = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "victim", piece: "phone", place: NODES.victim, name: "Next Victim", tone: toneOf("victim"), pulse: pulse.includes("victim") },
    { id: "proxy", piece: "gate", place: NODES.proxy, name: "Front Proxy", tone: toneOf("proxy"), pulse: pulse.includes("proxy") },
    { id: "backend", piece: "server", place: NODES.backend, name: "Backend Server", tone: toneOf("backend"), pulse: pulse.includes("backend") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt
      ? [
          packetAt(
            pkt.id,
            pkt.host,
            pkt.from,
            pkt.host === "victim" ? rightOf(NODES.victim) : leftOf(NODES[pkt.host]),
            pkt.text,
            { tone: pkt.tone, lost: pkt.lost, size: 0.72 },
          ),
        ]
      : []),
    ...(slots ? windowSlots("buf", [-5.4, 11.5], slots) : []),
    ...extra,
  ]);
}

function buildScenario(mode: Mode, smuggledPrefix: string): { steps: Step[]; exchange: Exchange } {
  const hosts = [
    { id: "attacker", name: "Attacker" },
    { id: "victim", name: "Next Victim" },
    { id: "proxy", name: "Front Proxy" },
    { id: "backend", name: "Backend Server" },
  ];
  const prefix = smuggledPrefix.trim() || "GET /admin";

  if (mode === "strict") {
    const packets: Packet[] = [
      makeHttpPacket(
        1,
        "attacker",
        "proxy",
        0,
        "CL+TE?",
        "POST / HTTP/1.1",
        { Host: "shop.example", "Content-Length": String(5 + prefix.length), "Transfer-Encoding": "chunked" },
        `0\r\n\r\n${prefix}`,
      ),
      makeHttpPacket(
        2,
        "proxy",
        "attacker",
        30,
        "400 Bad",
        "HTTP/1.1 400 Bad Request",
        { Connection: "close" },
        "Ambiguous Content-Length + Transfer-Encoding",
      ),
      makeHttpPacket(
        3,
        "victim",
        "proxy",
        60,
        "GET /home",
        "GET /home HTTP/1.1",
        { Host: "shop.example", Cookie: "sid=victim_ok" },
      ),
      makeHttpPacket(
        4,
        "proxy",
        "backend",
        90,
        "GET /home",
        "GET /home HTTP/1.1",
        { Host: "shop.example", Cookie: "sid=victim_ok" },
      ),
      makeHttpPacket(
        5,
        "backend",
        "proxy",
        120,
        "200 OK",
        "HTTP/1.1 200 OK",
        { "Content-Length": "11" },
        "Welcome!",
      ),
    ];

    return {
      exchange: { hosts, packets },
      steps: [
        {
          title: "Ambiguous CL + TE hits strict front proxy",
          text: `Attacker sends both Content-Length and Transfer-Encoding: chunked carrying "${prefix}". Strict RFC 9112 proxy refuses to guess which header wins.`,
          scene: draw({
            green: ["proxy"],
            pkt: { id: "st0", host: "proxy", from: "attacker", text: "CL + TE", tone: "active" },
            slots: [
              { text: "CL + TE", tone: "active", height: 0.6 },
              { text: "RFC 9112", tone: "done", height: 0.6 },
              { text: "400 Reject", tone: "done", height: 0.6 },
            ],
          }),
          counters: counters({ Rule: "Reject CL + TE", Status: "400 Bad Request" }),
          lines: [4, 5],
          sent: 2,
          field: "Transfer-Encoding",
        },
        {
          title: "Victim gets clean 200 OK on /home",
          text: "The malformed connection is closed cleanly. Victim's GET /home arrives on an unpoisoned backend socket and returns 200 OK.",
          scene: draw({
            green: ["victim", "proxy", "backend"],
            pkt: { id: "st1", host: "backend", from: "proxy", text: "GET /home", tone: "done" },
            slots: [
              { text: "Clean Socket", tone: "done", height: 0.5 },
              { text: "GET /home", tone: "done", height: 0.5 },
              { text: "200 OK", tone: "done", height: 0.5 },
            ],
          }),
          counters: counters({ Socket: "Clean", Victim: "200 OK" }),
          lines: [6, 7],
          sent: 5,
          field: "Request line",
        },
      ],
    };
  }

  const isClTe = mode === "cl-te";
  const body = isClTe ? `0\r\n\r\n${prefix}` : `${prefix.length.toString(16)}\r\n${prefix}\r\n0\r\n\r\n`;
  const clVal = isClTe ? String(body.length) : "4";
  const packets: Packet[] = [
    makeHttpPacket(
      1,
      "attacker",
      "proxy",
      0,
      isClTe ? "CL.TE" : "TE.CL",
      "POST / HTTP/1.1",
      { Host: "shop.example", "Content-Length": clVal, "Transfer-Encoding": "chunked" },
      body,
    ),
    makeHttpPacket(
      2,
      "proxy",
      "backend",
      35,
      "Fwd body",
      "POST / HTTP/1.1",
      { Host: "shop.example", "Content-Length": clVal, "Transfer-Encoding": "chunked" },
      body,
    ),
    makeHttpPacket(
      3,
      "victim",
      "proxy",
      70,
      "GET /home",
      "GET /home HTTP/1.1",
      { Host: "shop.example", Cookie: "sid=victim_secret" },
    ),
    makeHttpPacket(
      4,
      "proxy",
      "backend",
      105,
      "Glued req!",
      `${prefix} HTTP/1.1`,
      { Host: "shop.example", Cookie: "sid=victim_secret" },
    ),
    makeHttpPacket(
      5,
      "backend",
      "proxy",
      140,
      "403/Admin!",
      "HTTP/1.1 200 OK",
      { "Content-Length": "16" },
      `Ran: ${prefix}`,
    ),
  ];

  return {
    exchange: { hosts, packets },
    steps: [
      {
        title: isClTe ? "CL.TE: Proxy reads CL, forwards all" : "TE.CL: Proxy reads TE, forwards chunk",
        text: isClTe
          ? `Front proxy obeys Content-Length: ${clVal} and forwards the entire payload—including "0\\r\\n\\r\\n${prefix}"—over the shared backend socket.`
          : `Front proxy obeys Transfer-Encoding: chunked and forwards the full chunked stream, even though Content-Length says ${clVal}.`,
        scene: draw({
          red: ["proxy"],
          pkt: { id: "atk0", host: "proxy", from: "attacker", text: isClTe ? `CL=${clVal}` : "TE chunked", tone: "active" },
          slots: [
            { text: isClTe ? `Proxy: CL ${clVal}` : "Proxy: TE", tone: "base", height: 0.5 },
            { text: "0\\r\\n\\r\\n", tone: "active", height: 0.6 },
            { text: prefix.slice(0, 12), tone: "active", height: 0.72, pulse: true },
          ],
        }),
        counters: counters({ Mode: mode.toUpperCase(), "Proxy reads": isClTe ? "Content-Length" : "Transfer-Encoding" }),
        lines: [0, 1],
        sent: 2,
        field: "Content-Length",
      },
      {
        title: "Backend splits stream early -> poisoned buffer",
        text: isClTe
          ? `Backend obeys Transfer-Encoding, stops at 0\\r\\n\\r\\n, and leaves "${prefix}" sitting in the TCP buffer as the start of the next request.`
          : `Backend obeys Content-Length: ${clVal}, reads only 4 bytes, and leaves "${prefix}" buffered on the shared socket.`,
        scene: draw({
          red: ["backend"],
          pulse: ["backend"],
          pkt: { id: "atk1", host: "backend", from: "proxy", text: `Left: ${prefix.slice(0, 10)}`, tone: "active" },
          slots: [
            { text: "Req 1 Done", tone: "done", height: 0.4 },
            { text: "Buffered:", tone: "active", height: 0.6 },
            { text: prefix.slice(0, 12), tone: "active", height: 0.78, pulse: true },
          ],
        }),
        counters: counters({ "Backend reads": isClTe ? "Transfer-Encoding" : "Content-Length", Leftover: prefix }),
        lines: [2, 3],
        sent: 2,
        field: "Body",
      },
      {
        title: "Next victim inherits smuggled request!",
        text: `Victim sends a normal GET /home with Cookie: sid=victim_secret. Backend prepends "${prefix}", running the attacker's prefix on the victim's request!`,
        scene: draw({
          red: ["backend", "victim"],
          pulse: ["backend"],
          pkt: { id: "atk2", host: "backend", from: "proxy", text: `${prefix.slice(0, 10)}!`, tone: "active" },
          slots: [
            { text: prefix.slice(0, 12), tone: "active", height: 0.72 },
            { text: "+ GET /home", tone: "active", height: 0.6 },
            { text: "sid=victim", tone: "active", height: 0.72, pulse: true },
          ],
        }),
        counters: counters({ Hijacked: "Victim request", Executed: prefix }),
        lines: [3],
        sent: 5,
        field: "Request line",
      },
    ],
  };
}

const mainScenario = buildScenario("cl-te", "GET /admin");

const extraIntroSteps: Step[] = [
  {
    title: "Shared keep-alive pipes multiplex users",
    text: "Front proxies keep persistent TCP connections open to backend servers for speed. Hundreds of users' HTTP/1.1 requests flow back-to-back down the same socket.",
    scene: draw({
      green: ["proxy", "backend"],
      pkt: { id: "i0", host: "backend", from: "proxy", text: "Req1 | Req2", tone: "done" },
      slots: [
        { text: "Req 1 (Alice)", tone: "done", height: 0.5 },
        { text: "Req 2 (Bob)", tone: "done", height: 0.5 },
        { text: "Same TCP Socket", tone: "base", height: 0.4 },
      ],
    }),
    counters: counters({ Transport: "TCP Keep-Alive", Framing: "Boundary critical" }),
    sent: 0,
  },
  {
    title: "HTTP/1.1 has two competing length headers",
    text: "HTTP/1.1 uses either Content-Length (exact byte count) or Transfer-Encoding: chunked (hex chunk lengths ending in 0\\r\\n\\r\\n). Sending both invites proxy-backend disagreement.",
    scene: draw({
      pkt: { id: "i1", host: "proxy", from: "attacker", text: "CL + TE", tone: "active" },
      slots: [
        { text: "Content-Length: 13", tone: "active", height: 0.6 },
        { text: "Transfer-Encoding", tone: "active", height: 0.6 },
        { text: "Which wins?", tone: "base", height: 0.5 },
      ],
    }),
    counters: counters({ Ambiguity: "CL vs TE", Rule: "RFC 9112 forbids" }),
    lines: [0, 1],
    sent: 1,
    field: "Content-Length",
  },
];

const extraClosingSteps: Step[] = [
  {
    title: "TE.CL and HTTP/2 downgrade smuggling",
    text: "In TE.CL, the proxy speaks chunked while the backend reads Content-Length. Worse, HTTP/2 frontends that translate binary frames into HTTP/1.1 text can smuggle via injected CRLFs in headers!",
    callout: { kind: "watch-out", text: "Never assume HTTP/2 at the edge stops smuggling if the backend connection still uses HTTP/1.1." },
    scene: draw({
      red: ["proxy", "backend"],
      pulse: ["proxy"],
      pkt: { id: "c0", host: "backend", from: "proxy", text: "H2 -> H1.1", tone: "active" },
      slots: [
        { text: "TE.CL Desync", tone: "active", height: 0.6 },
        { text: "H2.TE / H2.CL", tone: "active", height: 0.6 },
        { text: "CRLF in Header", tone: "active", height: 0.6 },
      ],
    }),
    counters: counters({ Variants: "CL.TE, TE.CL, H2", Cause: "H1.1 downgrade" }),
    sent: 5,
  },
  {
    title: "Fix 1: Reject ambiguous CL + TE requests",
    text: "Under RFC 9112, proxies must reject requests containing both Content-Length and Transfer-Encoding, duplicate CL headers, or obfuscated TE headers (like Transfer-Encoding: xchunked) with 400 Bad Request.",
    callout: { kind: "idea", text: "Always normalize headers strictly at the edge—never silently pick one header and forward both." },
    scene: draw({
      green: ["proxy", "backend"],
      pkt: { id: "c1", host: "proxy", from: "attacker", text: "400 Reject", tone: "done", lost: true },
      slots: [
        { text: "CL && TE -> 400", tone: "done", height: 0.5 },
        { text: "Dup CL -> 400", tone: "done", height: 0.5 },
        { text: "Bad TE -> 400", tone: "done", height: 0.5 },
      ],
    }),
    counters: counters({ Validation: "Strict RFC 9112", Response: "400 + close" }),
    lines: [4, 5],
    sent: 5,
  },
  {
    title: "Fix 2: HTTP/2 end-to-end removes ambiguity",
    text: "HTTP/2 uses binary length-prefixed DATA frames instead of text boundaries, eliminating CL.TE desyncs. When HTTP/1.1 backends remain, disable connection reuse or use a normalizing reverse proxy.",
    callout: { kind: "cost", text: "Disabling backend keep-alive adds TCP/TLS handshake latency; HTTP/2 end-to-end keeps pooling fast and safe." },
    scene: draw({
      green: ["proxy", "backend", "victim"],
      pkt: { id: "c2", host: "backend", from: "proxy", text: "H2 Binary Frame", tone: "done" },
      slots: [
        { text: "H2 Frame Length", tone: "done", height: 0.5 },
        { text: "No CL/TE Guess", tone: "done", height: 0.5 },
        { text: "Streams Isolated", tone: "done", height: 0.5 },
      ],
    }),
    counters: counters({ Protocol: "HTTP/2 e2e", Framing: "Binary frames" }),
    lines: [6, 7],
    sent: 5,
  },
  {
    title: "The whole idea",
    text: "Request smuggling happens when proxy and backend disagree on where one HTTP/1.1 message ends on a shared socket. Reject conflicting CL/TE headers, strip ambiguities, or speak HTTP/2 end-to-end.",
    scene: draw({
      green: ["victim", "proxy", "backend"],
      slots: [
        { text: "Reject CL+TE", tone: "done", height: 0.5 },
        { text: "Normalize Edge", tone: "done", height: 0.5 },
        { text: "HTTP/2 End-to-End", tone: "done", height: 0.5 },
      ],
    }),
    lines: [4, 5, 6, 7],
    sent: 5,
  },
];

const steps: Step[] = [...extraIntroSteps, ...mainScenario.steps, ...extraClosingSteps];

export const build: BuildSteps = (values) => {
  const mode = values.mode?.trim().toLowerCase() ?? "";
  const prefix = values.prefix?.trim() ?? "";
  if (mode !== "cl-te" && mode !== "te-cl" && mode !== "strict") {
    return { error: "Type cl-te, te-cl, or strict for the desync mode." };
  }
  if (!prefix) return { error: "Enter a smuggled request prefix, such as GET /admin." };
  if (prefix.length > 28) return { error: "Keep the smuggled prefix at 28 characters or fewer." };
  return buildScenario(mode, prefix);
};

export const lesson: Lesson = {
  subject: "security",
  slug: "http-request-smuggling",
  title: "HTTP Request Smuggling (CL.TE)",
  seoTitle: "HTTP Request Smuggling (CL.TE & TE.CL) Explained",
  description:
    "Watch proxy Content-Length and backend Transfer-Encoding desync on HTTP/1.1 keep-alive sockets, hijacking victim traffic, and how HTTP/2 stops it.",
  intro:
    "HTTP request smuggling exploits framing disagreements between a front-end proxy and a back-end server sharing a keep-alive TCP connection. When one parses Content-Length and the other parses Transfer-Encoding, leftover bytes poison the socket for the next victim.",
  code: [
    "// Proxy: trusts Content-Length",
    "len = int(req.headers['Content-Length'])",
    "// Backend: trusts Transfer-Encoding",
    "chunks = parseChunkedUntilZero(socket)",
    "// Fix: reject ambiguous framing",
    "if (hasCL && hasTE) return 400 + close;",
    "// Best: speak HTTP/2 end-to-end",
    "proxyToBackend(protocol = 'h2')",
  ],
  steps,
  exchange: mainScenario.exchange,
  input: [
    { name: "mode", label: "Mode: cl-te, te-cl, or strict", value: "cl-te" },
    { name: "prefix", label: "Smuggled prefix", value: "GET /admin" },
  ],
  questions: [
    {
      after: "Backend splits stream early -> poisoned buffer",
      ask: "In a CL.TE attack, what happens to bytes after the 0\\r\\n\\r\\n terminator?",
      options: [
        "The backend drops them because Content-Length already ended",
        "They remain in the backend's TCP buffer and become the prefix of the next request",
        "The client browser automatically cancels the socket",
      ],
      answer: 1,
      why: "Because the proxy forwarded all Content-Length bytes and the backend stopped at 0\\r\\n\\r\\n, the trailing bytes wait in the socket buffer.",
    },
    {
      after: "TE.CL and HTTP/2 downgrade smuggling",
      ask: "Why does HTTP/2 end-to-end eliminate classic CL.TE request smuggling?",
      options: [
        "HTTP/2 encrypts headers twice",
        "HTTP/2 uses explicit binary frame lengths and isolated streams instead of text boundaries",
        "HTTP/2 forbids POST bodies",
      ],
      answer: 1,
      why: "Binary length-prefixed frames leave no ambiguity between Content-Length and chunk terminators.",
    },
  ],
  notes: [
    {
      title: "Common header obfuscation tricks",
      list: [
        "Duplicate Content-Length headers with conflicting values.",
        "Obfuscated Transfer-Encoding like 'Transfer-Encoding: xchunked' or leading spaces/tabs.",
        "HTTP/2 pseudo-header or CRLF injection during H2-to-H1.1 downgrade.",
      ],
    },
    {
      title: "Nginx / Envoy hardening",
      paragraphs: [
        "Modern reverse proxies reject ambiguous CL+TE messages by default. Ensure backend pools use HTTP/2 (proxy_http_version / upstream TLS h2) or strip conflicting headers before forwarding.",
      ],
    },
    {
      title: "Real-world impact of desync",
      paragraphs: [
        "Request smuggling lets attackers bypass front-end WAF rules, poison web caches with malicious redirects, and capture other users' Authorization or Cookie headers by gluing victim requests onto a smuggled POST body.",
      ],
    },
  ],
  keywords: [
    "http request smuggling",
    "cl.te",
    "te.cl",
    "content-length",
    "transfer-encoding",
    "http desync",
    "http2 downgrade",
  ],
  related: [
    { path: "/networking/http", why: "How HTTP/1.1 framing and persistent connections work on the wire." },
    { path: "/security/waf-and-bypass-evasion", why: "How parser differences between edge WAFs and origins bypass inspection." },
    { path: "/system-design/api-gateway", why: "How edge gateways pool and terminate upstream traffic." },
  ],
};
