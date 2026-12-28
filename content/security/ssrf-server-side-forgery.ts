import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack, table } from "../security";

const NODES: Record<string, Place> = {
  attacker: [-11, 5],
  app: [-2.5, 4],
  public: [5.5, 1],
  internal: [5.5, 7],
  imds: [12.5, 4],
};

const LINKS: LinkSpec[] = [
  ["attacker", "app"],
  ["app", "public"],
  ["app", "internal"],
  ["app", "imds"],
];

type NodeId = keyof typeof NODES;
type TargetKind = "public" | "metadata" | "decimal-ip";
type DefenseKind = "none" | "blocklist" | "allowlist-imdsv2";

type DrawOpts = {
  green?: NodeId[];
  red?: NodeId[];
  pulse?: NodeId[];
  pkt?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], pkt, pkt2, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: NodeId, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "app", piece: "server", place: NODES.app, name: "Backend Fetcher", tone: toneOf("app"), pulse: pulse.includes("app") },
    { id: "public", piece: "server", place: NODES.public, name: "Public Web", tone: toneOf("public"), pulse: pulse.includes("public") },
    { id: "internal", piece: "database", place: NODES.internal, name: "Internal API", tone: toneOf("internal"), pulse: pulse.includes("internal") },
    { id: "imds", piece: "cache", place: NODES.imds, name: "169.254.169.254", tone: toneOf("imds"), pulse: pulse.includes("imds") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...extra,
  ]);
}

const layers = (items: { label: string; tone?: Tone; pulse?: boolean }[]): Entity[] =>
  ringStack("ssrf-layers", [-6.2, 11.5], items);

