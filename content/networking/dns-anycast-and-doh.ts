import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, rightOf, topology, tunnel, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  client: [-10, 4.5],
  isp: [-5, 1],
  resolver: [0, 4.5],
  root: [8.5, 0],
  tld: [8.5, 3.8],
  auth: [8.5, 7.6],
};

function dnsScene({
  mode = "udp",
  ispSnooping = false,
  resolverTone,
  rootTone,
  tldTone,
  authTone,
  props = [],
}: {
  mode?: "udp" | "dot" | "doh";
  ispSnooping?: boolean;
  resolverTone?: Tone;
  rootTone?: Tone;
  tldTone?: Tone;
  authTone?: Tone;
  props?: Entity[];
} = {}): Scene {
  const encrypted = mode !== "udp";
  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: NODES.client, name: "Stub Client", tone: encrypted ? "done" : "base" },
    {
      id: "isp",
      piece: "gate",
      place: NODES.isp,
      name: encrypted ? "ISP (blind)" : "ISP / Wi-Fi Tap",
      tone: ispSnooping ? "active" : encrypted ? "muted" : "base",
      pulse: ispSnooping,
    },
    { id: "resolver", piece: "server", place: NODES.resolver, name: "Anycast Resolver", tone: resolverTone },
    { id: "root", piece: "server", place: NODES.root, name: "Root (.)", tone: rootTone },
    { id: "tld", piece: "server", place: NODES.tld, name: ".com TLD", tone: tldTone },
    { id: "auth", piece: "server", place: NODES.auth, name: "Auth NS", tone: authTone },
  ];
  const links: LinkSpec[] = [
    ["client", "isp", { tone: encrypted ? "muted" : ispSnooping ? "active" : "base", flow: encrypted ? 0 : 1 }],
    ["isp", "resolver", { tone: encrypted ? "muted" : ispSnooping ? "active" : "base", flow: encrypted ? 0 : 1 }],
    ["resolver", "root", { tone: rootTone ?? "base", flow: rootTone ? 1 : 0 }],
    ["resolver", "tld", { tone: tldTone ?? "base", flow: tldTone ? 1 : 0 }],
    ["resolver", "auth", { tone: authTone ?? "base", flow: authTone ? 1 : 0 }],
  ];
  const extra: Entity[] = encrypted ? [tunnel("client", "resolver", "done", 1), ...props] : props;
  return topology(nodes, links, extra);
}

const dohStack = headerStack("doh-hdr", [-5.8, 11.5], [
  { label: "IP", tone: "base" },
  { label: "TCP 443", tone: "base" },
  { label: "TLS 1.3", tone: "done" },
  { label: "HTTP/2", tone: "done" },
  { label: "DNS Wire", tone: "active" },
]);

const dotStack = headerStack("dot-hdr", [-5.0, 11.5], [
  { label: "IP", tone: "base" },
  { label: "TCP 853", tone: "active" },
  { label: "TLS 1.3", tone: "done" },
  { label: "DNS Wire", tone: "done" },
]);

