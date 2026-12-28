import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, type Place } from "../networking";

const NODES: Record<string, Place> = {
  phone: [-8.5, 4],
  wifi: [-0.6, 1.4],
  cell: [0.6, 8.2],
  edge: [8.5, 4],
};

type PathPkt = {
  id: string;
  host: keyof typeof NODES;
  from: keyof typeof NODES;
  place: Place;
  text: string;
  tone?: Tone;
  lost?: boolean;
};

type DrawOpts = {
  wifiDown?: boolean;
  cellDown?: boolean;
  wifiTone?: Tone;
  cellTone?: Tone;
  wifiFlow?: number;
  cellFlow?: number;
  quicTunnel?: boolean;
  pulse?: ("wifi" | "cell" | "phone")[];
  packets?: PathPkt[];
  extra?: Entity[];
};

function draw({
  wifiDown = false,
  cellDown = false,
  wifiTone,
  cellTone,
  wifiFlow,
  cellFlow,
  quicTunnel = true,
  pulse = [],
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const wTone: Tone = wifiDown ? "muted" : wifiTone ?? (wifiFlow ? "done" : "base");
  const cTone: Tone = cellDown ? "muted" : cellTone ?? (cellFlow ? "done" : "base");

  return topology(
    [
      { id: "phone", piece: "phone", place: NODES.phone, name: "phone", pulse: pulse.includes("phone") },
      {
        id: "wifi",
        piece: "router",
        place: NODES.wifi,
        name: wifiDown ? "Wi-Fi lost" : "Wi-Fi AP",
        down: wifiDown,
        pulse: pulse.includes("wifi"),
        tone: wTone === "active" ? "active" : undefined,
      },
      {
        id: "cell",
        piece: "gate",
        place: NODES.cell,
        name: cellDown ? "5G lost" : "5G tower",
        down: cellDown,
        pulse: pulse.includes("cell"),
        tone: cTone === "active" ? "active" : undefined,
      },
      { id: "edge", piece: "server", place: NODES.edge, name: "HTTP/3 edge" },
    ],
    [
      ["phone", "wifi", { tone: wTone, flow: wifiDown ? undefined : wifiFlow }],
      ["wifi", "edge", { tone: wTone, flow: wifiDown ? undefined : wifiFlow }],
      ["phone", "cell", { tone: cTone, flow: cellDown ? undefined : cellFlow }],
      ["cell", "edge", { tone: cTone, flow: cellDown ? undefined : cellFlow }],
      ...(quicTunnel
        ? [
            [
              "phone",
              "edge",
              { dashed: true, tone: (wifiDown && cellDown ? "active" : "done") as Tone },
            ] as ["phone", "edge", { dashed: true; tone: Tone }],
          ]
        : []),
    ],
    [
      ...packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, lost: p.lost, size: 0.72 })),
      ...extra,
    ],
  );
}

