import type { BuildSteps, Field, Layer, Lesson, Packet } from "@/lib/lesson";
import { counters } from "../kit";
import { connection, phoneToServer, story } from "../network";
import { bytes, http, textToHex } from "../packets";

const HOST = "chat.example";
const WS_KEY = "dGhlIHNhbXBsZSBub25jZQ==";
const WS_ACCEPT = "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=";

const f = (name: string, hex: string, value: string, note?: string): Field =>
  note ? { name, hex, value, note } : { name, hex, value };

/** Builds a WebSocket binary frame layer (RFC 6455) with optional 4-byte XOR masking. */
function wsFrame(opcode: number, payloadHex: string, maskHex?: string, fin = true): Layer {
  const opNames: Record<number, string> = {
    0x1: "0x1, Text frame",
    0x2: "0x2, Binary frame",
    0x8: "0x8, Close",
    0x9: "0x9, Ping",
    0xa: "0xA, Pong",
  };
  const byte0 = (fin ? 0x80 : 0x00) | opcode;
  const len = payloadHex.length / 2;
  const byte1 = (maskHex ? 0x80 : 0x00) | len;
  let wireHex = payloadHex;
  if (maskHex) {
    const m = maskHex.match(/../g)!.map((b) => parseInt(b, 16));
    const p = (payloadHex.match(/../g) ?? []).map((b) => parseInt(b, 16));
    wireHex = p.map((b, i) => bytes(b ^ m[i % 4], 1)).join("");
  }
  return {
    name: "WebSocket Frame",
    fields: [
      f("FIN and Opcode", bytes(byte0, 1), `${fin ? "FIN=1, " : ""}${opNames[opcode] ?? `0x${opcode.toString(16)}`}`, "FIN=1 means this is the final fragment of the message."),
      f("Mask and Length", bytes(byte1, 1), `${maskHex ? "Masked" : "Unmasked"}, ${len} bytes`, "Client-to-server frames MUST set Mask=1; server frames leave Mask=0."),
      ...(maskHex ? [f("Masking-Key", maskHex, `0x${maskHex}`, "Random 32-bit XOR key protecting intermediate proxies from cache poisoning.")] : []),
      ...(wireHex ? [f("Payload", wireHex, maskHex ? `XOR-masked (${len} B)` : `Raw (${len} B)`)] : []),
    ],
  };
}

