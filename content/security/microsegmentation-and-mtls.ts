import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack } from "../security";

type SourcePod = "web" | "billing" | "debug";
type TargetSvc = "orders" | "billing" | "vault";

const NODES: Record<string, Place> = {
  ingress: [-11, 4],
  web: [-3.5, 1.5],
  ca: [-3.5, 7],
  orders: [4, 1.5],
  billing: [4, 6.5],
  vault: [11.5, 4],
};

const LINKS: LinkSpec[] = [
  ["ingress", "web"],
  ["ca", "web", { dashed: true, tone: "done" }],
  ["ca", "orders", { dashed: true, tone: "done" }],
  ["web", "orders"],
  ["web", "billing"],
  ["web", "vault"],
  ["orders", "vault"],
  ["billing", "vault"],
];

type RowSpec = { id: string; cells: string[]; tone?: Tone; tones?: (Tone | undefined)[] };
type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutCa?: boolean;
  webName?: string;
  tunnels?: [keyof typeof NODES, keyof typeof NODES][];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean; right?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean; right?: boolean };
  stack?: LayerSpec[];
  rows?: RowSpec[];
  rings?: { label: string; tone?: Tone; pulse?: boolean }[];
  extra?: Entity[];
};

function draw({
  green = [],
  red = [],
  pulse = [],
  withoutCa = false,
  webName = "Web Frontend",
  tunnels = [],
  pkt,
  pkt2,
  stack,
  rows,
  rings,
  extra = [],
}: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined =>
    red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "ingress", piece: "gate", place: NODES.ingress, name: "Cluster Ingress", tone: toneOf("ingress"), pulse: pulse.includes("ingress") },
    { id: "web", piece: "server", place: NODES.web, name: webName, tone: toneOf("web"), pulse: pulse.includes("web") },
    ...(!withoutCa
      ? [{ id: "ca", piece: "gate" as const, place: NODES.ca, name: "Mesh CA (SPIFFE)", tone: toneOf("ca"), pulse: pulse.includes("ca") }]
      : []),
    { id: "orders", piece: "server", place: NODES.orders, name: "Orders API", tone: toneOf("orders"), pulse: pulse.includes("orders") },
    { id: "billing", piece: "server", place: NODES.billing, name: "Billing Pod", tone: toneOf("billing"), pulse: pulse.includes("billing") },
    { id: "vault", piece: "database", place: NODES.vault, name: "Secrets Vault", tone: toneOf("vault"), pulse: pulse.includes("vault") },
  ];

  const links: LinkSpec[] = LINKS.filter(([a, b]) => !(withoutCa && (a === "ca" || b === "ca"))).map(([a, b, opts]) => {
    const isTun = tunnels.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
    return isTun ? [a, b, { dashed: true, tone: "done" }] : [a, b, opts];
  });

  return topology(nodes, links, [
    ...(pkt
      ? [
          packetAt(
            pkt.id,
            pkt.host,
            pkt.from,
            pkt.right ? rightOf(NODES[pkt.host]) : leftOf(NODES[pkt.host]),
            pkt.text,
            { tone: pkt.tone, lost: pkt.lost, size: 0.72 },
          ),
        ]
      : []),
    ...(pkt2
      ? [
          packetAt(
            pkt2.id,
            pkt2.host,
            pkt2.from,
            pkt2.right ? rightOf(NODES[pkt2.host]) : leftOf(NODES[pkt2.host]),
            pkt2.text,
            { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 },
          ),
        ]
      : []),
    ...(stack ? headerStack("svid", [-5.8, 11.5], stack) : []),
    ...(rows ? ruleTable("pol", [-5.4, 11.5], rows) : []),
    ...(rings ? ringStack("mtls", [-5.4, 11.5], rings) : []),
    ...extra,
  ]);
}

export function checkEastWestPolicy(source: SourcePod, target: TargetSvc) {
  if (source === "web" && target === "orders") return { l4: true, l7: true, allowed: true, reason: "Allowed: web -> orders (GET/POST)" };
  if (source === "billing" && target === "vault") return { l4: true, l7: true, allowed: true, reason: "Allowed: billing -> vault (mTLS)" };
  return { l4: false, l7: false, allowed: false, reason: `Default-deny: ${source} -> ${target} blocked` };
}

