import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, ruleTable, topology, type Place } from "../networking";

const CLIENT: Place = [-7.5, 2.2];
const SERVER: Place = [7.5, 2.2];
const STACK_ORIGIN: [number, number] = [-4.6, 11.5];

function topoWithStack(
  layers: { label: string; tone?: "base" | "active" | "done" | "muted"; height?: number }[],
  pkt?: { id: string; text: string; tone?: "base" | "active" | "done" | "muted" },
  linkTone: "base" | "active" | "done" = "base",
): Scene {
  return topology(
    [
      { id: "client", piece: "phone", place: CLIENT, name: "browser" },
      { id: "server", piece: "server", place: SERVER, name: "web server" },
    ],
    [["client", "server", { tone: linkTone, flow: 1 }]],
    [
      ...headerStack("h2", STACK_ORIGIN, layers),
      ...(pkt ? [packetAt(pkt.id, "server", "client", leftOf(SERVER, 0, 1.3), pkt.text, { tone: pkt.tone })] : []),
    ],
  );
}

const hpackTable = ruleTable("hpack", [-4.2, 11.5], [
  { id: "hdr", cells: ["Index", "Table", "Header Name", "Value"], tone: "muted" },
  { id: "s2", cells: ["2", "Static", ":method", "GET"], tone: "done" },
  { id: "s7", cells: ["7", "Static", ":scheme", "https"], tone: "done" },
  { id: "d62", cells: ["62", "Dynamic", "authorization", "Bearer..."], tone: "active" },
]);

const steps: Step[] = [
  {
    title: "HTTP/1.1 repeats bulky ASCII headers",
    text: "In HTTP/1.1, every request sends 500+ bytes of plain-text headers (User-Agent, Cookies, Accept) and waits sequentially, forcing browsers to juggle 6 separate TCP sockets.",
    scene: topoWithStack(
      [
        { label: "GET /a.css", tone: "active" },
        { label: "Host:...", tone: "active" },
        { label: "Cookie:...", tone: "active" },
        { label: "UA: 200B", tone: "active" },
      ],
      { id: "h1", text: "6 sockets", tone: "active" },
      "active",
    ),
    counters: counters({ Protocol: "HTTP/1.1", "Headers/req": "~550 B", Sockets: 6 }),
  },
  {
    title: "HTTP/2 wraps payloads in 9-byte frames",
    text: "After sending the 24-byte PRI connection preface, HTTP/2 splits every exchange into binary frames with a fixed 9-byte header: 24-bit Length, 8-bit Type, 8-bit Flags, and 31-bit Stream ID.",
    callout: { kind: "idea", text: "Binary framing removes whitespace parsing ambiguity and lets receivers jump straight by Length." },
    scene: {
      entities: headerStack("frame", [-4.8, 11.5], [
        { label: "Len 24b", tone: "done" },
        { label: "Type 8b", tone: "done" },
        { label: "Flags 8b", tone: "base" },
        { label: "Stream 31b", tone: "active" },
        { label: "Payload", tone: "base" },
      ]),
    },
    counters: counters({ "Frame header": "9 bytes", "Max payload": "16 KB default" }),
    lines: [0, 1],
  },
  {
    title: "Odd and even Stream IDs share one TCP pipe",
    text: "Client-initiated requests use odd Stream IDs (1, 3, 5) while server pushes use even IDs (2, 4). HEADERS and DATA frames from streams 1, 3, and 5 interleave over a single TLS/TCP socket.",
    scene: topoWithStack(
      [
        { label: "HDR s=1", tone: "done" },
        { label: "HDR s=3", tone: "base" },
        { label: "DATA s=1", tone: "done" },
        { label: "DATA s=3", tone: "base" },
        { label: "END s=1", tone: "done" },
      ],
      { id: "mux", text: "s=1,3,5", tone: "done" },
      "done",
    ),
    counters: counters({ TCP: "1 connection", "Client IDs": "1, 3, 5...", "Server IDs": "2, 4, 6..." }),
    lines: [2, 3],
  },
  {
    title: "HPACK Static Table turns headers into 1 byte",
    text: "HTTP/2 ships a 61-entry Static Table of common headers: index 2 means ':method: GET', index 7 means ':scheme: https', and index 8 means ':status: 200'. One byte replaces dozens of ASCII characters.",
    scene: { entities: hpackTable },
    counters: counters({ "Static entries": "1 to 61", ":method GET": "1 byte (idx 2)" }),
    lines: [4],
  },
  {
    title: "Dynamic Table & Huffman cut bloat by 85%",
    text: "Custom headers like Authorization or Cookie are inserted into a connection-scoped FIFO Dynamic Table (indices 62+) and literal strings are Huffman-encoded, shrinking 550 B requests to ~30 B.",
    callout: { kind: "idea", text: "Unlike gzip over raw headers, HPACK avoids the CRIME TLS side-channel attack." },
    scene: topoWithStack(
      [
        { label: "Idx 2 (GET)", tone: "done" },
        { label: "Idx 7 (https)", tone: "done" },
        { label: "Idx 62 (Auth)", tone: "done" },
        { label: "Huff path", tone: "base" },
      ],
      { id: "hpack-go", text: "32 B HDR", tone: "done" },
      "done",
    ),
    counters: counters({ "Raw header": "550 B", "HPACK size": "32 B", Saved: "94%" }),
    lines: [4, 5],
  },
  {
    title: "WINDOW_UPDATE guards per-stream buffers",
    text: "Every stream starts with a 65,535-byte flow-control window alongside the connection-wide window. Receivers send WINDOW_UPDATE frames per Stream ID so one huge download never starves small API calls.",
    scene: topoWithStack(
      [
        { label: "DATA s=1", tone: "base" },
        { label: "WIN_UPD s=1", tone: "done" },
        { label: "DATA s=3", tone: "done" },
        { label: "SETTINGS", tone: "muted" },
      ],
      { id: "win", text: "64 KB win", tone: "done" },
      "done",
    ),
    counters: counters({ "Init window": "65,535 B", Granularity: "Stream + Conn" }),
    lines: [6],
  },
  {
    title: "Costs: TCP HoL blocking and HPACK coupling",
    text: "Because all HTTP/2 frames ride one TCP byte stream, one dropped packet stalls every stream—and HPACK's shared dynamic table requires strict in-order decoding. Meanwhile, Server Push saw low adoption and was dropped from browsers.",
    callout: { kind: "cost", text: "HTTP/2 fixed application HoL blocking but hit a transport wall in TCP—motivating HTTP/3." },
    scene: topoWithStack(
      [
        { label: "LOST s=1", tone: "active" },
        { label: "WAIT s=3", tone: "active" },
        { label: "WAIT s=5", tone: "active" },
        { label: "HPACK wait", tone: "muted" },
      ],
      { id: "hol", text: "TCP stall", tone: "active" },
      "active",
    ),
    counters: counters({ "1 pkt loss": "All streams stall", "Server Push": "Deprecated" }),
  },
  {
    title: "The whole idea",
    text: "HTTP/2 replaces 6 text-heavy TCP connections with 1 socket carrying 9-byte binary frames across odd/even Stream IDs, compressing headers with HPACK's static and dynamic tables.",
    scene: topoWithStack(
      [
        { label: "9B Frame", tone: "done" },
        { label: "Mux Streams", tone: "done" },
        { label: "HPACK", tone: "done" },
        { label: "Flow Ctrl", tone: "done" },
      ],
      { id: "end", text: "1 socket", tone: "done" },
      "done",
    ),
    counters: counters({ Sockets: 1, Framing: "Binary 9B", Compression: "HPACK" }),
  },
];