const steps: Step[] = [
  {
    title: "HTTP/2 hits a wall on TCP + TLS",
    text: "HTTP/2 sits atop TLS 1.3 atop TCP atop IP. That stack needs 2–3 RTTs before the first byte moves, stalls all streams on 1 dropped packet, and dies whenever your IP changes.",
    scene: {
      entities: headerStack("h2stack", [-4.6, 11.5], [
        { label: "IP", tone: "base" },
        { label: "TCP (HoL)", tone: "active" },
        { label: "TLS 1.3", tone: "base" },
        { label: "HTTP/2", tone: "active" },
      ]),
    },
    counters: counters({ Stack: "TCP + TLS + H2", Setup: "2+ RTTs", Roaming: "Breaks" }),
  },
  {
    title: "HTTP/3 swaps TCP+TLS for UDP+QUIC",
    text: "HTTP/3 replaces TCP+TLS with QUIC over UDP port 443. TLS 1.3 lives inside QUIC itself, giving 1-RTT setup, per-stream loss isolation, and Connection ID migration.",
    callout: { kind: "idea", text: "HTTP/3 keeps the same HTTP semantics (GET, status codes, headers) over a new transport stack." },
    scene: {
      entities: headerStack("h3stack", [-4.6, 11.5], [
        { label: "IP", tone: "base" },
        { label: "UDP 443", tone: "done" },
        { label: "QUIC (TLS)", tone: "done" },
        { label: "HTTP/3", tone: "done" },
      ]),
    },
    counters: counters({ Stack: "UDP + QUIC + H3", Setup: "1 RTT / 0-RTT", Roaming: "Seamless" }),
    lines: [0, 1],
  },
  {
    title: "Alt-Svc and DNS HTTPS upgrade clients",
    text: "How does a browser discover HTTP/3? Either an HTTPS DNS record advertises alpn=h3 up front, or an HTTP/2 response returns header 'Alt-Svc: h3=\":443\"' so the next load uses QUIC.",
    scene: draw({
      quicTunnel: false,
      wifiFlow: 1,
      cellTone: "muted",
      packets: [{ id: "altsvc", host: "phone", from: "wifi", place: leftOf(NODES.phone, 0, -4.6), text: "Alt-Svc h3", tone: "done" }],
    }),
    counters: counters({ Discovery: "Alt-Svc / DNS HTTPS", Port: "UDP 443" }),
    lines: [2],
  },
  {
    title: "QPACK avoids cross-stream HPACK stalls",
    text: "HPACK on HTTP/2 breaks if streams arrive out of order. HTTP/3 uses QPACK: dedicated unidirectional encoder (0x02) and decoder (0x03) streams track confirmed dynamic entries so requests never block on missing packets.",
    callout: { kind: "idea", text: "If a dynamic entry isn't acknowledged yet, QPACK can fall back to inline literals instead of stalling." },
    scene: draw({
      wifiFlow: 1,
      cellTone: "muted",
      packets: [
        { id: "qenc", host: "wifi", from: "phone", place: leftOf(NODES.wifi), text: "QPACK enc", tone: "done" },
        { id: "h3req", host: "edge", from: "wifi", place: leftOf(NODES.edge), text: "H3 HEADERS", tone: "done" },
      ],
    }),
    counters: counters({ Compression: "QPACK", "Enc/Dec": "Uni streams", "Cross-stream stall": "None" }),
    lines: [3, 4],
  },
  {
    title: "Control and request streams run separately",
    text: "HTTP/3 opens one unidirectional control stream (0x00) for SETTINGS and GOAWAY, while each HTTP request/response runs in its own bidirectional QUIC stream (0, 4, 8...) with HEADERS and DATA frames.",
    scene: draw({
      wifiFlow: 1,
      cellTone: "muted",
      packets: [
        { id: "ctrl", host: "wifi", from: "phone", place: leftOf(NODES.wifi), text: "SETTINGS", tone: "base" },
        { id: "req0", host: "edge", from: "wifi", place: leftOf(NODES.edge), text: "Stream 0+4", tone: "done" },
      ],
    }),
    counters: counters({ Control: "Uni 0x00", Requests: "Bidi 0, 4, 8", "Packet drop": "1 stream waits" }),
    lines: [4],
  },
  {
    title: "Wi-Fi drops: HTTP/3 migrates seamlessly to 5G",
    text: "As your phone leaves Wi-Fi for 5G, its IP changes—but QUIC keeps Destination CID 0x9f12c401. After a quick PATH_CHALLENGE on 5G, active HTTP/3 streams and QPACK state resume without re-handshaking.",
    callout: { kind: "idea", text: "Unlike MPTCP, HTTP/3 migration needs no special OS kernel options on routers—just UDP." },
    scene: draw({
      wifiDown: true,
      cellFlow: 2,
      pulse: ["wifi"],
      packets: [
        { id: "mig", host: "cell", from: "phone", place: leftOf(NODES.cell), text: "CID + PATH_CHK", tone: "done" },
        { id: "res", host: "edge", from: "cell", place: leftOf(NODES.edge), text: "H3 stream ok", tone: "done" },
      ],
    }),
    counters: counters({ "Wi-Fi": "DOWN", "5G": "Migrated", CID: "Unchanged" }),
    lines: [5, 6],
  },
  {
    title: "Costs: UDP blocking and Happy Eyeballs",
    text: "Enterprise firewalls sometimes block UDP 443, so browsers race HTTP/3 over UDP against HTTP/2 over TCP (Happy Eyeballs) and fall back in ~200 ms. User-space QUIC also uses more CPU than kernel TCP.",
    callout: { kind: "cost", text: "Expect higher edge CPU per Gbps unless servers use GSO/GRO UDP batching." },
    scene: draw({
      wifiTone: "active",
      cellTone: "base",
      pulse: ["wifi"],
      packets: [
        { id: "blk", host: "wifi", from: "phone", place: leftOf(NODES.wifi), text: "UDP drop", lost: true },
        { id: "h2fb", host: "cell", from: "phone", place: leftOf(NODES.cell), text: "H2 fallback", tone: "base" },
      ],
    }),
    counters: counters({ "UDP blocked": "Happy Eyeballs", Fallback: "HTTP/2 TCP" }),
  },
  {
    title: "The whole idea",
    text: "HTTP/3 runs on UDP + QUIC instead of TCP + TLS, cutting handshake latency, replacing HPACK with out-of-order-safe QPACK, and migrating live downloads seamlessly from Wi-Fi to 5G.",
    scene: draw({ wifiFlow: 1, cellFlow: 1 }),
    counters: counters({ Transport: "QUIC/UDP", Headers: "QPACK", Mobility: "CID migration" }),
  },
];

