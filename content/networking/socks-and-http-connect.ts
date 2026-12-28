import type { BuildSteps, Layer, Lesson, Packet } from "@/lib/lesson";
import { counters } from "../kit";
import { PHONE, SERVER, story, type Network } from "../network";
import { bytes, http, tcpPacket, textToHex, tls } from "../packets";
import { recording } from "../tls-recording";

const PROXY_IP = "192.168.1.2";

const proxyNet: Network = {
  hosts: [
    { id: "phone", name: "client", piece: "phone", place: [-9.5, 4] },
    { id: "proxy", name: "proxy (:1080 / :3128)", piece: "gate", place: [0, 4] },
    { id: "server", name: "origin (:443)", piece: "server", place: [9.5, 4] },
  ],
  lines: [
    ["phone", "proxy"],
    ["proxy", "server"],
  ],
};

type Hop = "phone" | "proxy" | "server";

function socksGreetingLayer(): Layer {
  return {
    name: "SOCKS5",
    fields: [
      { name: "Version", hex: "05", value: "5 (SOCKS5)", note: "Protocol version 5." },
      { name: "Method count", hex: "01", value: "1 method" },
      { name: "Methods", hex: "00", value: "0x00 (No auth)", note: "Client offers authentication methods it supports." },
    ],
  };
}

function socksMethodReplyLayer(): Layer {
  return {
    name: "SOCKS5",
    fields: [
      { name: "Version", hex: "05", value: "5 (SOCKS5)" },
      { name: "Chosen method", hex: "00", value: "0x00 (No auth)", note: "Proxy selects one method from the client's list." },
    ],
  };
}

function socksConnectReqLayer(host: string, port: number): Layer {
  const hostHex = textToHex(host);
  return {
    name: "SOCKS5",
    fields: [
      { name: "Version & cmd", hex: "0501", value: "v5, CONNECT (0x01)", note: "Asks proxy to open a TCP stream upstream." },
      { name: "Reserved", hex: "00", value: "0x00" },
      { name: "Address type", hex: "03", value: "0x03 (Domain name)", note: "Proxy resolves the name remotely—avoiding DNS leaks." },
      { name: "Target host", hex: bytes(host.length, 1) + hostHex, value: host },
      { name: "Target port", hex: bytes(port, 2), value: String(port) },
    ],
  };
}

function socksConnectRepLayer(bindIp: string, port: number): Layer {
  const ipHex = bindIp.split(".").map((n) => bytes(Number(n), 1)).join("");
  return {
    name: "SOCKS5",
    fields: [
      { name: "Version & reply", hex: "0500", value: "v5, Succeeded (0x00)", note: "0x00 means the upstream TCP tunnel is open." },
      { name: "Reserved", hex: "00", value: "0x00" },
      { name: "Bind IPv4", hex: `01${ipHex}`, value: bindIp },
      { name: "Bind port", hex: bytes(port, 2), value: String(port) },
    ],
  };
}

function makeSender(targetPort: number) {
  const ipOf: Record<Hop, string> = { phone: PHONE, proxy: PROXY_IP, server: SERVER };
  const seqs = { cp: 1001, pc: 3001, ps: 5001, sp: 8001 };
  let id = 400;

  return (from: Hop, to: Hop, at: number, short: string, info: string, payload: Layer[]): Packet => {
    const leg = `${from}-${to}` as const;
    const isClientSide = from === "phone" || to === "phone";
    const fromPort = from === "phone" ? 51800 : from === "server" ? targetPort : to === "phone" ? 1080 : 44100;
    const toPort = to === "phone" ? 51800 : to === "server" ? targetPort : 1080;
    const seq = leg === "phone-proxy" ? seqs.cp : leg === "proxy-phone" ? seqs.pc : leg === "proxy-server" ? seqs.ps : seqs.sp;
    const ack = leg === "phone-proxy" ? seqs.pc : leg === "proxy-phone" ? seqs.cp : leg === "proxy-server" ? seqs.sp : seqs.ps;
    const size = payload.reduce((sum, l) => sum + l.fields.reduce((s, f) => s + f.hex.length / 2, 0), 0);
    if (leg === "phone-proxy") seqs.cp += size;
    else if (leg === "proxy-phone") seqs.pc += size;
    else if (leg === "proxy-server") seqs.ps += size;
    else seqs.sp += size;
    return {
      from,
      to,
      at,
      short,
      info,
      layers: tcpPacket(
        { from: ipOf[from], to: ipOf[to], fromPort, toPort, id: id++, ttl: isClientSide ? 64 : 58 },
        { seq, ack, flags: ["PSH", "ACK"] },
        payload,
      ),
    };
  };
}

