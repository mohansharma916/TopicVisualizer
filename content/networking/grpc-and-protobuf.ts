import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, wordRow, type Place } from "../networking";

const CLIENT: Place = [-7.5, 2.5];
const GATEWAY: Place = [0, 2.5];
const SERVER: Place = [7.5, 2.5];

type LayerSpec = { label: string; tone?: "base" | "active" | "done" | "muted"; height?: number };

function draw(
  {
    activeNode,
    pkt,
    stack,
    extra = [],
  }: {
    activeNode?: "client" | "gateway" | "server";
    pkt?: { host: "client" | "gateway" | "server"; from: "client" | "gateway" | "server"; text: string; tone?: "active" | "done" };
    stack?: LayerSpec[];
    extra?: Entity[];
  } = {},
): Scene {
  const toneOf = (id: string) => (activeNode === id ? "done" : undefined);
  return topology(
    [
      { id: "client", piece: "phone", place: CLIENT, name: "gRPC Client", tone: toneOf("client") },
      { id: "gateway", piece: "router", place: GATEWAY, name: "HTTP/2 Pipe", tone: toneOf("gateway") },
      { id: "server", piece: "server", place: SERVER, name: "UserService", tone: toneOf("server") },
    ],
    [
      ["client", "gateway", { tone: "done", flow: 1 }],
      ["gateway", "server", { tone: "done", flow: 1 }],
    ],
    [
      ...(pkt ? [packetAt("pkt", pkt.host, pkt.from, leftOf(pkt.host === "client" ? CLIENT : pkt.host === "gateway" ? GATEWAY : SERVER), pkt.text, { tone: pkt.tone, size: 0.72 })] : []),
      ...(stack ? headerStack("grpc", [-4.5, 11.5], stack) : []),
      ...extra,
    ],
  );
}

/** Encodes a non-negative integer as Protobuf Base-128 Varint hex bytes. */
function encodeVarintHex(n: number): string {
  const out: string[] = [];
  let v = n;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v > 0) byte |= 0x80;
    out.push(byte.toString(16).padStart(2, "0"));
  } while (v > 0);
  return out.join(" ");
}

