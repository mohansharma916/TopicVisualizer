import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack } from "../security";

const NODES: Record<string, Place> = {
  user: [-11, 1.5],
  attacker: [-11, 6.5],
  pep: [-3.5, 4],
  pdp: [3.5, -0.5],
  idp: [11, -0.5],
  app: [3.5, 4.5],
  vault: [11, 4.5],
};

const LINKS: LinkSpec[] = [
  ["user", "pep"],
  ["attacker", "pep"],
  ["pep", "app"],
  ["app", "vault"],
  ["pep", "pdp", { dashed: true, tone: "done" }],
  ["pdp", "idp", { dashed: true, tone: "done" }],
];

type RowSpec = { id: string; cells: string[]; tone?: Tone; tones?: (Tone | undefined)[] };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutPdp?: boolean;
  withoutAttacker?: boolean;
  pepName?: string;
  userName?: string;
  attackerName?: string;
  tunnels?: [keyof typeof NODES, keyof typeof NODES][];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean; right?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; right?: boolean };
  rows?: RowSpec[];
  rings?: { label: string; tone?: Tone; pulse?: boolean }[];
  extra?: Entity[];
};

function draw({
  green = [],
  red = [],
  pulse = [],
  withoutPdp = false,
  withoutAttacker = false,
  pepName = "Identity Proxy (PEP)",
  userName = "Managed Laptop",
  attackerName = "Compromised Host",
  tunnels = [],
  pkt,
  pkt2,
  rows,
  rings,
  extra = [],
}: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const hide = new Set<keyof typeof NODES>();
  if (withoutAttacker) hide.add("attacker");
  if (withoutPdp) {
    hide.add("pdp");
    hide.add("idp");
  }

  const nodes: NodeSpec[] = [
    { id: "user", piece: "phone", place: NODES.user, name: userName, tone: toneOf("user"), pulse: pulse.includes("user") },
    ...(!hide.has("attacker")
      ? [{ id: "attacker", piece: "phone" as const, place: NODES.attacker, name: attackerName, tone: toneOf("attacker", true), pulse: pulse.includes("attacker") }]
      : []),
    { id: "pep", piece: "gate", place: NODES.pep, name: pepName, tone: toneOf("pep"), pulse: pulse.includes("pep") },
    ...(!hide.has("pdp")
      ? [
          { id: "pdp", piece: "gate" as const, place: NODES.pdp, name: "Policy Engine (PDP)", tone: toneOf("pdp"), pulse: pulse.includes("pdp") },
          { id: "idp", piece: "database" as const, place: NODES.idp, name: "IdP + MDM Posture", tone: toneOf("idp"), pulse: pulse.includes("idp") },
        ]
      : []),
    { id: "app", piece: "server", place: NODES.app, name: "Internal App", tone: toneOf("app"), pulse: pulse.includes("app") },
    { id: "vault", piece: "database", place: NODES.vault, name: "Crown Jewels DB", tone: toneOf("vault"), pulse: pulse.includes("vault") },
  ];

  const links: LinkSpec[] = LINKS.filter(([a, b]) => !hide.has(a as keyof typeof NODES) && !hide.has(b as keyof typeof NODES)).map(
    ([a, b, opts]) => {
      const isTun = tunnels.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
      return isTun ? [a, b, { dashed: true, tone: "done" }] : [a, b, opts];
    },
  );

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
            { tone: pkt2.tone, size: 0.72 },
          ),
        ]
      : []),
    ...(rows ? ruleTable("zt", [-5.4, 11.5], rows) : []),
    ...(rings ? ringStack("ztring", [-5.4, 11.5], rings) : []),
    ...extra,
  ]);
}

export function evaluateZeroTrust(identity: "valid" | "stolen", posture: "compliant" | "rooted") {
  const idOk = identity === "valid";
  const postureOk = posture === "compliant";
  return { idOk, postureOk, allow: idOk && postureOk };
}