const steps: Step[] = [
  {
    title: "Flat east-west networks invite lateral moves",
    text: "Clusters often guard north-south ingress heavily while leaving east-west pod-to-pod traffic wide open. Once an attacker gets code execution on Web Frontend, they can directly probe Billing and Secrets Vault inside the cluster.",
    scene: draw({
      withoutCa: true,
      red: ["web", "billing", "vault"],
      pulse: ["web", "vault"],
      pkt: { id: "lat1", host: "vault", from: "web", text: "Port Scan!", tone: "active" },
    }),
    counters: counters({ "East-West": "Open Flat Mesh", "Blast Radius": "All Pods" }),
    lines: [0],
  },
  {
    title: "IP allowlists break in ephemeral clusters",
    text: "Static IP firewall rules fail in Kubernetes because pods scale, crash, and reschedule onto new IP addresses every minute. Relying on pod IPs either breaks legitimate calls or trusts the wrong pod after IP reuse.",
    callout: { kind: "watch-out", text: "In dynamic clusters, pod IP addresses identify a temporary slot, not a trusted service." },
    scene: draw({
      withoutCa: true,
      pulse: ["orders"],
      rows: [
        { id: "h", cells: ["Pod", "Old IP", "New IP", "Static Rule"], tone: "base" },
        { id: "p1", cells: ["web-7f", "10.4.1.9", "10.4.8.22", "Broken!"], tones: ["base", "done", "active", "active"] },
        { id: "p2", cells: ["rogue-x", "-", "10.4.1.9", "Wrongly Trusted!"], tones: ["base", "muted", "active", "active"] },
      ],
    }),
    counters: counters({ "Pod Lifespan": "Minutes", "IP Rules": "Stale & Unsafe" }),
    lines: [1],
  },
  {
    title: "Workload identity via SPIFFE SVIDs",
    text: "Instead of IP addresses, a Mesh CA issues each workload a short-lived X.509 certificate (SVID) containing a cryptographic SPIFFE ID like spiffe://prod/ns/shop/sa/web. Identity follows the service everywhere.",
    scene: draw({
      green: ["ca", "web", "orders"],
      pkt: { id: "svid", host: "web", from: "ca", text: "SVID Cert", tone: "done" },
      stack: [
        { label: "X.509 Cert", tone: "base" },
        { label: "SAN: spiffe://prod/sa/web", tone: "done", height: 0.62 },
        { label: "TTL: 1h (Auto-Rotated)", tone: "done" },
      ],
    }),
    counters: counters({ "Identity": "SPIFFE SVID", "Cert TTL": "1 hour" }),
    lines: [2],
  },
  {
    title: "Mutual TLS authenticates both peers",
    text: "Sidecar proxies (or ambient eBPF meshes) wrap every east-west call in mutual TLS. Both Web Frontend and Orders API verify each other's SVID certificates before encrypting the stream—defeating spoofed pods on the wire.",
    scene: draw({
      green: ["ca", "web", "orders"],
      tunnels: [["web", "orders"]],
      pkt: { id: "mtls", host: "orders", from: "web", text: "mTLS Verified", tone: "done" },
      rings: [
        { label: "Client SVID OK", tone: "done" },
        { label: "Server SVID OK", tone: "done" },
        { label: "Encrypted Channel", tone: "done", pulse: true },
      ],
    }),
    counters: counters({ Auth: "Mutual X.509", Wire: "TLS 1.3 Encrypted" }),
    lines: [3, 4],
  },
  {
    title: "Default-deny L3/L4 NetworkPolicies",
    text: "At the CNI kernel layer, a default-deny NetworkPolicy drops all pod-to-pod packets unless explicitly allowed by namespace and pod labels. When Web Frontend probes Secrets Vault on port 8200, packets drop silently before reaching any socket.",
    callout: { kind: "idea", text: "Start every namespace with a default-deny ingress and egress policy, then open only explicit pairs." },
    scene: draw({
      green: ["ca", "orders", "billing", "vault"],
      red: ["web"],
      tunnels: [["web", "orders"]],
      pkt: { id: "dropv", host: "vault", from: "web", text: "TCP 8200", lost: true },
      rows: [
        { id: "h", cells: ["Source", "Dest", "Port", "CNI Policy"], tone: "base" },
        { id: "n1", cells: ["*", "*", "*", "DEFAULT DENY"], tone: "active" },
        { id: "n2", cells: ["web", "orders", "8080", "ALLOW"], tone: "done" },
        { id: "n3", cells: ["web", "vault", "8200", "DROP"], tone: "active" },
      ],
    }),
    counters: counters({ Baseline: "Default-Deny", "web -> vault": "Dropped L3/L4" }),
    lines: [5, 6],
  },
  {
    title: "L7 AuthorizationPolicy restricts methods",
    text: "L4 firewalls allow all HTTP paths over port 8080. Mesh L7 policies bind the verified mTLS SPIFFE principal to allowed methods and paths—so Web Frontend can call GET /orders, while DELETE /orders is rejected with 403.",
    scene: draw({
      green: ["ca", "web", "orders"],
      tunnels: [["web", "orders"]],
      pkt: { id: "l7", host: "orders", from: "web", text: "DELETE -> 403", lost: true },
      rows: [
        { id: "h", cells: ["Principal", "Method + Path", "Decision"], tone: "base" },
        { id: "l1", cells: ["sa/web", "GET /orders/*", "ALLOW"], tone: "done" },
        { id: "l2", cells: ["sa/web", "DELETE /orders/*", "DENY (403)"], tone: "active" },
      ],
    }),
    counters: counters({ Enforcement: "SPIFFE + L7 HTTP" }),
    lines: [7],
  },
  {
    title: "Lateral movement hits a brick wall",
    text: "Replay the breach: Web Frontend is compromised via an app bug. Attempts to reach Secrets Vault drop at the CNI firewall, and Billing rejects the missing Billing client SVID—containing the compromise inside one pod.",
    scene: draw({
      webName: "Compromised Web",
      red: ["web"],
      pulse: ["web"],
      green: ["ca", "orders", "billing", "vault"],
      tunnels: [["billing", "vault"]],
      pkt: { id: "b1", host: "billing", from: "web", text: "Blocked!", lost: true },
      pkt2: { id: "b2", host: "vault", from: "web", text: "Dropped!", lost: true },
    }),
    counters: counters({ "Compromised": "Web only", "Billing & Vault": "Untouched" }),
    lines: [6, 7],
  },
  {
    title: "Operational costs: cert rotation & bypass",
    text: "Sidecar mTLS adds ~1–2 ms per hop and requires automated short-lived cert rotation. Enforce CNI redirection so pods cannot bypass sidecars directly, and audit PERMISSIVE mTLS telemetry before flipping namespaces to STRICT mode.",
    callout: { kind: "cost", text: "Flipping STRICT mTLS without auditing legacy health checks or cronjobs breaks legitimate traffic." },
    scene: draw({
      green: ["ca", "web", "orders", "billing", "vault"],
      tunnels: [["web", "orders"], ["billing", "vault"]],
      rows: [
        { id: "h", cells: ["Practice", "Why It Matters"], tone: "base" },
        { id: "o1", cells: ["PERMISSIVE -> STRICT", "Avoids silent outage on rollout"], tone: "done" },
        { id: "o2", cells: ["Block sidecar bypass", "Stops raw-socket evasion"], tone: "done" },
        { id: "o3", cells: ["Auto-rotate 1h SVIDs", "Limits stolen cert window"], tone: "done" },
      ],
    }),
    counters: counters({ Overhead: "~1-2 ms/hop", Mode: "STRICT mTLS" }),
    lines: [8, 9],
  },
  {
    title: "The whole idea",
    text: "Microsegmentation replaces flat cluster trust with isolated workload islands. Default-deny CNI NetworkPolicies, cryptographic SPIFFE mTLS sidecars, and L7 method policies ensure one compromised pod cannot move laterally.",
    scene: draw({
      green: ["ingress", "ca", "web", "orders", "billing", "vault"],
      tunnels: [["web", "orders"], ["billing", "vault"]],
      pkt: { id: "ok1", host: "orders", from: "web", text: "mTLS GET", tone: "done" },
      pkt2: { id: "ok2", host: "vault", from: "billing", text: "mTLS Read", tone: "done" },
    }),
  },
];

