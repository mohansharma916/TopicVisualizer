import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, topology, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  client: [-9.5, 1.5],
  lb: [0, 1.5],
  srv: [9.5, 1.5],
};

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  active?: keyof typeof NODES;
  down?: boolean;
  pulse?: (keyof typeof NODES)[];
  pkt?: { host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ active, down = false, pulse = [], pkt, stack, extra = [] }: DrawOpts = {}): Scene {
  return topology(
    [
      { id: "client", piece: "phone", place: NODES.client, name: "client 198.51.100.77", tone: active === "client" ? "done" : undefined },
      { id: "lb", piece: "balancer", place: NODES.lb, name: "L4 NLB 10.0.0.5", tone: active === "lb" ? "done" : undefined, pulse: pulse.includes("lb") },
      {
        id: "srv",
        piece: "server",
        place: NODES.srv,
        name: "TLS server :443",
        tone: active === "srv" ? "done" : undefined,
        down,
        pulse: pulse.includes("srv"),
      },
    ],
    [
      ["client", "lb", { tone: "done", flow: 1 }],
      ["lb", "srv", { tone: down ? "active" : "done", flow: down ? 0 : 1 }],
    ],
    [
      ...(pkt ? [packetAt("pkt", pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
      ...(stack ? headerStack("pp", [-4.6, 11.5], stack) : []),
      ...extra,
    ],
  );
}

const steps: Step[] = [
  {
    title: "L4 load balancing hides the real client IP",
    text: "An L4 balancer forwards TCP to a backend using SNAT (src 10.0.0.5) so return traffic routes back through the balancer. The backend loses the true caller IP 198.51.100.77.",
    scene: draw({
      active: "lb",
      pkt: { host: "srv", from: "lb", text: "src 10.0.0.5!", tone: "active" },
      stack: [
        { label: "L2" },
        { label: "IP 10.0.0.5->srv", tone: "active" },
        { label: "TCP :443" },
        { label: "TLS ClientHello" },
      ],
    }),
    counters: counters({ "Real client": "198.51.100.77", "Server sees": "10.0.0.5" }),
  },
  {
    title: "Why X-Forwarded-For fails on TLS passthrough",
    text: "Unlike an L7 HTTP proxy, an L4 balancer has no TLS private key. The payload is encrypted TLS ciphertext, so the balancer cannot decrypt it to inject an X-Forwarded-For header.",
    callout: { kind: "watch-out", text: "Modifying bytes inside an encrypted TLS stream breaks the AEAD tag and terminates the handshake." },
    scene: draw({
      active: "lb",
      pkt: { host: "lb", from: "client", text: "encrypted TLS", tone: "active" },
      stack: [
        { label: "L2" },
        { label: "IP 10.0.0.5->srv" },
        { label: "TCP :443" },
        { label: "Encrypted TLS", tone: "active", height: 0.54 },
      ],
    }),
    counters: counters({ "Balancer mode": "L4 TCP passthrough", "Can read HTTP?": "No" }),
    lines: [0],
  },
  {
    title: "PROXY Protocol v1: one ASCII preamble line",
    text: "Right after completing the backend TCP handshake, the balancer writes one plain ASCII line before forwarding any TLS bytes: PROXY TCP4 198.51.100.77 203.0.113.10 51822 443\\r\\n.",
    callout: { kind: "idea", text: "PROXY Protocol sits inside the TCP byte stream, strictly once per connection before TLS." },
    scene: draw({
      active: "lb",
      pkt: { host: "srv", from: "lb", text: "PROXY TCP4...", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "IP 10.0.0.5" },
        { label: "TCP" },
        { label: "PROXY v1 (49B)", tone: "done", height: 0.58 },
        { label: "TLS ClientHello" },
      ],
    }),
    counters: counters({ Version: "v1 (ASCII)", Overhead: "49 bytes once" }),
    lines: [1, 2],
  },
  {
    title: "PROXY Protocol v2: compact binary header",
    text: "High-throughput proxies prefer v2: a fixed 12-byte magic signature followed by version/command (0x21), address family (0x11 TCP4), length (12 bytes), and raw binary IPs and ports.",
    scene: draw({
      active: "lb",
      extra: wordRow("v2", [-4.6, 11.5], [
        { text: "12B Magic Sig", tone: "muted" },
        { text: "0x21 LOCAL/PROXY", tone: "done" },
        { text: "0x11 TCP4", tone: "done" },
        { text: "Len: 12", tone: "base" },
        { text: "Src/Dst IP+Port", tone: "active" },
      ]),
    }),
    counters: counters({ Version: "v2 (binary)", Total: "28 bytes (IPv4)" }),
    lines: [3],
  },
  {
    title: "Backend strips preamble before TLS parsing",
    text: "Configured with proxy_protocol, Nginx or Envoy reads the 28-byte v2 preamble first, stores 198.51.100.77:51822 as remote_addr, and passes the next byte (0x16 TLS Handshake) directly to TLS.",
    scene: draw({
      active: "srv",
      pkt: { host: "srv", from: "lb", text: "198.51.100.77 ok", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "IP 10.0.0.5" },
        { label: "TCP" },
        { label: "PPv2 (consumed)", tone: "muted", height: 0.25 },
        { label: "TLS ClientHello", tone: "done", height: 0.54 },
      ],
    }),
    counters: counters({ "Parsed client": "198.51.100.77:51822", "TLS status": "Valid" }),
    lines: [4, 5],
  },
  {
    title: "Protocol mismatch crashes the TLS handshake",
    text: "If the balancer sends PROXY v1 to a server that does not expect it, OpenSSL reads 'PR' (0x5052) where TLS expects record type 0x16, rejects the connection, and returns an alert.",
    callout: { kind: "watch-out", text: "Both sides must agree: enabling PROXY protocol on one end only breaks every connection." },
    scene: draw({
      down: true,
      pulse: ["srv"],
      pkt: { host: "srv", from: "lb", text: "0x5052 != 0x16", lost: true },
      stack: [
        { label: "TCP" },
        { label: "PROXY TCP4...", tone: "active", height: 0.58 },
        { label: "TLS parser FAIL!", tone: "active" },
      ],
    }),
    counters: counters({ Expected: "0x16 (TLS)", Got: "0x50 ('P')", Result: "Handshake fail" }),
    lines: [6],
  },
  {
    title: "Security risk: spoofed headers on open ports",
    text: "Because PROXY protocol is unauthenticated plain bytes at the start of TCP, anyone who bypasses the balancer and connects directly to backend :443 can prepend a fake client IP.",
    callout: { kind: "cost", text: "Always firewall backend PROXY-protocol ports so only the load balancer's private IP can reach them." },
    scene: draw({
      pulse: ["srv"],
      pkt: { host: "srv", from: "lb", text: "ACL: 10.0.0.5 only", tone: "active" },
      stack: [
        { label: "FW: allow 10.0.0.5", tone: "done" },
        { label: "PROXY v2", tone: "base" },
        { label: "TLS", tone: "base" },
      ],
    }),
    counters: counters({ Mitigation: "Strict LB IP ACL" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Prepend a tiny L4 metadata header (PROXY v1 text or v2 binary) right before the application stream so L4 balancers preserve real client IPs without breaking end-to-end TLS.",
    scene: draw({
      active: "srv",
      pkt: { host: "srv", from: "lb", text: "198.51.100.77", tone: "done" },
      stack: [
        { label: "L2" },
        { label: "IP" },
        { label: "TCP" },
        { label: "PROXY v2", tone: "done", height: 0.54 },
        { label: "TLS Payload", tone: "done" },
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const ver = values.version.trim().toLowerCase();
  if (ver !== "v1" && ver !== "v2") {
    return { error: "Version must be v1 or v2." };
  }
  const clientIp = values.clientIp.trim();
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(clientIp) || clientIp.split(".").some((n) => Number(n) > 255)) {
    return { error: "Enter a valid IPv4 address such as 198.51.100.77." };
  }
  const enabled = values.enabled.trim().toLowerCase();
  if (enabled !== "yes" && enabled !== "no") {
    return { error: "Backend enabled must be yes or no." };
  }
  const isOk = enabled === "yes";
  const label = ver === "v1" ? "PROXY v1 (ASCII)" : "PROXY v2 (28B)";

  return {
    steps: [
      {
        title: `L4 balancer prepends ${label}`,
        text: `Balancer accepts ${clientIp}, opens backend TCP from 10.0.0.5, and writes the ${ver} preamble carrying ${clientIp} before any TLS bytes.`,
        scene: draw({
          active: "lb",
          pkt: { host: "srv", from: "lb", text: `${ver}: ${clientIp}`, tone: "done" },
          stack: [
            { label: "L2" },
            { label: "IP 10.0.0.5" },
            { label: "TCP" },
            { label, tone: "done", height: 0.56 },
            { label: "TLS ClientHello" },
          ],
        }),
        counters: counters({ Format: ver.toUpperCase(), "Encoded IP": clientIp }),
        lines: ver === "v1" ? [1, 2] : [3],
      },
      {
        title: isOk ? `Backend recovers ${clientIp}` : "Mismatch breaks TLS handshake",
        text: isOk
          ? `Server parses ${ver} first, logs real client ${clientIp}, and passes clean TLS ClientHello bytes to the TLS engine.`
          : `Server has proxy_protocol disabled, so its TLS parser chokes on the ${ver} header bytes and drops the connection.`,
        scene: draw({
          active: isOk ? "srv" : undefined,
          down: !isOk,
          pulse: isOk ? [] : ["srv"],
          pkt: { host: "srv", from: "lb", text: isOk ? `ok: ${clientIp}` : "TLS fail!", tone: isOk ? "done" : "active", lost: !isOk },
          stack: isOk
            ? [
                { label: "TCP" },
                { label: `${ver} parsed`, tone: "muted", height: 0.25 },
                { label: "TLS ok", tone: "done", height: 0.54 },
              ]
            : [
                { label: "TCP" },
                { label, tone: "active", height: 0.56 },
                { label: "TLS FAIL", tone: "active" },
              ],
        }),
        counters: counters({ Result: isOk ? `Logged ${clientIp}` : "TLS handshake error" }),
        lines: isOk ? [4, 5] : [6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "proxy-protocol",
  title: "PROXY Protocol Preserving Client IP",
  seoTitle: "PROXY Protocol v1 & v2: Preserve Client IP Behind L4 LBs",
  description:
    "See how HAProxy PROXY Protocol v1 and v2 prepend a compact L4 metadata header before TLS payloads so L4 balancers preserve real client IPs.",
  intro:
    "Layer-4 load balancers forward encrypted TLS streams without decrypting them, so they cannot insert HTTP headers like X-Forwarded-For. PROXY Protocol solves this by prepending a tiny metadata preamble (text in v1, binary in v2) once at the start of the TCP stream.",
  code: [
    "l4_lb: cannot inject XFF inside encrypted TLS",
    "on backend_tcp_open:",
    "  v1: write 'PROXY TCP4 <src> <dst> <sp> <dp>\\r\\n'",
    "  v2: write 12B_sig + ver_cmd + fam + len + addrs",
    "backend: parse PROXY header before first TLS read",
    "  set remote_addr = parsed_src_ip; start TLS()",
    "mismatch: TLS reads 'PROXY' as bad record -> fail",
    "security: restrict PROXY port to LB subnet only",
  ],
  steps,
  input: [
    { name: "version", label: "Header format: v1 or v2", value: "v2" },
    { name: "clientIp", label: "Client IPv4 address", value: "198.51.100.77" },
    { name: "enabled", label: "Backend proxy_protocol enabled: yes or no", value: "yes" },
  ],
  questions: [
    {
      after: "Why X-Forwarded-For fails on TLS passthrough",
      ask: "Why cannot an L4 load balancer use X-Forwarded-For when doing TLS passthrough?",
      options: [
        "TCP packets have no space for HTTP headers",
        "The HTTP request is encrypted inside TLS, and the L4 balancer does not hold the TLS private key",
        "X-Forwarded-For only works over UDP",
      ],
      answer: 1,
      why: "Without decrypting TLS, the balancer sees opaque ciphertext and cannot safely insert an HTTP header inside it.",
    },
    {
      after: "Protocol mismatch crashes the TLS handshake",
      ask: "What happens if an L4 balancer sends PROXY Protocol bytes to a backend expecting raw TLS?",
      options: [
        "The backend silently ignores the extra bytes",
        "The TLS parser reads the PROXY preamble as an invalid TLS record and aborts the handshake",
        "The client automatically strips the header",
      ],
      answer: 1,
      why: "PROXY bytes sit at byte 0 of the TCP payload; an unconfigured TLS server tries to decode them as a TLS record header and fails.",
    },
  ],
  notes: [
    {
      title: "PROXY v1 vs PROXY v2",
      list: [
        "v1 is human-readable ASCII ending in CRLF (easy to debug in tcpdump, up to 107 bytes).",
        "v2 uses a 12-byte binary signature and fixed binary structs (faster to parse, supports Unix sockets, TLVs like AWS PrivateLink vpce-id, and health-check LOCAL commands).",
      ],
    },
    {
      title: "One header per TCP connection",
      paragraphs: [
        "Unlike X-Forwarded-For, which is repeated on every HTTP request, PROXY Protocol is sent exactly once right after the TCP three-way handshake, making it ideal for HTTP/2, gRPC, SMTP, SSH, and databases.",
      ],
    },
    {
      title: "Zero trust on open ports",
      paragraphs: [
        "Never expose a PROXY-Protocol-enabled port directly to the public internet; anyone could forge a PROXY line claiming 127.0.0.1. Enforce strict security groups or iptables rules allowing only your load balancer IPs.",
      ],
    },
  ],
  keywords: [
    "PROXY protocol",
    "PROXY protocol v2",
    "TLS passthrough",
    "L4 load balancer",
    "client IP preservation",
    "HAProxy",
    "NLB",
  ],
  related: [
    { path: "/networking/forward-vs-reverse-proxy", why: "Compare L4 PROXY Protocol with L7 X-Forwarded-For headers." },
    { path: "/networking/tls", why: "See the exact TLS ClientHello bytes that immediately follow the PROXY header." },
    { path: "/system-design/load-balancing", why: "Explore L4 vs L7 load balancing architectures and tradeoffs." },
  ],
};
