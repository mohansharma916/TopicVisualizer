import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack, table } from "../security";

const NODES: Record<string, Place> = {
  ws: [-11, 4],
  app: [-3.5, 1.5],
  help: [-3.5, 6.5],
  ca: [4.5, 4],
  dc: [12.5, 4],
};

const LINKS: LinkSpec[] = [
  ["ws", "app"],
  ["ws", "help"],
  ["app", "ca"],
  ["help", "ca"],
  ["ca", "dc"],
  ["app", "dc", { dashed: true, tone: "muted" }],
];

type NodeId = keyof typeof NODES;
type Foothold = "session" | "acl" | "delegation";
type Defense = "none" | "tiering" | "acl-audit";

type DrawOpts = {
  green?: NodeId[];
  red?: NodeId[];
  pulse?: NodeId[];
  pkt?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], pkt, pkt2, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: NodeId): Tone | undefined =>
    red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "ws", piece: "phone", place: NODES.ws, name: "Workstation", tone: toneOf("ws"), pulse: pulse.includes("ws") },
    { id: "app", piece: "server", place: NODES.app, name: "App Server", tone: toneOf("app"), pulse: pulse.includes("app") },
    { id: "help", piece: "server", place: NODES.help, name: "Helpdesk Svc", tone: toneOf("help"), pulse: pulse.includes("help") },
    { id: "ca", piece: "gate", place: NODES.ca, name: "AD ACL / Deleg", tone: toneOf("ca"), pulse: pulse.includes("ca") },
    { id: "dc", piece: "database", place: NODES.dc, name: "Domain Ctrl", tone: toneOf("dc"), pulse: pulse.includes("dc") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...extra,
  ]);
}

const pathRings = (items: { label: string; tone?: Tone; pulse?: boolean }[]): Entity[] =>
  ringStack("ad-path", [-6.2, 11.5], items);