export const build: BuildSteps = (values) => {
  const rttMs = readNumber(values.rttMs, "Base RTT in ms", 10, 300);
  const lossPct = readNumber(values.lossPct, "Packet loss %", 0, 15);
  const migrate = readNumber(values.migrate, "Simulate Wi-Fi drop (1 = yes, 0 = no)", 0, 1);
  if (typeof rttMs === "string") return { error: rttMs };
  if (typeof lossPct === "string") return { error: lossPct };
  if (typeof migrate === "string") return { error: migrate };

  const h2SetupMs = rttMs * 2;
  const h3SetupMs = rttMs;
  const willDrop = migrate === 1;

  return {
    steps: [
      {
        title: `HTTP/2 setup (${h2SetupMs} ms) vs HTTP/3 (${h3SetupMs} ms)`,
        text: `At ${rttMs} ms RTT and ${lossPct}% loss, HTTP/2 waits ${h2SetupMs} ms for TCP+TLS and stalls all streams on loss. HTTP/3 finishes QUIC+TLS in ${h3SetupMs} ms and isolates lost streams.`,
        scene: draw({
          wifiFlow: 1,
          cellTone: "muted",
          packets: [{ id: "bh3", host: "edge", from: "wifi", place: leftOf(NODES.edge), text: `${h3SetupMs}ms H3`, tone: "done" }],
        }),
        counters: counters({ "HTTP/2 setup": `${h2SetupMs} ms`, "HTTP/3 setup": `${h3SetupMs} ms`, Loss: `${lossPct}%` }),
        lines: [0, 1],
      },
      {
        title: willDrop ? "Wi-Fi drops: HTTP/3 migrates to 5G" : "Wi-Fi stays steady: HTTP/3 streams flow",
        text: willDrop
          ? "When Wi-Fi drops, HTTP/2 over TCP must tear down and redo 2 RTTs on 5G. HTTP/3 keeps its Connection ID and migrates streams onto 5G seamlessly."
          : "On a stable Wi-Fi path, HTTP/3 keeps QPACK and all multiplexed streams running over one UDP socket.",
        scene: draw({
          wifiDown: willDrop,
          wifiFlow: willDrop ? undefined : 1,
          cellFlow: willDrop ? 2 : undefined,
          cellTone: willDrop ? "done" : "muted",
          pulse: willDrop ? ["wifi"] : [],
          packets: [
            {
              id: "bmig",
              host: willDrop ? "cell" : "wifi",
              from: "phone",
              place: leftOf(willDrop ? NODES.cell : NODES.wifi),
              text: willDrop ? "CID -> 5G" : "H3 stream",
              tone: "done",
            },
          ],
        }),
        counters: counters({ "Wi-Fi": willDrop ? "DOWN" : "UP", "H3 connection": "Alive" }),
        lines: willDrop ? [5, 6] : [4],
      },
    ],
  };
};