export const build: BuildSteps = (values) => {
  const streams = readNumber(values.streams, "Concurrent streams", 1, 16);
  const requests = readNumber(values.requests, "Total requests", 2, 100);
  const headerBytes = readNumber(values.headerBytes, "Raw header bytes per request", 100, 2000);
  if (typeof streams === "string") return { error: streams };
  if (typeof requests === "string") return { error: requests };
  if (typeof headerBytes === "string") return { error: headerBytes };

  const h1Total = requests * headerBytes;
  const firstCompressed = Math.round(headerBytes * 0.45);
  const cachedCompressed = Math.max(18, Math.round(headerBytes * 0.08));
  const h2Total = firstCompressed + (requests - 1) * cachedCompressed + requests * 9;
  const savedPct = Math.round(((h1Total - h2Total) / h1Total) * 100);

  return {
    steps: [
      {
        title: `HTTP/1.1 sends ${h1Total} B of repeated headers`,
        text: `Over ${requests} requests, HTTP/1.1 repeats ${headerBytes} B of ASCII headers each time (${h1Total} B total) and needs up to ${Math.min(6, streams)} TCP sockets.`,
        scene: topoWithStack(
          [
            { label: `${requests}x ${headerBytes}B`, tone: "active" },
            { label: "No dyn tbl", tone: "active" },
            { label: `${Math.min(6, streams)} sockets`, tone: "muted" },
          ],
          { id: "bh1", text: `${h1Total} B`, tone: "active" },
          "active",
        ),
        counters: counters({ "HTTP/1.1 hdrs": `${h1Total} B`, Sockets: Math.min(6, streams) }),
      },
      {
        title: `HTTP/2 + HPACK shrinks headers by ${savedPct}%`,
        text: `Across ${streams} interleaved streams on 1 socket, HPACK caches dynamic headers after request 1 (${cachedCompressed} B each + 9 B frame), cutting header bytes to ${h2Total} B.`,
        scene: topoWithStack(
          [
            { label: `${streams} streams`, tone: "done" },
            { label: `Req1 ${firstCompressed}B`, tone: "base" },
            { label: `Next ${cachedCompressed}B`, tone: "done" },
            { label: `Total ${h2Total}B`, tone: "done" },
          ],
          { id: "bh2", text: `${h2Total} B`, tone: "done" },
          "done",
        ),
        counters: counters({ "HTTP/2 hdrs": `${h2Total} B`, Saved: `${savedPct}%`, Sockets: 1 }),
        lines: [2, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "http-2-multiplexing",
  title: "HTTP/2 Frames, Streams & HPACK",
  seoTitle: "HTTP/2 Explained: Binary Frames, Streams & HPACK",
  description:
    "See how HTTP/2 multiplexes binary HEADERS and DATA frames over one TCP socket and compresses repetitive headers using HPACK tables.",
  intro:
    "HTTP/1.1 forced browsers to open six TCP connections and resend hundreds of bytes of identical text headers on every asset. HTTP/2 moves to a single connection with 9-byte binary frames, independent bidirectional Stream IDs, and stateful HPACK header compression.",
  code: [
    "send('PRI * HTTP/2.0\\r\\n\\r\\nSM\\r\\n\\r\\n')",
    "frame = { len:24b, type, flags, streamId:31b }",
    "stream_id = odd_for_client(1,3,5) // 1 socket",
    "interleave(HEADERS(1), HEADERS(3), DATA(1))",
    "hpack_encode(hdr): static(1..61) | dyn(62+)",
    "hpack_huffman(literal_str) // ~30% smaller",
    "send(WINDOW_UPDATE, streamId, increment)",
  ],
  steps,
  input: [
    { name: "streams", label: "Concurrent streams (1 to 16)", value: "4" },
    { name: "requests", label: "Total requests (2 to 100)", value: "12" },
    { name: "headerBytes", label: "Raw header bytes (100 to 2000)", value: "550" },
  ],
  questions: [
    {
      after: "Odd and even Stream IDs share one TCP pipe",
      ask: "How do HTTP/2 endpoints tell client-initiated requests apart from server-initiated streams on one socket?",
      options: [
        "Client-initiated streams use odd Stream IDs (1, 3, 5) while server-initiated streams use even IDs (2, 4, 6)",
        "Client frames are encrypted with a different TLS key than server frames",
        "Client frames always set Length to 0",
      ],
      answer: 0,
      why: "Stream ID parity prevents ID collisions without extra round trips: clients allocate odd IDs and servers allocate even IDs.",
    },
    {
      after: "Dynamic Table & Huffman cut bloat by 85%",
      ask: "Why did HTTP/2 invent HPACK instead of simply running gzip over HTTP headers?",
      options: [
        "Streaming gzip across secrets and user input leaks cookies via CRIME compression length side-channels",
        "Gzip cannot compress ASCII text strings",
        "TCP strips gzip payloads in routers",
      ],
      answer: 0,
      why: "HPACK uses static/dynamic header indexing and fixed Huffman codes so attackers cannot probe secret tokens byte-by-byte via ciphertext size.",
    },
  ],
  notes: [
    {
      title: "Core HTTP/2 frame types",
      list: [
        "HEADERS (0x1) & CONTINUATION (0x9): carry HPACK-compressed header blocks; END_STREAM flag closes half the stream.",
        "DATA (0x0): carries request or response body chunks subject to flow-control windows.",
        "SETTINGS (0x4) & WINDOW_UPDATE (0x8): negotiate max concurrent streams and replenish per-stream byte credit.",
        "RST_STREAM (0x3) & GOAWAY (0x7): cancel one stream cleanly or drain the whole connection.",
      ],
    },
    {
      title: "Why Server Push faded away",
      paragraphs: [
        "HTTP/2 Server Push (PUSH_PROMISE on even Stream IDs) often wasted bandwidth pushing assets the browser already cached. Modern browsers removed Server Push in favor of 103 Early Hints and preload links.",
      ],
    },
    {
      title: "TCP_NODELAY matters for multiplexing",
      paragraphs: [
        "Because small interleaved HEADERS and WINDOW_UPDATE frames must go out promptly, HTTP/2 servers enable TCP_NODELAY so Nagle's algorithm never delays tiny control frames.",
      ],
    },
  ],
  keywords: ["http/2", "http2", "hpack", "multiplexing", "binary frames", "stream id", "window_update", "header compression"],
  related: [
    { path: "/networking/head-of-line-blocking", why: "See why TCP packet loss stalls all multiplexed HTTP/2 streams." },
    { path: "/networking/http-3-over-quic", why: "Watch HTTP/3 move to QUIC and replace HPACK with QPACK." },
    { path: "/networking/nagle-and-delayed-ack", why: "Learn why multiplexed frames require TCP_NODELAY." },
  ],
};
