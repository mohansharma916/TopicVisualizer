import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  eng: [-10, 4],
  jit: [-1, 4],
  approver: [-1, -0.5],
  prod: [8.5, 4],
};

const BASE_LINKS: LinkSpec[] = [
  ["eng", "jit"],
  ["jit", "approver", { dashed: true, tone: "done" }],
  ["jit", "prod"],
];

type SlotSpec = { text: string; tone?: Tone; height?: number; pulse?: boolean };

function makeSlots(mode: "standing" | "viewer" | "active" | "expired" | "breakglass", activeCount = 2): SlotSpec[] {
  const labels = ["00h", "03h", "06h", "09h", "12h", "15h", "18h", "21h"];
  if (mode === "standing") {
    return labels.map((t) => ({ text: `${t}:ADM`, tone: "active", height: 0.56, pulse: true }));
  }
  if (mode === "viewer") {
    return labels.map((t) => ({ text: `${t}:RD`, tone: "done", height: 0.28 }));
  }
  if (mode === "active") {
    return labels.map((t, i) =>
      i >= 3 && i < 3 + activeCount
        ? { text: `${t}:JIT`, tone: "active", height: 0.56, pulse: true }
        : { text: `${t}:RD`, tone: "done", height: 0.28 },
    );
  }
  if (mode === "expired") {
    return labels.map((t, i) =>
      i === 3 || i === 4
        ? { text: `${t}:END`, tone: "muted", height: 0.24 }
        : { text: `${t}:RD`, tone: "done", height: 0.28 },
    );
  }
  return labels.map((t, i) =>
    i === 1
      ? { text: "BRK-GLS", tone: "active", height: 0.58, pulse: true }
      : { text: `${t}:RD`, tone: "done", height: 0.28 },
  );
}

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  down?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  engName?: string;
  directBypass?: boolean;
  slots: SlotSpec[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  extra?: Entity[];
};