const steps: Step[] = [
  {
    title: "Plain DNS broadcasts domains in the clear",
    text: "Classic DNS sends unencrypted UDP port 53 queries from your phone to a resolver. Every coffee-shop Wi-Fi router and ISP along the path sees `api.bank.com` in plaintext.",
    scene: dnsScene({
      mode: "udp",
      ispSnooping: true,
      props: [packetAt("s1-q", "isp", "client", leftOf(NODES.isp), "api.bank.com?", { tone: "active" })],
    }),
    counters: counters({ Port: "UDP 53", Privacy: "Plaintext", Observer: "Sees every domain" }),
  },
  {
    title: "Root hints bootstrap the iterative walk",
    text: "When the recursive resolver's cache misses, it reads its built-in Root Hints file—the 13 root server IPs (`a` through `m.root-servers.net`)—and sends an iterative query to an Anycast Root.",
    callout: { kind: "idea", text: "Resolvers never look up root-servers.net via DNS first; those 13 seed IPs are hardcoded." },
    scene: dnsScene({
      mode: "udp",
      resolverTone: "done",
      rootTone: "done",
      props: [packetAt("s2-root", "root", "resolver", leftOf(NODES.root), "api.bank.com?", { tone: "done" })],
    }),
    lines: [0, 1],
    counters: counters({ "Root Hints": "13 seed IPs", Step: "1. Query Root (.)" }),
  },
  {
    title: "Root refers to TLD; TLD refers to Auth",
    text: "Root only knows top-level endings, so it replies with an NS referral for `.com`. Next, `.com` TLD returns `ns1.bank.com` plus its glue IP address.",
    scene: dnsScene({
      mode: "udp",
      resolverTone: "done",
      rootTone: "base",
      tldTone: "done",
      props: [
        packetAt("s3-r", "resolver", "root", rightOf(NODES.resolver), "NS .com", { tone: "base" }),
        packetAt("s3-t", "tld", "resolver", leftOf(NODES.tld), "NS bank.com?", { tone: "done" }),
      ],
    }),
    lines: [2, 3],
    counters: counters({ "Root reply": "NS .com", "TLD reply": "NS ns1.bank.com" }),
  },
  {
    title: "Authoritative server returns IP and TTL",
    text: "The resolver asks `ns1.bank.com`, receives `203.0.113.42` with `TTL = 300s`, caches it in shared RAM for future users, and replies to the stub client.",
    scene: dnsScene({
      mode: "udp",
      resolverTone: "done",
      authTone: "done",
      props: [
        packetAt("s4-a", "auth", "resolver", leftOf(NODES.auth), "203.0.113.42", { tone: "done" }),
        packetAt("s4-c", "client", "resolver", rightOf(NODES.client), "TTL 300s", { tone: "done" }),
      ],
    }),
    lines: [4],
    counters: counters({ Answer: "203.0.113.42", TTL: "300 s", Cached: "Yes" }),
  },
  {
    title: "DoT (:853) wraps DNS in a TLS tunnel",
    text: "DNS over TLS (DoT, RFC 7858) wraps the stub-to-resolver hop in TCP + TLS on dedicated port 853. Your ISP cannot read queried domains, though firewalls can easily block port 853.",
    scene: dnsScene({
      mode: "dot",
      resolverTone: "done",
      props: [
        packetAt("s5-dot", "resolver", "client", leftOf(NODES.resolver), "TLS :853", { tone: "done" }),
        ...dotStack,
      ],
    }),
    lines: [5],
    counters: counters({ Protocol: "DoT (RFC 7858)", Port: "TCP 853", Firewall: "Easily blocked" }),
  },
  {
    title: "DoH (:443) hides DNS inside HTTPS traffic",
    text: "DNS over HTTPS (DoH, RFC 8484) sends binary DNS messages inside HTTPS POST/GET requests over port 443. On the wire, DNS looks identical to ordinary encrypted web traffic.",
    callout: { kind: "idea", text: "Blocking DoH port 443 would break all HTTPS websites, making censorship much harder." },
    scene: dnsScene({
      mode: "doh",
      resolverTone: "done",
      props: [
        packetAt("s6-doh", "resolver", "client", leftOf(NODES.resolver), "HTTPS /dns-query", { tone: "done" }),
        ...dohStack,
      ],
    }),
    lines: [6],
    counters: counters({ Protocol: "DoH (RFC 8484)", Port: "TCP/UDP 443", Camouflage: "Blends with HTTPS" }),
  },
  {
    title: "Costs: upstream plaintext and enterprise policy",
    text: "DoT and DoH only encrypt the first hop! Resolvers still query Root, TLD, and Auth in plaintext UDP/53 (using QNAME minimization to hide subdomains), and browser DoH can bypass corporate split-DNS filters.",
    callout: { kind: "watch-out", text: "Encrypted stub DNS shifts trust from your ISP to your chosen DoH/DoT resolver provider." },
    scene: dnsScene({
      mode: "doh",
      resolverTone: "done",
      authTone: "active",
      props: [
        packetAt("s7-plain", "auth", "resolver", leftOf(NODES.auth), "UDP/53 clear", { tone: "active" }),
        packetAt("s7-enc", "resolver", "client", leftOf(NODES.resolver), "TLS :443", { tone: "done" }),
      ],
    }),
    lines: [7],
    counters: counters({ "Client->Resolver": "Encrypted", "Resolver->Auth": "UDP/53 + QNAME min" }),
  },
  {
    title: "The whole idea",
    text: "Recursive resolvers walk Root Hints -> TLD -> Authoritative servers on your behalf and cache answers by TTL. Wrapping the first hop in DoT (:853) or DoH (:443) hides your queries from local snoopers.",
    scene: dnsScene({
      mode: "doh",
      resolverTone: "done",
      rootTone: "done",
      tldTone: "done",
      authTone: "done",
      props: [packetAt("s8-ok", "client", "resolver", rightOf(NODES.client), "Private IP!", { tone: "done" })],
    }),
    counters: counters({ Lookup: "Root -> TLD -> Auth", Privacy: "DoT :853 / DoH :443" }),
  },
];