const steps: Step[] = [
  {
    title: "The castle-and-moat VPN assumption",
    text: "Classic perimeter security divides networks into untrusted outside and trusted inside. Once a laptop logs into the corporate VPN, flat internal routing lets it reach internal apps and databases without further verification.",
    scene: draw({
      withoutPdp: true,
      withoutAttacker: true,
      pepName: "Castle VPN",
      green: ["user", "pep", "app", "vault"],
      tunnels: [["user", "pep"]],
      pkt: { id: "vpn1", host: "vault", from: "app", text: "Trusted LAN!", tone: "done" },
    }),
    counters: counters({ Model: "Castle & Moat", "Internal Trust": "Implicit (IP)" }),
    lines: [0, 1],
  },
  {
    title: "One phished VPN laptop compromises all",
    text: "When an attacker phishes a VPN credential or infects one remote laptop, the castle moat fails completely. Because internal servers trust the VPN subnet IP, the attacker moves laterally straight to Crown Jewels DB.",
    callout: { kind: "watch-out", text: "Implicit network trust turns any single endpoint breach into full internal network exposure." },
    scene: draw({
      withoutPdp: true,
      pepName: "Castle VPN",
      red: ["app", "vault"],
      pulse: ["attacker", "vault"],
      pkt: { id: "lat", host: "vault", from: "app", text: "Lateral Pwn!", tone: "active" },
    }),
    counters: counters({ "Breach Point": "1 Laptop", "Blast Radius": "Entire LAN" }),
    lines: [1],
  },
  {
    title: "Principle 1: Never trust, always verify",
    text: "Zero Trust assumes the network is already hostile. Every single request must prove user identity, device posture, and authorization at an Identity-Aware Proxy (PEP)—whether the caller sits in a coffee shop or the headquarters LAN.",
    scene: draw({
      green: ["user", "pep", "pdp", "idp"],
      tunnels: [["user", "pep"]],
      pkt: { id: "zt1", host: "pep", from: "user", text: "Verify Request", tone: "done" },
      rings: [
        { label: "1. Phish-Safe ID", tone: "done" },
        { label: "2. Device Posture", tone: "done" },
        { label: "3. Per-App PEP", tone: "done", pulse: true },
      ],
    }),
    counters: counters({ Network: "Untrusted", Verification: "Per-Request" }),
    lines: [2, 3],
  },
  {
    title: "Identity + device posture at the PDP",
    text: "The PEP pauses the request and queries the Policy Engine (PDP). The PDP verifies phishing-resistant MFA (FIDO2) from the IdP plus live MDM signals: disk encryption on, OS patched, EDR running, and device non-rooted.",
    scene: draw({
      green: ["user", "pep", "pdp", "idp", "app"],
      tunnels: [["user", "pep"]],
      pkt: { id: "pdp1", host: "pdp", from: "idp", text: "MFA + EDR OK", tone: "done" },
      rows: [
        { id: "h", cells: ["Signal", "Source", "Status"], tone: "base" },
        { id: "s1", cells: ["FIDO2 MFA", "Identity Provider", "PASS"], tone: "done" },
        { id: "s2", cells: ["Disk Enc + EDR", "MDM Telemetry", "COMPLIANT"], tone: "done" },
        { id: "s3", cells: ["Scope", "App Policy", "app:read only"], tone: "done" },
      ],
    }),
    counters: counters({ Identity: "FIDO2 Valid", Device: "Managed + Clean" }),
    lines: [4, 5],
  },
  {
    title: "Compromised posture is denied at the gate",
    text: "Even if an attacker steals a valid session cookie and replays it from an unmanaged or jailbroken laptop, the PDP sees posture=rooted and denies the request at the PEP—before any packet touches Internal App.",
    callout: { kind: "idea", text: "Stolen tokens alone are useless when policies require both cryptographic device certs and healthy posture." },
    scene: draw({
      attackerName: "Rooted / Stolen",
      green: ["pep", "pdp", "idp", "app", "vault"],
      pkt: { id: "blk", host: "pep", from: "attacker", text: "posture=rooted", lost: true },
      rows: [
        { id: "h", cells: ["Check", "Value", "Result"], tone: "base" },
        { id: "c1", cells: ["User Cookie", "Present", "OK"], tone: "done" },
        { id: "c2", cells: ["Device Posture", "Rooted / No MDM", "FAIL -> DENY"], tone: "active" },
      ],
    }),
    counters: counters({ "Decision": "403 Denied", "App Reached": "No" }),
    lines: [5, 6],
  },
  {
    title: "Least privilege & micro-perimeters",
    text: "Zero Trust grants access per application, never per subnet. The PEP issues short-lived, scope-bound tokens allowing access only to the specific Internal App requested—leaving Crown Jewels DB unreachable without explicit privilege.",
    scene: draw({
      green: ["user", "pep", "pdp", "app"],
      tunnels: [["user", "pep"], ["pep", "app"]],
      pkt: { id: "app1", host: "app", from: "pep", text: "Scoped Token", tone: "done" },
      rings: [
        { label: "User -> App Only", tone: "done" },
        { label: "No Subnet Access", tone: "done" },
        { label: "DB Isolated", tone: "active" },
      ],
    }),
    counters: counters({ Scope: "Single App", "Lateral Paths": "Blocked" }),
    lines: [7],
  },
  {
    title: "Continuous verification mid-session",
    text: "Authorization is re-evaluated continuously, not once at 9 AM. If EDR detects malware or disk encryption is disabled mid-session, MDM updates the PDP and the PEP revokes the short-lived token immediately.",
    scene: draw({
      userName: "Alerted Laptop",
      red: ["user"],
      pulse: ["user", "pdp"],
      green: ["pep", "app", "vault"],
      pkt: { id: "rev", host: "pep", from: "pdp", text: "REVOKE!", tone: "active" },
      rows: [
        { id: "h", cells: ["Time", "Posture Event", "PEP Action"], tone: "base" },
        { id: "t1", cells: ["09:00", "EDR healthy", "Grant 15m token"], tone: "done" },
        { id: "t2", cells: ["10:14", "EDR tamper alert", "Revoke immediately"], tone: "active" },
      ],
    }),
    counters: counters({ "Token TTL": "Short (15m)", "Revocation": "Immediate" }),
    lines: [8],
  },
  {
    title: "Migration traps: legacy apps & HA",
    text: "Legacy tools that do not understand OIDC tokens sit behind an authenticating reverse proxy PEP. Also ensure redundant edge PEPs and cached revocation lists—if the IdP/PDP becomes a single point of failure, your whole company locks out.",
    callout: { kind: "cost", text: "Zero Trust makes Identity and Policy Engines Tier-0 infrastructure requiring high availability." },
    scene: draw({
      green: ["user", "pep", "pdp", "idp", "app"],
      rows: [
        { id: "h", cells: ["Challenge", "Mitigation"], tone: "base" },
        { id: "m1", cells: ["Legacy SSH/RDP/Apps", "Wrap behind Identity Proxy"], tone: "done" },
        { id: "m2", cells: ["IdP / PDP Outage", "Multi-region HA + short grace"], tone: "done" },
      ],
    }),
    counters: counters({ "IdP Tier": "Tier-0 HA", "Legacy Apps": "Proxy Wrapped" }),
    lines: [9],
  },
  {
    title: "The whole idea",
    text: "Zero Trust replaces flat castle-and-moat VPN trust with continuous, per-request verification. Combining phishing-resistant identity, live device posture, and per-app enforcement proxies stops compromised hosts from roaming internal networks.",
    scene: draw({
      withoutAttacker: true,
      green: ["user", "pep", "pdp", "idp", "app", "vault"],
      tunnels: [["user", "pep"], ["pep", "app"]],
      pkt: { id: "fin", host: "app", from: "pep", text: "Verified Access", tone: "done" },
      rings: [
        { label: "Verify Explicitly", tone: "done" },
        { label: "Least Privilege", tone: "done" },
        { label: "Assume Breach", tone: "done" },
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const identity = values.identity.trim().toLowerCase();
  const posture = values.posture.trim().toLowerCase();
  if (identity !== "valid" && identity !== "stolen") return { error: "Identity must be valid or stolen." };
  if (posture !== "compliant" && posture !== "rooted") return { error: "Posture must be compliant or rooted." };

  const { idOk, postureOk, allow } = evaluateZeroTrust(identity, posture);

  return {
    steps: [
      {
        title: `1. Request hits PEP (${identity}, ${posture})`,
        text: `A client presenting ${identity} identity from a ${posture} device connects to the Identity-Aware Proxy (PEP). Unlike a flat VPN, no internal traffic passes yet.`,
        scene: draw({
          withoutAttacker: allow,
          red: allow ? [] : ["attacker"],
          green: allow ? ["user", "pep"] : ["pep"],
          pkt: {
            id: "z1",
            host: "pep",
            from: allow ? "user" : "attacker",
            text: `${identity}/${posture}`,
            tone: allow ? "done" : "active",
          },
        }),
        counters: counters({ Identity: identity, Posture: posture }),
        lines: [2, 3],
      },
      {
        title: "2. PDP evaluates identity + device posture",
        text: `The Policy Engine (PDP) checks IdP auth (${idOk ? "PASS" : "FAIL"}) and MDM posture (${postureOk ? "COMPLIANT" : "FAIL"}) before issuing any short-lived token.`,
        scene: draw({
          withoutAttacker: allow,
          green: ["pep", "pdp", "idp"],
          pkt: { id: "z2", host: "pdp", from: "idp", text: allow ? "Both OK" : "Policy Fail", tone: allow ? "done" : "active" },
          rows: [
            { id: "h", cells: ["Factor", "Value", "Check"], tone: "base" },
            { id: "f1", cells: ["Identity", identity, idOk ? "PASS" : "FAIL"], tones: ["base", "base", idOk ? "done" : "active"] },
            { id: "f2", cells: ["Posture", posture, postureOk ? "PASS" : "FAIL"], tones: ["base", "base", postureOk ? "done" : "active"] },
          ],
        }),
        counters: counters({ Decision: allow ? "ALLOW" : "DENY" }),
        lines: [4, 5, 6],
      },
      {
        title: allow ? "3. Scoped per-app access granted" : "3. Denied at PEP — internal apps safe",
        text: allow
          ? "Both identity and posture pass. The PEP issues a short-lived token scoped strictly to Internal App, keeping Crown Jewels DB isolated."
          : "Because at least one trust signal failed, the PEP drops the connection immediately. Internal App and Crown Jewels DB never see a single packet.",
        scene: draw({
          withoutAttacker: allow,
          green: ["pep", "pdp", "idp", "app", "vault", ...(allow ? ["user" as const] : [])],
          tunnels: allow ? [["user", "pep"], ["pep", "app"]] : [],
          pkt: allow
            ? { id: "z3", host: "app", from: "pep", text: "15m Token", tone: "done" }
            : { id: "z3", host: "pep", from: "attacker", text: "403 Blocked", lost: true },
        }),
        counters: counters({ Outcome: allow ? "Scoped Access" : "403 Blocked" }),
        lines: allow ? [7, 8] : [6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "zero-trust-architecture",
  title: "Zero Trust Architecture Principles",
  seoTitle: "Zero Trust Architecture: Per-Request Identity & Posture",
  description:
    "Learn why Zero Trust replaces flat castle-and-moat VPN trust with per-request identity, device posture checks, and least-privilege access.",
  intro:
    "Traditional castle-and-moat security trusts every device inside the corporate VPN perimeter, letting a single phished laptop roam freely. Zero Trust removes implicit network trust and verifies user identity, live device posture, and least privilege on every request.",
  code: [
    "# Legacy Castle-and-Moat:",
    "if src_ip in VPN_SUBNET: allow_all_internal()",
    "# Zero Trust (NIST 800-207):",
    "def handle_request(req):",
    "  id = verify_phish_resistant_mfa(req.user)",
    "  posture = mdm.check_health(req.device_cert)",
    "  if not (id.ok and posture.ok): return 403",
    "  tok = issue_short_token(scope=req.app)",
    "  watch_session(req.device_cert, revoke_on_fail)",
    "  return forward_via_ha_pep(req, token)",
  ],
  steps,
  input: [
    { name: "identity", label: "Identity: valid or stolen", value: "valid" },
    { name: "posture", label: "Device posture: compliant or rooted", value: "rooted" },
  ],
  questions: [
    {
      after: "One phished VPN laptop compromises all",
      ask: "What is the fatal flaw of the traditional castle-and-moat VPN model?",
      options: [
        "Once inside the perimeter IP range, internal workloads trust the device implicitly and allow lateral movement",
        "VPNs encrypt traffic twice so internal servers cannot read HTTP headers",
        "VPNs require every microservice to use its own hardware security module",
      ],
      answer: 0,
      why: "Flat internal trust lets an attacker who compromises a single VPN endpoint pivot to internal servers unchecked.",
    },
    {
      after: "Compromised posture is denied at the gate",
      ask: "Why does Zero Trust check device posture in addition to user credentials?",
      options: [
        "To block stolen session tokens or passwords replayed from unmanaged, unpatched, or rooted devices",
        "To replace TLS encryption on public websites",
        "To assign static IPv4 addresses to every user",
      ],
      answer: 0,
      why: "Verifying hardware-backed device identity and live MDM/EDR health stops attackers from replaying stolen cookies elsewhere.",
    },
    {
      after: "Continuous verification mid-session",
      ask: "In Zero Trust, what should happen if an endpoint's EDR flags malware 20 minutes after login?",
      options: [
        "The PDP revokes the short-lived session immediately instead of waiting for an 8-hour VPN lease to expire",
        "Access continues until the user clicks log out",
        "Only outbound DNS queries are logged while internal DB access stays open",
      ],
      answer: 0,
      why: "Continuous verification ensures security posture changes terminate active sessions promptly.",
    },
  ],
  notes: [
    {
      title: "NIST SP 800-207 core components",
      list: [
        "Policy Enforcement Point (PEP): the identity-aware proxy or gateway that enables, monitors, and terminates connections.",
        "Policy Engine / Administrator (PDP): evaluates user identity, device posture, and risk telemetry to grant or deny each session.",
        "Telemetry sources (IdP, MDM, EDR, SIEM): feed live context into the PDP rather than relying on static IP addresses.",
      ],
    },
    {
      title: "Three core Zero Trust tenets",
      paragraphs: [
        "Verify explicitly (identity + device + context on every request), use least-privilege access (just-in-time and scope-bound per app), and assume breach (segment workloads and encrypt everywhere to minimize blast radius).",
      ],
    },
    {
      title: "Zero Trust is an architecture, not one product",
      paragraphs: [
        "No single vendor box delivers Zero Trust overnight. Teams adopt it incrementally: start with phishing-resistant MFA (passkeys/FIDO2), bind device certificates via MDM, wrap internal web apps behind an identity-aware proxy, and then segment east-west server traffic.",
      ],
    },
  ],
  keywords: [
    "zero trust",
    "ztna",
    "castle and moat",
    "identity aware proxy",
    "device posture",
    "pep pdp",
    "nist 800-207",
    "assume breach",
  ],
  related: [
    { path: "/security/least-privilege-and-jit", why: "Scope permissions tightly and expire elevated access automatically." },
    { path: "/security/bastion-hosts-and-vpn-alternatives", why: "Replace broad network VPNs with identity-aware access proxies." },
    { path: "/security/microsegmentation-and-mtls", why: "Extend Zero Trust inside the data center for east-west service calls." },
  ],
};