type H3State = { tick: number; activePath: "wifi" | "5g"; migrations: number };

export const live: Live<H3State> = {
  machines: [
    { id: "wifi", name: "Wi-Fi AP" },
    { id: "cell", name: "5G tower" },
  ],
  every: 1,
  start: { tick: 0, activePath: "wifi", migrations: 0 },
  next(state, [wifiUp, cellUp]) {
    const tick = state.tick + 1;
    const nextPath: "wifi" | "5g" = wifiUp ? "wifi" : cellUp ? "5g" : state.activePath;
    const migrated = (wifiUp || cellUp) && nextPath !== state.activePath ? 1 : 0;
    return { tick, activePath: nextPath, migrations: state.migrations + migrated };
  },
  show(state, [wifiUp, cellUp]) {
    if (!wifiUp && !cellUp) {
      return {
        title: "No radio link: HTTP/3 holds QUIC state",
        text: "Both Wi-Fi and 5G are offline. HTTP/3 retains its Connection ID and QPACK tables while waiting for a path.",
        scene: draw({ wifiDown: true, cellDown: true, pulse: ["phone"] }),
        counters: counters({ "Wi-Fi": "DOWN", "5G": "DOWN", Migrations: state.migrations }),
        lines: [5],
      };
    }
    const useWifi = wifiUp;
    const host = useWifi ? "wifi" : "cell";
    const label = useWifi ? "Wi-Fi" : "5G";
    return {
      title: `HTTP/3 active on ${label} (CID 0x9f12c401)`,
      text: `Streams and QPACK frames flow over ${label}. Toggle Wi-Fi off to trigger instant Connection ID migration to 5G.`,
      scene: draw({
        wifiDown: !wifiUp,
        cellDown: !cellUp,
        wifiFlow: useWifi ? 1 : undefined,
        cellFlow: !useWifi ? 2 : undefined,
        pulse: !wifiUp ? ["wifi"] : !cellUp ? ["cell"] : [],
        packets: [
          {
            id: useWifi ? "lw" : "lc",
            host,
            from: "phone",
            place: leftOf(NODES[host]),
            text: useWifi ? "H3 Wi-Fi" : "PATH_CHK",
            tone: "done",
          },
        ],
      }),
      counters: counters({ Path: label, Migrations: state.migrations, Status: "Connected" }),
      lines: useWifi ? [4] : [5, 6],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "http-3-over-quic",
  title: "HTTP/3 Over QUIC & QPACK",
  seoTitle: "HTTP/3 Explained: QUIC Transport, QPACK & Roaming",
  description:
    "See how HTTP/3 moves from TCP+TLS+HTTP/2 to UDP+QUIC, uses QPACK to avoid header blocking, and migrates seamlessly from Wi-Fi to 5G.",
  intro:
    "Even with HTTP/2 multiplexing, TCP's single ordered byte stream forces every asset to freeze on one dropped packet and breaks connections whenever your IP changes. HTTP/3 rebuilds the web on top of QUIC and UDP, pairing 1-RTT encrypted handshakes with QPACK compression and instant Wi-Fi-to-5G migration.",
  code: [
    "// HTTP/2: IP -> TCP -> TLS 1.3 -> HTTP/2",
    "// HTTP/3: IP -> UDP 443 -> QUIC(TLS) -> H3",
    "discover('Alt-Svc: h3=\":443\"' | DNS_HTTPS)",
    "qpack_sync(uni_stream=0x02_enc, 0x03_dec)",
    "send_http3(stream=0, HEADERS + DATA)",
    "on_wifi_drop(): switch_ip(5G_IP, same_dcid)",
    "send(PATH_CHALLENGE) -> resume_h3_streams()",
  ],
  steps,
  live: true,
  input: [
    { name: "rttMs", label: "Network RTT in ms (10 to 300)", value: "40" },
    { name: "lossPct", label: "Packet loss % (0 to 15)", value: "2" },
    { name: "migrate", label: "Simulate Wi-Fi drop (1 = yes, 0 = no)", value: "1" },
  ],
  questions: [
    {
      after: "QPACK avoids cross-stream HPACK stalls",
      ask: "Why couldn't HTTP/3 reuse HTTP/2's HPACK algorithm directly?",
      options: [
        "HPACK requires strict global ordering across all requests, which would reintroduce cross-stream HoL blocking in QUIC",
        "HPACK only works with HTTP/1.1 plain text headers",
        "QUIC forbids dynamic tables larger than 4 bytes",
      ],
      answer: 0,
      why: "QUIC streams can arrive out of order across each other; QPACK uses unidirectional encoder/decoder streams and avoids referencing unacknowledged entries when blocking isn't allowed.",
    },
    {
      after: "Wi-Fi drops: HTTP/3 migrates seamlessly to 5G",
      ask: "Why does an HTTP/3 download survive switching from Wi-Fi to 5G without repeating the TLS handshake?",
      options: [
        "QUIC identifies the session by its Connection ID and validates the new 5G IP via PATH_CHALLENGE",
        "The CDN edge server assigns your Wi-Fi IP to your 5G carrier",
        "UDP automatically tunnels through the home router forever",
      ],
      answer: 0,
      why: "QUIC binds state to the Connection ID rather than the IP/port tuple, allowing seamless migration after path validation.",
    },
  ],
  notes: [
    {
      title: "Key differences between HTTP/2 and HTTP/3",
      list: [
        "Transport: TCP + TLS 1.3 (HTTP/2) vs UDP + QUIC with embedded TLS 1.3 (HTTP/3).",
        "Header compression: stateful single-order HPACK (HTTP/2) vs out-of-order-safe QPACK (HTTP/3).",
        "Flow control: HTTP/2 handles stream windows itself; HTTP/3 delegates stream and connection flow control directly to QUIC.",
      ],
    },
    {
      title: "Unidirectional vs bidirectional HTTP/3 streams",
      paragraphs: [
        "HTTP/3 reserves unidirectional streams for control messages (0x00), QPACK encoder updates (0x02), and QPACK decoder acknowledgments (0x03), while client HTTP requests open bidirectional QUIC streams.",
      ],
    },
    {
      title: "Why Happy Eyeballs v2/v3 is essential",
      paragraphs: [
        "Because roughly 3–5% of enterprise or hotel networks block outbound UDP port 443, browsers race a QUIC/HTTP/3 attempt with a short-delayed TCP/HTTP/2 fallback so users never wait on a black-holed UDP port.",
      ],
    },
  ],
  keywords: ["http/3", "http3", "quic", "qpack", "alt-svc", "udp 443", "connection migration", "happy eyeballs"],
  related: [
    { path: "/networking/quic-protocol", why: "Inspect QUIC's handshake, Stream IDs, and Connection IDs byte by byte." },
    { path: "/networking/http-2-multiplexing", why: "Compare HTTP/2's binary frames and HPACK against HTTP/3 and QPACK." },
    { path: "/networking/head-of-line-blocking", why: "See how QUIC eliminates TCP cross-stream head-of-line blocking." },
  ],
};
