import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { table } from "../security";

const NODES: Record<string, Place> = {
  user: [-11, 2],
  attacker: [-11, 7],
  gate: [-1, 4.5],
  app: [8.5, 2],
  admin: [8.5, 7],
  db: [15.5, 4.5],
};

type NodeId = keyof typeof NODES;

const ALL_LINKS: LinkSpec[] = [
  ["user", "gate"],
  ["attacker", "gate"],
  ["gate", "app"],
  ["gate", "admin"],
  ["app", "db"],
  ["admin", "db"],
];

type DrawOpts = {
  green?: NodeId[];
  red?: NodeId[];
  pulse?: NodeId[];
  without?: NodeId[];
  tunnels?: [NodeId, NodeId][];
  flows?: [NodeId, NodeId][];
  names?: Partial<Record<NodeId, string>>;
  pkt?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  extra?: Entity[];
};

function draw({
  green = [],
  red = [],
  pulse = [],
  without = [],
  tunnels = [],
  flows = [],
  names = {},
  pkt,
  pkt2,
  extra = [],
}: DrawOpts = {}): Scene {
  const hidden = new Set<NodeId>(without);
  const toneOf = (id: NodeId): Tone | undefined =>
    red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const baseNodes: NodeSpec[] = [
    { id: "user", piece: "phone", place: NODES.user, name: names.user ?? "Remote Laptop", tone: toneOf("user"), pulse: pulse.includes("user") },
    { id: "attacker", piece: "phone", place: NODES.attacker, name: names.attacker ?? "Stolen Key", tone: toneOf("attacker") ?? "active", pulse: pulse.includes("attacker") },
    { id: "gate", piece: "gate", place: NODES.gate, name: names.gate ?? "VPN Gateway", tone: toneOf("gate"), pulse: pulse.includes("gate") },
    { id: "app", piece: "server", place: NODES.app, name: names.app ?? "Internal Wiki", tone: toneOf("app"), pulse: pulse.includes("app") },
    { id: "admin", piece: "server", place: NODES.admin, name: names.admin ?? "Prod Admin API", tone: toneOf("admin"), pulse: pulse.includes("admin") },
    { id: "db", piece: "database", place: NODES.db, name: names.db ?? "Customer DB", tone: toneOf("db"), pulse: pulse.includes("db") },
  ];

  const nodes = baseNodes.filter((n) => !hidden.has(n.id as NodeId));
  const links: LinkSpec[] = ALL_LINKS.filter(([a, b]) => !hidden.has(a as NodeId) && !hidden.has(b as NodeId)).map(
    ([a, b]) => {
      const isTunnel = tunnels.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
      const hasFlow = flows.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
      if (isTunnel || hasFlow) {
        return [a, b, { ...(isTunnel ? { dashed: true, tone: "done" as const } : {}), ...(hasFlow ? { flow: 1 } : {}) }];
      }
      return [a, b];
    },
  );

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...extra,
  ]);
}

const policyTable = (rows: { id: string; cells: string[]; tone?: Tone }[]) =>
  table("iap-policy", [-4.8, 11.5], rows);