function run(msg = "hi!", maskKey = "37fa213d", custom = false) {
  const { step, steps, exchange } = story(phoneToServer);
  const next = connection(443);
  let at = 0;

  const sendHttp = (from: "phone" | "server", short: string, first: string, headers: Record<string, string>, body = ""): Packet => {
    const pkt: Packet = {
      from,
      to: from === "phone" ? "server" : "phone",
      at,
      short,
      info: first.replace(" HTTP/1.1", "").replace("HTTP/1.1 ", ""),
      layers: next(from, [http(first, headers, body)]),
    };
    at += 35;
    return pkt;
  };

  const sendWs = (from: "phone" | "server", short: string, info: string, opcode: number, payloadHex: string, maskHex?: string): Packet => {
    const pkt: Packet = {
      from,
      to: from === "phone" ? "server" : "phone",
      at,
      short,
      info,
      layers: next(from, [wsFrame(opcode, payloadHex, maskHex)]),
    };
    at += 25;
    return pkt;
  };

  if (!custom) {
    step({
      title: "Polling wastes headers on empty replies",
      text: "Repeated HTTP polling sends 400+ bytes of headers every second just to hear “204 No Content”. Real-time chat and market tickers need instant server push without reopening requests.",
      active: "phone",
      counters: counters({ Protocol: "HTTP/1.1 poll", Overhead: "~400 B / req" }),
    });
  }

  step(
    {
      title: custom ? `Upgrade and send “${msg}”` : "Client requests HTTP 101 Upgrade",
      text: "The browser sends a standard HTTP/1.1 GET with Upgrade: websocket, Connection: Upgrade, and a random 16-byte Sec-WebSocket-Key encoded in Base64.",
      field: "Upgrade",
      lines: [0, 1],
      counters: counters({ Method: "GET /chat", Key: "16 B nonce" }),
    },
    sendHttp("phone", "UPG", "GET /chat HTTP/1.1", {
      Host: HOST,
      Upgrade: "websocket",
      Connection: "Upgrade",
      "Sec-WebSocket-Key": WS_KEY,
      "Sec-WebSocket-Version": "13",
    }),
  );

  step(
    {
      title: "Server answers 101 Switching Protocols",
      text: "The server appends the RFC 6455 GUID to the key, hashes with SHA-1, and returns HTTP/1.1 101 Switching Protocols. HTTP stops here; the TCP socket stays open for binary frames.",
      callout: { kind: "idea", text: "101 Switching Protocols reuses the existing TCP/TLS handshake with zero extra round trips." },
      field: "Status line",
      lines: [2, 3],
      counters: counters({ Status: "101 Switch", Socket: "Persistent TCP" }),
    },
    sendHttp("server", "101", "HTTP/1.1 101 Switching Protocols", {
      Upgrade: "websocket",
      Connection: "Upgrade",
      "Sec-WebSocket-Accept": WS_ACCEPT,
    }),
  );

  const payloadHex = textToHex(msg);
  step(
    {
      title: "Client frame adds 4-byte XOR mask",
      text: `Sending “${msg}” (${msg.length} B) uses a 2-byte frame header (0x81 = FIN + Text, Mask=1, Len=${msg.length}) plus a 4-byte Masking-Key (${maskKey}). Only 6 bytes of overhead!`,
      callout: { kind: "watch-out", text: "Client frames MUST mask payload bytes so proxies never misread frame data as HTTP requests." },
      field: "Masking-Key",
      lines: [4, 5],
      counters: counters({ Frame: `6 B + ${msg.length} B`, Mask: maskKey }),
    },
    sendWs("phone", "TXT", `Text frame "${msg}" (masked)`, 0x1, payloadHex, maskKey),
  );

  if (!custom) {
    step(
      {
        title: "True full-duplex server push",
        text: "Without waiting for a request, the server pushes an unmasked frame (0x81 0x05 “hello”, only 2 bytes of framing). Both sides can send frames concurrently over the same TCP connection.",
        field: "Mask and Length",
        lines: [5, 6],
        counters: counters({ "Server header": "2 bytes", Direction: "Full-duplex" }),
      },
      sendWs("server", "PUSH", 'Server push "hello" (2 B hdr)', 0x1, textToHex("hello")),
      sendWs("phone", "ACK!", 'Client sends "ok" at same time', 0x1, textToHex("ok"), "9a1204fe"),
    );

    step(
      {
        title: "Ping/Pong keepalive checks the path",
        text: "Idle NAT routers silently drop quiet TCP mappings after 30–120 seconds. Either endpoint sends Opcode 0x9 (Ping) and expects Opcode 0xA (Pong) with the same payload.",
        field: "FIN and Opcode",
        lines: [7],
        counters: counters({ Ping: "Opcode 0x9", Pong: "Opcode 0xA" }),
      },
      sendWs("phone", "PING", "Ping (0x89)", 0x9, textToHex("ka")),
      sendWs("server", "PONG", "Pong (0x8A)", 0xa, textToHex("ka")),
    );

    step(
      {
        title: "Graceful Close handshake (Opcode 0x8)",
        text: "When closing, the client sends Opcode 0x8 with status 1000 (0x03e8, normal closure). The server echoes a Close frame before TCP sends FIN.",
        callout: { kind: "cost", text: "One WebSocket keeps a stateful TCP socket open per user, increasing server memory." },
        field: "FIN and Opcode",
        lines: [8],
        counters: counters({ Close: "Opcode 0x8", Code: "1000 (normal)" }),
      },
      sendWs("phone", "CLS", "Close 1000 (0x88)", 0x8, "03e8", "11223344"),
      sendWs("server", "CLS", "Close 1000 ack", 0x8, "03e8"),
    );

    step({
      title: "The whole idea",
      text: "WebSockets upgrade an HTTP/1.1 connection via 101 Switching Protocols into a persistent, full-duplex binary frame channel with 2-to-6-byte headers, XOR client masking, and Ping/Pong keepalives.",
      quiet: true,
      lines: [0, 3, 6],
      counters: counters({ Handshake: "HTTP 101", "Min header": "2 bytes" }),
    });
  } else {
    step(
      {
        title: "Server replies unmasked",
        text: `The server unmasks “${msg}” and pushes back an unmasked echo frame (Mask=0, Len=${msg.length}), saving 4 bytes of header overhead.`,
        field: "Mask and Length",
        lines: [5, 6],
        counters: counters({ "Client hdr": "6 bytes", "Server hdr": "2 bytes" }),
      },
      sendWs("server", "ECHO", `Echo "${msg}" (2 B hdr)`, 0x1, payloadHex),
    );
  }

  return { steps, exchange };
}

