import type { BuildSteps, Exchange, Layer, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { dns, udpPacket } from "../packets";

const NODES: Record<string, Place> = {
  client: [-10.5, 4.5],
  resolver: [-1.5, 4.5],
  auth: [7.5, 1.5],
  attacker: [7.5, 7.5],
};

const LINKS: LinkSpec[] = [
  ["client", "resolver"],
  ["resolver", "auth"],
  ["attacker", "resolver"],
];

const CLIENT_IP = "198.51.100.12";
const RESOLVER_IP = "203.0.113.2";
const AUTH_IP = "192.0.2.53";
const EVIL_IP = "198.51.100.66";

function dnsPkt(
  from: keyof typeof NODES,
  to: keyof typeof NODES,
  at: number,
  short: string,
  info: string,
  srcIp: string,
  dstIp: string,
  srcPort: number,
  dstPort: number,
  layer: Layer,
  lost = false,
): Packet {
  return {
    from,
    to,
    at,
    short,
    info,
    layers: udpPacket({ from: srcIp, to: dstIp, fromPort: srcPort, toPort: dstPort, id: at + 10 }, [layer]),
    ...(lost ? { lost: true } : {}),
  };
}

const exchange: Exchange = {
  hosts: [
    { id: "client", name: "Stub Client" },
    { id: "resolver", name: "Resolver" },
    { id: "auth", name: "bank.example NS" },
    { id: "attacker", name: "Off-Path Attacker" },
  ],
  packets: [
    dnsPkt("client", "resolver", 0, "Q?", "Query x91.bank.example A?", CLIENT_IP, RESOLVER_IP, 51200, 53, dns({ id: 4120, name: "x91.bank.example", recursion: true })),
    dnsPkt("resolver", "auth", 12, "9034", "Iterative query (port 53->53)", RESOLVER_IP, AUTH_IP, 53, 53, dns({ id: 9034, name: "x91.bank.example" })),
    dnsPkt(
      "attacker",
      "resolver",
      24,
      "FAKE",
      "Forged reply TXID=9034 (wins race!)",
      AUTH_IP,
      RESOLVER_IP,
      53,
      53,
      dns({
        id: 9034,
        name: "x91.bank.example",
        response: true,
        authorities: [{ name: "bank.example", type: "NS", ttl: 86400, data: "ns1.bank.example" }],
        additional: [{ name: "ns1.bank.example", type: "A", ttl: 86400, data: EVIL_IP }],
      }),
    ),
    dnsPkt(
      "auth",
      "resolver",
      38,
      "LATE",
      "Genuine reply arrives too late",
      AUTH_IP,
      RESOLVER_IP,
      53,
      53,
      dns({ id: 9034, name: "x91.bank.example", response: true, authoritative: true, answers: [{ name: "x91.bank.example", type: "A", ttl: 300, data: "203.0.113.50" }] }),
      true,
    ),
    dnsPkt(
      "resolver",
      "client",
      52,
      "EVIL",
      "Cached poisoned NS -> 198.51.100.66",
      RESOLVER_IP,
      CLIENT_IP,
      53,
      51200,
      dns({ id: 4120, name: "x91.bank.example", response: true, canRecurse: true, answers: [{ name: "x91.bank.example", type: "A", ttl: 300, data: EVIL_IP }] }),
    ),
  ],
};

type LayerSpec = { label: string; tone?: Tone; height?: number };
type TableRow = { id: string; cells: string[]; tone?: Tone };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutAttacker?: boolean;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  stack?: LayerSpec[];
  rows?: TableRow[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], withoutAttacker = false, pkt, pkt2, stack, rows, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: NODES.client, name: "Stub Client", tone: toneOf("client"), pulse: pulse.includes("client") },
    { id: "resolver", piece: "server", place: NODES.resolver, name: "Recursive Resolver", tone: toneOf("resolver"), pulse: pulse.includes("resolver") },
    { id: "auth", piece: "database", place: NODES.auth, name: "bank.example NS", tone: toneOf("auth"), pulse: pulse.includes("auth") },
    ...(withoutAttacker
      ? []
      : [{ id: "attacker", piece: "phone" as const, place: NODES.attacker, name: "Off-Path Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") }]),
  ];
  const links = withoutAttacker ? LINKS.filter(([a, b]) => a !== "attacker" && b !== "attacker") : LINKS;

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...(stack ? headerStack("dnssec", [-5.8, 11.5], stack) : []),
    ...(rows ? ruleTable("dns", [-5.4, 11.5], rows) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Resolvers cache answers to save trips",
    text: "When a browser asks for bank.example, the recursive resolver queries the authoritative nameserver and caches the IP answer for its TTL so future clients get instant replies.",
    scene: draw({
      withoutAttacker: true,
      green: ["client", "resolver", "auth"],
      pkt: { id: "d1", host: "resolver", from: "client", text: "bank.example?", tone: "done" },
      rows: [
        { id: "h", cells: ["Resolver Cache", "Record", "TTL"], tone: "base" },
        { id: "c1", cells: ["bank.example", "A 203.0.113.50", "300s"], tone: "done" },
      ],
    }),
    counters: counters({ Cache: "Shared by users", Protocol: "UDP/53" }),
    sent: 1,
    lines: [0],
  },
  {
    title: "Stateless UDP exposes 16-bit TXID",
    text: "Classic DNS rides over connectionless UDP. With a predictable source port, the resolver accepts whichever UDP reply matches the authoritative IP and a 16-bit Transaction ID—only 65,536 values.",
    scene: draw({
      pulse: ["attacker"],
      pkt: { id: "d2", host: "auth", from: "resolver", text: "TXID=9034", tone: "base" },
      rows: [
        { id: "h", cells: ["Match Check", "Bits", "Guess Space"], tone: "base" },
        { id: "m1", cells: ["Src IP (spoofable)", "32", "1 (known NS)"], tone: "active" },
        { id: "m2", cells: ["TXID + Fixed Port", "16", "65,536"], tone: "active" },
      ],
    }),
    counters: counters({ "TXID space": "65,536", "Port entropy": "0 bits" }),
    sent: 2,
    field: "Question number",
    lines: [1],
  },
  {
    title: "Kaminsky race floods uncached subdomains",
    text: "If bank.example is cached, the attacker asks the resolver for x91.bank.example to force an outbound query, then blasts thousands of spoofed UDP replies racing the real nameserver.",
    callout: { kind: "watch-out", text: "Asking random subdomains bypasses the existing cache TTL and restarts the race on demand." },
    scene: draw({
      red: ["resolver"],
      pulse: ["attacker"],
      pkt: { id: "d3", host: "resolver", from: "attacker", text: "TXID=9034!", tone: "active" },
      pkt2: { id: "d4", host: "resolver", from: "auth", text: "Real (late)", lost: true },
      rows: [
        { id: "h", cells: ["Race Packet", "TXID", "Arrival"], tone: "base" },
        { id: "r1", cells: ["Spoofed (Evil)", "9034 (HIT!)", "24 ms (First)"], tone: "active" },
        { id: "r2", cells: ["Genuine NS", "9034", "38 ms (Dropped)"], tone: "muted" },
      ],
    }),
    counters: counters({ Winner: "First valid TXID", "Late real": "Ignored" }),
    sent: 4,
    lines: [2, 3],
  },
  {
    title: "Poisoned glue hijacks the whole domain",
    text: "The forged reply slips an authoritative NS record and glue IP for bank.example into the resolver cache. Every victim using that resolver now connects to 198.51.100.66 instead.",
    scene: draw({
      red: ["client", "resolver"],
      pulse: ["attacker"],
      pkt: { id: "d5", host: "client", from: "resolver", text: "198.51.100.66", tone: "active" },
      rows: [
        { id: "h", cells: ["Poisoned Cache", "Record", "TTL"], tone: "base" },
        { id: "p1", cells: ["bank.example", "NS ns1.bank.example", "86400s"], tone: "active" },
        { id: "p2", cells: ["ns1.bank.example", "A 198.51.100.66", "86400s"], tone: "active" },
      ],
    }),
    counters: counters({ Impact: "All resolver users", Duration: "24 hours" }),
    sent: 5,
    field: "Address",
    lines: [3],
  },
  {
    title: "Source port randomization raises the bar",
    text: "Randomizing the resolver's ephemeral UDP source port per query adds 16 bits of entropy (~4.3 billion combinations), turning blind off-path races from seconds into days—though on-path attackers still see the port.",
    callout: { kind: "cost", text: "Port randomization raises brute-force cost, yet cannot detect forged replies from an on-path MITM or BGP hijack." },
    scene: draw({
      green: ["resolver"],
      pkt: { id: "d6", host: "resolver", from: "attacker", text: "Wrong Port", lost: true },
      rows: [
        { id: "h", cells: ["Countermeasure", "Search Space", "On-Path Safe?"], tone: "base" },
        { id: "s1", cells: ["Port Randomization", "~4.29B guesses", "No"], tone: "base" },
        { id: "s2", cells: ["DNSSEC Signatures", "Crypto proof", "Yes"], tone: "done" },
      ],
    }),
    counters: counters({ Entropy: "32 bits (TXID+Port)", "On-path": "Vulnerable" }),
    sent: 5,
    lines: [4],
  },
  {
    title: "DNSSEC signs records with RRSIG & DNSKEY",
    text: "DNSSEC adds public-key cryptography to DNS answers. The authoritative zone signs each RRset with its private key, returning an RRSIG signature alongside the zone's DNSKEY public key.",
    scene: draw({
      green: ["resolver", "auth"],
      pkt: { id: "d7", host: "resolver", from: "auth", text: "A + RRSIG", tone: "done" },
      stack: [
        { label: "A: 203.0.113.50", tone: "done", height: 0.42 },
        { label: "RRSIG(bank.example)", tone: "done", height: 0.58 },
        { label: "DNSKEY (Public)", tone: "done", height: 0.42 },
      ],
    }),
    counters: counters({ "DNSSEC record": "RRSIG + DNSKEY", Forgery: "Fails verify" }),
    sent: 5,
    lines: [5],
  },
  {
    title: "Chain of trust from root DS down",
    text: "How does the resolver trust bank.example's DNSKEY? The parent (.example) holds a signed DS hash of that key, chained all the way up to the Root Zone KSK. Spoofed replies fail signature validation and return SERVFAIL.",
    callout: { kind: "idea", text: "DNSSEC authenticates data origin and integrity—even if a spoofed packet wins the UDP race!" },
    scene: draw({
      green: ["client", "resolver", "auth"],
      pkt: { id: "d8", host: "resolver", from: "attacker", text: "Bad RRSIG!", lost: true },
      stack: [
        { label: "Root Trust Anchor", tone: "done", height: 0.42 },
        { label: ".example DS Hash", tone: "done", height: 0.52 },
        { label: "bank DNSKEY + RRSIG", tone: "done", height: 0.62 },
      ],
    }),
    counters: counters({ Forged: "SERVFAIL (rejected)", Trust: "Root -> TLD -> Zone" }),
    sent: 5,
    lines: [6, 7],
  },
  {
    title: "The whole idea",
    text: "Stateless UDP DNS trusts the first reply matching TXID and port, letting attackers poison resolver caches. Randomize source ports, enable DNSSEC validation to verify DS-to-RRSIG chains, and use DoT/DoH for client-to-resolver links.",
    scene: draw({
      green: ["client", "resolver", "auth"],
      pkt: { id: "d9", host: "resolver", from: "attacker", text: "Rejected", lost: true },
    }),
    sent: 5,
  },
];