export const build: BuildSteps = (values) => {
  const domain = values.domain.trim().toLowerCase();
  const transport = values.transport.trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+\.[a-z]{2,10}$/.test(domain) && !/^[a-z0-9-]+\.[a-z]{2,10}$/.test(domain)) {
    return { error: "Enter a domain like api.example.org or example.com." };
  }
  if (transport !== "udp" && transport !== "dot" && transport !== "doh") {
    return { error: "Transport must be udp, dot, or doh." };
  }

  const parts = domain.split(".");
  const tld = parts[parts.length - 1];
  const encrypted = transport !== "udp";
  const portLabel = transport === "udp" ? "UDP 53 (plaintext)" : transport === "dot" ? "TLS 853 (DoT)" : "HTTPS 443 (DoH)";

  return {
    steps: [
      {
        title: `Stub queries ${domain} via ${transport.toUpperCase()}`,
        text: encrypted
          ? `Your client sends ${domain} inside an encrypted ${portLabel} tunnel to the Anycast resolver. On-path ISPs see zero domain names.`
          : `Your client sends ${domain} in cleartext over UDP port 53. Any router between you and the resolver can read ${domain}.`,
        scene: dnsScene({
          mode: transport,
          ispSnooping: !encrypted,
          resolverTone: "done",
          props: [
            packetAt("b-stub", encrypted ? "resolver" : "isp", "client", encrypted ? leftOf(NODES.resolver) : leftOf(NODES.isp), encrypted ? portLabel : domain, {
              tone: encrypted ? "done" : "active",
            }),
            ...(transport === "doh" ? dohStack : transport === "dot" ? dotStack : []),
          ],
        }),
        counters: counters({ Domain: domain, Transport: portLabel, "ISP visibility": encrypted ? "Hidden" : "Plaintext" }),
        lines: transport === "udp" ? [0] : transport === "dot" ? [5] : [6],
      },
      {
        title: `Resolver walks Root -> .${tld} -> Auth`,
        text: `On a cache miss, the resolver reads Root Hints, asks Root (.), follows the .${tld} referral, and fetches the final A record for ${domain}.`,
        scene: dnsScene({
          mode: transport,
          resolverTone: "done",
          rootTone: "done",
          tldTone: "done",
          authTone: "done",
          props: [
            packetAt("b-tld", "tld", "resolver", leftOf(NODES.tld), `.${tld} NS`, { tone: "done" }),
            packetAt("b-auth", "auth", "resolver", leftOf(NODES.auth), domain, { tone: "done" }),
          ],
        }),
        counters: counters({ Root: "-> ." + tld, Auth: domain, Answer: "203.0.113.80" }),
        lines: [1, 2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "dns-anycast-and-doh",
  title: "Recursive DNS, Root Hints, DoH & DoT",
  seoTitle: "Recursive DNS, Root Hints, DoT (:853) & DoH (:443)",
  description:
    "Trace iterative Root to TLD to Authoritative DNS lookups over UDP/53, and see how DoT (:853) and DoH (:443) encrypt stub-to-resolver queries.",
  intro:
    "When you type a URL, your device outsources the lookup to an Anycast recursive resolver that walks the DNS hierarchy from hardcoded Root Hints down to the domain's authoritative server. Encrypting that stub-to-resolver hop with DoT (port 853) or DoH (port 443) hides your browsing history from local networks and ISPs.",
  code: [
    "roots = load_root_hints() // 13 seed IPs",
    "ns_tld = query_iterative(roots, name)",
    "ns_auth = query_iterative(ns_tld, name)",
    "record = query_iterative(ns_auth, name)",
    "cache[name] = (record.ip, now + record.ttl)",
    "// DoT (RFC 7858): TCP/853 + TLS",
    "// DoH (RFC 8484): TCP/443 + TLS + HTTP/2",
    "// Upstream hops still use QNAME-min UDP/53",
  ],
  steps,
  input: [
    { name: "domain", label: "Domain to look up (e.g. api.example.org)", value: "api.example.org" },
    { name: "transport", label: "Stub transport: udp, dot, or doh", value: "doh" },
  ],
  questions: [
    {
      after: "Root refers to TLD; TLD refers to Auth",
      ask: "How does a cold recursive resolver know where to send its very first DNS packet on boot?",
      options: [
        "It uses a built-in Root Hints file listing the IP addresses of the 13 root server clusters",
        "It broadcasts an ARP request across the entire internet",
        "It asks the client's browser for the authoritative server IP",
      ],
      answer: 0,
      why: "Root Hints break the chicken-and-egg problem by bundling the well-known IPv4/IPv6 addresses of a–m.root-servers.net.",
    },
    {
      after: "DoH (:443) hides DNS inside HTTPS traffic",
      ask: "Why is DoH (port 443) harder for a network firewall to block selectively than DoT (port 853)?",
      options: [
        "DoH traffic mixes inside standard HTTPS port 443 alongside normal web requests",
        "DoH does not use IP addresses when talking to the resolver",
        "Port 853 only works over UDP, not TCP",
      ],
      answer: 0,
      why: "Port 853 is dedicated exclusively to DoT and can be dropped with one firewall rule, whereas blocking TCP/443 breaks normal HTTPS browsing.",
    },
  ],
  notes: [
    {
      title: "Why Anycast makes public resolvers fast",
      paragraphs: [
        "Public recursive resolvers like 1.1.1.1 and 8.8.8.8 announce their IP prefixes via BGP Anycast from hundreds of edge PoPs. Even though the client targets one IP, packets hit the closest edge cache within ~10 ms.",
      ],
    },
    {
      title: "DoT vs DoH at a glance",
      list: [
        "DoT (DNS over TLS, TCP :853): lower header overhead, clean separation from HTTP, ideal for OS-level stub resolvers and routers, easy for admins to audit or block.",
        "DoH (DNS over HTTPS, TCP/UDP :443): rides HTTP/2 or HTTP/3, resists port-based censorship, and enables browser-level encrypted DNS.",
      ],
    },
    {
      title: "What QNAME minimization does",
      paragraphs: [
        "Instead of sending the full hostname `secret.dev.bank.com` to Root and `.com` TLD servers, modern resolvers apply QNAME minimization (RFC 9156): Root only sees `.com`, and TLD only sees `bank.com`, limiting upstream metadata leaks.",
      ],
    },
  ],
  keywords: ["recursive DNS", "root hints", "DNS over HTTPS", "DoH", "DNS over TLS", "DoT", "QNAME minimization", "Anycast DNS"],
  related: [
    { path: "/networking/dns", why: "Inspect the raw byte-level fields inside UDP DNS queries and responses." },
    { path: "/networking/anycast-routing", why: "Learn how BGP routes 1.1.1.1 and root servers to the nearest PoP." },
    { path: "/networking/dns-load-balancing", why: "See how authoritative GeoDNS servers return different IPs per region." },
  ],
};
