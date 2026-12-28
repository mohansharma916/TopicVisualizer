import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  user: [-10.5, 4],
  res: [-1, 4],
  pdp: [-1, -0.5],
  pip: [8.5, -0.5],
};

const LINKS: LinkSpec[] = [
  ["user", "res"],
  ["res", "pdp"],
  ["pdp", "pip", { dashed: true, tone: "done" }],
];

type PolicyRow = { id: string; cells: string[]; tone?: Tone };

function policyTable(rows: PolicyRow[]) {
  return ruleTable("pol", [-5.4, 11.5], rows);
}

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  userName?: string;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  rows?: PolicyRow[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], userName = "User (Alice)", pkt, rows, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined =>
    red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "user", piece: "phone", place: NODES.user, name: userName, tone: toneOf("user"), pulse: pulse.includes("user") },
    { id: "res", piece: "server", place: NODES.res, name: "API Gateway (PEP)", tone: toneOf("res"), pulse: pulse.includes("res") },
    { id: "pdp", piece: "gate", place: NODES.pdp, name: "Policy Engine (PDP)", tone: toneOf("pdp"), pulse: pulse.includes("pdp") },
    { id: "pip", piece: "database", place: NODES.pip, name: "Attribute Store (PIP)", tone: toneOf("pip"), pulse: pulse.includes("pip") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(rows ? policyTable(rows) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Why static RBAC hits a wall",
    text: "Role-Based Access Control (RBAC) grants static permissions by job title: role=doctor -> read:chart. It cannot tell whether a doctor is reading their own patient's chart or browsing a celebrity's chart in another wing.",
    scene: draw({
      red: ["res"],
      pkt: { id: "r0", host: "res", from: "user", text: "chart-999", tone: "active" },
      rows: [
        { id: "h", cells: ["Role", "Action", "Resource", "RBAC"], tone: "base" },
        { id: "r1", cells: ["doctor", "read", "charts/*", "ALLOW"], tone: "active" },
        { id: "r2", cells: ["billing", "read", "invoices/*", "ALLOW"], tone: "muted" },
      ],
    }),
    counters: counters({ Model: "Static RBAC", Gap: "No owner/context check" }),
    lines: [0],
  },
  {
    title: "Role explosion in pure RBAC",
    text: "Teams try to patch RBAC by inventing clinic- and sensitivity-specific roles: doctor_cardio_eu_l3. Every new tenant, region, or clearance level multiplies the role matrix into an unmaintainable sprawl.",
    scene: draw({
      pulse: ["pdp"],
      rows: [
        { id: "h", cells: ["Role", "Scope", "Count"], tone: "base" },
        { id: "e1", cells: ["doc_eu_cardio_l2", "EU Cardio", "x12"], tone: "active" },
        { id: "e2", cells: ["doc_us_onco_l3", "US Onco", "x48"], tone: "active" },
        { id: "e3", cells: ["analyst_fin_eu", "EU Fin", "x240"], tone: "active" },
      ],
    }),
    counters: counters({ "Total Roles": "300+", Maintenance: "Brittle" }),
  },
  {
    title: "ABAC: Subject, Resource, Action, Context",
    text: "Attribute-Based Access Control (ABAC) replaces giant role lists with policies evaluated over four attribute sets: Subject (dept, clearance), Resource (owner, class), Action (read, export), and Context (geo, time, device).",
    scene: draw({
      green: ["pdp", "pip"],
      pkt: { id: "r2", host: "pdp", from: "res", text: "Eval attrs", tone: "done" },
      rows: [
        { id: "h", cells: ["Category", "Attributes", "Example"], tone: "base" },
        { id: "a1", cells: ["Subject", "role, clearance", "analyst, L2"], tone: "done" },
        { id: "a2", cells: ["Resource", "owner, class", "bob, L3"], tone: "done" },
        { id: "a3", cells: ["Context", "geo, device", "US, managed"], tone: "done" },
      ],
    }),
    counters: counters({ Model: "ABAC", Inputs: "4 attribute groups" }),
    lines: [1],
  },
  {
    title: "PEP, PDP, and trusted PIP sources",
    text: "The API (PEP) intercepts each call and asks a Policy Engine (PDP, e.g. OPA or Cedar). The PDP fetches authoritative attributes from a Policy Information Point (PIP)—never trusting client-supplied X-Clearance headers!",
    callout: { kind: "watch-out", text: "Trusting attributes from request headers or unverified JWT claims lets callers escalate their own clearance." },
    scene: draw({
      green: ["res", "pdp", "pip"],
      pkt: { id: "r3", host: "pdp", from: "pip", text: "PIP: L2, US", tone: "done" },
      rows: [
        { id: "h", cells: ["Component", "Responsibility", "Trust"], tone: "base" },
        { id: "p1", cells: ["PEP (Gateway)", "Enforce decision", "System"], tone: "done" },
        { id: "p2", cells: ["PDP (OPA/Cedar)", "Evaluate policy", "System"], tone: "done" },
        { id: "p3", cells: ["PIP (HR/CRM DB)", "Supply attributes", "Authoritative"], tone: "done" },
      ],
    }),
    counters: counters({ Engine: "OPA / Cedar", Source: "Server PIP only" }),
    lines: [1, 2],
  },
  {
    title: "Evaluating owner and clearance attributes",
    text: "Alice (clearance 2, dept fin) requests doc-42 (owner bob, classification 3, dept fin). Even though Alice's role allows reading docs, the ABAC rule clearance >= doc.class (2 >= 3) evaluates false and denies.",
    scene: draw({
      green: ["pdp", "pip"],
      pkt: { id: "r4", host: "res", from: "user", text: "doc-42 (L3)", lost: true },
      rows: [
        { id: "h", cells: ["Rule", "Check", "Result"], tone: "base" },
        { id: "c1", cells: ["Dept match", "fin == fin", "TRUE"], tone: "done" },
        { id: "c2", cells: ["Owner or L>=C", "bob!=alice & 2<3", "FALSE"], tone: "active" },
        { id: "c3", cells: ["Final Verdict", "Default deny", "DENY"], tone: "active" },
      ],
    }),
    counters: counters({ Clearance: "2 vs 3", Decision: "DENY" }),
    lines: [3, 4],
  },
  {
    title: "Context rules block stolen token replay",
    text: "Even if an attacker steals Alice's session token and replays it from an unmanaged device in geo=XX, context policies require geo in [US, EU] and managed_device == true, blocking lateral abuse.",
    callout: { kind: "idea", text: "Context attributes turn static stolen credentials into useless tokens outside approved networks and devices." },
    scene: draw({
      userName: "Attacker (stolen)",
      red: ["user"],
      green: ["res", "pdp"],
      pkt: { id: "r5", host: "res", from: "user", text: "geo=XX replay", lost: true },
      rows: [
        { id: "h", cells: ["Context Rule", "Value", "Result"], tone: "base" },
        { id: "x1", cells: ["Token valid", "Alice (L3)", "TRUE"], tone: "done" },
        { id: "x2", cells: ["geo in [US,EU]", "geo = XX", "FALSE"], tone: "active" },
        { id: "x3", cells: ["Final Verdict", "Context block", "DENY"], tone: "active" },
      ],
    }),
    counters: counters({ Geo: "XX (blocked)", "Token valid": "Yes, still denied" }),
    lines: [5],
  },
  {
    title: "Fail-closed guard against missing attributes",
    text: "A dangerous ABAC bug: if doc.owner and user.id are both undefined, undefined === undefined evaluates to true! Policy engines must explicitly fail closed when any required attribute is null, missing, or stale.",
    scene: draw({
      red: ["pdp"],
      pulse: ["pdp"],
      rows: [
        { id: "h", cells: ["Buggy Rule", "Missing Attrs", "Outcome"], tone: "base" },
        { id: "m1", cells: ["user == owner", "null == null", "BUG: ALLOW!"], tone: "active" },
        { id: "m2", cells: ["defined(u,o) && ==", "null", "SAFE: DENY"], tone: "done" },
      ],
    }),
    counters: counters({ Failure: "null == null", Fix: "Explicit fail-closed" }),
    lines: [6],
  },
  {
    title: "Pair RBAC gates with ABAC / ReBAC policies",
    text: "In production, use coarse RBAC for fast endpoint gating and auditability (admins vs users), then run ABAC (owner, geo, clearance) or relationship graphs (ReBAC) inside the PDP for fine-grained resource checks.",
    callout: { kind: "cost", text: "Evaluating remote PIP lookups on every API call adds latency; cache short-lived PIP snapshots carefully." },
    scene: draw({
      green: ["user", "res", "pdp", "pip"],
      pkt: { id: "r7", host: "res", from: "user", text: "RBAC + ABAC", tone: "done" },
      rows: [
        { id: "h", cells: ["Layer", "Question Answered", "Speed"], tone: "base" },
        { id: "l1", cells: ["1. RBAC Gate", "Can role call API?", "Fast (JWT)"], tone: "done" },
        { id: "l2", cells: ["2. ABAC PDP", "Owner, geo, L>=C?", "Dynamic PIP"], tone: "done" },
      ],
    }),
    counters: counters({ Architecture: "RBAC + ABAC", Default: "Deny" }),
    lines: [0, 3, 4, 5, 6],
  },
  {
    title: "The whole idea",
    text: "RBAC answers what a role may ever do; ABAC evaluates subject, resource, and context attributes right now. Fetch attributes from trusted PIPs, combine RBAC + ABAC, and always fail closed.",
    scene: draw({
      green: ["user", "res", "pdp", "pip"],
      pkt: { id: "r8", host: "res", from: "user", text: "Policy ALLOW", tone: "done" },
      rows: [
        { id: "h", cells: ["Guarantee", "Mechanism"], tone: "base" },
        { id: "g1", cells: ["Coarse scope", "RBAC roles"], tone: "done" },
        { id: "g2", cells: ["Fine context", "ABAC (owner/geo/L)"], tone: "done" },
        { id: "g3", cells: ["Safety", "Trusted PIP + Fail-closed"], tone: "done" },
      ],
    }),
    counters: counters({ Verdict: "Default Deny", Engine: "PEP + PDP + PIP" }),
  },
];