export const build: BuildSteps = (values) => {
  const spoofRate = readNumber(values.spoofRate, "Forged replies per query", 100, 50_000);
  if (typeof spoofRate === "string") return { error: spoofRate };
  const defense = values.defense.trim().toLowerCase();
  if (defense !== "none" && defense !== "port-rand" && defense !== "dnssec") {
    return { error: "Defense must be none, port-rand, or dnssec." };
  }

  const space = defense === "none" ? 65_536 : 4_294_967_296;
  const hitPct = defense === "dnssec" ? 0 : Math.min(100, (spoofRate / space) * 100);
  const hitLabel = defense === "dnssec" ? "0% (bad RRSIG)" : hitPct >= 0.01 ? `${hitPct.toFixed(2)}%` : `${hitPct.toExponential(1)}%`;

  return {
    steps: [
      {
        title: `Attacker races ${spoofRate} spoofed replies`,
        text: `After triggering an uncached query for x91.bank.example, the attacker blasts ${spoofRate} forged UDP replies before the real nameserver responds.`,
        scene: draw({
          pulse: ["attacker"],
          pkt: { id: "bd1", host: "resolver", from: "attacker", text: `${spoofRate} spoofs`, tone: "active" },
        }),
        counters: counters({ "Spoof burst": spoofRate, Defense: defense }),
        lines: [2],
      },
      {
        title: defense === "dnssec" ? "DNSSEC rejects forged reply signature" : defense === "port-rand" ? "Random ports crush race odds" : "Fixed port leaves TXID exposed",
        text: defense === "dnssec"
          ? `Even if a forged packet guesses TXID and port, it lacks a valid RRSIG under the DS-pinned DNSKEY—0% cache poison risk.`
          : defense === "port-rand"
            ? `32-bit TXID + random UDP port expands the target space to ~4.29B slots, dropping per-query odds to ${hitLabel}.`
            : `Without port randomization, ${spoofRate} guesses against 65,536 TXIDs gives a ${hitLabel} poison chance per query.`,
        scene: draw({
          green: defense === "none" ? [] : ["client", "resolver", "auth"],
          red: defense === "none" ? ["resolver"] : [],
          pkt: {
            id: "bd2",
            host: "resolver",
            from: "attacker",
            text: defense === "dnssec" ? "RRSIG Fail" : defense === "port-rand" ? "Port Miss" : "TXID Hit!",
            lost: defense !== "none",
            tone: defense === "none" ? "active" : undefined,
          },
          rows: [
            { id: "h", cells: ["Defense", "Search Space", "Poison Chance"], tone: "base" },
            { id: "r1", cells: [defense, defense === "dnssec" ? "Ed25519/RSA" : space.toLocaleString(), hitLabel], tone: defense === "none" ? "active" : "done" },
          ],
        }),
        counters: counters({ "Poison odds": hitLabel, Cache: defense === "none" ? "At risk" : "Hardened" }),
        lines: defense === "dnssec" ? [5, 6, 7] : defense === "port-rand" ? [4] : [1, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "dns-cache-poisoning-dnssec",
  title: "DNS Cache Poisoning & DNSSEC",
  seoTitle: "DNS Cache Poisoning & DNSSEC Signatures Explained",
  description:
    "See how spoofed UDP replies race to poison a DNS resolver cache, and how port randomization and DNSSEC RRSIG chains stop forged records.",
  intro:
    "DNS cache poisoning tricks a recursive resolver into caching a forged IP or nameserver record by racing spoofed UDP replies against the real nameserver. Randomizing UDP source ports raises the bar, while DNSSEC validates cryptographic RRSIG signatures all the way from the root.",
  code: [
    "client asks resolver for bank.example",
    "resolver sends UDP query (TXID, src_port)",
    "attacker triggers x91.bank.example + floods",
    "first reply matching (IP, port, TXID) cached",
    "mitigation 1: randomize 16-bit src_port",
    "mitigation 2: fetch RRSIG + DNSKEY records",
    "verify RRSIG(RRset, DNSKEY) & DS parent hash",
    "if signature invalid: drop + return SERVFAIL",
  ],
  steps,
  exchange,
  input: [
    { name: "spoofRate", label: "Forged replies per query (100-50000)", value: "2000" },
    { name: "defense", label: "Defense: none, port-rand, or dnssec", value: "dnssec" },
  ],
  questions: [
    {
      after: "Kaminsky race floods uncached subdomains",
      ask: "Why does the Kaminsky attack query random non-existent subdomains like x91.bank.example?",
      options: [
        "To bypass the cached TTL of bank.example and force fresh NS lookups",
        "Because subdomains skip UDP checksum verification",
        "To overflow the client browser's local hosts file",
      ],
      answer: 0,
      why: "Random subdomains miss the cache, forcing the resolver to query the authoritative NS so the attacker can attach forged NS + glue records for the parent domain.",
    },
    {
      after: "DNSSEC signs records with RRSIG & DNSKEY",
      ask: "Does DNSSEC encrypt DNS queries so eavesdroppers cannot see which site you visit?",
      options: [
        "Yes, RRSIG encrypts the domain name",
        "No, DNSSEC provides integrity and authenticity, not confidentiality",
        "Yes, if the resolver uses UDP port 443",
      ],
      answer: 1,
      why: "DNSSEC signs records in plaintext for authenticity; DNS-over-TLS (DoT) or DNS-over-HTTPS (DoH) encrypts queries in transit.",
    },
  ],
  notes: [
    {
      title: "Why DNSSEC is not encryption",
      paragraphs: [
        "DNSSEC guarantees that an answer actually came from the zone owner and was not tampered with in transit. It does not hide domain names on the wire.",
        "Pair DNSSEC validation on the resolver with DNS-over-TLS (DoT) or DNS-over-HTTPS (DoH) between clients and resolvers for transport privacy.",
      ],
    },
    {
      title: "Inspecting DNSSEC validation with dig",
      code: [
        {
          language: "Shell",
          source: `# Look for the 'ad' (Authenticated Data) flag and RRSIG\ndig +dnssec +multi cloudflare.com A\n\n# Check a deliberately broken DNSSEC test domain (expect SERVFAIL)\ndig dnssec-failed.org A`,
        },
      ],
    },
    {
      title: "Operational hardening checklist",
      list: [
        "Enable DNSSEC validation (`dnssec-validation auto`) on every recursive resolver.",
        "Use random UDP source ports (RFC 5452) and DNS 0x20 mixed-case query encoding for legacy unsigned domains.",
        "Protect against DNS fragmentation attacks by keeping EDNS0 buffer sizes at 1232 bytes and falling back to TCP on truncation.",
      ],
    },
  ],
  keywords: [
    "DNS cache poisoning",
    "Kaminsky attack",
    "DNSSEC",
    "RRSIG",
    "DNSKEY",
    "source port randomization",
  ],
  related: [
    { path: "/networking/dns", why: "Follow the normal recursive DNS lookup flow from stub to root, TLD, and authoritative NS." },
    { path: "/security/digital-signatures", why: "See how asymmetric signatures detect tampered messages without shared secrets." },
    { path: "/security/x509-certificates-and-ca", why: "Compare DNSSEC's root-to-zone DS chain against TLS CA certificate chains." },
  ],
};