const steps: Step[] = [
  {
    title: "Why servers fetch URLs for users",
    text: "Webhooks, avatar importers, and link previews ask your backend to fetch a user-supplied URL. Because the request originates inside your private VPC, internal firewalls treat Backend Fetcher as trusted.",
    scene: draw({
      green: ["app", "public"],
      pkt: { id: "s0", host: "public", from: "app", text: "GET /logo.png", tone: "done" },
    }),
    counters: counters({ Origin: "Inside VPC", Target: "Public CDN" }),
    lines: [0],
  },
  {
    title: "Weaponizing the URL into internal SSRF",
    text: "Instead of a public image URL, the attacker submits http://10.0.0.5:8080/admin. Backend Fetcher blindly connects inside the VPC, scanning ports and hitting internal admin APIs unreachable from the internet.",
    scene: draw({
      red: ["app", "internal"],
      pulse: ["internal"],
      pkt: { id: "s1", host: "app", from: "attacker", text: "url=10.0.0.5", tone: "active" },
      pkt2: { id: "s1b", host: "internal", from: "app", text: "GET /admin", tone: "active" },
    }),
    counters: counters({ Bypassed: "Edge Firewall", Accessed: "Internal VPC" }),
    lines: [1],
  },
  {
    title: "Querying 169.254.169.254 cloud metadata",
    text: "Cloud VMs expose an Instance Metadata Service at link-local 169.254.169.254. Under IMDSv1, a single unauthenticated GET returns temporary IAM role credentials, user-data scripts, and instance identity tokens.",
    callout: { kind: "watch-out", text: "Stolen IMDS IAM credentials work from outside your VPC until they expire—turning SSRF into cloud account compromise." },
    scene: draw({
      red: ["app", "imds"],
      pulse: ["imds"],
      pkt: { id: "s2", host: "imds", from: "app", text: "GET /iam/creds", tone: "active" },
      extra: layers([
        { label: "url=169.254...", tone: "active" },
        { label: "IMDSv1 GET", tone: "active", pulse: true },
        { label: "IAM Keys Leaked", tone: "active" },
      ]),
    }),
    counters: counters({ Endpoint: "169.254.169.254", Auth: "None (IMDSv1)" }),
    lines: [1],
  },
  {
    title: "Why naive IP blocklists fail",
    text: "Blocking the literal string '169.254' or '127.0.0.1' fails immediately. Attackers encode 169.254.169.254 as decimal 2852039166, hex 0xa9fea9fe, IPv6-mapped ::ffff:169.254.169.254, or octal forms accepted by OS sockets.",
    scene: draw({
      red: ["app", "imds"],
      pulse: ["app"],
      pkt: { id: "s3", host: "imds", from: "app", text: "2852039166", tone: "active" },
      extra: table("bypass-tbl", [-5.4, 11.5], [
        { id: "dec", cells: ["Decimal", "http://2852039166/", "Passes regex"], tone: "active" },
        { id: "hex", cells: ["Hex", "http://0xa9fea9fe/", "Passes regex"], tone: "active" },
        { id: "v6", cells: ["IPv6-map", "[::ffff:a9fe:a9fe]", "Resolves IMDS"], tone: "active" },
      ]),
    }),
    counters: counters({ Filter: "String blocklist", Bypass: "Numeric / IPv6" }),
    lines: [2],
  },
  {
    title: "HTTP redirects and DNS rebinding TOCTOU",
    text: "Checking DNS once before calling fetch() leaves a race condition. A public URL can return a 302 redirect to 169.254.169.254, or a 0-second TTL DNS record can rebind to 127.0.0.1 on the second lookup.",
    scene: draw({
      red: ["app", "imds"],
      pulse: ["imds"],
      pkt: { id: "s4a", host: "public", from: "app", text: "302 -> IMDS", tone: "active" },
      pkt2: { id: "s4b", host: "imds", from: "app", text: "Follows 302!", tone: "active" },
      extra: layers([
        { label: "DNS #1: Public IP", tone: "done" },
        { label: "302 / Rebind", tone: "active", pulse: true },
        { label: "connect(169.254)", tone: "active" },
      ]),
    }),
    counters: counters({ Bug: "TOCTOU race", Vector: "302 or DNS TTL=0" }),
    lines: [3],
  },
  {
    title: "Fix: Disable redirects and pin resolved IP",
    text: "Resolve DNS once, reject loopback, private, and link-local CIDRs (10.0.0.0/8, 127.0.0.0/8, 169.254.0.0/16, ::1, fc00::/7), disable redirects, and connect directly to the checked IP—or require a strict domain allowlist.",
    callout: { kind: "idea", text: "Pinning the validated IP in the socket dialer prevents DNS rebinding between check time and connect time." },
    scene: draw({
      green: ["app", "internal", "imds"],
      pkt: { id: "s5", host: "imds", from: "app", text: "169.254 CIDR", lost: true },
      extra: layers([
        { label: "Scheme == https", tone: "done" },
        { label: "Resolve + Pin IP", tone: "done" },
        { label: "Deny Private CIDR", tone: "done" },
        { label: "Redirects: Off", tone: "done" },
      ]),
    }),
    counters: counters({ Redirects: "Disabled", "Private CIDRs": "Blocked" }),
    lines: [4, 5, 6],
  },
  {
    title: "Defense in depth: IMDSv2 and egress proxy",
    text: "Enforce IMDSv2 so metadata requests require a session token from a PUT request with HTTP hop limit 1. Route all user-triggered fetches through an isolated egress proxy with zero internal VPC routes.",
    callout: { kind: "cost", text: "A dedicated egress proxy adds a network hop and certificate ops, but removes internal reachability entirely." },
    scene: draw({
      green: ["app", "internal", "imds"],
      pkt: { id: "s6", host: "imds", from: "app", text: "401 No Token", lost: true },
      extra: layers([
        { label: "Isolated Proxy", tone: "done" },
        { label: "IMDSv2 PUT Token", tone: "done" },
        { label: "Hop Limit = 1", tone: "done" },
      ]),
    }),
    counters: counters({ Metadata: "IMDSv2 required", Egress: "Isolated proxy" }),
    lines: [7, 8],
  },
  {
    title: "The whole idea",
    text: "SSRF turns backend URL fetchers into internal proxies targeting VPC services and 169.254.169.254 metadata. Stop it with strict allowlists, IP-pinned non-redirecting egress proxies blocking private CIDRs, and mandatory IMDSv2.",
    scene: draw({
      green: ["app", "public", "internal", "imds"],
      pkt: { id: "s7", host: "public", from: "app", text: "Safe Fetch", tone: "done" },
      extra: layers([
        { label: "Allowlist + Pin IP", tone: "done" },
        { label: "Egress Isolation", tone: "done" },
        { label: "IMDSv2 Token", tone: "done" },
      ]),
    }),
  },
];