const steps: Step[] = [
  {
    title: "JSON repeats keys on every microservice call",
    text: "Sending {\"id\":1042,\"ok\":true} in JSON ships 20+ ASCII bytes of field names on every RPC, while HTTP/1.1 forces separate sockets to avoid head-of-line stalls.",
    scene: draw({
      activeNode: "client",
      pkt: { host: "gateway", from: "client", text: "JSON 22B", tone: "active" },
      stack: [
        { label: "L2" },
        { label: "IP" },
        { label: "TCP" },
        { label: "HTTP/1.1" },
        { label: "JSON 22B", tone: "active", height: 0.54 },
      ],
    }),
    counters: counters({ Format: "JSON text", Payload: "22 bytes" }),
  },
  {
    title: "Protobuf packs field tags into 1 byte",
    text: "Protobuf removes field names. A tag byte encodes (field_num << 3) | wire_type: field 1 varint is 0x08. Value 1042 encodes as 7-bit varint chunks 0x92 0x08—5 bytes total!",
    callout: { kind: "idea", text: "In Base-128 varints, MSB=1 means another byte follows; MSB=0 ends the integer." },
    scene: draw({
      activeNode: "client",
      extra: wordRow("pb", [-4.5, 11.5], [
        { text: "08 (f1,varint)", tone: "done" },
        { text: "92 08 (1042)", tone: "active" },
        { text: "10 (f2,varint)", tone: "done" },
        { text: "01 (true)" },
      ]),
    }),
    lines: [0, 1],
    counters: counters({ "Tag f1": "0x08", "1042 varint": "92 08", Total: "5 bytes" }),
  },
  {
    title: "5-byte gRPC Length-Prefixed Message frame",
    text: "gRPC wraps the 5-byte Protobuf blob inside a 5-byte frame prefix: 1 byte Compressed-Flag (0x00 = raw) + 4-byte big-endian Length (00 00 00 05), carried inside HTTP/2 DATA.",
    scene: draw({
      activeNode: "gateway",
      pkt: { host: "gateway", from: "client", text: "10 B frame", tone: "done" },
      stack: [
        { label: "HTTP/2 DATA", tone: "done" },
        { label: "Flag 00 (1B)" },
        { label: "Len 5 (4B)", tone: "active" },
        { label: "Proto (5B)", tone: "done", height: 0.56 },
      ],
    }),
    lines: [2],
    counters: counters({ Prefix: "1B flag + 4B len", Proto: "5 bytes" }),
  },
  {
    title: "Unary RPC on HTTP/2 HEADERS + DATA",
    text: "A unary call opens HTTP/2 Stream 1 with HEADERS (POST /UserSvc/GetUser, application/grpc), sends one DATA frame with END_STREAM=1, and receives HEADERS, DATA, plus trailing HEADERS (grpc-status: 0).",
    scene: draw({
      activeNode: "server",
      pkt: { host: "server", from: "gateway", text: "Stream 1", tone: "done" },
      stack: [
        { label: "HEADERS :path", tone: "done" },
        { label: "DATA (ES=1)", tone: "active" },
        { label: "Resp DATA", tone: "done" },
        { label: "Trailers 0", tone: "done" },
      ],
    }),
    lines: [3, 4],
    counters: counters({ Pattern: "Unary (1->1)", "HTTP/2 stream": "Stream 1" }),
  },
  {
    title: "Server streaming: 1 request, N DATA frames",
    text: "For WatchPrices, the client sends one DATA frame with END_STREAM=1, while the server keeps the stream half-open and pushes multiple length-prefixed DATA frames before ending with trailers.",
    callout: { kind: "idea", text: "gRPC supports all four streaming modes on a single multiplexed HTTP/2 TCP connection." },
    scene: draw({
      activeNode: "server",
      pkt: { host: "client", from: "gateway", text: "Tick #3", tone: "done" },
      stack: [
        { label: "Req (ES=1)" },
        { label: "Tick #1", tone: "done" },
        { label: "Tick #2", tone: "done" },
        { label: "Tick #3", tone: "active", height: 0.56 },
        { label: "Trailers 0" },
      ],
    }),
    lines: [5],
    counters: counters({ Pattern: "Server stream", "Request ES": "1", "Server ES": "0 -> 1" }),
  },
  {
    title: "Client and bidirectional streaming",
    text: "Client streaming sends many upload DATA frames before setting END_STREAM=1 for one summary reply. Bidirectional streaming lets both sides transmit independent DATA frames simultaneously on one stream.",
    scene: draw({
      activeNode: "gateway",
      pkt: { host: "server", from: "gateway", text: "Bidi Stream", tone: "done" },
      stack: [
        { label: "Up #1", tone: "done" },
        { label: "Down #1", tone: "active" },
        { label: "Up #2", tone: "done" },
        { label: "Down #2", tone: "active" },
        { label: "Trailers 0" },
      ],
    }),
    lines: [6],
    counters: counters({ Pattern: "Bidi stream", Concurrency: "Full-duplex H2" }),
  },
  {
    title: "Schema evolution & TCP head-of-line risk",
    text: "Unknown field tags are safely skipped using their wire type (0=varint, 2=length-delimited), provided tag numbers are never reused. Because HTTP/2 shares one TCP socket, packet loss stalls all gRPC streams.",
    callout: { kind: "watch-out", text: "Never change a field number or reuse a deleted tag—old clients will decode corrupted types." },
    scene: draw({
      activeNode: "gateway",
      pkt: { host: "gateway", from: "client", text: "Skip tag 99", tone: "active" },
      stack: [
        { label: "H2 Stream 3" },
        { label: "Tag 99 (skip)", tone: "active" },
        { label: "TCP HoL risk", tone: "active", height: 0.56 },
      ],
    }),
    lines: [7],
    counters: counters({ "Unknown tag": "Skip via wireType", Transport: "1 TCP conn" }),
  },
  {
    title: "The whole idea",
    text: "gRPC pairs compact binary Protobuf tag/varint encoding with HTTP/2 multiplexed framing (HEADERS, 5-byte length-prefixed DATA, and grpc-status trailers) to support unary, server, client, and bidirectional RPC streams.",
    scene: draw({
      stack: [
        { label: "TCP + TLS" },
        { label: "HTTP/2" },
        { label: "5B gRPC Frame", tone: "done" },
        { label: "Protobuf", tone: "done", height: 0.56 },
      ],
    }),
    lines: [0, 2, 4],
    counters: counters({ Encoding: "Protobuf binary", Framing: "HTTP/2 + 5B prefix" }),
  },
];

