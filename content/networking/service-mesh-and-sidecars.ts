import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, wordRow, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  appA: [-11, 4],
  proxyA: [-4, 4],
  proxyB1: [4, 1],
  proxyB2: [4, 7],
  svcV1: [11, 1],
  svcV2: [11, 7],
};

type DrawOpts = {
  withSidecars?: boolean;
  mtls?: boolean;
  v1Down?: boolean;
  v2Down?: boolean;
  v1Pulse?: boolean;
  v2Pulse?: boolean;
  flowV1?: number;
  flowV2?: number;
  proxyATone?: Tone;
  tableRows?: { id: string; cells: string[]; tone?: Tone }[];
  packets?: Entity[];
  extra?: Entity[];
};

function draw({
  withSidecars = true,
  mtls = true,
  v1Down = false,
  v2Down = false,
  v1Pulse = false,
  v2Pulse = false,
  flowV1 = 0,
  flowV2 = 0,
  proxyATone,
  tableRows,
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const nodes: NodeSpec[] = withSidecars
    ? [
        { id: "appA", piece: "server", place: NODES.appA, name: "App A (plain HTTP)" },
        { id: "proxyA", piece: "gate", place: NODES.proxyA, name: "Sidecar A (Envoy)", tone: proxyATone ?? (mtls ? "done" : undefined) },
        { id: "proxyB1", piece: "gate", place: NODES.proxyB1, name: "Sidecar v1", tone: v1Down ? "muted" : mtls ? "done" : undefined, down: v1Down },
        { id: "proxyB2", piece: "gate", place: NODES.proxyB2, name: "Sidecar v2", tone: v2Down ? "muted" : mtls ? "done" : undefined, down: v2Down },
        { id: "svcV1", piece: "server", place: NODES.svcV1, name: v1Down ? "svc v1 (ejected)" : "Service v1", down: v1Down, pulse: v1Pulse, tone: v1Down ? "muted" : flowV1 > 0 ? "done" : undefined },
        { id: "svcV2", piece: "server", place: NODES.svcV2, name: v2Down ? "svc v2 (ejected)" : "Service v2", down: v2Down, pulse: v2Pulse, tone: v2Down ? "muted" : flowV2 > 0 ? "active" : undefined },
      ]
    : [
        { id: "appA", piece: "server", place: NODES.appA, name: "App A" },
        { id: "proxyA", piece: "router", place: NODES.proxyA, name: "L4 kube-proxy" },
        { id: "svcV1", piece: "server", place: NODES.svcV1, name: "Service v1" },
        { id: "svcV2", piece: "server", place: NODES.svcV2, name: "Service v2" },
      ];

  const links: LinkSpec[] = withSidecars
    ? [
        ["appA", "proxyA", { tone: "base", ...(flowV1 || flowV2 ? { flow: 1 } : {}) }],
        ["proxyA", "proxyB1", { tone: v1Down ? "muted" : mtls ? "done" : "base", dashed: mtls, ...(v1Down || !flowV1 ? {} : { flow: flowV1 }) }],
        ["proxyA", "proxyB2", { tone: v2Down ? "muted" : mtls ? "done" : "base", dashed: mtls, ...(v2Down || !flowV2 ? {} : { flow: flowV2 }) }],
        ["proxyB1", "svcV1", { tone: v1Down ? "muted" : "base", ...(v1Down || !flowV1 ? {} : { flow: flowV1 }) }],
        ["proxyB2", "svcV2", { tone: v2Down ? "muted" : "base", ...(v2Down || !flowV2 ? {} : { flow: flowV2 }) }],
      ]
    : [
        ["appA", "proxyA", { flow: 1 }],
        ["proxyA", "svcV1", { flow: 1 }],
        ["proxyA", "svcV2", { flow: 1 }],
      ];

  return topology(nodes, links, [
    ...(tableRows
      ? ruleTable("mesh-tbl", [-3.6, 11.5], [
          { id: "hdr", cells: ["Rule / Policy", "Scope", "Action"], tone: "muted" },
          ...tableRows,
        ])
      : []),
    ...packets,
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "L4 load balancing misses L7 resilience",
    text: "Kernel kube-proxy forwards raw TCP bytes at Layer 4. It cannot read HTTP paths, split canary weights, retry a 503 safely, or rotate mTLS identities.",
    scene: draw({
      withSidecars: false,
      mtls: false,
      packets: [packetAt("l4p", "proxyA", "appA", leftOf(NODES.proxyA), "TCP only", { tone: "active" })],
      extra: wordRow("l4", [-3.2, 11.5], [
        { text: "mTLS: none", tone: "active" },
        { text: "Canary: 50/50 L4", tone: "active" },
        { text: "Retries: app code" },
      ]),
    }),
    counters: counters({ Layer: "L4 TCP", Canary: "Pod count only", Encryption: "App-managed" }),
  },
  {
    title: "Sidecars intercept pod traffic transparently",
    text: "The mesh injects an Envoy sidecar into each pod's netns. Init-container `iptables` rules redirect outbound `:80` to `15001` and inbound to `15006` without changing app code.",
    scene: draw({
      mtls: false,
      proxyATone: "done",
      flowV1: 1,
      packets: [packetAt("redir", "proxyA", "appA", leftOf(NODES.proxyA), "-> :15001", { tone: "done" })],
      tableRows: [
        { id: "t1", cells: ["OUTPUT -> 15001", "Pod A netns", "transparent redirect"], tone: "done" },
        { id: "t2", cells: ["PREROUTING -> 15006", "Pod B netns", "inbound intercept"], tone: "done" },
      ],
    }),
    counters: counters({ App: "Plain HTTP", Proxy: "Envoy (:15001)", CodeChange: "0 lines" }),
    lines: [0, 1],
  },
  {
    title: "Automatic mTLS verifies workload identity",
    text: "Sidecar A and Sidecar v1 exchange short-lived SPIFFE X.509 certificates from the mesh control plane, upgrading plain HTTP into an encrypted, mutually authenticated TLS tunnel.",
    callout: { kind: "idea", text: "Zero-trust identity rides on SPIFFE IDs inside certificates, not fragile IP allowlists." },
    scene: draw({
      mtls: true,
      flowV1: 1,
      packets: [
        packetAt("tls1", "proxyB1", "proxyA", leftOf(NODES.proxyB1), "mTLS SPIFFE", { tone: "done" }),
        packetAt("tls2", "svcV1", "proxyB1", leftOf(NODES.svcV1), "plain HTTP", { tone: "done" }),
      ],
      tableRows: [
        { id: "id1", cells: ["spiffe://prod/app-a", "mTLS", "verified"], tone: "done" },
        { id: "id2", cells: ["spiffe://prod/svc-v1", "mTLS", "cert rotated 1h"], tone: "done" },
      ],
    }),
    counters: counters({ Wire: "mTLS 1.3", Identity: "SPIFFE X.509", Rotation: "Automatic" }),
    lines: [2],
  },
  {
    title: "L7 routing splits canary traffic 90 / 10",
    text: "Because Envoy terminates HTTP/2 and gRPC, it parses headers and routes 90% of requests to `v1` and 10% (or requests with `x-canary: true`) to `v2`.",
    scene: draw({
      mtls: true,
      flowV1: 1.4,
      flowV2: 0.6,
      packets: [
        packetAt("w90", "svcV1", "proxyB1", leftOf(NODES.svcV1), "90% v1", { tone: "done" }),
        packetAt("w10", "svcV2", "proxyB2", leftOf(NODES.svcV2), "10% v2", { tone: "active" }),
      ],
      tableRows: [
        { id: "c1", cells: ["VirtualService", "weight 90%", "-> Service v1"], tone: "done" },
        { id: "c2", cells: ["VirtualService", "weight 10%", "-> Service v2"], tone: "active" },
      ],
    }),
    counters: counters({ "v1 weight": "90%", "v2 canary": "10%", Match: "L7 HTTP" }),
    lines: [3],
  },
  {
    title: "Per-request timeouts and bounded retries",
    text: "Canary `v2` stalls past a `250 ms` L7 timeout and returns `503`. Sidecar A cuts the wait at 250 ms and retries once against healthy `v1`, keeping retries capped by a 20% budget.",
    callout: { kind: "watch-out", text: "Unbounded retries across multi-hop microservices amplify outages into cascading retry storms." },
    scene: draw({
      mtls: true,
      v2Pulse: true,
      flowV1: 1.2,
      packets: [
        packetAt("fail", "proxyA", "proxyB2", rightOf(NODES.proxyA), "503 timeout", { tone: "active" }),
        packetAt("ret", "svcV1", "proxyB1", leftOf(NODES.svcV1), "retry -> v1", { tone: "done" }),
      ],
      tableRows: [
        { id: "r1", cells: ["timeout: 250ms", "v2 stalled", "abort + retry"], tone: "active" },
        { id: "r2", cells: ["retry_budget: 20%", "attempt 1", "served by v1"], tone: "done" },
      ],
    }),
    counters: counters({ Timeout: "250 ms", Retries: "1 (20% cap)", Result: "200 OK via v1" }),
    lines: [4, 5],
  },
  {
    title: "Outlier detection trips a circuit breaker",
    text: "After 3 consecutive 5xx errors from `v2`, Sidecar A ejects `v2` from its load-balancing pool for 30 seconds so user requests stop hitting the broken canary.",
    scene: draw({
      mtls: true,
      v2Down: true,
      v2Pulse: true,
      flowV1: 1.5,
      packets: [packetAt("cb", "svcV1", "proxyB1", leftOf(NODES.svcV1), "100% -> v1", { tone: "done" })],
      tableRows: [
        { id: "o1", cells: ["consecutive_5xx: 3", "svc v2", "EJECTED 30s"], tone: "active" },
        { id: "o2", cells: ["healthy pool", "svc v1", "100% traffic"], tone: "done" },
      ],
    }),
    counters: counters({ "v2 status": "Ejected 30s", "5xx streak": 3, "v1 share": "100%" }),
    lines: [6],
  },
  {
    title: "The CPU and latency tax of sidecars",
    text: "Every request crosses the kernel TCP stack twice per pod (App -> Sidecar -> Wire -> Sidecar -> App), adding ~1–3 ms tail latency and per-pod Envoy RAM—spurring ambient node proxies.",
    callout: { kind: "cost", text: "Sidecars trade ~1-3 ms latency and CPU/RAM per pod for uniform zero-code L7 control." },
    scene: draw({
      mtls: true,
      flowV1: 1,
      extra: wordRow("tax", [-3.6, 11.5], [
        { text: "4 socket hops", tone: "active" },
        { text: "+1-3 ms p99", tone: "active" },
        { text: "Ambient: 1 proxy/node", tone: "done" },
      ]),
    }),
    counters: counters({ "Socket traverses": "4 per hop", Overhead: "~1-3 ms", RAM: "~50 MB / pod" }),
  },
  {
    title: "The whole idea",
    text: "A service mesh places transparent L7 sidecar proxies beside workloads, enforcing mTLS identity, canary traffic splits, timeouts, bounded retries, and circuit breakers outside app code.",
    scene: draw({
      mtls: true,
      flowV1: 1.4,
      flowV2: 0.6,
      tableRows: [
        { id: "m1", cells: ["Security", "mTLS", "SPIFFE auto-rotate"], tone: "done" },
        { id: "m2", cells: ["Reliability", "L7 proxy", "canary, retry, eject"], tone: "done" },
      ],
    }),
    counters: counters({ Identity: "mTLS SPIFFE", Traffic: "L7 canary", Resilience: "Timeout + CB" }),
  },
];

type LiveState = { tick: number };

export const live: Live<LiveState> = {
  machines: [
    { id: "svcV1", name: "Service v1 (90%)" },
    { id: "svcV2", name: "Service v2 (10%)" },
  ],
  every: 1.2,
  start: { tick: 0 },
  next: ({ tick }) => ({ tick: tick + 1 }),
  show: ({ tick }, [v1Up, v2Up]) => {
    const bothUp = v1Up && v2Up;
    const noneUp = !v1Up && !v2Up;
    const toV2 = !v1Up ? v2Up : v2Up && tick % 5 === 0;
    const title = noneUp
      ? "Circuit open: both v1 and v2 ejected"
      : bothUp
        ? "Healthy mesh: 90% v1, 10% canary v2"
        : !v2Up
          ? "Canary v2 ejected: 100% failover to v1"
          : "Primary v1 ejected: 100% failover to v2";
    const text = noneUp
      ? "Both backend versions failed health checks, so Sidecar A trips the circuit breaker and fails fast with 503."
      : bothUp
        ? "Sidecar A encrypts traffic over mTLS and splits HTTP requests 90/10 across Service v1 and canary Service v2."
        : !v2Up
          ? "Outlier detection ejected v2; Sidecar A shifts 100% of requests onto Service v1 with zero dropped calls."
          : "Service v1 is down; Sidecar A routes all traffic over mTLS to surviving Service v2.";

    return {
      title,
      text,
      scene: draw({
        mtls: true,
        v1Down: !v1Up,
        v2Down: !v2Up,
        v1Pulse: !v1Up,
        v2Pulse: !v2Up,
        flowV1: v1Up ? (v2Up ? 1.4 : 1.6) : 0,
        flowV2: v2Up ? (v1Up ? 0.6 : 1.6) : 0,
        packets: noneUp
          ? [packetAt("live-err", "proxyA", "appA", leftOf(NODES.proxyA), "503 fail fast", { tone: "active" })]
          : toV2
            ? [packetAt("live-v2", "svcV2", "proxyB2", leftOf(NODES.svcV2), "mTLS v2", { tone: "active" })]
            : [packetAt("live-v1", "svcV1", "proxyB1", leftOf(NODES.svcV1), "mTLS v1", { tone: "done" })],
      }),
      counters: counters({
        "Service v1": v1Up ? (v2Up ? "90% share" : "100% share") : "Ejected",
        "Service v2": v2Up ? (v1Up ? "10% share" : "100% share") : "Ejected",
        mTLS: "Active",
      }),
    };
  },
};

export const build: BuildSteps = (values) => {
  const canaryPct = readNumber(values.canaryPct, "Canary traffic %", 0, 100);
  if (typeof canaryPct === "string") return { error: canaryPct };
  const timeoutMs = readNumber(values.timeoutMs, "L7 timeout (ms)", 50, 2000);
  if (typeof timeoutMs === "string") return { error: timeoutMs };

  const v1Pct = 100 - canaryPct;
  return {
    steps: [
      {
        title: `Split traffic ${v1Pct}% v1 / ${canaryPct}% v2`,
        text: `Sidecar A enforces mTLS and routes ${v1Pct}% of HTTP requests to Service v1 and ${canaryPct}% to canary Service v2.`,
        scene: draw({
          mtls: true,
          flowV1: v1Pct > 0 ? 1.2 : 0,
          flowV2: canaryPct > 0 ? 0.8 : 0,
          tableRows: [
            { id: "bv1", cells: ["Service v1", `${v1Pct}% weight`, "mTLS active"], tone: "done" },
            { id: "bv2", cells: ["Service v2", `${canaryPct}% weight`, "canary"], tone: canaryPct > 0 ? "active" : "muted" },
          ],
        }),
        counters: counters({ "v1 weight": `${v1Pct}%`, "v2 canary": `${canaryPct}%`, Timeout: `${timeoutMs} ms` }),
        lines: [2, 3],
      },
      {
        title: `Abort v2 at ${timeoutMs} ms and retry v1`,
        text: `If canary v2 stalls past ${timeoutMs} ms, Sidecar A cancels the request and retries once on Service v1 before returning to App A.`,
        scene: draw({
          mtls: true,
          v2Pulse: true,
          flowV1: 1.4,
          packets: [
            packetAt("b-to", "proxyA", "proxyB2", rightOf(NODES.proxyA), `${timeoutMs}ms!`, { tone: "active" }),
            packetAt("b-ok", "svcV1", "proxyB1", leftOf(NODES.svcV1), "retry v1", { tone: "done" }),
          ],
        }),
        counters: counters({ Timeout: `${timeoutMs} ms`, Fallback: "Service v1", Result: "200 OK" }),
        lines: [4, 5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "service-mesh-and-sidecars",
  title: "Service Mesh Sidecars & L7 Control",
  seoTitle: "Service Mesh Sidecars: mTLS, Canary Splits & Retries",
  description:
    "Learn how service mesh sidecar proxies handle mTLS identity, 90/10 canary splits, timeouts, bounded retries, and circuit breaking at L7.",
  intro:
    "Basic Kubernetes Services balance TCP connections at Layer 4 without inspecting HTTP or encrypting pod-to-pod traffic. A service mesh injects L7 sidecar proxies beside every pod to provide mTLS, canary traffic shifting, timeouts, and circuit breaking without touching application code.",
  code: [
    "iptables_redirect(out -> 15001, in -> 15006)",
    "on outbound_http(req):",
    "  tls = upgrade_mtls(spiffe_cert)",
    "  upstream = split(v1: 90%, v2: 10%)",
    "  res = send(upstream, timeout=250ms)",
    "  if res in [503, timeout]: retry_once(v1)",
    "  if streak_5xx(v2) >= 3: eject(v2, 30s)",
  ],
  steps,
  live: true,
  input: [
    { name: "canaryPct", label: "Canary v2 traffic % (0-100)", value: "10" },
    { name: "timeoutMs", label: "L7 request timeout in ms (50-2000)", value: "250" },
  ],
  questions: [
    {
      after: "Sidecars intercept pod traffic transparently",
      ask: "How does an application pod send traffic through its local Envoy sidecar without changing application code?",
      options: [
        "Pod-level iptables rules transparently redirect outbound and inbound packets to sidecar ports",
        "The application must link an Envoy C++ library at compile time",
        "kube-proxy rewrites DNS to point every service to 127.0.0.1",
      ],
      answer: 0,
      why: "An init container programs iptables inside the pod's network namespace so traffic seamlessly passes through the sidecar proxy.",
    },
    {
      after: "Per-request timeouts and bounded retries",
      ask: "Why do service meshes enforce a retry budget (e.g., 20%) on automatic L7 retries?",
      options: [
        "To compress HTTP headers before encryption",
        "To prevent cascading retry storms from multiplying load on an already struggling service",
        "Because TLS 1.3 forbids more than 20% packet loss",
      ],
      answer: 1,
      why: "If every caller retries 3 times across a 4-tier call graph, a minor slowdown multiplies traffic by 81x; retry budgets cap amplification.",
    },
  ],
  notes: [
    {
      title: "Control plane vs data plane",
      list: [
        "Data plane: lightweight sidecar proxies (like Envoy) sitting beside pods, forwarding every packet.",
        "Control plane (like Istio istiod): issues SPIFFE certificates and pushes routing/timeout config via xDS.",
      ],
    },
    {
      title: "Sidecar vs sidecarless (Ambient) mesh",
      paragraphs: [
        "Traditional meshes run one proxy per pod, costing memory and 4 socket traversals per hop. Sidecarless architectures (Istio Ambient, Cilium) move mTLS to a shared per-node L4 tunnel (ztunnel) and invoke L7 proxies only where HTTP rules apply.",
      ],
    },
    {
      title: "Idempotency matters for retries",
      paragraphs: [
        "Retrying a timed-out `GET` is usually safe, but automatically retrying a `POST /charge` that timed out after reaching the database can double-bill users unless requests carry idempotency keys.",
      ],
    },
  ],
  keywords: ["service mesh", "sidecar proxy", "envoy", "mtls", "canary deployment", "circuit breaker", "istio", "l7 load balancing"],
  related: [
    { path: "/networking/kubernetes-cni-and-services", why: "The L3/L4 CNI and ClusterIP layer underneath a service mesh." },
    { path: "/networking/tls", why: "How TLS handshakes and certificates secure the sidecar-to-sidecar tunnel." },
    { path: "/system-design/load-balancing", why: "How L7 routing, health checks, and retries protect distributed backends." },
  ],
};