export const build: BuildSteps = (values) => {
  const source = values.source.trim().toLowerCase() as SourcePod;
  const target = values.target.trim().toLowerCase() as TargetSvc;
  if (source !== "web" && source !== "billing" && source !== "debug") {
    return { error: "Source pod must be web, billing, or debug." };
  }
  if (target !== "orders" && target !== "billing" && target !== "vault") {
    return { error: "Target must be orders, billing, or vault." };
  }
  if (source === target) return { error: "Pick a different source and target service." };

  const policy = checkEastWestPolicy(source, target);
  const srcNode: keyof typeof NODES = source === "billing" ? "billing" : "web";
  const srcLabel = source === "debug" ? "Rogue Debug Pod" : source === "billing" ? "Billing Pod" : "Web Frontend";

  return {
    steps: [
      {
        title: `1. ${source} initiates call to ${target}`,
        text: `Workload ${source} (spiffe://prod/sa/${source}) attempts an east-west TCP connection toward ${target} inside the cluster.`,
        scene: draw({
          webName: source === "debug" ? "Rogue Debug Pod" : "Web Frontend",
          red: source === "debug" ? ["web"] : [],
          green: source !== "debug" ? [srcNode, "ca"] : ["ca"],
          pkt: {
            id: "m1",
            host: target,
            from: srcNode,
            text: `sa/${source}`,
            tone: policy.allowed ? "done" : "active",
          },
        }),
        counters: counters({ Source: `sa/${source}`, Target: target }),
        lines: [2, 3],
      },
      {
        title: policy.allowed ? "2. NetworkPolicy & mTLS SVID pass" : "2. Default-deny & L7 policy block call",
        text: policy.allowed
          ? `CNI NetworkPolicy permits ${source} -> ${target}, and both sidecars verify each other's SPIFFE mTLS certificates and L7 rule.`
          : `Default-deny NetworkPolicy and L7 AuthorizationPolicy have no allow rule for ${source} -> ${target}. The connection is dropped immediately.`,
        scene: draw({
          webName: srcLabel === "Billing Pod" ? "Web Frontend" : srcLabel,
          red: policy.allowed ? [] : [srcNode],
          green: policy.allowed ? ["ca", srcNode, target] : ["ca", target],
          tunnels: policy.allowed ? [[srcNode, target]] : [],
          pkt: policy.allowed
            ? { id: "m2", host: target, from: srcNode, text: "mTLS Allow", tone: "done" }
            : { id: "m2", host: target, from: srcNode, text: "DENY!", lost: true },
          rows: [
            { id: "h", cells: ["Check", "Rule", "Result"], tone: "base" },
            { id: "r1", cells: ["CNI L3/L4", `${source} -> ${target}`, policy.l4 ? "ALLOW" : "DROP"], tones: ["base", "base", policy.l4 ? "done" : "active"] },
            { id: "r2", cells: ["mTLS + L7", `sa/${source}`, policy.l7 ? "ALLOW" : "DENY"], tones: ["base", "base", policy.l7 ? "done" : "active"] },
          ],
        }),
        counters: counters({ Policy: policy.allowed ? "ALLOW" : "DENY" }),
        lines: policy.allowed ? [4, 6, 7] : [5, 6],
      },
      {
        title: policy.allowed ? `3. Encrypted east-west call succeeds` : `3. Lateral path to ${target} contained`,
        text: policy.allowed
          ? `${target} serves the authenticated mTLS request from ${source}, while unrelated services remain unreachable.`
          : `${target} receives zero packets from ${source}. Microsegmentation keeps lateral probes strictly contained.`,
        scene: draw({
          webName: srcLabel === "Billing Pod" ? "Web Frontend" : srcLabel,
          green: ["ca", "orders", "billing", "vault", ...(policy.allowed ? [srcNode] : [])],
          red: policy.allowed ? [] : [srcNode],
          tunnels: policy.allowed ? [[srcNode, target]] : [],
          pkt: policy.allowed ? { id: "m3", host: target, from: srcNode, text: "200 mTLS", tone: "done" } : undefined,
        }),
        counters: counters({ Outcome: policy.allowed ? "Encrypted OK" : "Contained" }),
        lines: [9],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "microsegmentation-and-mtls",
  title: "Microsegmentation & Service mTLS",
  seoTitle: "Microsegmentation, East-West Firewalls & Service mTLS",
  description:
    "See how default-deny east-west workload firewalls and SPIFFE mTLS sidecars block lateral movement inside Kubernetes and service clusters.",
  intro:
    "Perimeter firewalls guard north-south traffic entering a cluster, yet inside the cluster pods often talk freely on a flat east-west network. Microsegmentation pairs default-deny workload firewalls with mutual TLS (mTLS) identities so a single compromised service cannot move laterally.",
  code: [
    "# Flat mesh: compromised pod scans all pods",
    "# Static IP rules fail when pods reschedule",
    "svid = ca.issue('spiffe://prod/shop/sa/web')",
    "mtls(peer): verify_san(peer) & encrypt()",
    "default_policy: deny all east-west traffic",
    "cni_allow: label=web -> label=orders port=8080",
    "if not cni_allow(src, dst, port): drop_l4()",
    "l7_allow: principal('sa/web') -> GET '/orders/*'",
    "rollout: audit PERMISSIVE mTLS -> enforce STRICT",
    "rotate(svid, ttl='1h') & block_sidecar_bypass()",
  ],
  steps,
  input: [
    { name: "source", label: "Source pod: web, billing, or debug", value: "web" },
    { name: "target", label: "Target: orders, billing, or vault", value: "vault" },
  ],
  questions: [
    {
      after: "IP allowlists break in ephemeral clusters",
      ask: "Why do mTLS service meshes identify workloads with SPIFFE URIs instead of IP addresses?",
      options: [
        "Pod IPs change constantly on restarts and scaling, whereas a signed SVID proves service identity anywhere",
        "IPv4 addresses cannot be routed inside Kubernetes clusters",
        "SPIFFE URIs skip TCP handshakes to double network speed",
      ],
      answer: 0,
      why: "Cryptographic workload identities stay tied to the service account rather than an ephemeral pod IP.",
    },
    {
      after: "L7 AuthorizationPolicy restricts methods",
      ask: "What threat does an L7 AuthorizationPolicy block that an L4 NetworkPolicy cannot?",
      options: [
        "A compromised allowed caller invoking forbidden HTTP verbs/paths like DELETE over an open port",
        "Physical fiber cuts between data center racks",
        "Ethernet ARP broadcasts on home Wi-Fi",
      ],
      answer: 0,
      why: "L4 NetworkPolicy only filters IP and port; L7 mesh policies inspect authenticated HTTP methods and paths.",
    },
    {
      after: "Lateral movement hits a brick wall",
      ask: "When Web Frontend is compromised, what happens to its connection attempt toward Secrets Vault?",
      options: [
        "Default-deny CNI policy drops the packets and missing mTLS identity blocks authorization",
        "Secrets Vault sends its private keys over plaintext HTTP",
        "The Mesh CA automatically grants Web Frontend admin access to Vault",
      ],
      answer: 0,
      why: "Default-deny east-west rules drop unauthorized pod pairs at L3/L4, backed by mTLS identity checks.",
    },
  ],
  notes: [
    {
      title: "Kubernetes NetworkPolicy + Istio AuthorizationPolicy",
      paragraphs: [
        "Combine CNI-level NetworkPolicies (L3/L4) with service-mesh AuthorizationPolicies (mTLS + L7) for defense-in-depth inside the cluster.",
      ],
      code: [
        {
          language: "YAML",
          source: `apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata: { name: default-deny-all }\nspec:\n  podSelector: {}\n  policyTypes: [Ingress, Egress]\n---\napiVersion: security.istio.io/v1\nkind: AuthorizationPolicy\nspec:\n  rules:\n  - from: [{ source: { principals: ["cluster.local/ns/shop/sa/web"] } }]\n    to: [{ operation: { methods: ["GET"], paths: ["/orders/*"] } }]`,
        },
      ],
    },
    {
      title: "Sidecar vs sidecarless (eBPF / Ambient) meshes",
      list: [
        "Sidecar proxies (Envoy) inject a container per pod—simple isolation, ~1–2 ms latency and memory overhead per pod.",
        "Ambient / eBPF meshes enforce L4 mTLS at a per-node tunnel agent and L7 policies at shared waypoints, lowering RAM per pod.",
        "Regardless of dataplane, always prevent pods from opening raw sockets that bypass the proxy.",
      ],
    },
    {
      title: "Safe migration from permissive to strict mTLS",
      paragraphs: [
        "Turning on STRICT mTLS abruptly breaks non-mesh callers, metrics scrapers, and legacy jobs. Start in PERMISSIVE mode, inspect telemetry for plaintext connections, migrate callers, and then lock down STRICT mode per namespace.",
      ],
    },
  ],
  keywords: [
    "microsegmentation",
    "mtls",
    "east west traffic",
    "spiffe",
    "networkpolicy",
    "service mesh",
    "lateral movement",
    "default deny",
  ],
  related: [
    { path: "/security/service-accounts-and-workload-id", why: "Learn how SPIFFE SVIDs and workload identities are attested and issued." },
    { path: "/security/zero-trust-architecture", why: "See how user-to-app Zero Trust pairs with workload microsegmentation." },
    { path: "/networking/tls", why: "Review the TLS handshake before adding mutual client-certificate verification." },
  ],
};