const steps: Step[] = [
  {
    title: "Why AD is a graph, not a flat list",
    text: "Defenders often audit servers one by one, while attackers map Active Directory as a directed graph. Logged-on sessions, group memberships, and delegated ACLs link ordinary workstations straight to Domain Admins.",
    scene: draw({
      green: ["dc"],
      red: ["ws"],
      extra: pathRings([
        { label: "Workstation", tone: "active" },
        { label: "HasSession", tone: "base" },
        { label: "GenericWrite", tone: "base" },
        { label: "Domain Admin", tone: "done" },
      ]),
    }),
    counters: counters({ Foothold: "Low-priv user", Target: "Domain Admin" }),
    lines: [0],
  },
  {
    title: "Step 1: Workstation foothold and HasSession",
    text: "A phish lands on Workstation. If a server admin or Tier-1 account signed in there recently (HasSession), LSASS memory still holds their NTLM hash or Kerberos TGT for credential harvesting.",
    scene: draw({
      red: ["ws"],
      pulse: ["ws"],
      pkt: { id: "s1", host: "help", from: "ws", text: "Dump TGT!", tone: "active" },
      extra: pathRings([
        { label: "Workstation", tone: "active", pulse: true },
        { label: "HasSession", tone: "active" },
        { label: "Helpdesk Svc", tone: "active" },
      ]),
    }),
    counters: counters({ Edge: "HasSession", Loot: "Cached TGT / Hash" }),
    lines: [1],
  },
  {
    title: "Step 2: Pivoting via GenericWrite ACL",
    text: "Scanning directory permissions reveals Helpdesk Svc holds GenericWrite over an IT ops group or service user. The attacker adds a shadow credential or modifies group membership to inherit higher rights.",
    scene: draw({
      red: ["ws", "help", "ca"],
      pulse: ["ca"],
      pkt: { id: "s2", host: "ca", from: "help", text: "GenericWrite", tone: "active" },
      extra: pathRings([
        { label: "Helpdesk Svc", tone: "active" },
        { label: "GenericWrite", tone: "active", pulse: true },
        { label: "Ops Group", tone: "active" },
      ]),
    }),
    counters: counters({ Edge: "GenericWrite", Effect: "Group / Key hijack" }),
    lines: [2],
  },
  {
    title: "Step 3: Kerberoasting a service SPN",
    text: "Any authenticated user can request a TGS service ticket for App Server's SPN. Because that ticket is encrypted with the service account's password hash, attackers crack weak passwords offline.",
    callout: { kind: "watch-out", text: "Service accounts with 10-character passwords crack offline in hours without generating failed-login alerts." },
    scene: draw({
      red: ["ws", "app"],
      pulse: ["app"],
      pkt: { id: "s3", host: "app", from: "ws", text: "TGS -> Crack", tone: "active" },
      extra: pathRings([
        { label: "Any User", tone: "base" },
        { label: "SPN TGS-REP", tone: "active" },
        { label: "Offline Crack", tone: "active", pulse: true },
      ]),
    }),
    counters: counters({ Edge: "HasSPN", Noise: "1 TGS request" }),
  },
  {
    title: "Step 4: Unconstrained Delegation trap",
    text: "When App Server trusts Unconstrained Delegation, the KDC embeds callers' reusable TGTs inside incoming tickets. Coercing Domain Ctrl to authenticate (PrinterBug/PetitPotam) drops the DC machine TGT into App Server RAM.",
    scene: draw({
      red: ["app", "dc"],
      pulse: ["app", "dc"],
      pkt: { id: "s4", host: "app", from: "dc", text: "DC$ TGT!", tone: "active" },
      extra: pathRings([
        { label: "Coerce DC$", tone: "active" },
        { label: "Unconstrained", tone: "active", pulse: true },
        { label: "Extract DC TGT", tone: "active" },
      ]),
    }),
    counters: counters({ Delegation: "Unconstrained", Stolen: "DC$ TGT" }),
    lines: [3],
  },
  {
    title: "Step 5: WriteDacl to DCSync Domain Admin",
    text: "An account holding WriteDacl on the domain object grants itself DS-Replication-Get-Changes-All. Calling DCSync impersonates a Domain Controller and pulls every NTLM hash and the krbtgt secret.",
    scene: draw({
      red: ["ws", "help", "ca", "dc"],
      pulse: ["dc"],
      pkt: { id: "s5", host: "dc", from: "ca", text: "DCSync krbtgt", tone: "active" },
      extra: pathRings([
        { label: "WriteDacl", tone: "active" },
        { label: "Grant Replicate", tone: "active" },
        { label: "DCSync krbtgt", tone: "active", pulse: true },
      ]),
    }),
    counters: counters({ Privilege: "Domain Admin", Exposed: "All hashes + krbtgt" }),
    lines: [4],
  },
  {
    title: "Break the graph with Tier-0 isolation",
    text: "Cut high-impact edges by enforcing an AD Tier Model. Tier-0 admins and Domain Controllers never log onto Tier-1 servers or Tier-2 workstations, eliminating cached Tier-0 TGTs on endpoints.",
    callout: { kind: "idea", text: "Add Tier-0 admins to Protected Users so Windows refuses NTLM and caches no decryptable creds." },
    scene: draw({
      red: ["ws"],
      green: ["ca", "dc"],
      pkt: { id: "s6", host: "help", from: "ws", text: "No Tier-0 TGT", lost: true },
      extra: table("tier-tbl", [-5.4, 11.5], [
        { id: "t0", cells: ["Tier-0", "DCs / PKI", "Local only"], tone: "done" },
        { id: "t1", cells: ["Tier-1", "App Servers", "No T0 logon"], tone: "base" },
        { id: "t2", cells: ["Tier-2", "Workstations", "No T0/T1 logon"], tone: "base" },
      ]),
    }),
    counters: counters({ Boundary: "Tier-0 isolated", Group: "Protected Users" }),
    lines: [5, 6, 8],
  },
  {
    title: "Prune ACLs and swap to constrained delegation",
    text: "Run BloodHound regularly to spot and remove WriteDacl, GenericAll, and DCSync rights on Tier-0 objects. Replace Unconstrained Delegation with Resource-Based Constrained Delegation and use gMSAs for services.",
    callout: { kind: "cost", text: "Strict tiering requires separate admin jump hosts and accounts, adding operational friction for IT helpdesks." },
    scene: draw({
      green: ["ws", "app", "help", "ca", "dc"],
      pkt: { id: "s7", host: "ca", from: "help", text: "ACL Denied", lost: true },
      extra: pathRings([
        { label: "gMSA 120B Key", tone: "done" },
        { label: "RBCD Scoped", tone: "done" },
        { label: "Least-Priv ACL", tone: "done" },
      ]),
    }),
    counters: counters({ Delegation: "RBCD only", Service: "gMSA auto-rotate" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Active Directory breaches rarely need zero-days; they chain forgotten sessions, over-broad ACLs, and unconstrained delegation to Domain Admin. Auditing the identity graph and isolating Tier-0 accounts severs every path.",
    scene: draw({
      green: ["ws", "app", "help", "ca", "dc"],
      extra: pathRings([
        { label: "Tier-0 Siloed", tone: "done" },
        { label: "ACLs Audited", tone: "done" },
        { label: "Graph Severed", tone: "done" },
      ]),
    }),
  },
];

export const build: BuildSteps = (values) => {
  const foothold = values.foothold.trim().toLowerCase() as Foothold;
  if (!foothold) return { error: "Choose foothold: session, acl, or delegation." };
  if (foothold !== "session" && foothold !== "acl" && foothold !== "delegation") {
    return { error: "Foothold must be session, acl, or delegation." };
  }
  const defense = values.defense.trim().toLowerCase() as Defense;
  if (!defense) return { error: "Choose defense: none, tiering, or acl-audit." };
  if (defense !== "none" && defense !== "tiering" && defense !== "acl-audit") {
    return { error: "Defense must be none, tiering, or acl-audit." };
  }

  const blocked =
    (defense === "tiering" && (foothold === "session" || foothold === "delegation")) ||
    (defense === "acl-audit" && foothold === "acl");

  const edgeLabel =
    foothold === "session" ? "HasSession" : foothold === "acl" ? "WriteDacl" : "Unconstrained";

  return {
    steps: [
      {
        title: `Reconnaissance from Workstation`,
        text: `Attacker holds a low-privilege Workstation foothold and probes Active Directory for a ${edgeLabel} path toward Domain Ctrl.`,
        scene: draw({
          red: ["ws"],
          pulse: ["ws"],
          green: defense === "none" ? [] : ["dc"],
          pkt: { id: "b1", host: "help", from: "ws", text: `Probe ${edgeLabel}`, tone: "active" },
          extra: pathRings([
            { label: "Workstation", tone: "active" },
            { label: edgeLabel, tone: "base" },
            { label: "Domain Ctrl", tone: defense === "none" ? "base" : "done" },
          ]),
        }),
        counters: counters({ Foothold: foothold, Defense: defense }),
        lines: [0],
      },
      {
        title: blocked ? `${edgeLabel} blocked by ${defense}` : `${edgeLabel} reaches Domain Admin`,
        text: blocked
          ? `${defense} cuts the ${edgeLabel} edge cleanly, so the attacker's pivot fails and Tier-0 credentials stay safe.`
          : `With ${defense} in place, ${edgeLabel} stays open. The attacker escalates along the AD graph to Domain Ctrl.`,
        scene: draw({
          red: blocked ? ["ws"] : ["ws", "ca", "dc"],
          green: blocked ? ["ca", "dc"] : [],
          pulse: blocked ? ["ca"] : ["dc"],
          pkt: {
            id: "b2",
            host: blocked ? "ca" : "dc",
            from: foothold === "delegation" ? "app" : "help",
            text: blocked ? "Blocked!" : "Domain Admin!",
            tone: blocked ? undefined : "active",
            lost: blocked,
          },
          extra: pathRings([
            { label: edgeLabel, tone: blocked ? "done" : "active" },
            { label: blocked ? "Path Severed" : "DCSync / TGT", tone: blocked ? "done" : "active", pulse: !blocked },
          ]),
        }),
        counters: counters({
          Outcome: blocked ? "Path Blocked" : "Domain Admin",
          Tier0: blocked ? "Protected" : "Compromised",
        }),
        lines: blocked ? [5, defense === "tiering" ? 6 : 7] : [foothold === "session" ? 1 : foothold === "acl" ? 4 : 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "directory-services-and-ad",
  title: "Active Directory Attack Paths",
  seoTitle: "Active Directory Attack Paths: ACLs, Delegation & Tiering",
  description:
    "Trace how attackers turn a workstation foothold into Domain Admin via AD ACLs and delegation, and how Tier-0 isolation breaks the graph.",
  intro:
    "Active Directory stores users, groups, computers, and permissions as an interconnected identity graph. Attackers rarely break Domain Controllers directly—they chain workstation sessions, over-privileged ACLs, and Kerberos delegation from low-privilege footholds straight to Domain Admin.",
  code: [
    "find_path(foothold, 'Domain Admins'):",
    "  HasSession -> dump local creds / TGT",
    "  GenericWrite -> set scriptPath / SPN",
    "  Unconstrained -> steal cached DC TGT",
    "  WriteDacl -> grant DCSync replication",
    "defend(): enforce Tier-0 AD boundary",
    "  block Tier-0 logins on workstations",
    "  remove GenericAll/WriteDacl on Tier-0",
    "  require Protected Users + KDC armor",
  ],
  steps,
  input: [
    { name: "foothold", label: "Edge (session, acl, delegation)", value: "delegation" },
    { name: "defense", label: "Defense (none, tiering, acl-audit)", value: "tiering" },
  ],
  questions: [
    {
      after: "Step 4: Unconstrained Delegation trap",
      ask: "Why is Unconstrained Delegation on an application server dangerous if an attacker compromises that server?",
      options: [
        "Incoming callers forward their reusable TGTs into the server's memory, letting attackers impersonate coerced DCs",
        "It disables Kerberos encryption completely across the entire forest",
        "It automatically adds every local user to the Domain Admins group",
      ],
      answer: 0,
      why: "Unconstrained Delegation caches the caller's full TGT; coercing a Domain Controller to connect leaks the DC machine TGT.",
    },
    {
      after: "Step 5: WriteDacl to DCSync Domain Admin",
      ask: "What does holding WriteDacl on the AD domain root object allow an attacker to do?",
      options: [
        "Grant themselves replication rights and run DCSync to extract password hashes including krbtgt",
        "Only reset passwords for workstations in the same OU",
        "Read local browser cookies on disconnected laptops",
      ],
      answer: 0,
      why: "WriteDacl lets an attacker add DS-Replication-Get-Changes-All permissions to themselves and execute DCSync.",
    },
  ],
  notes: [
    {
      title: "High-risk Active Directory graph edges",
      list: [
        "HasSession: privileged account logged onto a lower-tier host, exposing hashes or TGTs in LSASS.",
        "GenericAll / GenericWrite / WriteDacl: write control over users, groups, GPOs, or the domain root.",
        "Unconstrained Delegation: caches callers' TGTs in RAM; replace with Resource-Based Constrained Delegation (RBCD).",
        "DCSync: DS-Replication-Get-Changes + Get-Changes-All rights pull every secret from a Domain Controller.",
      ],
    },
    {
      title: "The AD Tiering Model",
      list: [
        "Tier-0: Domain Controllers, PKI, AD Connect, and Domain Admins—must never authenticate to Tier-1 or Tier-2.",
        "Tier-1: Application and database servers—managed only from Tier-1 Privileged Access Workstations (PAWs).",
        "Tier-2: End-user workstations and laptops—assume breach and deny inbound Tier-0/Tier-1 admin logons.",
      ],
    },
    {
      title: "Defenses that break paths fast",
      paragraphs: [
        "Add sensitive accounts to the Protected Users group (blocks NTLM, DES/RC4, and unconstrained delegation) and mark Tier-0 accounts 'sensitive and cannot be delegated'. Use Group Managed Service Accounts (gMSAs) with automatic 120-byte keys to eliminate Kerberoasting.",
      ],
    },
  ],
  keywords: [
    "active directory attack paths",
    "bloodhound acl",
    "dcsync",
    "kerberoasting",
    "unconstrained delegation",
    "ad tiering",
    "protected users",
  ],
  related: [
    { path: "/security/kerberos-and-tickets", why: "See how TGTs, SPNs, and the krbtgt secret work inside Kerberos." },
    { path: "/security/lateral-movement-and-pth", why: "Follow how harvested NTLM hashes and TGTs move between hosts." },
    { path: "/security/least-privilege-and-jit", why: "Replace standing Domain Admin membership with time-bound JIT elevation." },
  ],
};