const steps: Step[] = [
  {
    title: "The old castle-and-moat VPN",
    text: "A traditional VPN drops remote laptops straight onto the private subnet. Once inside the encrypted tunnel, any packet from that laptop can reach internal servers and databases.",
    scene: draw({
      without: ["attacker"],
      green: ["user", "gate"],
      tunnels: [["user", "gate"]],
      flows: [["gate", "app"], ["gate", "admin"]],
      pkt: { id: "vpn-1", host: "app", from: "user", text: "10.0.0.0/16", tone: "done" },
    }),
    counters: counters({ Scope: "Entire subnet", Tunnel: "Layer-3 IP", Checks: "Once at login" }),
    lines: [0],
  },
  {
    title: "Lateral movement inside the subnet",
    text: "If malware infects one employee laptop, the attacker rides that live VPN tunnel across the flat network. Without per-app checks, they scan and probe the Prod Admin API.",
    callout: { kind: "watch-out", text: "A subnet tunnel grants network reachability, not just access to the single tool the worker needed." },
    scene: draw({
      without: ["user"],
      red: ["attacker", "admin", "db"],
      pulse: ["attacker", "admin"],
      names: { attacker: "Infected Laptop" },
      tunnels: [["attacker", "gate"]],
      pkt: { id: "lat-1", host: "admin", from: "attacker", text: "Scan :8443", tone: "active" },
      pkt2: { id: "lat-2", host: "db", from: "admin", text: "Dump rows", tone: "active" },
    }),
    counters: counters({ Reach: "Wiki + Admin + DB", Containment: "None", Blast: "Full subnet" }),
    lines: [0, 1],
  },
  {
    title: "Shared SSH bastions still expose ports",
    text: "Teams add a jump host (bastion) to funnel SSH traffic through one box. Yet static private keys leak, and a shell on the bastion still lets callers pivot laterally.",
    scene: draw({
      without: ["user"],
      red: ["attacker", "gate", "admin"],
      pulse: ["gate"],
      names: { gate: "SSH Bastion" },
      pkt: { id: "ssh-1", host: "gate", from: "attacker", text: "Copied id_rsa", tone: "active" },
      pkt2: { id: "ssh-2", host: "admin", from: "gate", text: "Port forward", tone: "active" },
    }),
    counters: counters({ Auth: "Static SSH key", Shell: "Full host access", Audit: "Minimal" }),
    lines: [1],
  },
  {
    title: "Enter the Identity-Aware Proxy",
    text: "An Identity-Aware Proxy (IAP) terminates every HTTPS or SSH session at the edge. Remote laptops never get a private subnet IP or raw layer-3 route inside.",
    callout: { kind: "idea", text: "Replace network tunnels with an application-layer gatekeeper that proxies only approved URLs or commands." },
    scene: draw({
      without: ["attacker"],
      green: ["gate"],
      names: { gate: "Identity Proxy" },
      tunnels: [["user", "gate"], ["gate", "app"]],
      extra: policyTable([
        { id: "h", cells: ["User", "Device", "Target", "Allow"] },
        { id: "r1", cells: ["Alice", "Managed", "Wiki", "YES"], tone: "done" },
      ]),
    }),
    counters: counters({ Route: "No subnet IP", Proxy: "Layer-7 HTTPS", Policy: "Default deny" }),
    lines: [2],
  },
  {
    title: "Per-request identity and device posture",
    text: "Before forwarding any traffic, the proxy checks a short-lived OIDC token, MFA status, and EDR device health. Stolen passwords from an unmanaged laptop are stopped at the door.",
    scene: draw({
      green: ["user", "gate"],
      red: ["attacker"],
      pulse: ["attacker"],
      names: { gate: "Identity Proxy", attacker: "Unmanaged Host" },
      pkt: { id: "ok-1", host: "app", from: "user", text: "OIDC + MDM OK", tone: "done" },
      pkt2: { id: "bad-1", host: "gate", from: "attacker", text: "No cert!", tone: "active", lost: true },
      extra: policyTable([
        { id: "r1", cells: ["Alice", "Managed", "Wiki", "ALLOW"], tone: "done" },
        { id: "r2", cells: ["Stolen", "Unmanaged", "Admin", "DENY"], tone: "active" },
      ]),
    }),
    counters: counters({ Check: "Every request", Posture: "MDM + mTLS", Unmanaged: "403 Denied" }),
    lines: [2, 3],
  },
  {
    title: "Least-privilege routing per application",
    text: "Authorization rules bind each group to specific apps. Alice can open Internal Wiki, while any request from her token toward Prod Admin API fails closed at the proxy.",
    scene: draw({
      without: ["attacker"],
      green: ["user", "gate", "app"],
      pulse: ["admin"],
      names: { gate: "Identity Proxy" },
      tunnels: [["user", "gate"], ["gate", "app"]],
      pkt: { id: "wiki-req", host: "app", from: "user", text: "GET /wiki", tone: "done" },
      pkt2: { id: "adm-req", host: "gate", from: "user", text: "GET /admin", tone: "active", lost: true },
      extra: policyTable([
        { id: "r1", cells: ["Role: Eng", "Wiki", "ALLOW"], tone: "done" },
        { id: "r2", cells: ["Role: Eng", "Admin API", "DENY"], tone: "active" },
      ]),
    }),
    counters: counters({ Wiki: "Allowed", "Admin API": "Blocked (403)", Lateral: "Impossible" }),
    lines: [3, 4],
  },
  {
    title: "Audited sessions and ephemeral certs",
    text: "For SSH or database debugging, modern bastions mint 5-minute client certificates tied to SSO identity and stream full session logs to a SIEM—no static keys to rotate.",
    scene: draw({
      without: ["attacker"],
      green: ["user", "gate", "admin"],
      names: { gate: "Audited Bastion" },
      tunnels: [["user", "gate"], ["gate", "admin"]],
      pkt: { id: "cert-1", host: "admin", from: "gate", text: "5m SSH Cert", tone: "done" },
      extra: policyTable([
        { id: "s1", cells: ["14:02", "sre@corp", "ssh prod-api", "LOGGED"], tone: "done" },
      ]),
    }),
    counters: counters({ KeyTTL: "5 minutes", Replay: "Recorded", "Static Keys": "0" }),
    lines: [4, 5],
  },
  {
    title: "The whole idea",
    text: "VPNs trust an entire network tunnel once at login. Identity-Aware Proxies verify user, device, and app permissions on every request, keeping compromised endpoints out of internal subnets.",
    scene: draw({
      green: ["gate", "app", "admin", "db"],
      red: ["attacker"],
      names: { gate: "Identity Proxy" },
      tunnels: [["user", "gate"], ["gate", "app"]],
      pkt: { id: "fin-ok", host: "app", from: "user", text: "Verified", tone: "done" },
      pkt2: { id: "fin-no", host: "gate", from: "attacker", text: "Dropped", tone: "active", lost: true },
    }),
    counters: counters({ Model: "Zero Trust", Exposure: "Per-app only", Blast: "Contained" }),
  },
];