export const build: BuildSteps = (values) => {
  const fieldNum = readNumber(values.fieldNum, "Field number", 1, 15);
  if (typeof fieldNum === "string") return { error: fieldNum };
  const val = readNumber(values.val, "Integer value", 0, 16383);
  if (typeof val === "string") return { error: val };

  const tagHex = ((fieldNum << 3) | 0).toString(16).padStart(2, "0");
  const valHex = encodeVarintHex(val);
  const protoBytes = 1 + valHex.split(" ").length;
  const lenHex = protoBytes.toString(16).padStart(8, "0").replace(/(..)/g, "$1 ").trim();

  return {
    steps: [
      {
        title: `Encode field #${fieldNum} = ${val} as Protobuf`,
        text: `Tag (${fieldNum} << 3) | 0 becomes 0x${tagHex}. Value ${val} encodes in Base-128 varint as ${valHex}, totaling ${protoBytes} compact binary bytes.`,
        scene: draw({
          activeNode: "client",
          extra: wordRow("pb", [-4.5, 11.5], [
            { text: `0x${tagHex} (f${fieldNum})`, tone: "done" },
            { text: `${valHex} (${val})`, tone: "active" },
          ]),
        }),
        lines: [0, 1],
        counters: counters({ Tag: `0x${tagHex}`, Varint: valHex, "Proto size": `${protoBytes} B` }),
      },
      {
        title: `Wrap in 5-byte gRPC frame (${protoBytes + 5} B)`,
        text: `gRPC prepends Compressed=00 and big-endian Length=${lenHex} ahead of the ${protoBytes}-byte Protobuf payload inside an HTTP/2 DATA frame.`,
        scene: draw({
          activeNode: "server",
          pkt: { host: "server", from: "gateway", text: `${protoBytes + 5} B RPC`, tone: "done" },
          stack: [
            { label: "HTTP/2 DATA", tone: "done" },
            { label: "Flag 00" },
            { label: `Len ${protoBytes}B`, tone: "active" },
            { label: `Proto ${protoBytes}B`, tone: "done", height: 0.56 },
          ],
        }),
        lines: [2, 3, 4],
        counters: counters({ "Wire total": `${protoBytes + 5} bytes`, Status: "grpc-status: 0" }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "grpc-and-protobuf",
  title: "gRPC, Protobuf & HTTP/2 Streaming",
  seoTitle: "gRPC & Protobuf Explained: Binary Wire Tags & HTTP/2 Streams",
  description:
    "See how Protobuf encodes field tags and varints into compact bytes and how gRPC frames unary, server, client, and bidirectional streams over HTTP/2.",
  intro:
    "gRPC replaces verbose JSON-over-HTTP/1.1 with compact binary Protocol Buffers running over multiplexed HTTP/2 streams. Each message uses numeric field tags and a 5-byte length-prefixed frame, enabling unary and full-duplex streaming RPCs.",
  code: [
    "tag = (field_number << 3) | wire_type",
    "encode integers as 7-bit Base-128 varints",
    "frame = [compressed:1B][length:4B][protobuf]",
    "send H2 HEADERS (:path, content-type: grpc)",
    "unary: 1 req DATA(ES=1) -> 1 resp + trailers",
    "server stream: 1 req(ES=1) -> N DATA frames",
    "bidi stream: client & server stream DATA",
    "unknown tag: skip bytes using wire_type",
  ],
  steps,
  input: [
    { name: "fieldNum", label: "Protobuf field number (1-15)", value: "1" },
    { name: "val", label: "Integer value (0-16383)", value: "1042" },
  ],
  questions: [
    {
      after: "Protobuf packs field tags into 1 byte",
      ask: "What does the tag byte 0x08 tell a Protobuf decoder?",
      options: [
        "Field name is 8 characters long",
        "Field number 1 with wire type 0 (varint)",
        "The message uses gzip compression",
      ],
      answer: 1,
      why: "0x08 in binary is 00001_000: upper bits give field number 1, lower 3 bits give wire type 0 (varint).",
    },
    {
      after: "Server streaming: 1 request, N DATA frames",
      ask: "How does gRPC signal the final RPC outcome (like OK or DEADLINE_EXCEEDED) after streaming DATA frames?",
      options: [
        "In a trailing HTTP/2 HEADERS frame containing grpc-status",
        "By sending a TCP RST packet",
        "Inside the first byte of the next HTTP/1.1 GET",
      ],
      answer: 0,
      why: "Because HTTP status 200 is sent before streaming begins, errors or success codes arrive at the end inside HTTP/2 trailers.",
    },
  ],
  notes: [
    {
      title: "Protobuf Wire Types",
      list: [
        "0 (Varint): int32, int64, uint32, bool, enum (small numbers take 1 byte)",
        "1 (64-bit) & 5 (32-bit): fixed64, double, fixed32, float",
        "2 (Length-delimited): string, bytes, embedded messages, packed repeated fields",
      ],
    },
    {
      title: "Why gRPC Needs Trailers",
      paragraphs: [
        "An HTTP/2 response sends initial :status 200 HEADERS before generating streamed frames. If the server crashes mid-stream, it cannot change :status 200 retroactively, so it closes the stream with a trailing HEADERS frame carrying grpc-status and grpc-message.",
      ],
    },
    {
      title: "Browsers vs Backend Services",
      paragraphs: [
        "Browser fetch APIs do not expose raw HTTP/2 trailers directly, so browser clients typically talk to a proxy (Envoy or grpc-web) that translates HTTP/1.1 or HTTP/2 frames into standard backend gRPC.",
      ],
    },
  ],
  keywords: ["gRPC", "Protobuf", "Protocol Buffers", "HTTP/2", "varint", "bidirectional streaming", "wire format", "trailers"],
  related: [
    { path: "/networking/http-2-multiplexing", why: "Understand the HTTP/2 stream IDs, HPACK headers, and DATA frames gRPC builds on." },
    { path: "/networking/head-of-line-blocking", why: "See why one dropped TCP packet pauses all multiplexed gRPC streams on an HTTP/2 socket." },
    { path: "/system-design/api-gateway", why: "Learn how gateways translate external REST/JSON or grpc-web traffic into internal gRPC." },
  ],
};
