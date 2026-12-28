import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { table } from "../security";

const NODES: Record<string, Place> = {
  user: [-11, 2],
  attacker: [-11, 7],
  app: [-1, 4.5],
  prod: [8.5, 2],
  decoy: [8.5, 7],
  siem: [15.5, 4.5],
};

type NodeId = keyof typeof NODES;

const ALL_LINKS: LinkSpec[] = [
  ["user", "app"],
  ["attacker", "app"],
  ["app", "prod"],
  ["app", "decoy"],
  ["prod", "siem"],
  ["decoy", "siem"],
];

type DrawOpts = {
  green?: NodeId[];
  red?: NodeId[];
  pulse?: NodeId[];
  without?: NodeId[];
  tunnels?: [NodeId, NodeId][];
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
  names = {},
  pkt,
  pkt2,
  extra = [],
}: DrawOpts = {}): Scene {
  const hidden = new Set<NodeId>(without);
  const toneOf = (id: NodeId): Tone | undefined =>
    red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const baseNodes: NodeSpec[] = [
    { id: "user", piece: "phone", place: NODES.user, name: names.user ?? "Legit User", tone: toneOf("user"), pulse: pulse.includes("user") },
    { id: "attacker", piece: "phone", place: NODES.attacker, name: names.attacker ?? "Intruder", tone: toneOf("attacker") ?? "active", pulse: pulse.includes("attacker") },
    { id: "app", piece: "server", place: NODES.app, name: names.app ?? "Web Server", tone: toneOf("app"), pulse: pulse.includes("app") },
    { id: "prod", piece: "database", place: NODES.prod, name: names.prod ?? "Prod DB", tone: toneOf("prod"), pulse: pulse.includes("prod") },
    { id: "decoy", piece: "database", place: NODES.decoy, name: names.decoy ?? "Decoy DB", tone: toneOf("decoy"), pulse: pulse.includes("decoy") },
    { id: "siem", piece: "gate", place: NODES.siem, name: names.siem ?? "SOC Alerting", tone: toneOf("siem"), pulse: pulse.includes("siem") },
  ];

  const nodes = baseNodes.filter((n) => !hidden.has(n.id as NodeId));
  const links: LinkSpec[] = ALL_LINKS.filter(([a, b]) => !hidden.has(a as NodeId) && !hidden.has(b as NodeId)).map(
    ([a, b]) => {
      const isTunnel = tunnels.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
      return isTunnel ? [a, b, { dashed: true, tone: "done" as const }] : [a, b];
    },
  );

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...extra,
  ]);
}

const telemetry = (rows: { id: string; cells: string[]; tone?: Tone }[]) =>
  table("deception-log", [-5.2, 11.5], rows);

