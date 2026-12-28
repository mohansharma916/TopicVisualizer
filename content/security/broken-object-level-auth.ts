import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  alice: [-10.5, 2],
  bob: [-10.5, 6],
  api: [-0.5, 4],
  db: [9.5, 4],
};

const LINKS: LinkSpec[] = [
  ["alice", "api"],
  ["bob", "api"],
  ["api", "db", { dashed: true, tone: "done" }],
];

type TableRow = { id: string; cells: string[]; tone?: Tone };

function aclTable(rows: TableRow[]) {
  return ruleTable("acl", [-5.4, 11.5], rows);
}

const INVOICE_OWNERS: Record<number, number> = {
  98: 101,
  99: 101,
  102: 102,
};

export function checkRequest(invoiceId: number, roleInput: string) {
  const callerId = 102; // Bob's verified JWT sub=102
  const ownerId = INVOICE_OWNERS[invoiceId] ?? 101;
  const isOwner = ownerId === callerId;
  const requestedRole = roleInput.trim().toLowerCase();
  const massAssignBlocked = requestedRole !== "user";
  return { callerId, ownerId, isOwner, requestedRole, massAssignBlocked };
}

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  rows?: TableRow[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], pkt, rows, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "alice", piece: "phone", place: NODES.alice, name: "Alice (id=101)", tone: toneOf("alice") },
    { id: "bob", piece: "phone", place: NODES.bob, name: "Bob (id=102)", tone: toneOf("bob", true), pulse: pulse.includes("bob") },
    { id: "api", piece: "server", place: NODES.api, name: "REST API", tone: toneOf("api"), pulse: pulse.includes("api") },
    { id: "db", piece: "database", place: NODES.db, name: "DB (Users & Invoices)", tone: toneOf("db"), pulse: pulse.includes("db") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(rows ? aclTable(rows) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Valid login proves identity, not ownership",
    text: "Bob signs in and receives a valid JWT with sub=102 and role=user. Authentication middleware verifies the signature, so the API knows who Bob is—but not which invoice IDs belong to him.",
    scene: draw({
      green: ["alice", "api"],
      pkt: { id: "a0", host: "api", from: "bob", text: "JWT sub=102", tone: "done" },
      rows: [
        { id: "h", cells: ["User", "JWT sub", "Role", "AuthN"], tone: "base" },
        { id: "r1", cells: ["Alice", "101", "user", "Valid"], tone: "done" },
        { id: "r2", cells: ["Bob", "102", "user", "Valid"], tone: "base" },
      ],
    }),
    counters: counters({ "Verified sub": "102 (Bob)", Check: "AuthN only" }),
  },
  {
    title: "BOLA / IDOR: Swapping the invoice ID",
    text: "Bob changes /users/102/invoices/102 to GET /users/101/invoices/99. The handler ignores the path's user ID or skips checking invoice.ownerId === req.user.id, running SELECT * FROM invoices WHERE id = 99.",
    scene: draw({
      red: ["api", "db"],
      pulse: ["bob", "api"],
      pkt: { id: "a1", host: "db", from: "api", text: "WHERE id=99", tone: "active" },
      rows: [
        { id: "h", cells: ["Invoice", "Owner", "Caller", "Decision"], tone: "base" },
        { id: "r1", cells: ["99", "101 (Alice)", "102 (Bob)", "LEAKED!"], tone: "active" },
        { id: "r2", cells: ["102", "102 (Bob)", "102 (Bob)", "ALLOW"], tone: "done" },
      ],
    }),
    counters: counters({ Requested: "invoices/99", Bug: "No owner check (BOLA)" }),
    lines: [0, 1],
  },
  {
    title: "Sequential IDs let scripts dump every record",
    text: "Because numeric IDs increment (98, 99, 100...), Bob scripts a loop and steals every customer's invoices. Switching to UUIDs slows guessing, yet still fails BOLA whenever UUIDs appear in emails or logs!",
    callout: { kind: "watch-out", text: "UUIDs are defense-in-depth, never a substitute for server-side ownership checks." },
    scene: draw({
      red: ["api", "db"],
      pulse: ["bob"],
      pkt: { id: "a2", host: "api", from: "bob", text: "id=1..10000", tone: "active" },
      rows: [
        { id: "h", cells: ["Scan ID", "Owner", "Result"], tone: "base" },
        { id: "r1", cells: ["98", "101 (Alice)", "200 Leaked"], tone: "active" },
        { id: "r2", cells: ["99", "101 (Alice)", "200 Leaked"], tone: "active" },
        { id: "r3", cells: ["100", "103 (Cara)", "200 Leaked"], tone: "active" },
      ],
    }),
    counters: counters({ Enumeration: "1..10,000", Vulnerability: "API1 BOLA/IDOR" }),
  },
  {
    title: "Fix BOLA: Scope queries by req.user.id",
    text: "Never trust an owner ID from URL or body. Derive callerId exclusively from the verified session/JWT and enforce WHERE id = ? AND owner_id = ?, returning 403/404 when no row matches.",
    scene: draw({
      green: ["api", "db"],
      pkt: { id: "a3", host: "api", from: "bob", text: "id=99 -> 403", tone: "done", lost: true },
      rows: [
        { id: "h", cells: ["Invoice", "Owner", "Caller", "Scoped SQL"], tone: "base" },
        { id: "r1", cells: ["99", "101", "102", "DENY (403)"], tone: "done" },
        { id: "r2", cells: ["102", "102", "102", "ALLOW (200)"], tone: "done" },
      ],
    }),
    counters: counters({ SQL: "id=? AND owner_id=?", Response: "403 / 404" }),
    lines: [0, 1, 2, 3],
  },
  {
    title: "Mass assignment: Extra JSON fields sneaked in",
    text: "Next, Bob edits his own profile via PATCH /users/102. Alongside {\"name\":\"Bob\"}, he injects \"role\":\"admin\" and \"credits\":99999 into the JSON request body.",
    scene: draw({
      pulse: ["bob"],
      pkt: { id: "a4", host: "api", from: "bob", text: "role=admin", tone: "active" },
      rows: [
        { id: "h", cells: ["JSON Field", "Value", "Intended?"], tone: "base" },
        { id: "r1", cells: ["name", "Bob", "Yes (user)"], tone: "done" },
        { id: "r2", cells: ["role", "admin", "NO (internal)"], tone: "active" },
        { id: "r3", cells: ["credits", "99999", "NO (billing)"], tone: "active" },
      ],
    }),
    counters: counters({ Endpoint: "PATCH /users/102", Injected: "role=admin" }),
  },
  {
    title: "What breaks: Blind ORM binding promotes Bob",
    text: "When the controller calls User.update(req.user.id, req.body), the ORM binds every JSON key directly onto table columns. Bob overwrites role='admin' in the database in one request!",
    callout: { kind: "watch-out", text: "Mass assignment turns ordinary profile-edit endpoints into instant privilege escalation." },
    scene: draw({
      red: ["api", "db"],
      pulse: ["db"],
      pkt: { id: "a5", host: "db", from: "api", text: "SET role='admin'", tone: "active" },
      rows: [
        { id: "h", cells: ["User", "Old Role", "New Role", "ORM"], tone: "base" },
        { id: "r1", cells: ["102 (Bob)", "user", "admin", "Overwritten!"], tone: "active" },
      ],
    }),
    counters: counters({ Vulnerability: "API3 Mass Assign", Result: "Bob is admin!" }),
    lines: [4],
  },
  {
    title: "Fix Mass Assignment: Strict DTO allowlists",
    text: "Never pass raw req.body to an ORM or SQL builder. Parse into an explicit allowlist DTO (e.g. Zod pick({ name: true, bio: true })) so unknown or privileged fields like role and ownerId are dropped.",
    callout: { kind: "idea", text: "Use explicit allowlists of writable fields—denylists miss new columns added later." },
    scene: draw({
      green: ["api", "db"],
      pkt: { id: "a6", host: "db", from: "api", text: "SET name='Bob'", tone: "done" },
      rows: [
        { id: "h", cells: ["Field", "Allowlist", "Action"], tone: "base" },
        { id: "r1", cells: ["name", "Allowed", "Updated"], tone: "done" },
        { id: "r2", cells: ["role", "Blocked", "Dropped!"], tone: "done" },
        { id: "r3", cells: ["credits", "Blocked", "Dropped!"], tone: "done" },
      ],
    }),
    counters: counters({ Pattern: "DTO Allowlist", "role=admin": "Stripped" }),
    lines: [4, 5, 6],
  },
  {
    title: "Defense in depth: BFLA & automated tests",
    text: "Pair object-level ownership checks (BOLA) with function-level role checks (BFLA) on admin routes, filter outbound DTO fields too (BOPLA), and run cross-user integration tests in CI on every endpoint.",
    scene: draw({
      green: ["alice", "api", "db"],
      rows: [
        { id: "h", cells: ["Control", "Stops", "Layer"], tone: "base" },
        { id: "r1", cells: ["owner_id = sub", "BOLA / IDOR", "Data Query"], tone: "done" },
        { id: "r2", cells: ["Input DTO", "Mass Assignment", "Schema"], tone: "done" },
        { id: "r3", cells: ["Role Guard", "Admin BFLA", "Middleware"], tone: "done" },
      ],
    }),
    counters: counters({ Coverage: "BOLA + BOPLA + BFLA", CI: "Cross-tenant tests" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Never trust object IDs or extra JSON keys from callers. Scope every object query to the verified caller's ownership (stopping BOLA) and bind only explicit allowlisted fields (stopping mass assignment).",
    scene: draw({
      green: ["alice", "api", "db"],
      rows: [
        { id: "h", cells: ["Threat", "Fix", "Result"], tone: "base" },
        { id: "r1", cells: ["ID swap (/99)", "owner_id === sub", "Blocked"], tone: "done" },
        { id: "r2", cells: ["role=admin JSON", "DTO allowlist", "Stripped"], tone: "done" },
      ],
    }),
    lines: [1, 2, 5, 6],
  },
];

export const build: BuildSteps = (values) => {
  const invoiceId = readNumber(values.invoiceId ?? "", "Invoice ID", 1, 999);
  if (typeof invoiceId === "string") return { error: invoiceId };
  const role = values.role?.trim() ?? "";
  if (!role) return { error: "Enter a role value for the JSON body (e.g. admin or user)." };

  const res = checkRequest(invoiceId, role);

  return {
    steps: [
      {
        title: `Bob (102) requests invoice ${invoiceId}`,
        text: `Caller has verified JWT sub=${res.callerId}. API checks ownership of invoice ${invoiceId} (owner_id=${res.ownerId}) against caller ${res.callerId}.`,
        scene: draw({
          green: res.isOwner ? ["api", "db"] : ["api"],
          pkt: { id: "b0", host: "api", from: "bob", text: `GET /inv/${invoiceId}`, tone: res.isOwner ? "done" : "active" },
          rows: [
            { id: "h", cells: ["Invoice", "Owner", "Caller", "Owner Match?"], tone: "base" },
            { id: "r1", cells: [String(invoiceId), String(res.ownerId), String(res.callerId), res.isOwner ? "YES -> 200" : "NO -> 403"], tone: res.isOwner ? "done" : "active" },
          ],
        }),
        counters: counters({ Invoice: invoiceId, Owner: res.ownerId, Caller: res.callerId }),
        lines: [0, 1, 2],
      },
      {
        title: `PATCH user with role="${res.requestedRole.slice(0, 20)}"`,
        text: res.massAssignBlocked
          ? `Bob sends role="${res.requestedRole}" in PATCH JSON. Strict DTO allowlist picks only safe profile fields (name, bio) and drops role.`
          : `Bob sends role="${res.requestedRole}" matching his existing role, and DTO allowlist still restricts updates to profile fields only.`,
        scene: draw({
          green: ["api", "db"],
          pkt: { id: "b1", host: "db", from: "api", text: "DTO allowlist", tone: "done" },
          rows: [
            { id: "h", cells: ["JSON Key", "Value", "DTO Action"], tone: "base" },
            { id: "r1", cells: ["name", "Bob", "Allow & Save"], tone: "done" },
            { id: "r2", cells: ["role", res.requestedRole, res.massAssignBlocked ? "Stripped!" : "Ignored by DTO"], tone: "done" },
          ],
        }),
        counters: counters({ "JSON role": res.requestedRole, "DTO status": "Privileged keys dropped" }),
        lines: [4, 5, 6],
      },
      {
        title: res.isOwner ? "Owned data served; role stayed user" : "BOLA denied 403; role stayed user",
        text: res.isOwner
          ? `Invoice ${invoiceId} belongs to Bob so 200 OK is returned, while Bob's DB role stays safely at "user".`
          : `Invoice ${invoiceId} (owner ${res.ownerId}) is blocked with 403 Forbidden, and Bob's DB role remains safely at "user".`,
        scene: draw({
          green: ["alice", "api", "db"],
          rows: [
            { id: "h", cells: ["Check", "Outcome"], tone: "base" },
            { id: "r1", cells: ["Object Ownership", res.isOwner ? "Allowed (own row)" : "Blocked 403 (BOLA)"], tone: "done" },
            { id: "r2", cells: ["Mass Assignment", "Blocked (role=user)"], tone: "done" },
          ],
        }),
        counters: counters({ Invoice: res.isOwner ? "200 OK" : "403 Denied", Role: "user" }),
        lines: [3, 6, 7],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "broken-object-level-auth",
  title: "BOLA / IDOR & Mass Assignment",
  seoTitle: "BOLA / IDOR & Mass Assignment Vulnerabilities Explained",
  description:
    "See how swapping /invoices/99 steals data (BOLA/IDOR) and injecting role=admin escalates privileges (mass assignment), plus ownership and DTO fixes.",
  intro:
    "Broken Object Level Authorization (BOLA / IDOR) happens when an API verifies a caller's token but forgets to verify whether the caller owns the requested record ID. Mass assignment happens when endpoints blindly bind raw JSON properties like role=admin straight onto database models.",
  code: [
    "function getInvoice(req) {",
    "  const inv = db.findInvoice(req.params.id);",
    "  if (!inv || inv.ownerId !== req.user.id)",
    "    return 403;",
    "  // Mass assignment fix: pick allowed fields",
    "  const safe = pick(req.body, ['name', 'bio']);",
    "  db.updateUser(req.user.id, safe);",
    "}",
  ],
  steps,
  input: [
    { name: "invoiceId", label: "Invoice ID (102=Bob, 99=Alice)", value: "99" },
    { name: "role", label: "Injected JSON role", value: "admin" },
  ],
  questions: [
    {
      after: "Sequential IDs let scripts dump every record",
      ask: "If you switch invoice IDs from sequential numbers to random UUIDv4s, is BOLA fixed?",
      options: [
        "Yes, attackers can no longer guess UUIDs",
        "No, any leaked UUID still exposes data unless the server enforces ownerId === req.user.id",
        "Yes, UUIDs are automatically encrypted by TLS",
      ],
      answer: 1,
      why: "UUIDs only hinder guessing; true authorization always requires server-side ownership checks.",
    },
    {
      after: "What breaks: Blind ORM binding promotes Bob",
      ask: "What is the safest way to stop mass assignment on a PATCH profile endpoint?",
      options: [
        "Strip the single word 'admin' from request bodies",
        "Parse req.body into an explicit allowlist DTO of safe writable fields",
        "Hide the role field in the React frontend form",
      ],
      answer: 1,
      why: "Explicit server-side field allowlists ensure attackers cannot set internal or newly added columns.",
    },
  ],
  notes: [
    {
      title: "OWASP API Top 10 mapping",
      list: [
        "API1:2023 Broken Object Level Authorization (BOLA / IDOR): missing record-level ownership checks.",
        "API3:2023 Broken Object Property Level Authorization (BOPLA): combines Mass Assignment (write) and Excessive Data Exposure (read).",
        "API5:2023 Broken Function Level Authorization (BFLA): regular users calling admin endpoints.",
      ],
    },
    {
      title: "Safe Drizzle / Prisma / Zod pattern",
      paragraphs: [
        "Always validate input with a strict schema that drops unrecognized keys, and include ownerId in the database WHERE clause.",
      ],
      code: [
        {
          language: "TypeScript",
          source: `const ProfileDto = z.object({ name: z.string().max(80), bio: z.string().max(240) });\nconst data = ProfileDto.parse(req.body);\nawait db.update(users).set(data).where(eq(users.id, req.user.id));`,
        },
      ],
    },
    {
      title: "Testing for BOLA in CI",
      paragraphs: [
        "Write an automated test suite with two seeded users (Alice and Bob) that verifies Bob receives 403 or 404 on every GET, PATCH, and DELETE endpoint targeting Alice's resource IDs.",
      ],
    },
  ],
  keywords: [
    "bola",
    "idor",
    "mass assignment",
    "broken object level authorization",
    "owasp api top 10",
    "dto allowlist",
    "privilege escalation",
  ],
  related: [
    { path: "/security/access-control", why: "Core authorization patterns and least-privilege record checks." },
    { path: "/security/rbac-vs-abac", why: "How attribute policies express owner === subject.id cleanly." },
    { path: "/security/jwt-security-and-pitfalls", why: "Why verified JWTs only prove identity, not object ownership." },
  ],
};