function parseTarget(raw: string): TargetKind | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (v === "public" || v.includes("example")) return "public";
  if (v === "metadata" || v.includes("169.254")) return "metadata";
  if (v === "decimal-ip" || v === "decimal" || v.includes("2852039166")) return "decimal-ip";
  return null;
}

export const build: BuildSteps = (values) => {
  const target = parseTarget(values.target);
  if (!target) return { error: "Enter target: public, metadata, or decimal-ip." };
  const defense = values.defense.trim().toLowerCase() as DefenseKind;
  if (!defense) return { error: "Choose defense: none, blocklist, or allowlist-imdsv2." };
  if (defense !== "none" && defense !== "blocklist" && defense !== "allowlist-imdsv2") {
    return { error: "Defense must be none, blocklist, or allowlist-imdsv2." };
  }

  const isEvil = target !== "public";
  const blocked =
    isEvil && (defense === "allowlist-imdsv2" || (defense === "blocklist" && target === "metadata"));
  const host: NodeId = target === "public" ? "public" : "imds";

  return {
    steps: [
      {
        title: `Fetch request parsed (${target})`,
        text: `Backend Fetcher receives ${target === "public" ? "https://cdn.example/img.png" : target === "metadata" ? "http://169.254.169.254/latest/" : "http://2852039166/latest/"} and resolves the destination IP.`,
        scene: draw({
          red: isEvil ? ["app"] : [],
          green: isEvil ? [] : ["app", "public"],
          pkt: { id: "b1", host: "app", from: "attacker", text: target, tone: isEvil ? "active" : "done" },
        }),
        counters: counters({ Target: target, Defense: defense }),
        lines: [0, 2],
      },
      {
        title: blocked ? "Blocked before metadata leaks" : isEvil ? "IMDS returns IAM credentials" : "Public asset fetched safely",
        text: blocked
          ? `${defense} rejects the link-local destination before any IAM credential leaves 169.254.169.254.`
          : isEvil
            ? `${defense === "blocklist" ? "String blocklist misses decimal 2852039166!" : "No defense stops it."} IMDSv1 leaks temporary IAM keys.`
            : "Public CDN host passes validation and returns the image safely.",
        scene: draw({
          red: !blocked && isEvil ? ["app", "imds"] : [],
          green: blocked || !isEvil ? ["app", "imds", "public"] : [],
          pulse: !blocked && isEvil ? ["imds"] : [],
          pkt: {
            id: "b2",
            host,
            from: "app",
            text: blocked ? "Blocked!" : isEvil ? "IAM Keys!" : "200 OK",
            tone: blocked ? undefined : isEvil ? "active" : "done",
            lost: blocked,
          },
        }),
        counters: counters({
          Outcome: blocked ? "403 Blocked" : isEvil ? "IAM Leaked" : "200 OK",
          Safe: blocked || !isEvil ? "Yes" : "No",
        }),
        lines: blocked ? [4, 5, 7] : isEvil ? [1, 2] : [0],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "ssrf-server-side-forgery",
  title: "SSRF: Server-Side Request Forgery",
  seoTitle: "SSRF Explained: Cloud Metadata & Fetcher Defense",
  description:
    "Watch how SSRF tricks a backend server into querying 169.254.169.254 cloud metadata, bypassing IP blocklists, and how IMDSv2 stops it.",
  intro:
    "Server-Side Request Forgery (SSRF) tricks a server into making HTTP requests to destinations chosen by an attacker. Because the request originates from inside your trusted network, attackers reach internal admin APIs and cloud metadata services like 169.254.169.254.",
  code: [
    "def fetch_preview(url):",
    "  return http.get(url) # Unsafe SSRF",
    "  if '169.254' in url: deny() # Bypassed",
    "  # 302 redirect or DNS rebinding race",
    "def safe_fetch(url):",
    "  ip = resolve_once_and_pin(url)",
    "  reject_if_private_or_link_local(ip)",
    "  return http.get(ip, redirects=False)",
    "  # + Require IMDSv2 PUT session token",
  ],
  steps,
  input: [
    { name: "target", label: "Target (public, metadata, decimal-ip)", value: "metadata" },
    { name: "defense", label: "Defense (none, blocklist, allowlist-imdsv2)", value: "allowlist-imdsv2" },
  ],
  questions: [
    {
      after: "Why naive IP blocklists fail",
      ask: "Why does filtering out the literal substring '169.254.169.254' fail to prevent metadata SSRF?",
      options: [
        "Alternate IP encodings (decimal, hex, IPv6-mapped), 302 redirects, and DNS names still resolve to 169.254.169.254",
        "Cloud metadata services automatically listen on port 443 of public domains",
        "HTTP clients reject dotted-quad IPv4 addresses by default",
      ],
      answer: 0,
      why: "URL parsers and OS resolvers normalize decimal/hex/IPv6-mapped forms or follow redirects to 169.254.169.254 after string checks pass.",
    },
    {
      after: "Fix: Disable redirects and pin resolved IP",
      ask: "Why must a safe fetcher pin the resolved IP address instead of validating DNS first and then calling fetch(url)?",
      options: [
        "To close the TOCTOU window where a short-TTL DNS record rebinds to an internal IP on the second lookup",
        "Because TLS certificates only work when connecting to raw IP addresses",
        "Because pinning skips TCP handshakes entirely",
      ],
      answer: 0,
      why: "DNS rebinding returns a public IP during validation and a private IP milliseconds later when the HTTP library re-resolves.",
    },
  ],
  notes: [
    {
      title: "High-value SSRF targets",
      list: [
        "169.254.169.254 (AWS/GCP/Azure) and 169.254.170.2 (ECS task metadata): IAM role keys and tokens.",
        "127.0.0.1 / ::1: local Redis, sidecar proxies, admin debug endpoints, or kubelet APIs.",
        "Private RFC 1918 subnets (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16): internal microservices without edge auth.",
      ],
    },
    {
      title: "Why IMDSv2 stops classic SSRF",
      paragraphs: [
        "IMDSv1 answers plain HTTP GET requests, which SSRF, open redirects, and XML external entities can easily emit. IMDSv2 requires an initial PUT request to obtain a session token and checks that IP TTL hop limit stays at 1, blocking reverse proxies and simple GET-based SSRF.",
      ],
    },
    {
      title: "Defense-in-depth checklist",
      list: [
        "Prefer a strict hostname allowlist over a blocklist whenever business requirements allow.",
        "Disable HTTP redirects and non-HTTP schemes (file://, gopher://, dict://).",
        "Route external fetches through an isolated egress proxy outside your internal VPC routing.",
      ],
    },
  ],
  keywords: [
    "ssrf",
    "server side request forgery",
    "169.254.169.254",
    "imdsv2",
    "dns rebinding",
    "cloud metadata",
    "egress proxy",
  ],
  related: [
    { path: "/security/metadata-service-ssrf-defense", why: "Dive deeper into IMDSv2, hop limits, and cloud IAM credential protection." },
    { path: "/security/firewalls", why: "Understand why perimeter firewalls trust internal VPC egress by default." },
    { path: "/security/cloud-iam-privilege-escalation", why: "See what attackers do once temporary IAM keys are stolen via SSRF." },
  ],
};