function draw({
  green = [],
  red = [],
  down = [],
  pulse = [],
  engName = "Engineer",
  directBypass = false,
  slots,
  pkt,
  extra = [],
}: DrawOpts): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined =>
    red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "eng", piece: "phone", place: NODES.eng, name: engName, tone: toneOf("eng"), down: down.includes("eng"), pulse: pulse.includes("eng") },
    { id: "jit", piece: "gate", place: NODES.jit, name: "JIT Broker (PAM)", tone: toneOf("jit"), down: down.includes("jit"), pulse: pulse.includes("jit") },
    { id: "approver", piece: "server", place: NODES.approver, name: "Peer / IdP", tone: toneOf("approver"), down: down.includes("approver"), pulse: pulse.includes("approver") },
    { id: "prod", piece: "database", place: NODES.prod, name: "Prod Cluster", tone: toneOf("prod"), down: down.includes("prod"), pulse: pulse.includes("prod") },
  ];

  const links: LinkSpec[] = directBypass
    ? [["eng", "prod", { tone: "active", flow: 2 }], ...BASE_LINKS]
    : BASE_LINKS;

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...windowSlots("jit-win", [-5.0, 11.5], slots),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Standing admin keys never sleep",
    text: "Granting engineers permanent ClusterAdmin rights means write power stays active 24/7. Even though changes happen for minutes a week, the admin blast radius remains exposed every hour.",
    scene: draw({
      red: ["eng", "prod"],
      directBypass: true,
      slots: makeSlots("standing"),
      pkt: { id: "adm0", host: "prod", from: "eng", text: "24/7 Admin", tone: "active" },
    }),
    counters: counters({ Privilege: "Standing 24/7", "Active use": "< 1 hr/wk" }),
  },
  {
    title: "Phishing a dormant standing session",
    text: "An attacker steals an engineer's laptop session cookie at 02:00 UTC. Because standing admin rights never expire or require fresh approval, the thief immediately drops production tables.",
    callout: { kind: "watch-out", text: "Standing privilege turns any workstation compromise into instant full-environment takeover." },
    scene: draw({
      engName: "Stolen Laptop",
      red: ["eng", "prod"],
      pulse: ["prod"],
      directBypass: true,
      slots: makeSlots("standing"),
      pkt: { id: "atk1", host: "prod", from: "eng", text: "DROP TABLE!", tone: "active" },
    }),
    counters: counters({ Time: "02:00 UTC", Outcome: "Full Prod Loss" }),
  },
  {
    title: "Least privilege: split read from write",
    text: "Zero Standing Privilege (ZSP) demotes every daily identity to read-only viewer. Engineers inspect logs and metrics normally, yet destructive write mutations do not exist until explicitly elevated.",
    scene: draw({
      green: ["eng", "jit", "prod"],
      slots: makeSlots("viewer"),
      pkt: { id: "rd1", host: "prod", from: "jit", text: "GET metrics", tone: "done" },
    }),
    counters: counters({ Default: "viewer (read)", "Standing admin": 0 }),
    lines: [0],
  },
  {
    title: "Requesting a time-boxed JIT elevation",
    text: "During incident INC-402, the engineer asks the JIT broker for db-write with a 30-minute TTL and a linked ticket. Unbounded durations or missing reason tickets are rejected upfront.",
    scene: draw({
      green: ["eng"],
      pulse: ["jit"],
      slots: makeSlots("viewer"),
      pkt: { id: "req1", host: "jit", from: "eng", text: "INC-402 30m", tone: "base" },
    }),
    counters: counters({ Role: "db-write", TTL: "30 min", Ticket: "INC-402" }),
    lines: [1, 2],
  },
  {
    title: "Peer approval and MFA step-up",
    text: "The broker blocks self-approval and pages an on-call peer. Once the peer approves and the requester completes a fresh phishing-resistant MFA step-up, the broker mints the ephemeral lease.",
    callout: { kind: "idea", text: "Dual control (requester != approver) stops one compromised laptop from granting itself admin access." },
    scene: draw({
      green: ["eng", "jit", "approver"],
      slots: makeSlots("active", 1),
      pkt: { id: "apr1", host: "jit", from: "approver", text: "Peer+MFA OK", tone: "done" },
    }),
    counters: counters({ Approver: "Peer (Bob)", "Step-up": "Passkey OK" }),
    lines: [3, 4, 5],
  },
  {
    title: "Scoped session runs inside the window",
    text: "For the 30-minute window, only the requested db-write role activates on Prod Cluster. Every SQL command and API call is tagged with INC-402 in the immutable audit log.",
    scene: draw({
      green: ["eng", "jit", "prod"],
      slots: makeSlots("active", 2),
      pkt: { id: "fix1", host: "prod", from: "jit", text: "Patch INC-402", tone: "done" },
    }),
    counters: counters({ Window: "09:00-09:30", Audit: "Tagged INC-402" }),
    lines: [4, 5],
  },
  {
    title: "Automatic expiry revokes stolen tokens",
    text: "At T+30m, the JIT broker tears down the temporary role assignment and revokes active tokens. An attacker replaying the captured token 15 minutes later receives 403 Denied.",
    scene: draw({
      engName: "Replayed Token",
      red: ["eng"],
      green: ["jit", "prod"],
      slots: makeSlots("expired"),
      pkt: { id: "rep1", host: "jit", from: "eng", text: "403 Expired", lost: true },
    }),
    counters: counters({ Lease: "Expired", "Replay attack": "403 Denied" }),
    lines: [6],
  },
  {
    title: "Break-glass path for IdP outages",
    text: "What if the IdP or peer approver goes offline during a major outage? Maintain a sealed break-glass account split under dual custody that works offline and immediately pages security.",
    callout: { kind: "cost", text: "JIT adds friction during emergencies—pre-test break-glass drills quarterly so responders stay fast." },
    scene: draw({
      down: ["approver"],
      pulse: ["jit", "prod"],
      slots: makeSlots("breakglass"),
      pkt: { id: "bg1", host: "prod", from: "jit", text: "BREAK-GLASS!", tone: "active" },
    }),
    counters: counters({ IdP: "Offline", Path: "Break-glass + Page" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Replace always-on admin accounts with Zero Standing Privilege: keep daily accounts read-only, require ticketed peer-approved JIT leases with short TTLs, auto-revoke on expiry, and audit break-glass runs.",
    scene: draw({
      green: ["eng", "jit", "approver", "prod"],
      slots: makeSlots("active", 1),
      pkt: { id: "fin1", host: "prod", from: "jit", text: "Scoped + Timed", tone: "done" },
    }),
  },
];

export const build: BuildSteps = (values) => {
  const ttl = readNumber(values.ttl, "Lease minutes", 15, 120);
  if (typeof ttl === "string") return { error: ttl };
  const approval = values.approval.trim().toLowerCase();
  if (approval !== "peer" && approval !== "self") {
    return { error: "Approval must be peer or self." };
  }

  const slotsNeeded = Math.max(1, Math.min(4, Math.ceil(ttl / 30)));
  const isSelf = approval === "self";

  return {
    steps: [
      {
        title: "Baseline starts at read-only viewer",
        text: `The engineer begins with zero standing admin rights. They request db-write for ${ttl} minutes with ticket INC-719 and approval=${approval}.`,
        scene: draw({
          green: ["eng", "jit"],
          slots: makeSlots("viewer"),
          pkt: { id: "b0", host: "jit", from: "eng", text: `INC-719 ${ttl}m`, tone: "base" },
        }),
        counters: counters({ Default: "viewer", Requested: `${ttl} min`, Approval: approval }),
        lines: [0, 1, 2],
      },
      {
        title: isSelf ? "Self-approval blocked by JIT policy" : `Peer approves ${ttl}-minute lease`,
        text: isSelf
          ? "Policy forbids self-approval: a compromised laptop could elevate itself silently. The JIT broker denies the request until an independent peer approves."
          : `An on-call peer approves INC-719 and MFA succeeds. The broker activates db-write across ${slotsNeeded} time slots (${ttl} min total) and records the audit trail.`,
        scene: isSelf
          ? draw({
              red: ["eng"],
              green: ["jit"],
              slots: makeSlots("viewer"),
              pkt: { id: "b1", host: "jit", from: "eng", text: "Self Denied", lost: true },
            })
          : draw({
              green: ["eng", "jit", "approver", "prod"],
              slots: makeSlots("active", slotsNeeded),
              pkt: { id: "b1", host: "prod", from: "jit", text: `Active ${ttl}m`, tone: "done" },
            }),
        counters: counters({ Decision: isSelf ? "403 Denied" : "Granted", TTL: `${ttl} min` }),
        lines: isSelf ? [3] : [3, 4, 5],
      },
      {
        title: isSelf ? "No standing key left to steal" : `Lease expires automatically at T+${ttl}m`,
        text: isSelf
          ? "Because the request failed and daily rights remain read-only, stolen workstation cookies cannot alter production data."
          : `At T+${ttl}m the broker revokes db-write and returns the session to viewer. Any stolen token from the window is now rejected.`,
        scene: draw({
          green: ["jit", "prod"],
          slots: isSelf ? makeSlots("viewer") : makeSlots("expired"),
          pkt: { id: "b2", host: "jit", from: "eng", text: isSelf ? "Read-only" : "Revoked", lost: !isSelf, tone: isSelf ? "done" : undefined },
        }),
        counters: counters({ State: "viewer", Exposure: isSelf ? "Zero" : `${ttl}m bounded` }),
        lines: [6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "least-privilege-and-jit",
  title: "Least Privilege & JIT Access",
  seoTitle: "Least Privilege & Just-in-Time (JIT) Access Explained",
  description:
    "Replace always-on admin rights with time-boxed JIT leases. See how ticketed peer approval, short TTLs, and auto-revocation stop standing key abuse.",
  intro:
    "Standing admin privileges leave production exposed even when nobody is making changes. Just-in-Time (JIT) access keeps everyday identities read-only and grants scoped elevation only after ticketed peer approval for a short, auto-expiring window.",
  code: [
    "default_role = 'viewer'  # zero standing admin",
    "if request_jit(user, role, ticket, ttl_min):",
    "  require(ttl_min <= 60 and ticket.valid)",
    "  require(peer_approve(user) and mfa_ok())",
    "  grant_temp_role(user, role, exp=now+ttl)",
    "  audit_log(user, role, ticket, 'GRANTED')",
    "on_ttl_expire(): revoke_session(user, role)",
    "if idp_down: unlock_breakglass() + page_sec()",
  ],
  steps,
  input: [
    { name: "ttl", label: "Lease minutes (15 to 120)", value: "30" },
    { name: "approval", label: "Approval: peer or self", value: "peer" },
  ],
  questions: [
    {
      after: "Phishing a dormant standing session",
      ask: "Why does Zero Standing Privilege drop daily accounts to read-only viewer?",
      options: [
        "So engineers never inspect production metrics",
        "So a stolen everyday session cannot mutate production",
        "So passwords no longer need MFA",
      ],
      answer: 1,
      why: "Without standing write or admin roles, a phished workstation cookie has no destructive permissions to abuse.",
    },
    {
      after: "Automatic expiry revokes stolen tokens",
      ask: "What happens if the peer approver and IdP go down during a severe outage?",
      options: [
        "Everyone must wait until the IdP recovers",
        "Switch all engineers back to permanent admin",
        "Use an audited, dual-custody break-glass account",
      ],
      answer: 2,
      why: "Break-glass accounts bypass the failed IdP during emergencies while firing immediate high-priority security alerts.",
    },
  ],
  notes: [
    {
      title: "Zero Standing Privilege (ZSP)",
      paragraphs: [
        "Traditional RBAC assigns admin roles permanently even though operators spend most of their week reading dashboards, reviewing PRs, or sleeping.",
        "ZSP eliminates permanent privileged bindings so attacker dwell time after phishing or endpoint compromise yields zero write capability.",
      ],
    },
    {
      title: "Core guardrails for JIT brokers",
      list: [
        "Separation of duties: block self-approval except on pre-defined non-prod sandboxes.",
        "Bound scope and TTL: grant one specific role for 15–60 minutes tied to a real incident or change ticket.",
        "Session revocation: kill active STS/SSH/kubeconfig credentials at expiry rather than waiting for cache timeouts.",
      ],
    },
    {
      title: "Break-glass design",
      paragraphs: [
        "Store emergency credentials offline or in hardware-sealed vaults split across two responders, test them regularly, and trigger real-time SIEM and pager alerts on any use.",
      ],
    },
  ],
  keywords: [
    "least privilege",
    "just in time access",
    "zero standing privilege",
    "privileged access management",
    "JIT elevation",
    "break glass account",
  ],
  related: [
    { path: "/security/rbac-vs-abac", why: "Compare role-based and attribute-based policies enforced during normal and elevated sessions." },
    { path: "/security/access-control", why: "See how authorization checks prevent broken access control once a caller holds a session." },
    { path: "/security/mfa-fatigue-and-aitm", why: "Learn why step-up MFA must be phishing-resistant when approving JIT elevations." },
  ],
};