export const build: BuildSteps = (values) => {
  const clearance = readNumber(values.clearance, "User clearance", 1, 5);
  if (typeof clearance === "string") return { error: clearance };
  const docClass = readNumber(values.docClass, "Document classification", 1, 5);
  if (typeof docClass === "string") return { error: docClass };
  const geo = values.geo.trim().toUpperCase();
  if (geo !== "US" && geo !== "EU" && geo !== "XX") return { error: "Geo must be US, EU, or XX." };
  const isOwner = values.owner.trim().toLowerCase();
  if (isOwner !== "yes" && isOwner !== "no") return { error: "Owner match must be yes or no." };

  const ownerPass = isOwner === "yes";
  const levelPass = clearance >= docClass;
  const authzPass = ownerPass || levelPass;
  const geoPass = geo === "US" || geo === "EU";
  const allowed = authzPass && geoPass;

  return {
    steps: [
      {
        title: "Step 1: Coarse RBAC role check passes",
        text: "The PEP verifies Alice holds the analyst role, passing the static RBAC gate, and forwards the request attributes to the PDP.",
        scene: draw({
          green: ["res", "pdp"],
          pkt: { id: "b1", host: "pdp", from: "res", text: `L${clearance}, ${geo}`, tone: "base" },
          rows: [
            { id: "h", cells: ["Rule", "Input", "Result"], tone: "base" },
            { id: "r1", cells: ["RBAC role", "analyst", "PASS"], tone: "done" },
            { id: "r2", cells: ["PIP fetch", `L${clearance} / ${geo}`, "LOADED"], tone: "base" },
          ],
        }),
        counters: counters({ Role: "analyst", "Clearance": clearance, "Doc Class": docClass }),
        lines: [0, 1, 2],
      },
      {
        title: authzPass ? "Step 2: Owner or clearance satisfied" : "Step 2: Clearance and owner fail",
        text: authzPass
          ? ownerPass
            ? "Resource owner matches user, satisfying the ownership attribute rule."
            : `User clearance (${clearance}) >= document classification (${docClass}).`
          : `User is not the owner and clearance (${clearance}) < classification (${docClass}). Policy denies access.`,
        scene: draw({
          green: authzPass ? ["pdp", "pip"] : ["pdp"],
          pkt: { id: "b2", host: "pdp", from: "pip", text: authzPass ? "Attr OK" : "Attr FAIL", tone: authzPass ? "done" : "active", lost: !authzPass },
          rows: [
            { id: "h", cells: ["Check", "Values", "Result"], tone: "base" },
            { id: "o1", cells: ["isOwner", isOwner, ownerPass ? "TRUE" : "FALSE"], tone: ownerPass ? "done" : "muted" },
            { id: "l1", cells: ["L >= Class", `${clearance} >= ${docClass}`, levelPass ? "TRUE" : "FALSE"], tone: levelPass ? "done" : "active" },
          ],
        }),
        counters: counters({ Owner: isOwner, "Clearance OK": String(levelPass) }),
        lines: [3, 4],
      },
      {
        title: allowed ? "Step 3: Context passes — ALLOW" : "Step 3: Request DENIED",
        text: allowed
          ? `Geo (${geo}) is in the [US, EU] allowlist. All ABAC policies succeed, so the PEP permits read access.`
          : `Final verdict is DENY (${!geoPass ? `geo=${geo} outside [US, EU]` : "insufficient clearance/ownership"}). Default-deny blocks the request.`,
        scene: draw({
          green: allowed ? ["user", "res", "pdp", "pip"] : ["res", "pdp"],
          red: allowed ? [] : ["user"],
          pkt: { id: "b3", host: "res", from: "user", text: allowed ? "200 ALLOW" : "403 DENY", tone: allowed ? "done" : "active", lost: !allowed },
          rows: [
            { id: "h", cells: ["Policy", "Evaluation", "Verdict"], tone: "base" },
            { id: "g1", cells: ["Geo in [US,EU]", geo, geoPass ? "PASS" : "FAIL"], tone: geoPass ? "done" : "active" },
            { id: "f1", cells: ["Final Decision", "PEP Enforced", allowed ? "ALLOW" : "DENY"], tone: allowed ? "done" : "active" },
          ],
        }),
        counters: counters({ Geo: geo, Decision: allowed ? "ALLOW" : "403 DENY" }),
        lines: [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "rbac-vs-abac",
  title: "RBAC vs ABAC & Policy Engines",
  seoTitle: "RBAC vs ABAC & Policy Engines: Owner, Geo & Clearance",
  description:
    "Compare static RBAC role tables with dynamic ABAC policy engines using owner, geo, and clearance attributes, plus PEP/PDP fail-closed defenses.",
  intro:
    "Role-Based Access Control maps static job roles to permissions, which breaks down when access depends on resource ownership, clearance levels, or request location. Attribute-Based Access Control evaluates dynamic subject, resource, and context attributes in a centralized Policy Decision Point.",
  code: [
    "require RBAC_ROLE_ALLOWS(subject.role, action)",
    "attrs = pip.fetchTrusted(subject.id, res.id)",
    "require allDefined(attrs) // fail closed",
    "okOwner = attrs.res.owner === attrs.sub.id",
    "okClear = attrs.sub.clearance >= attrs.res.class",
    "okCtx   = attrs.ctx.geo in ['US', 'EU']",
    "return (okOwner || okClear) && okCtx",
  ],
  steps,
  input: [
    { name: "clearance", label: "User clearance (1 to 5)", value: "2" },
    { name: "docClass", label: "Document classification (1 to 5)", value: "3" },
    { name: "geo", label: "Request geo (US, EU, or XX)", value: "US" },
    { name: "owner", label: "User is resource owner (yes or no)", value: "no" },
  ],
  questions: [
    {
      after: "PEP, PDP, and trusted PIP sources",
      ask: "Where should an ABAC Policy Decision Point (PDP) obtain attributes like user clearance and document owner?",
      options: [
        "From HTTP headers sent by the user's browser",
        "From trusted server-side Policy Information Points (PIPs) such as identity and resource databases",
        "From URL query parameters",
      ],
      answer: 1,
      why: "Accepting user-supplied clearance or owner attributes allows trivial privilege escalation; the PDP must query authoritative server PIPs.",
    },
    {
      after: "Context rules block stolen token replay",
      ask: "Why does ABAC stop an attacker who steals a valid analyst token and replays it from an unmanaged device abroad?",
      options: [
        "ABAC context policies check runtime environment attributes like geo and device trust on every request",
        "ABAC encrypts the role name inside the browser cookie",
        "ABAC deletes all roles after one request",
      ],
      answer: 0,
      why: "Dynamic context evaluation blocks requests that fail geo, IP, time, or device-posture policies even when the token itself is valid.",
    },
    {
      after: "Fail-closed guard against missing attributes",
      ask: "What happens if a policy checks user.dept === doc.dept without verifying that both attributes exist?",
      options: [
        "The PDP automatically caches the request",
        "Two missing (undefined) attributes compare equal and accidentally grant access",
        "The database rolls back the query",
      ],
      answer: 1,
      why: "Without explicit null/undefined guards and default-deny semantics, missing attributes can silently satisfy equality checks.",
    },
  ],
  notes: [
    {
      title: "RBAC vs ABAC vs ReBAC",
      list: [
        "RBAC: best for coarse capability gates (admin vs viewer) and straightforward compliance audits.",
        "ABAC: best for dynamic rules combining clearance, geo, time windows, device posture, and data tags.",
        "ReBAC (Relationship-Based): models graph links like folder -> parent -> team member (used in Google Zanzibar).",
      ],
    },
    {
      title: "Policy engine architecture (PEP / PDP / PIP)",
      paragraphs: [
        "Separating enforcement (PEP in gateways or services) from policy logic (PDP engines like Open Policy Agent or AWS Cedar) lets security teams update rules across microservices without redeploying application code.",
      ],
    },
    {
      title: "Operational safeguards",
      list: [
        "Always enforce default-deny when the PDP is unreachable or any attribute is missing.",
        "Version, unit-test, and shadow-log policy changes before enforcing them in production.",
        "Keep PIP lookups fast via bounded short-TTL caches or signed internal context tokens.",
      ],
    },
  ],
  keywords: ["RBAC", "ABAC", "Policy Engine", "OPA", "Cedar", "PEP PDP", "access control"],
  related: [
    { path: "/security/access-control", why: "See how broken object checks lead to IDOR vulnerabilities." },
    { path: "/security/least-privilege-and-jit", why: "Limit standing privileges with just-in-time elevation." },
    { path: "/security/broken-object-level-auth", why: "Enforce per-object ownership checks at API endpoints." },
  ],
};