export const build: BuildSteps = (values) => {
  const msg = (values.message ?? "").trim();
  if (!/^[ -~]{2,14}$/.test(msg)) return { error: "Message must be 2 to 14 ASCII characters." };
  const maskKey = (values.maskHex ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(maskKey)) return { error: "Mask key must be 8 hex digits (e.g. 37fa213d)." };
  return run(msg, maskKey, true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "websockets",
  title: "WebSockets Full-Duplex Framing",
  seoTitle: "WebSockets Explained: HTTP 101 Upgrade & Binary Framing",
  description:
    "Watch HTTP 101 Switching Protocols upgrade TCP into a full-duplex WebSocket frame channel with XOR client masking, Ping/Pong, and Close.",
  intro:
    "WebSockets give browsers and servers a true two-way pipe over one TCP connection. After a single HTTP/1.1 101 Switching Protocols upgrade, both sides exchange compact binary frames as small as 2 bytes without repeating HTTP headers.",
  code: [
    "client: GET /chat + Upgrade: websocket",
    "client: Sec-WebSocket-Key: <16B base64>",
    "server: 101 Switching Protocols",
    "server: Sec-WebSocket-Accept: sha1(key+GUID)",
    "client -> server: FIN|Opcode, Mask=1, Key4B, XOR",
    "server -> client: FIN|Opcode, Mask=0, Payload",
    "both send frames independently (full-duplex)",
    "idle check: Ping (0x9) <-> Pong (0xA)",
    "shutdown: Close (0x8) + 1000 -> TCP FIN",
  ],
  ...run(),
  input: [
    { name: "message", label: "Text message (2-14 ASCII chars)", value: "hi!" },
    { name: "maskHex", label: "4-byte XOR mask key (8 hex)", value: "37fa213d" },
  ],
  questions: [
    {
      after: "Client frame adds 4-byte XOR mask",
      ask: "Why must client-to-server WebSocket frames XOR-mask their payload with a random 4-byte key?",
      options: [
        "To encrypt the frame instead of using TLS",
        "To stop broken HTTP proxies from confusing frame bytes with HTTP requests",
        "To compress UTF-8 strings by 50%",
      ],
      answer: 1,
      why: "Random XOR masking prevents attackers from crafting WebSocket payloads that trick intermediary HTTP caches into poisoning responses.",
    },
    {
      after: "Ping/Pong keepalive checks the path",
      ask: "What happens at the HTTP layer after the server replies 101 Switching Protocols?",
      options: [
        "Every WebSocket message still carries HTTP headers",
        "HTTP framing stops and the raw TCP/TLS socket carries RFC 6455 frames",
        "The server closes TCP and opens UDP port 80",
      ],
      answer: 1,
      why: "The 101 response hands the open TCP socket directly to the WebSocket framing layer for lightweight binary or text frames.",
    },
  ],
  notes: [
    {
      title: "WebSocket Frame Opcodes",
      list: [
        "0x0 Continuation frame (for multi-frame fragmented messages where FIN=0)",
        "0x1 UTF-8 Text frame; 0x2 Binary frame",
        "0x8 Connection Close (carries optional 2-byte status like 1000 or 1001)",
        "0x9 Ping and 0xA Pong control frames for liveness",
      ],
    },
    {
      title: "Extended Payload Lengths",
      paragraphs: [
        "If the 7-bit length field is 0–125, that byte is the exact payload size. Value 126 means the next 2 bytes hold a 16-bit length (up to 65,535 bytes); value 127 means the next 8 bytes hold a 64-bit length.",
      ],
    },
    {
      title: "Scaling Tradeoffs vs HTTP",
      paragraphs: [
        "Because WebSockets pin long-lived stateful TCP connections to backend servers, load balancers must support sticky or L4 pass-through connections and graceful drain during deploys, unlike stateless HTTP requests.",
      ],
    },
  ],
  keywords: ["WebSockets", "ws", "wss", "101 Switching Protocols", "RFC 6455", "full-duplex", "masking key", "Ping Pong"],
  related: [
    { path: "/networking/http", why: "Review the HTTP/1.1 request and header syntax used during the initial 101 upgrade." },
    { path: "/networking/server-sent-events", why: "Compare full-duplex WebSockets with simpler server-to-browser SSE over HTTP." },
    { path: "/networking/tcp", why: "Understand the underlying reliable byte stream that WebSocket frames share." },
  ],
};