function run(mode: "socks5" | "connect" | "both", host: string, port: number, isOwn = false) {
  const { step, steps, exchange } = story(proxyNet);
  const send = makeSender(port);
  const target = `${host}:${port}`;

  if (!isOwn) {
    step({
      title: "Why HTTPS cannot use plain HTTP proxying",
      text: "A plain HTTP proxy expects cleartext GET requests it can read. For HTTPS, the client refuses to share origin TLS keys with the proxy—it needs a blind TCP pipe to the origin.",
      active: "proxy",
    });
  }

  if (mode === "socks5" || mode === "both") {
    step(
      {
        title: isOwn ? `SOCKS5 greeting for ${target}` : "SOCKS5 step 1: negotiate auth method",
        text: "On TCP port 1080, the client sends a 3-byte SOCKS5 greeting (05 01 00): version 5, 1 method, 0x00 (no authentication). The proxy agrees with 05 00.",
        active: "proxy",
        field: "Chosen method",
        lines: [0],
        counters: counters({ Protocol: "SOCKS5", Port: 1080, Auth: "0x00 (none)" }),
      },
      send("phone", "proxy", 0, "0501", "SOCKS5 greeting (no auth)", [socksGreetingLayer()]),
      send("proxy", "phone", 6, "0500", "SOCKS5 method 0x00 selected", [socksMethodReplyLayer()]),
    );

    step(
      {
        title: "SOCKS5 step 2: CONNECT by domain name",
        text: `The client asks for CMD=0x01 (CONNECT) with ATYP=0x03 (domain name) for ${target}. Sending the hostname lets the proxy resolve DNS remotely, preventing local DNS leaks.`,
        callout: { kind: "idea", text: "ATYP 0x03 = domain name (socks5h), 0x01 = IPv4, 0x04 = IPv6." },
        active: "server",
        field: "Bind IPv4",
        lines: [1, 2],
        counters: counters({ Command: "CONNECT (0x01)", ATYP: "0x03 (domain)", Target: target }),
      },
      send("phone", "proxy", 14, "CONN", `SOCKS5 CONNECT ${target}`, [socksConnectReqLayer(host, port)]),
      send("proxy", "phone", 34, "0500", "SOCKS5 tunnel opened (0x00)", [socksConnectRepLayer(PROXY_IP, 44100)]),
    );
  }

  if (mode === "connect" || mode === "both") {
    step(
      {
        title: isOwn ? `HTTP CONNECT for ${target}` : "HTTP CONNECT: text-based tunnel request",
        text: `An HTTP proxy on port 3128 starts with one plaintext HTTP line: CONNECT ${target} HTTP/1.1. The proxy opens a TCP socket to ${host} and answers 200 Connection Established.`,
        active: "proxy",
        field: "Status line",
        lines: [3, 4],
        counters: counters({ Protocol: "HTTP CONNECT", Port: 3128, Target: target }),
      },
      send("phone", "proxy", mode === "both" ? 44 : 0, "CONN", `CONNECT ${target} HTTP/1.1`, [
        http(`CONNECT ${target} HTTP/1.1`, { Host: target }),
      ]),
      send("proxy", "phone", mode === "both" ? 64 : 20, "200", "HTTP/1.1 200 Connection Established", [
        http("HTTP/1.1 200 Connection Established", {}),
      ]),
    );
  }

  if (!isOwn) {
    step({
      title: "The proxy turns into a blind byte relay",
      text: "Once 0x00 or 200 OK arrives, framing stops. The proxy stops parsing SOCKS or HTTP and copies raw bytes straight between the client socket and the origin socket.",
      active: "proxy",
      quiet: true,
      lines: [4, 5],
      counters: counters({ State: "TUNNEL_OPEN", "Proxy role": "L4 byte copier" }),
    });
  }

  const t0 = mode === "both" ? 72 : mode === "socks5" ? 44 : 28;
  step(
    {
      title: "End-to-end TLS ClientHello passes untouched",
      text: "Inside the open tunnel, the client sends its TLS 1.3 ClientHello. The proxy forwards the exact ciphertext/handshake bytes to the origin without modifying or terminating TLS.",
      callout: { kind: "idea", text: "The proxy still sees the destination host and TLS SNI, unless Encrypted ClientHello (ECH) is used." },
      active: "server",
      field: "Site wanted",
      lines: [5, 6],
      counters: counters({ "TLS endpoint": "Client <-> Origin", "Proxy sees": "SNI + byte count" }),
    },
    send("phone", "proxy", t0, "CHLO", "ClientHello via tunnel", [tls(recording.clientHello)]),
    send("proxy", "server", t0 + 12, "CHLO", "Relayed ClientHello", [tls(recording.clientHello)]),
  );

  step(
    {
      title: "ServerHello and app data stay opaque",
      text: "Origin replies with ServerHello, certificate, and encrypted HTML. The proxy relays bytes blindly back to the client—it cannot read URLs, cookies, or payloads.",
      active: "phone",
      field: "Encrypted data",
      lines: [6],
      counters: counters({ "Payload visible to proxy": "0 bytes (encrypted)" }),
    },
    send("server", "proxy", t0 + 26, "SHLO", "ServerHello + encrypted reply", [tls(recording.serverHello), tls(recording.answer)]),
    send("proxy", "phone", t0 + 36, "SHLO", "Relayed TLS response", [tls(recording.serverHello), tls(recording.answer)]),
  );

  if (!isOwn) {
    step({
      title: "SOCKS5 vs HTTP CONNECT trade-offs",
      text: "SOCKS5 handles arbitrary TCP ports, UDP ASSOCIATE, and binary framing; HTTP CONNECT only tunnels TCP over HTTP ports and plays nicer with corporate firewalls and Proxy-Authorization headers.",
      callout: { kind: "cost", text: "Tunneling adds one extra control RTT before the TLS handshake unless pipelined." },
      quiet: true,
      counters: counters({ SOCKS5: "TCP + UDP, binary", "HTTP CONNECT": "TCP only, HTTP" }),
    });
    step({
      title: "The whole idea",
      text: "Negotiate a destination once via SOCKS5 or HTTP CONNECT, then switch the proxy into a dumb byte pipe. End-to-end TLS runs straight between client and origin, opaque to the proxy.",
      quiet: true,
    });
  }

  return { steps, exchange };
}