export const build: BuildSteps = (values) => {
  const mode = values.mode.trim().toLowerCase();
  const device = values.device.trim().toLowerCase();
  const target = values.target.trim().toLowerCase();
  if (!mode || !device || !target) return { error: "Provide mode (vpn or iap), device (managed or unmanaged), and target (wiki or admin)." };
  if (mode !== "vpn" && mode !== "iap") return { error: "Mode must be 'vpn' or 'iap'." };
  if (device !== "managed" && device !== "unmanaged") return { error: "Device must be 'managed' or 'unmanaged'." };
  if (target !== "wiki" && target !== "admin") return { error: "Target must be 'wiki' or 'admin'." };

  const targetNode: NodeId = target === "wiki" ? "app" : "admin";
  const targetLabel = target === "wiki" ? "Internal Wiki" : "Prod Admin API";

  if (mode === "vpn") {
    return {
      steps: [
        {
          title: "1. Authenticate once to VPN gateway",
          text: `The ${device} laptop connects to the VPN gateway. Once credentials pass, it receives a private IP on the internal subnet.`,
          scene: draw({
            without: ["attacker"],
            green: ["user", "gate"],
            tunnels: [["user", "gate"]],
            pkt: { id: "b1", host: "gate", from: "user", text: "VPN Auth", tone: "done" },
          }),
          counters: counters({ Mode: "VPN", Device: device, Check: "Login only" }),
          lines: [0],
        },
        {
          title: `2. Direct subnet reach to ${targetLabel}`,
          text: `Because the VPN bridges layer-3 packets, the ${device} host reaches ${targetLabel} without per-app authorization or device posture checks.`,
          scene: draw({
            without: ["attacker"],
            red: target === "admin" || device === "unmanaged" ? ["user", targetNode] : [],
            green: target === "wiki" && device === "managed" ? ["user", targetNode] : ["gate"],
            tunnels: [["user", "gate"]],
            pkt: {
              id: "b2",
              host: targetNode,
              from: "user",
              text: `Reach ${target}`,
              tone: target === "admin" || device === "unmanaged" ? "active" : "done",
            },
          }),
          counters: counters({ Target: targetLabel, Allowed: "Yes (flat IP)", Risk: target === "admin" || device === "unmanaged" ? "High" : "Medium" }),
          lines: [0, 1],
        },
      ],
    };
  }

  const allowed = device === "managed" && target === "wiki";
  return {
    steps: [
      {
        title: "1. Terminate connection at IAP edge",
        text: `The ${device} laptop sends an HTTPS request to the Identity-Aware Proxy. No internal subnet route is ever issued.`,
        scene: draw({
          without: ["attacker"],
          green: ["gate"],
          names: { gate: "Identity Proxy" },
          pkt: { id: "b3", host: "gate", from: "user", text: `Req /${target}`, tone: "base" },
        }),
        counters: counters({ Mode: "IAP", Device: device, Target: targetLabel }),
        lines: [2],
      },
      {
        title: allowed ? `2. Verified and proxied to ${targetLabel}` : `2. Blocked at proxy (${device} -> ${target})`,
        text: allowed
          ? "OIDC token, managed device certificate, and Wiki role all pass. The proxy forwards only this HTTP request."
          : `Per-request policy rejects ${device} access to ${targetLabel}. The internal network never sees a single packet.`,
        scene: draw({
          without: ["attacker"],
          green: allowed ? ["user", "gate", targetNode] : ["gate"],
          red: allowed ? [] : ["user"],
          names: { gate: "Identity Proxy" },
          tunnels: allowed ? [["user", "gate"], ["gate", targetNode]] : [],
          pkt: {
            id: "b4",
            host: allowed ? targetNode : "gate",
            from: "user",
            text: allowed ? "200 OK" : "403 Blocked",
            tone: allowed ? "done" : "active",
            lost: !allowed,
          },
        }),
        counters: counters({ Posture: device === "managed" ? "Pass" : "Fail", Policy: allowed ? "Allow" : "Deny" }),
        lines: allowed ? [2, 3, 4] : [2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "bastion-hosts-and-vpn-alternatives",
  title: "Identity-Aware Proxies vs VPNs",
  seoTitle: "Identity-Aware Proxies vs VPNs & Bastions Explained",
  description:
    "Compare flat-subnet VPN tunnels with Identity-Aware Proxies and audited short-lived bastions that enforce per-app Zero Trust.",
  intro:
    "Traditional VPNs place remote laptops inside a trusted corporate subnet, letting compromised endpoints probe internal services freely. Identity-Aware Proxies replace broad network tunnels with per-request identity, device posture, and application-level access control.",
  code: [
    "vpn_login(user): assign_subnet_ip(10.0.0.0/16)",
    "  any_packet -> route_to(wiki | admin | db)",
    "iap_request(req): verify_oidc_and_mfa(req)",
    "  if !device.ok or !policy.allows(req.app): 403",
    "  proxy_http_or_ssh(req.app, ttl=5m)",
    "  log_session(req.user, req.app, req.cmd)",
  ],
  steps,
  input: [
    { name: "mode", label: "Access mode: vpn or iap", value: "iap" },
    { name: "device", label: "Device: managed or unmanaged", value: "unmanaged" },
    { name: "target", label: "Target: wiki or admin", value: "admin" },
  ],
  questions: [
    {
      after: "Lateral movement inside the subnet",
      ask: "Why is a flat corporate VPN dangerous when an employee laptop gets infected with malware?",
      options: [
        "The malware rides the active layer-3 tunnel to scan internal servers",
        "VPNs encrypt traffic so firewalls cannot see packet ports at all",
        "VPNs automatically grant root SSH keys on every database",
      ],
      answer: 0,
      why: "A traditional VPN assigns an internal IP and routes packets broadly across the subnet, enabling lateral movement.",
    },
    {
      after: "Per-request identity and device posture",
      ask: "What happens if an attacker steals an employee's password and tries to reach an app behind an IAP from a personal laptop?",
      options: [
        "The IAP blocks it because device posture / mTLS checks fail",
        "The IAP issues a 5-minute subnet IP until MFA expires",
        "The request reaches the backend server, which checks the laptop OS",
      ],
      answer: 0,
      why: "An Identity-Aware Proxy checks both user identity and device health on every request before proxying.",
    },
  ],
  notes: [
    {
      title: "Why modern bastions replaced static jump hosts",
      paragraphs: [
        "Classic SSH bastions reduced public port exposure to port 22 on one server, yet shared SSH keys and shell forwarding still allowed wide lateral pivoting.",
        "Modern access proxies (such as Teleport, Boundary, Cloudflare Access, or Google IAP) mint short-lived certificates from your SSO provider and record SSH/SQL sessions for audit.",
      ],
    },
    {
      title: "When a mesh VPN still makes sense",
      list: [
        "Legacy thick clients or UDP protocols that cannot speak HTTPS or SSH through a reverse proxy.",
        "Even then, pair WireGuard-based mesh tools (like Tailscale) with strict ACLs so devices only reach named ports, not whole subnets.",
      ],
    },
    {
      title: "Migration checklist from VPN to IAP",
      list: [
        "Inventory internal web tools (wiki, Grafana, Jenkins) and put them behind an OIDC-enforcing reverse proxy first.",
        "Require hardware MFA plus MDM device-health posture before minting access tokens.",
        "Retire static SSH keys in favor of ephemeral 5-minute certificates with full command logging.",
      ],
    },
  ],
  keywords: [
    "identity-aware proxy",
    "vpn alternative",
    "bastion host",
    "zero trust network access",
    "ztna",
    "lateral movement",
    "ephemeral ssh certificates",
  ],
  related: [
    { path: "/security/zero-trust-architecture", why: "Understand the core verify-explicitly model behind Identity-Aware Proxies." },
    { path: "/security/microsegmentation-and-mtls", why: "Lock down east-west server traffic behind the proxy with mTLS." },
    { path: "/security/oidc-identity-tokens", why: "See how short-lived OIDC identity tokens authenticate every proxied request." },
  ],
};
