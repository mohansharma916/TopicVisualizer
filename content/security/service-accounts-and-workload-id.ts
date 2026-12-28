import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack } from "../security";

const NODES: Record<string, Place> = {
  pod: [-10.5, 4],
  agent: [-1.5, 4],
  sts: [7, 1.5],
  vault: [7, 7.5],
};

const LINKS: LinkSpec[] = [
  ["pod", "agent"],
  ["agent", "sts", { dashed: true, tone: "done" }],
  ["pod", "sts"],
  ["pod", "vault"],
];

type RingSpec = { label: string; tone?: Tone; pulse?: boolean };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutAgent?: boolean;
  podName?: string;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone };
  rings?: RingSpec[];
  extra?: Entity[];
};

function draw({
  green = [],
  red = [],
  pulse = [],
  withoutAgent = false,
  podName = "Order Pod",
  pkt,
  pkt2,
  rings,
  extra = [],
}: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined =>
    red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "pod", piece: "server", place: NODES.pod, name: podName, tone: toneOf("pod"), pulse: pulse.includes("pod") },
    ...(withoutAgent
      ? []
      : [{ id: "agent", piece: "gate" as const, place: NODES.agent, name: "SPIRE Agent", tone: toneOf("agent"), pulse: pulse.includes("agent") }]),
    { id: "sts", piece: "server", place: NODES.sts, name: "SPIRE / Cloud STS", tone: toneOf("sts"), pulse: pulse.includes("sts") },
    { id: "vault", piece: "database", place: NODES.vault, name: "S3 / Secrets API", tone: toneOf("vault"), pulse: pulse.includes("vault") },
  ];

  const links = withoutAgent ? LINKS.filter(([a, b]) => a !== "agent" && b !== "agent") : LINKS;

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, size: 0.72 })] : []),
    ...(rings ? ringStack("spiffe", [-5.8, 11.5], rings) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Static API keys on disk never rotate",
    text: "Services often mount long-lived AWS or API keys via .env files or Kubernetes Secrets. One leaked git commit, debug dump, or container snapshot hands attackers months of silent access.",
    scene: draw({
      withoutAgent: true,
      red: ["pod", "vault"],
      pulse: ["pod"],
      pkt: { id: "sk0", host: "vault", from: "pod", text: "AKIA_STATIC!", tone: "active" },
      rings: [
        { label: ".env Secret", tone: "active", pulse: true },
        { label: "365d Lifetime", tone: "active" },
        { label: "No Attestation", tone: "active" },
      ],
    }),
    counters: counters({ Credential: "Static API key", Risk: "Disk / Log Leak" }),
  },
  {
    title: "The secret-zero bootstrap dilemma",
    text: "Even if you rotate keys every 30 days, how does a brand-new container prove who it is to fetch its first key? Any static bootstrap token on disk just recreates secret zero.",
    callout: { kind: "watch-out", text: "Passing a static token to fetch dynamic secrets only shifts the static secret problem one hop earlier." },
    scene: draw({
      withoutAgent: true,
      red: ["pod"],
      pkt: { id: "sz1", host: "sts", from: "pod", text: "Secret Zero?", tone: "active" },
      rings: [
        { label: "Pod Boots", tone: "base" },
        { label: "Needs Key #0", tone: "active", pulse: true },
        { label: "Chicken-Egg Loop", tone: "active" },
      ],
    }),
    counters: counters({ Problem: "Secret Zero", Rotation: "Fragile reloads" }),
  },
  {
    title: "Platform attestation solves secret zero",
    text: "Instead of reading a secret from disk, the pod calls the local SPIRE Agent over a Unix socket. The agent queries the host kernel and kubelet for unforgeable metadata: UID, namespace, and pod SA.",
    callout: { kind: "idea", text: "Let the hosting platform vouch for the process via kernel sockets instead of handing out static passwords." },
    scene: draw({
      green: ["pod", "agent"],
      pkt: { id: "wa1", host: "agent", from: "pod", text: "Unix Socket", tone: "done" },
      rings: [
        { label: "Kernel PID/UID", tone: "done" },
        { label: "K8s ns/sa", tone: "done" },
        { label: "Image Digest", tone: "done" },
      ],
    }),
    counters: counters({ Channel: "Unix UDS", Attestor: "Kernel + Kubelet" }),
    lines: [0, 1],
  },
  {
    title: "Node attestation via cloud or TPM",
    text: "Before trusting any agent, the SPIRE Server verifies the worker node itself using signed cloud instance identity documents or hardware TPM quotes, forming a continuous hardware-to-workload trust chain.",
    scene: draw({
      green: ["agent", "sts"],
      pkt: { id: "na1", host: "sts", from: "agent", text: "TPM / IID", tone: "done" },
      rings: [
        { label: "TPM / Cloud IID", tone: "done" },
        { label: "SPIRE Node", tone: "done" },
        { label: "Pod Workload", tone: "done" },
      ],
    }),
    counters: counters({ "Node proof": "TPM / AWS IID", "Trust root": "SPIRE Server" }),
    lines: [2],
  },
  {
    title: "Minting a short-lived SPIFFE SVID",
    text: "Once attested, the pod receives an in-memory SVID bearing spiffe://prod.internal/ns/pay/sa/orders with a 15-minute TTL. No long-lived secret ever touches the container filesystem or environment variables.",
    scene: draw({
      green: ["pod", "agent", "sts"],
      pkt: { id: "sv1", host: "pod", from: "agent", text: "SVID (15m)", tone: "done" },
      rings: [
        { label: "SPIFFE ID (sub)", tone: "done" },
        { label: "15m TTL", tone: "done" },
        { label: "RAM Only", tone: "done" },
      ],
    }),
    counters: counters({ Format: "JWT / X.509 SVID", TTL: "15 min (RAM)" }),
    lines: [3, 4],
  },
  {
    title: "OIDC workload identity federation",
    text: "To read S3 or Secrets API, the pod sends its signed OIDC JWT-SVID (aud=sts.cloud) to Cloud STS. STS validates the JWKS signature and swaps it for a 15-minute scoped role token.",
    scene: draw({
      green: ["pod", "sts", "vault"],
      pkt: { id: "oi1", host: "sts", from: "pod", text: "JWT -> STS", tone: "done" },
      pkt2: { id: "oi2", host: "vault", from: "pod", text: "Scoped Token", tone: "done" },
      rings: [
        { label: "OIDC JWT-SVID", tone: "done" },
        { label: "JWKS Verify", tone: "done" },
        { label: "Cloud STS Role", tone: "done" },
      ],
    }),
    counters: counters({ Exchange: "AssumeRoleWithWebId", Keys: "Zero static" }),
    lines: [5],
  },
  {
    title: "Audience and sub claims block replay",
    text: "Suppose a rogue downstream service dumps a received JWT-SVID with aud=orders-db and replays it to Cloud STS or billing-api. Strictly checked aud and sub claims reject the cross-service replay.",
    scene: draw({
      podName: "Rogue Service",
      red: ["pod"],
      green: ["sts", "vault"],
      pkt: { id: "rp1", host: "sts", from: "pod", text: "aud mismatch", lost: true },
      rings: [
        { label: "aud: orders-db", tone: "active", pulse: true },
        { label: "Target: sts.cloud", tone: "done" },
        { label: "403 Rejected", tone: "done" },
      ],
    }),
    counters: counters({ Replay: "403 Rejected", Check: "aud == target" }),
    lines: [6],
  },
  {
    title: "Auto-rotation in memory before expiry",
    text: "At half-life (7.5 minutes), the SPIRE Agent streams a fresh SVID over the local Workload API socket. Workloads reload TLS/OIDC credentials seamlessly in memory with zero downtime or restarts.",
    callout: { kind: "cost", text: "If the SPIRE control plane stalls beyond TTL, workloads fail closed; run HA SPIRE servers across zones." },
    scene: draw({
      green: ["pod", "agent", "sts"],
      pkt: { id: "rot1", host: "pod", from: "agent", text: "Fresh SVID", tone: "done" },
      rings: [
        { label: "T+0m: SVID #1", tone: "muted" },
        { label: "T+7.5m: Push #2", tone: "done", pulse: true },
        { label: "Zero Restarts", tone: "done" },
      ],
    }),
    counters: counters({ Rotate: "At 50% TTL", Downtime: "0 ms" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Replace static API keys and secret zero with platform-attested workload identity: verify node and kernel attributes, mint short-lived SPIFFE SVIDs in memory, enforce audience claims, and federate via OIDC.",
    scene: draw({
      green: ["pod", "agent", "sts", "vault"],
      pkt: { id: "fin1", host: "vault", from: "pod", text: "Attested Access", tone: "done" },
    }),
  },
];

export const build: BuildSteps = (values) => {
  const ns = values.ns.trim().toLowerCase();
  const sa = values.sa.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,20}$/.test(ns) || !/^[a-z0-9-]{2,20}$/.test(sa)) {
    return { error: "Namespace and service account must be 2-20 lowercase letters, digits, or hyphens." };
  }
  const ttl = readNumber(values.ttl, "SVID TTL minutes", 5, 60);
  if (typeof ttl === "string") return { error: ttl };

  const spiffeId = `spiffe://prod/ns/${ns}/sa/${sa}`;
  const half = Math.max(2, Math.floor(ttl / 2));

  return {
    steps: [
      {
        title: `Attest ${ns}/${sa} over Unix socket`,
        text: `The pod connects to the node SPIRE Agent without any static key. Kernel UID and kubelet confirm namespace=${ns} and serviceAccount=${sa}.`,
        scene: draw({
          green: ["pod", "agent"],
          pkt: { id: "b0", host: "agent", from: "pod", text: `${ns}/${sa}`, tone: "done" },
          rings: [
            { label: `ns: ${ns}`, tone: "done" },
            { label: `sa: ${sa}`, tone: "done" },
            { label: "Node: TPM OK", tone: "done" },
          ],
        }),
        counters: counters({ SPIFFE: spiffeId, SecretZero: "Eliminated" }),
        lines: [0, 1, 2],
      },
      {
        title: `Issue ${ttl}m SVID and federate to STS`,
        text: `SPIRE mints an in-memory JWT-SVID for ${spiffeId} (exp=${ttl}m, aud=sts.cloud). Cloud STS verifies the OIDC signature and returns temporary role credentials.`,
        scene: draw({
          green: ["pod", "agent", "sts", "vault"],
          pkt: { id: "b1", host: "sts", from: "pod", text: `SVID ${ttl}m`, tone: "done" },
          rings: [
            { label: `sub: ${sa}`, tone: "done" },
            { label: "aud: sts.cloud", tone: "done" },
            { label: `TTL: ${ttl}m`, tone: "done" },
          ],
        }),
        counters: counters({ TTL: `${ttl} min`, Federation: "OIDC -> STS" }),
        lines: [3, 4, 5],
      },
      {
        title: `Rotate in memory at ${half} minutes`,
        text: `At T+${half}m (half-life), SPIRE Agent streams a fresh SVID in memory. Any snapshot or leaked token older than ${ttl}m expires automatically.`,
        scene: draw({
          green: ["pod", "agent", "vault"],
          pkt: { id: "b2", host: "pod", from: "agent", text: `Renew @${half}m`, tone: "done" },
          rings: [
            { label: `Renew @${half}m`, tone: "done", pulse: true },
            { label: `Max leak: ${ttl}m`, tone: "done" },
          ],
        }),
        counters: counters({ Rotation: `Every ${half}m`, "Static keys": 0 }),
        lines: [7],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "service-accounts-and-workload-id",
  title: "Workload Identity & SPIFFE OIDC",
  seoTitle: "Workload Identity, SPIFFE SVIDs & OIDC Federation",
  description:
    "Replace static API keys on disk with short-lived, platform-attested SPIFFE SVIDs and OIDC workload identity federation.",
  intro:
    "Static service account keys on disk invite silent leaks and secret-zero bootstrap headaches. SPIFFE/SPIRE attests the host and kernel process metadata to issue short-lived in-memory SVIDs that federate directly with Cloud STS via OIDC.",
  code: [
    "pod -> spire_agent (UDS): request_svid(aud)",
    "agent: read_kernel(pid,uid) + kubelet(ns,sa)",
    "server: verify_node(tpm_quote or cloud_iid)",
    "svid = sign_jwt(sub=spiffe_id, aud=aud, ttl=15m)",
    "deliver_in_memory(pod, svid)  # never touch disk",
    "pod -> sts: AssumeRoleWithWebIdentity(svid)",
    "verify(sig == jwks and svid.aud == 'sts.cloud')",
    "at ttl * 0.5: stream_rotated_svid() over UDS",
  ],
  steps,
  input: [
    { name: "ns", label: "Kubernetes namespace", value: "payments" },
    { name: "sa", label: "Service account name", value: "checkout" },
    { name: "ttl", label: "SVID TTL minutes (5 to 60)", value: "15" },
  ],
  questions: [
    {
      after: "The secret-zero bootstrap dilemma",
      ask: "How does SPIRE solve the secret-zero problem without storing a bootstrap token in the container?",
      options: [
        "By hardcoding a shared AES key inside the container image",
        "By attesting kernel, kubelet, and node TPM/cloud metadata",
        "By reading AWS credentials from public DNS TXT records",
      ],
      answer: 1,
      why: "The local SPIRE Agent inspects unforgeable OS/orchestrator identity and node hardware attestation instead of a disk secret.",
    },
    {
      after: "Audience and sub claims block replay",
      ask: "Why must a JWT-SVID carry a specific aud (audience) claim?",
      options: [
        "So a downstream service cannot replay the token to a different API or Cloud STS",
        "So the container does not need to rotate the token",
        "To encrypt the workload's environment variables",
      ],
      answer: 0,
      why: "Audience binding ensures a token minted for one verifier (e.g. orders-db) is rejected if presented elsewhere (e.g. sts.cloud).",
    },
  ],
  notes: [
    {
      title: "SPIFFE IDs and SVID formats",
      paragraphs: [
        "A SPIFFE ID is a structured URI such as spiffe://prod.internal/ns/payments/sa/checkout identifying the trust domain and workload.",
        "Workloads receive either an X.509-SVID (for mutual TLS) or a JWT-SVID (for HTTP/OIDC federation), both short-lived and stored only in RAM.",
      ],
    },
    {
      title: "Operational hardening",
      list: [
        "Keep SVID TTLs short (5–60 minutes) and rotate automatically at 50% lifetime via the Workload API stream.",
        "Lock IAM trust policies to exact sub (namespace + service account) and aud claims rather than wildcards.",
        "Deploy redundant SPIRE Servers across availability zones so node restarts never stall attestation.",
      ],
    },
    {
      title: "Cloud-native equivalents",
      paragraphs: [
        "AWS IRSA / EKS Pod Identity, GCP Workload Identity Federation, and Azure Managed Identity apply the same OIDC token-exchange principle without long-lived JSON or IAM key files.",
      ],
    },
  ],
  keywords: [
    "workload identity",
    "SPIFFE",
    "SPIRE",
    "OIDC federation",
    "secret zero",
    "service account security",
  ],
  related: [
    { path: "/security/oidc-identity-tokens", why: "Review how OIDC iss, sub, and aud claims prevent cross-service token replay." },
    { path: "/security/least-privilege-and-jit", why: "Pair attested workload identities with narrowly scoped, time-boxed permissions." },
    { path: "/security/oauth-token-theft-and-dpop", why: "Learn how sender-constrained tokens add proof-of-possession against stolen JWTs." },
  ],
};
