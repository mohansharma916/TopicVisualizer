import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  c1: [-10.5, 1.5],
  c2: [-10.5, 6.5],
  fwd: [-3.5, 4],
  rev: [3.5, 4],
  o1: [10.5, 1.5],
  o2: [10.5, 6.5],
};

type Pkt = {
  id: string;
  host: keyof typeof NODES;
  from: keyof typeof NODES;
  place: Place;
  text: string;
  tone?: Tone;
  lost?: boolean;
};

type DrawOpts = {
  hideFwd?: boolean;
  hideRev?: boolean;
  tlsRev?: boolean;
  o1Down?: boolean;
  o2Down?: boolean;
  pulse?: (keyof typeof NODES)[];
  packets?: Pkt[];
  extra?: Entity[];
};

function draw({
  hideFwd = false,
  hideRev = false,
  tlsRev = false,
  o1Down = false,
  o2Down = false,
  pulse = [],
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "c1", piece: "phone", place: NODES.c1, name: "client 10.0.1.9" },
    { id: "c2", piece: "phone", place: NODES.c2, name: "client 10.0.1.14" },
    ...(!hideFwd
      ? [
          {
            id: "fwd",
            piece: "gate" as const,
            place: NODES.fwd,
            name: "forward proxy (203.0.113.5)",
            tone: "done" as const,
            pulse: pulse.includes("fwd"),
          },
        ]
      : []),
    ...(!hideRev
      ? [
          {
            id: "rev",
            piece: "balancer" as const,
            place: NODES.rev,
            name: "reverse proxy (198.51.100.10)",
            tone: "done" as const,
            pulse: pulse.includes("rev"),
          },
        ]
      : []),
    {
      id: "o1",
      piece: "server",
      place: NODES.o1,
      name: o1Down ? "origin A (down)" : "origin A (10.9.0.11)",
      down: o1Down,
      pulse: pulse.includes("o1"),
      tone: o1Down ? "muted" : undefined,
    },
    {
      id: "o2",
      piece: "server",
      place: NODES.o2,
      name: o2Down ? "origin B (down)" : "origin B (10.9.0.12)",
      down: o2Down,
      pulse: pulse.includes("o2"),
      tone: o2Down ? "muted" : undefined,
    },
  ];

  const links: LinkSpec[] = [];
  if (hideFwd && hideRev) {
    links.push(["c1", "o1", { flow: 1 }]);
    links.push(["c2", "o2", { flow: 1 }]);
  } else if (hideFwd) {
    links.push(["c1", "rev", { dashed: tlsRev, tone: tlsRev ? "done" : "base", flow: 1 }]);
    links.push(["c2", "rev", { dashed: tlsRev, tone: tlsRev ? "done" : "base", flow: 1 }]);
    links.push(["rev", "o1", { tone: o1Down ? "muted" : "done", flow: o1Down ? 0 : 1 }]);
    links.push(["rev", "o2", { tone: o2Down ? "muted" : "done", flow: o2Down ? 0 : 1 }]);
  } else if (hideRev) {
    links.push(["c1", "fwd", { tone: "done", flow: 1 }]);
    links.push(["c2", "fwd", { tone: "done", flow: 1 }]);
    links.push(["fwd", "o1", { flow: 1 }]);
  } else {
    links.push(["c1", "fwd", { tone: "done", flow: 1 }]);
    links.push(["c2", "fwd", { tone: "done", flow: 1 }]);
    links.push(["fwd", "rev", { dashed: tlsRev, tone: tlsRev ? "done" : "base", flow: 1 }]);
    links.push(["rev", "o1", { tone: o1Down ? "muted" : "done", flow: o1Down ? 0 : 1 }]);
    links.push(["rev", "o2", { tone: o2Down ? "muted" : "done", flow: o2Down ? 0 : 1 }]);
  }

  return topology(nodes, links, [
    ...packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, lost: p.lost, size: 0.72 })),
    ...extra,
  ]);
}