export const build: BuildSteps = (values) => {
  const method = values.method.trim().toLowerCase();
  if (method !== "socks5" && method !== "connect") {
    return { error: "Method must be socks5 or connect." };
  }
  const host = values.host.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{0,16}[a-z0-9])?(\.[a-z]{2,10})+$/.test(host)) {
    return { error: "Enter a valid domain such as api.example.org." };
  }
  return run(method, host, 443, true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "socks-and-http-connect",
  title: "SOCKS5 & HTTP CONNECT Tunneling",
  seoTitle: "SOCKS5 & HTTP CONNECT Tunneling: Opaque TLS Relay",
  description:
    "Step through SOCKS5 and HTTP CONNECT byte captures to see how proxies open blind TCP tunnels so end-to-end TLS stays encrypted.",
  intro:
    "When a client uses HTTPS through a proxy, it cannot hand its private session to the proxy in cleartext. SOCKS5 and HTTP CONNECT let the client ask the proxy to open an upstream TCP socket first, then tunnel end-to-end TLS bytes opaquely through it.",
  code: [
    "socks5: send [05, nmethods, 00] -> recv [05, 00]",
    "socks5: send [05, 01, 00, 03, host, port]",
    "socks5: proxy dials host:port, replies 0x00",
    "connect: send CONNECT host:port HTTP/1.1",
    "connect: proxy dials host:port, sends 200 OK",
    "proxy: splice(client_sock, upstream_sock)",
    "client <-> origin: run end-to-end TLS inside",
  ],
  ...run("both", "shop.example", 443),
  input: [
    { name: "method", label: "Tunnel method: socks5 or connect", value: "socks5" },
    { name: "host", label: "Target domain", value: "api.example.org" },
  ],
  questions: [
    {
      after: "SOCKS5 step 2: CONNECT by domain name",
      ask: "Why does sending ATYP=0x03 (domain name) in SOCKS5 improve privacy over sending a resolved IPv4 address?",
      options: [
        "It encrypts the origin's TLS certificate",
        "The proxy performs DNS resolution remotely, preventing local ISP DNS leaks",
        "It removes the need for a TCP handshake",
      ],
      answer: 1,
      why: "With socks5h (ATYP 0x03), the client never queries its local ISP DNS server before contacting the proxy.",
    },
    {
      after: "ServerHello and app data stay opaque",
      ask: "Once the proxy returns 200 Connection Established or SOCKS5 0x00, what can the proxy still observe?",
      options: [
        "Full HTTP URLs, cookies, and JSON bodies",
        "The origin server's private TLS signing key",
        "Destination host/port, TLS handshake metadata (SNI), timing, and byte volume",
      ],
      answer: 2,
      why: "Because end-to-end TLS encrypts HTTP headers and bodies, the proxy only relays opaque TLS records.",
    },
  ],
  notes: [
    {
      title: "SOCKS5 vs HTTP CONNECT",
      list: [
        "SOCKS5 (RFC 1928) operates at Layer 5 with compact binary headers and supports any TCP port plus UDP ASSOCIATE (for DNS/QUIC/VoIP).",
        "HTTP CONNECT uses standard HTTP/1.1 or HTTP/2 framing, making it easy to traverse HTTP-only corporate firewalls with Proxy-Authorization.",
      ],
    },
    {
      title: "DNS leak warning: socks5 vs socks5h",
      paragraphs: [
        "In tools like curl, --socks5 resolves the hostname locally first (leaking the domain over UDP/53 to your ISP), whereas --socks5-hostname (socks5h) passes the raw hostname via ATYP 0x03 to the proxy.",
      ],
    },
    {
      title: "Not a VPN",
      paragraphs: [
        "SOCKS5 and HTTP CONNECT work per application socket; apps that ignore proxy environment variables bypass the tunnel completely unless forced at the OS routing table or TUN layer.",
      ],
    },
  ],
  keywords: [
    "SOCKS5",
    "HTTP CONNECT",
    "proxy tunnel",
    "TLS passthrough",
    "RFC 1928",
    "socks5h",
    "opaque relay",
  ],
  related: [
    { path: "/networking/forward-vs-reverse-proxy", why: "Compare outbound forward proxy tunnels with inbound reverse proxies." },
    { path: "/networking/tls", why: "Inspect the TLS 1.3 ClientHello and encrypted records carried inside the tunnel." },
    { path: "/networking/proxy-protocol", why: "See how L4 load balancers pass client IP metadata in front of TLS." },
  ],
};