const steps: Step[] = [
  {
    title: "The blind spot after initial breach",
    text: "Perimeter defenses cannot catch every phish or zero-day. Once an attacker gains a foothold on the Web Server, normal user traffic hides their slow internal reconnaissance.",
    scene: draw({
      without: ["decoy"],
      green: ["user", "prod"],
      red: ["attacker", "app"],
      pulse: ["app"],
      pkt: { id: "norm-1", host: "prod", from: "user", text: "SELECT orders", tone: "done" },
      pkt2: { id: "recon-1", host: "app", from: "attacker", text: "Enumerate LAN", tone: "active" },
    }),
    counters: counters({ Traffic: "Mixed noise", Alerts: "0", Visibility: "Low" }),
    lines: [0],
  },
  {
    title: "Planting a decoy honeypot service",
    text: "Defenders deploy a convincing Decoy DB (or SSH honeypot) inside the internal network. Real services never point to it, so ordinary employees have zero reason to ever touch it.",
    callout: { kind: "idea", text: "Because legitimate workflows never connect to the decoy, any login attempt signals malicious intent." },
    scene: draw({
      without: ["attacker"],
      green: ["user", "prod", "decoy", "siem"],
      tunnels: [["decoy", "siem"]],
      pkt: { id: "legit-1", host: "prod", from: "user", text: "Prod query", tone: "done" },
      extra: telemetry([
        { id: "d1", cells: ["Prod DB", "Normal traffic", "Ignore"] },
        { id: "d2", cells: ["Decoy DB", "0 legit users", "Trap armed"], tone: "done" },
      ]),
    }),
    counters: counters({ Decoy: "Armed", "False Positives": "~0%", Cost: "1 isolated VM" }),
    lines: [1],
  },
  {
    title: "Seeding canary credentials in plain sight",
    text: "Defenders also plant fake AWS API keys, canary URLs, or decoy database strings inside `.env` files and wikis. Nobody legitimate ever reads or authenticates with them.",
    scene: draw({
      without: ["attacker"],
      green: ["app", "decoy", "siem"],
      names: { decoy: "Canary Trap" },
      extra: telemetry([
        { id: "c1", cells: [".env.bak", "AKIA_CANARY_99", "Monitored"], tone: "done" },
        { id: "c2", cells: ["Wiki page", "https://canary/doc", "Monitored"], tone: "done" },
      ]),
    }),
    counters: counters({ "Canary Keys": "Planted", Footprint: "Tiny", Noise: "Zero" }),
    lines: [2],
  },
  {
    title: "An intruder takes the bait",
    text: "Searching the compromised Web Server, the attacker scrapes `.env.bak` for the canary key or scans internal subnets and attempts to log into the Decoy DB.",
    scene: draw({
      red: ["attacker", "app", "decoy"],
      pulse: ["attacker", "decoy"],
      pkt: { id: "bait-1", host: "app", from: "attacker", text: "Read .env.bak", tone: "active" },
      pkt2: { id: "bait-2", host: "decoy", from: "app", text: "Use canary key", tone: "active" },
    }),
    counters: counters({ Action: "Canary touched", Target: "Decoy DB", Attacker: "Unaware" }),
    lines: [2, 3],
  },
  {
    title: "Zero-false-positive tripwire fires",
    text: "The instant the decoy receives a packet or the canary key hits an auth endpoint, an immediate high-severity alert pages the SOC with source IP and host telemetry.",
    callout: { kind: "idea", text: "Traditional SIEM rules wrestle with alert fatigue; a triggered canary token means an intruder is inside." },
    scene: draw({
      red: ["attacker", "app", "decoy"],
      green: ["siem"],
      pulse: ["decoy", "siem"],
      pkt: { id: "trip-1", host: "siem", from: "decoy", text: "BREACH ALERT!", tone: "active" },
      extra: telemetry([
        { id: "a1", cells: ["CRITICAL", "AKIA_CANARY_99", "Src: Web-01", "Page SOC"], tone: "active" },
      ]),
    }),
    counters: counters({ Confidence: "99.9%", DwellTime: "Minutes", Status: "SOC Paged" }),
    lines: [3, 4],
  },
  {
    title: "Tarpit and gather adversary intel",
    text: "Instead of blocking immediately, high-interaction honeypots stall the intruder in a sandboxed shell, logging their payloads, C2 domains, and lateral-movement commands for responders.",
    scene: draw({
      red: ["attacker", "decoy"],
      green: ["siem"],
      pulse: ["decoy"],
      names: { decoy: "Sandboxed Trap" },
      pkt: { id: "intel-1", host: "decoy", from: "app", text: "Fake shell...", tone: "active" },
      pkt2: { id: "intel-2", host: "siem", from: "decoy", text: "Capture TTPs", tone: "done" },
    }),
    counters: counters({ Mode: "Tarpit", Captured: "Payloads + C2", Prod: "Untouched" }),
    lines: [4],
  },
  {
    title: "Watch out: honeypot breakout risk",
    text: "A misconfigured honeypot with outbound internet access or real domain credentials becomes a stepping stone for attackers. Isolate decoys in strict egress-blocked VLANs with zero real secrets.",
    callout: { kind: "watch-out", text: "Never store real passwords or valid SSH keys inside a honeypot, and block outbound connections from it." },
    scene: draw({
      red: ["decoy", "prod"],
      pulse: ["decoy"],
      green: ["siem"],
      names: { decoy: "Unsafe Decoy" },
      pkt: { id: "brk-1", host: "siem", from: "decoy", text: "Egress blocked!", tone: "done" },
      extra: telemetry([
        { id: "w1", cells: ["Rule", "Decoy -> Prod", "DROP"], tone: "done" },
        { id: "w2", cells: ["Secrets", "Real keys on decoy", "NONE"], tone: "done" },
      ]),
    }),
    counters: counters({ Egress: "Blocked", Credentials: "Fake only", PivotRisk: "Eliminated" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Honeypots and canary credentials turn attacker curiosity into an unmissable tripwire. Because legitimate systems never touch decoys, any interaction triggers a near-zero-false-positive breach alert.",
    scene: draw({
      green: ["user", "prod", "siem"],
      red: ["attacker", "decoy"],
      pulse: ["siem"],
      pkt: { id: "fin-ok", host: "prod", from: "user", text: "Normal app", tone: "done" },
      pkt2: { id: "fin-al", host: "siem", from: "decoy", text: "Canary Alert!", tone: "active" },
    }),
    counters: counters({ Signal: "High confidence", Noise: "Near zero", Defense: "Early detection" }),
  },
];

export const build: BuildSteps = (values) => {
  const trap = values.trap.trim().toLowerCase();
  const actor = values.actor.trim().toLowerCase();
  if (!trap || !actor) return { error: "Provide trap (honeypot or canary-key) and actor (attacker or employee)." };
  if (trap !== "honeypot" && trap !== "canary-key") return { error: "Trap must be 'honeypot' or 'canary-key'." };
  if (actor !== "attacker" && actor !== "employee") return { error: "Actor must be 'attacker' or 'employee'." };

  const isAttacker = actor === "attacker";
  const trapLabel = trap === "honeypot" ? "Decoy DB" : "Canary Key";

  return {
    steps: [
      {
        title: `1. ${trapLabel} sits idle in internal network`,
        text: `Defenders planted a ${trapLabel} where normal app workflows never touch it, wired straight to SOC Alerting.`,
        scene: draw({
          without: isAttacker ? ["user"] : ["attacker"],
          green: ["prod", "decoy", "siem"],
          names: { decoy: trapLabel },
          tunnels: [["decoy", "siem"]],
        }),
        counters: counters({ Trap: trapLabel, Actor: actor, Alerts: "0" }),
        lines: [trap === "honeypot" ? 1 : 2],
      },
      {
        title: isAttacker ? `2. Intruder triggers ${trapLabel}!` : "2. Employee uses only Prod DB",
        text: isAttacker
          ? `Scanning from Web Server, the intruder interacts with ${trapLabel}, firing an immediate critical alert to the SOC.`
          : `The employee follows legitimate app routes to Prod DB and never touches ${trapLabel}, producing zero false alarms.`,
        scene: draw({
          without: isAttacker ? ["user"] : ["attacker"],
          green: isAttacker ? ["siem"] : ["user", "prod", "siem"],
          red: isAttacker ? ["attacker", "app", "decoy"] : [],
          pulse: isAttacker ? ["decoy", "siem"] : [],
          names: { decoy: trapLabel },
          pkt: isAttacker
            ? { id: "sim-1", host: "decoy", from: "app", text: `Hit ${trap}`, tone: "active" }
            : { id: "sim-2", host: "prod", from: "user", text: "Legit query", tone: "done" },
          ...(isAttacker
            ? { pkt2: { id: "sim-3", host: "siem", from: "decoy", text: "PAGE SOC!", tone: "active" } }
            : {}),
        }),
        counters: counters({
          Touched: isAttacker ? trapLabel : "Prod DB only",
          "SOC Alert": isAttacker ? "CRITICAL" : "None (0 noise)",
        }),
        lines: isAttacker ? [3, 4] : [0],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "honeypots-and-deception",
  title: "Honeypots & Canary Credentials",
  seoTitle: "Honeypots & Canary Tokens: Cyber Deception Guide",
  description:
    "See how internal honeypots and planted canary credentials catch intruders immediately with near-zero false positives.",
  intro:
    "Attackers rely on blending into noisy internal network traffic while mapping servers and hunting for secrets. Honeypots and canary credentials turn that search against them by planting decoys that legitimate users never touch, alerting the instant an intruder interacts.",
  code: [
    "normal_traffic(): app -> prod_db (noisy logs)",
    "deploy_honeypot(decoy_db): zero legit callers",
    "plant_canary(.env): AKIA_CANARY -> webhook(SOC)",
    "on_touch(src, trap):",
    "  page_soc(CRITICAL, src, trap); capture_ttps()",
    "enforce_egress_drop(decoy_db -> prod_subnet)",
  ],
  steps,
  input: [
    { name: "trap", label: "Trap: honeypot or canary-key", value: "canary-key" },
    { name: "actor", label: "Actor: attacker or employee", value: "attacker" },
  ],
  questions: [
    {
      after: "Planting a decoy honeypot service",
      ask: "Why do internal honeypots and canary tokens produce almost zero false-positive alerts?",
      options: [
        "No legitimate application or employee has any reason to touch them",
        "They use machine learning to guess whether packets look malicious",
        "They only trigger after 100 failed login attempts in one minute",
      ],
      answer: 0,
      why: "Unlike production systems, decoys serve no real traffic, so any interaction is inherently suspicious.",
    },
    {
      after: "Zero-false-positive tripwire fires",
      ask: "What is the biggest security risk if a honeypot is misconfigured without network isolation?",
      options: [
        "Attackers can use the compromised decoy to pivot into real production",
        "Canary tokens expire after 24 hours unless rotated by TLS",
        "Legitimate users will accidentally prefer the decoy database",
      ],
      answer: 0,
      why: "A honeypot without strict egress blocks and fake-only credentials becomes another foothold for lateral movement.",
    },
  ],
  notes: [
    {
      title: "Low-noise canary tokens you can deploy in minutes",
      list: [
        "Canary AWS IAM keys with zero permissions whose CloudTrail API calls trigger an instant Slack or PagerDuty webhook.",
        "Fake `.env` or SSH config entries on developer laptops and build runners pointing to monitored decoy hosts.",
        "Hidden DNS or HTTP tracking beacons embedded in internal incident-response runbooks.",
      ],
    },
    {
      title: "Low-interaction vs high-interaction honeypots",
      paragraphs: [
        "Low-interaction honeypots emulate open ports or fake banners (like an SSH prompt) safely with minimal code, ideal for fast tripwires.",
        "High-interaction honeypots run real sandboxed OS environments to study attacker tools in depth, requiring strict VLAN isolation and outbound firewall drops.",
      ],
    },
    {
      title: "Placement strategy",
      paragraphs: [
        "Place decoys in the same paths attackers enumerate after landing: internal subnets, active directory service accounts (honeypot SPNs for Kerberoasting), and code repositories.",
      ],
    },
  ],
  keywords: [
    "honeypots",
    "canary credentials",
    "canary tokens",
    "cyber deception",
    "intrusion detection",
    "breach detection",
    "false positives",
  ],
  related: [
    { path: "/security/ids-vs-ips-signatures", why: "Route canary webhooks into your SIEM for automated triage." },
    { path: "/security/service-accounts-and-workload-id", why: "Replace real hardcoded secrets with Vault while leaving only monitored canaries." },
    { path: "/security/kerberos-and-tickets", why: "Detect attackers pivoting laterally across internal machines." },
  ],
};