const headerTable = (srcIp: string, xff: string, tone: Tone = "done") =>
  ruleTable("hdr", [-3.8, 11.5], [
    { id: "h", cells: ["Hop", "TCP Src IP", "X-Forwarded-For", "Role"], tone: "muted" },
    { id: "r1", cells: ["Fwd -> Rev", srcIp, "(none yet)", "Client egress"], tone: "base" },
    { id: "r2", cells: ["Rev -> Origin", "10.9.0.2 (rev)", xff, "Origin shield"], tone },
  ]);

const steps: Step[] = [
  {
    title: "Direct connections expose both sides",
    text: "Without proxies, client 10.0.1.9 opens a socket directly to origin 10.9.0.11. Both sides see each other's real IP, leaving origins exposed to floods and clients without egress control.",
    scene: draw({
      hideFwd: true,
      hideRev: true,
      packets: [{ id: "d1", host: "o1", from: "c1", place: leftOf(NODES.o1), text: "10.0.1.9->o1", tone: "active" }],
    }),
    counters: counters({ "Client IP": "Exposed", "Origin IP": "Exposed" }),
  },
  {
    title: "Forward proxy sits beside the clients",
    text: "A forward proxy acts on behalf of outbound clients. Both office laptops send requests to 203.0.113.5, which opens the external connection so the internet sees only the proxy's IP.",
    callout: { kind: "idea", text: "Think of a forward proxy as a client-side gatekeeper: clients configure it explicitly." },
    scene: draw({
      hideRev: true,
      packets: [
        { id: "f1", host: "fwd", from: "c1", place: leftOf(NODES.fwd), text: "GET site", tone: "done" },
        { id: "f2", host: "o1", from: "fwd", place: leftOf(NODES.o1), text: "src 203.0.113.5", tone: "done" },
      ],
    }),
    counters: counters({ Proxy: "Forward (egress)", "Seen by web": "203.0.113.5" }),
    lines: [0, 1],
  },
  {
    title: "Egress filtering and shared client cache",
    text: "Because every outbound request crosses the forward proxy, it enforces URL blocklists and caches popular downloads locally—blocking risky domains before a single byte leaves the office.",
    scene: draw({
      hideRev: true,
      pulse: ["fwd"],
      packets: [
        { id: "blk", host: "fwd", from: "c2", place: leftOf(NODES.fwd), text: "bad.site!", lost: true },
        { id: "hit", host: "c1", from: "fwd", place: rightOf(NODES.c1), text: "cache HIT", tone: "done" },
      ],
    }),
    counters: counters({ Policy: "URL ACL + cache", Blocked: "bad.site" }),
    lines: [2],
  },
  {
    title: "Reverse proxy shields origin servers",
    text: "A reverse proxy sits in front of backend servers at 198.51.100.10. Clients think they are talking to the site itself and never learn private origin IPs like 10.9.0.11.",
    callout: { kind: "idea", text: "Forward hides clients from servers; reverse hides servers from clients." },
    scene: draw({
      hideFwd: true,
      tlsRev: true,
      packets: [
        { id: "rv1", host: "rev", from: "c1", place: leftOf(NODES.rev), text: "TLS :443", tone: "done" },
        { id: "rv2", host: "o1", from: "rev", place: leftOf(NODES.o1), text: "/api -> A", tone: "done" },
      ],
    }),
    counters: counters({ Proxy: "Reverse (ingress)", "Origin IPs": "Private 10.9/16" }),
    lines: [3, 4],
  },
  {
    title: "TLS termination and health-check failover",
    text: "The reverse proxy terminates client TLS, inspects HTTP paths, and watches backend health. When origin A fails, it routes traffic seamlessly to origin B with zero client retries.",
    scene: draw({
      hideFwd: true,
      tlsRev: true,
      o1Down: true,
      pulse: ["rev"],
      packets: [{ id: "fo", host: "o2", from: "rev", place: leftOf(NODES.o2), text: "failover -> B", tone: "done" }],
    }),
    counters: counters({ "Origin A": "Down", "Origin B": "Active (100%)" }),
    lines: [4, 5],
  },
  {
    title: "Forward and reverse proxies meet in the middle",
    text: "On the real web, both proxies often sit on the same request path: an enterprise forward proxy talks over TLS to a CDN or load balancer acting as the site's reverse proxy.",
    scene: draw({
      tlsRev: true,
      packets: [
        { id: "m1", host: "fwd", from: "c1", place: leftOf(NODES.fwd), text: "client", tone: "base" },
        { id: "m2", host: "rev", from: "fwd", place: leftOf(NODES.rev), text: "203.0.113.5", tone: "done" },
        { id: "m3", host: "o1", from: "rev", place: leftOf(NODES.o1), text: "10.9.0.2", tone: "active" },
      ],
    }),
    counters: counters({ "Egress IP": "203.0.113.5", "Backend sees": "10.9.0.2" }),
    lines: [1, 4],
  },
  {
    title: "Preserving client IP with X-Forwarded-For",
    text: "Because the reverse proxy opens a fresh backend TCP socket, origin A sees 10.9.0.2 instead of 203.0.113.5. The proxy injects X-Forwarded-For: 203.0.113.5 so logs and rate limits work.",
    scene: draw({
      tlsRev: true,
      packets: [{ id: "xff", host: "o1", from: "rev", place: leftOf(NODES.o1), text: "XFF: 203.0.113.5", tone: "done" }],
      extra: headerTable("203.0.113.5", "203.0.113.5", "done"),
    }),
    counters: counters({ "TCP src": "10.9.0.2", "X-Forwarded-For": "203.0.113.5" }),
    lines: [6],
  },
  {
    title: "Watch out: X-Forwarded-For header spoofing",
    text: "If an attacker sends a forged X-Forwarded-For: 127.0.0.1 header, a proxy that merely appends produces 127.0.0.1, 203.0.113.5. Backends must only trust the rightmost hop added by their own proxy.",
    callout: { kind: "watch-out", text: "Never trust the leftmost XFF entry from untrusted networks—parse right-to-left using trusted proxy hops." },
    scene: draw({
      hideFwd: true,
      tlsRev: true,
      pulse: ["rev"],
      packets: [{ id: "spf", host: "rev", from: "c2", place: leftOf(NODES.rev), text: "fake XFF: 127.0.0.1", tone: "active" }],
      extra: headerTable("198.51.100.77", "127.0.0.1, 198.51.100.77", "active"),
    }),
    counters: counters({ "Leftmost IP": "127.0.0.1 (fake)", "Trusted hop": "198.51.100.77" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "A forward proxy shields and filters outbound clients; a reverse proxy shields, terminates TLS, and balances inbound origins while passing caller identity via X-Forwarded-For. Toggle origins in Live!",
    scene: draw({
      tlsRev: true,
      packets: [
        { id: "ok1", host: "rev", from: "fwd", place: leftOf(NODES.rev), text: "TLS", tone: "done" },
        { id: "ok2", host: "o1", from: "rev", place: leftOf(NODES.o1), text: "XFF ok", tone: "done" },
      ],
      extra: headerTable("203.0.113.5", "203.0.113.5", "done"),
    }),
  },
];

type ProxyState = { tick: number };

export const live: Live<ProxyState> = {
  machines: [
    { id: "o1", name: "Origin A (10.9.0.11)" },
    { id: "o2", name: "Origin B (10.9.0.12)" },
  ],
  every: 1.5,
  start: { tick: 0 },
  next: (s) => ({ tick: s.tick + 1 }),
  show: (s, [o1Up, o2Up]) => {
    const target: "o1" | "o2" | null = o1Up && o2Up ? (s.tick % 2 === 0 ? "o1" : "o2") : o1Up ? "o1" : o2Up ? "o2" : null;
    if (!target) {
      return {
        title: "Both origins down: reverse proxy returns 502",
        text: "Neither origin passes health checks. Clients reach the reverse proxy over TLS, which fails cleanly with HTTP 502 Bad Gateway.",
        scene: draw({ hideFwd: true, tlsRev: true, o1Down: true, o2Down: true, pulse: ["rev"] }),
        counters: counters({ Status: "502 Bad Gateway", Healthy: "0 of 2" }),
        lines: [5],
      };
    }
    const failover = !o1Up || !o2Up;
    return {
      title: failover ? `Failover active: routing to ${target === "o1" ? "Origin A" : "Origin B"}` : "Reverse proxy balances across both origins",
      text: failover
        ? "Health check removed the failed server from rotation; the reverse proxy drains traffic to the healthy origin with X-Forwarded-For intact."
        : "Inbound TLS terminates at the reverse proxy and alternates cleanly across Origin A and Origin B.",
      scene: draw({
        hideFwd: true,
        tlsRev: true,
        o1Down: !o1Up,
        o2Down: !o2Up,
        packets: [
          {
            id: "live-p",
            host: target,
            from: "rev",
            place: leftOf(NODES[target]),
            text: "XFF: 203.0.113.5",
            tone: failover ? "active" : "done",
          },
        ],
      }),
      counters: counters({ Target: target === "o1" ? "Origin A" : "Origin B", Healthy: `${Number(o1Up) + Number(o2Up)} of 2` }),
      lines: [4, 5, 6],
    };
  },
};

export const build: BuildSteps = (values) => {
  const mode = values.mode.trim().toLowerCase();
  if (mode !== "forward" && mode !== "reverse" && mode !== "both") {
    return { error: "Mode must be forward, reverse, or both." };
  }
  const clientIp = values.clientIp.trim();
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(clientIp) || clientIp.split(".").some((n) => Number(n) > 255)) {
    return { error: "Enter a valid IPv4 address such as 10.0.1.9." };
  }

  const hasFwd = mode === "forward" || mode === "both";
  const hasRev = mode === "reverse" || mode === "both";
  const egressIp = hasFwd ? "203.0.113.5" : clientIp;

  return {
    steps: [
      {
        title: `Client ${clientIp} initiates request`,
        text: hasFwd
          ? `Client ${clientIp} sends the outbound request to the forward proxy, which masks it behind egress IP 203.0.113.5.`
          : `Client ${clientIp} sends directly without a forward proxy, exposing ${clientIp} on the public internet.`,
        scene: draw({
          hideFwd: !hasFwd,
          hideRev: !hasRev,
          tlsRev: hasRev,
          packets: [
            {
              id: "b1",
              host: hasFwd ? "fwd" : "rev",
              from: "c1",
              place: leftOf(hasFwd ? NODES.fwd : NODES.rev),
              text: clientIp,
              tone: hasFwd ? "done" : "active",
            },
          ],
        }),
        counters: counters({ Mode: mode, "Egress IP": egressIp }),
        lines: hasFwd ? [0, 1] : [3],
      },
      {
        title: hasRev ? "Reverse proxy rewrites socket + adds XFF" : "Origin sees proxy egress IP directly",
        text: hasRev
          ? `Reverse proxy terminates TLS, opens a backend socket from 10.9.0.2, and sets X-Forwarded-For: ${egressIp}.`
          : `With no reverse proxy, origin A accepts the TCP connection directly from ${egressIp}.`,
        scene: draw({
          hideFwd: !hasFwd,
          hideRev: !hasRev,
          tlsRev: hasRev,
          packets: [
            {
              id: "b2",
              host: "o1",
              from: hasRev ? "rev" : "fwd",
              place: leftOf(NODES.o1),
              text: hasRev ? `XFF: ${egressIp}` : egressIp,
              tone: "done",
            },
          ],
          ...(hasRev ? { extra: headerTable(egressIp, egressIp, "done") } : {}),
        }),
        counters: counters({ "Backend TCP src": hasRev ? "10.9.0.2" : egressIp, "X-Forwarded-For": hasRev ? egressIp : "(none)" }),
        lines: hasRev ? [4, 6] : [1],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "forward-vs-reverse-proxy",
  title: "Forward vs Reverse Proxy Architecture",
  seoTitle: "Forward vs Reverse Proxy: TLS, Caching & X-Forwarded-For",
  description:
    "Compare forward proxies hiding outbound clients with reverse proxies shielding origin servers, terminating TLS, and forwarding X-Forwarded-For IPs.",
  intro:
    "Forward and reverse proxies sit on opposite sides of a connection. A forward proxy represents outbound clients to filter egress and hide client IPs, while a reverse proxy stands in front of origin servers to terminate TLS, balance load, and pass caller IPs via X-Forwarded-For.",
  code: [
    "forward_proxy: accept client outbound request",
    "  apply URL ACL, check cache, NAT to proxy IP",
    "  block denied domains before leaving LAN",
    "reverse_proxy: terminate client TLS on :443",
    "  pick healthy origin via path & weights",
    "  on health_fail: drain to surviving origin",
    "  append X-Forwarded-For: <trusted_client_ip>",
    "  strip untrusted client XFF headers at edge",
  ],
  steps,
  live: true,
  input: [
    { name: "mode", label: "Proxy mode: forward, reverse, or both", value: "both" },
    { name: "clientIp", label: "Client IPv4 address", value: "10.0.1.9" },
  ],
  questions: [
    {
      after: "Reverse proxy shields origin servers",
      ask: "Which side of the network does a reverse proxy hide and protect?",
      options: [
        "It hides outbound employee laptops from websites",
        "It hides origin servers behind a public VIP while terminating TLS and routing requests",
        "It replaces DNS root servers for the internet",
      ],
      answer: 1,
      why: "Reverse proxies stand in front of backend origins so clients only ever address the proxy's public endpoint.",
    },
    {
      after: "Watch out: X-Forwarded-For header spoofing",
      ask: "When an origin server behind a reverse proxy reads X-Forwarded-For, which IP is safe to trust?",
      options: [
        "Always the leftmost IP in the header",
        "The rightmost entry added by the last trusted reverse proxy",
        "The TCP source IP of the reverse proxy itself",
      ],
      answer: 1,
      why: "Attackers can forge leading entries; only the IP appended by your trusted edge proxy reflects the real peer.",
    },
  ],
  notes: [
    {
      title: "Forward vs Reverse in one line",
      list: [
        "Forward proxy: protects/controls clients going out (corporate egress, privacy VPNs, web caching).",
        "Reverse proxy: protects/scales servers coming in (Nginx, Envoy, Cloudflare, AWS ALB).",
      ],
    },
    {
      title: "Why X-Forwarded-For (and Forwarded) exist",
      paragraphs: [
        "A reverse proxy terminates the client's TCP connection and opens a new backend connection from its own private IP. Without X-Forwarded-For (RFC 7239 Forwarded), backend rate limiters and audit logs would blame the proxy for every user's traffic.",
      ],
    },
    {
      title: "Handling XFF chains safely",
      paragraphs: [
        "Strip incoming X-Forwarded-For at the outermost trusted edge, or configure your framework's trusted proxy depth so it reads right-to-left instead of trusting client-supplied values.",
      ],
    },
  ],
  keywords: [
    "forward proxy",
    "reverse proxy",
    "X-Forwarded-For",
    "TLS termination",
    "origin shielding",
    "egress filtering",
    "load balancer",
  ],
  related: [
    { path: "/networking/socks-and-http-connect", why: "See how clients tunnel encrypted TLS through a forward proxy." },
    { path: "/networking/proxy-protocol", why: "Learn how L4 balancers pass client IPs without decrypting HTTP headers." },
    { path: "/system-design/api-gateway", why: "Explore reverse-proxy routing, auth, and rate limiting at scale." },
  ],
};
