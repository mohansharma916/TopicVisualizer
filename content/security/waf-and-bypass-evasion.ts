import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, ruleTable, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack, wordRow } from "../security";

const NODES: Record<string, Place> = {
  attacker: [-11, 4],
  waf: [-3, 4],
  app: [4.5, 4],
  db: [12, 4],
};

const LINKS: LinkSpec[] = [
  ["attacker", "waf"],
  ["waf", "app"],
  ["app", "db"],
];

type RowSpec = { id: string; cells: string[]; tone?: Tone; tones?: (Tone | undefined)[] };
type LayerSpec = { label: string; tone?: Tone; height?: number };
type SlotSpec = { text: string; tone?: Tone; height?: number; pulse?: boolean };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  words?: { text: string; tone?: Tone }[];
  stack?: LayerSpec[];
  rows?: RowSpec[];
  slots?: SlotSpec[];
  rings?: { label: string; tone?: Tone; pulse?: boolean }[];
  extra?: Entity[];
};

function draw({
  green = [],
  red = [],
  pulse = [],
  pkt,
  words,
  stack,
  rows,
  slots,
  rings,
  extra = [],
}: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "waf", piece: "gate", place: NODES.waf, name: "WAF Filter", tone: toneOf("waf"), pulse: pulse.includes("waf") },
    { id: "app", piece: "server", place: NODES.app, name: "App Parser", tone: toneOf("app"), pulse: pulse.includes("app") },
    { id: "db", piece: "database", place: NODES.db, name: "SQL Database", tone: toneOf("db"), pulse: pulse.includes("db") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(words ? wordRow("wrd", [-5.8, 11.5], words) : []),
    ...(stack ? headerStack("dec", [-5.8, 11.5], stack) : []),
    ...(rows ? ruleTable("rul", [-5.4, 11.5], rows) : []),
    ...(slots ? windowSlots("buf", [-5.4, 11.5], slots) : []),
    ...(rings ? ringStack("canon", [-5.4, 11.5], rings) : []),
    ...extra,
  ]);
}

function safeUrlDecode(input: string) {
  return input.replace(/%([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export function evaluateWaf(payload: string, pipeline: "naive" | "normalized") {
  const naiveRegex = /union\s+select|'\s*or\s+1=1/i;
  if (pipeline === "naive") {
    const blocked = naiveRegex.test(payload);
    return { inspected: payload, blocked };
  }
  let cur = payload;
  for (let i = 0; i < 3; i++) {
    const next = safeUrlDecode(cur);
    if (next === cur) break;
    cur = next;
  }
  const normalized = cur.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const blocked = /union\s+select|'\s*or\s+1=1/.test(normalized);
  return { inspected: normalized, blocked };
}

const steps: Step[] = [
  {
    title: "What a naive WAF regex blocks",
    text: "A Web Application Firewall (WAF) inspects HTTP paths, parameters, and bodies at Layer 7. A basic regex rule blocking 'UNION SELECT' stops textbook SQL injection cold with 403 Forbidden.",
    scene: draw({
      green: ["waf", "app", "db"],
      pkt: { id: "sq1", host: "waf", from: "attacker", text: "UNION SELECT", lost: true },
      words: [
        { text: "' UNION", tone: "active" },
        { text: "SELECT 1--", tone: "active" },
        { text: "-> 403 BLOCKED", tone: "done" },
      ],
    }),
    counters: counters({ Rule: "/union select/", Action: "403 Forbidden" }),
    lines: [0, 1],
  },
  {
    title: "Case mixing & whitespace tricks",
    text: "A rigid rule expecting literal spaces misses tabs, newlines (%0a), or mixed case like 'uNiOn%09sElEcT'. Because SQL parsers accept any whitespace and ignore letter casing, the payload sails past the WAF.",
    scene: draw({
      red: ["app", "db"],
      pulse: ["db"],
      pkt: { id: "sq2", host: "db", from: "app", text: "uNiOn%09sElEcT", tone: "active" },
      words: [
        { text: "uNiOn", tone: "active" },
        { text: "%09 (tab)", tone: "active" },
        { text: "sElEcT", tone: "active" },
        { text: "-> WAF Miss!", tone: "active" },
      ],
    }),
    counters: counters({ WAF: "200 Allowed", DB: "Executed!" }),
    lines: [2],
  },
  {
    title: "SQL comment splitting breaks tokens",
    text: "Attackers split keywords with inline SQL comments such as 'UN/**/ION/**/SEL/**/ECT' or MySQL versioned comments '/*!50000UNION*/'. Substring rules see disjoint characters, while the database strips comments and runs the query.",
    callout: { kind: "watch-out", text: "Never match raw HTTP strings before stripping comments and normalizing whitespace." },
    scene: draw({
      red: ["app", "db"],
      pulse: ["db"],
      pkt: { id: "sq3", host: "db", from: "app", text: "uNiOn/**/sElEcT", tone: "active" },
      stack: [
        { label: "uNiOn", tone: "active" },
        { label: "/**/", tone: "muted", height: 0.25 },
        { label: "sElEcT", tone: "active" },
        { label: "DB Sees: UNION SELECT", tone: "active", height: 0.65 },
      ],
    }),
    counters: counters({ "WAF Sees": "uNiOn/**/sElEcT", "DB Sees": "UNION SELECT" }),
    lines: [2, 3],
  },
  {
    title: "Double-URL encoding desyncs parsers",
    text: "Suppose the attacker sends '%2527' (%25 is '%'). The WAF decodes once to '%27', finds no quote, and forwards it. If the backend framework decodes a second time, '%27' turns into a raw apostrophe at the database!",
    scene: draw({
      red: ["app", "db"],
      pulse: ["app", "db"],
      pkt: { id: "sq4", host: "db", from: "app", text: "-> ' OR 1=1", tone: "active" },
      stack: [
        { label: "Wire: %2527", tone: "base" },
        { label: "WAF (1x): %27", tone: "done", height: 0.5 },
        { label: "App (2x): '", tone: "active", height: 0.72 },
      ],
    }),
    counters: counters({ "WAF Decode": "1 pass (%27)", "App Decode": "2 passes (')" }),
    lines: [4, 5],
  },
  {
    title: "Unicode & alternate encoding smuggling",
    text: "Impedance mismatch also happens with full-width Unicode quotes, overlong UTF-8, or JSON escapes (\\u0027) inside API payloads. Whenever the WAF parses a body differently than the backend framework, attackers slip past.",
    scene: draw({
      red: ["app"],
      rows: [
        { id: "h", cells: ["Input", "WAF Parser", "App Parser"], tone: "base" },
        { id: "u1", cells: ["%2527", "Literal %27", "Quote '"], tones: ["base", "done", "active"] },
        { id: "u2", cells: ["\\u0027", "Plain text", "JSON -> '"], tones: ["base", "done", "active"] },
        { id: "u3", cells: ["Fullwidth ＇", "Non-ASCII", "Normalized '"], tones: ["base", "done", "active"] },
      ],
    }),
    counters: counters({ "Root Cause": "Parser Mismatch" }),
  },
  {
    title: "HTTP parameter pollution & body limits",
    text: "By repeating query keys (?id=1&id=UNION...) or padding JSON bodies past a WAF's 8 KB inspection limit, attackers force the WAF to inspect only the benign prefix while the backend processes the tail.",
    callout: { kind: "cost", text: "Inspection caps prevent memory exhaustion, so enforce strict max body size at the edge too." },
    scene: draw({
      red: ["app", "db"],
      pkt: { id: "pad", host: "app", from: "waf", text: "10KB JSON tail", tone: "active" },
      slots: [
        { text: "0-2KB", tone: "done", height: 0.45 },
        { text: "2-8KB", tone: "done", height: 0.45 },
        { text: "8-10KB", tone: "active", height: 0.85, pulse: true },
        { text: "Tail!", tone: "active", height: 0.85, pulse: true },
      ],
    }),
    counters: counters({ "WAF Cap": "8 KB scanned", "App Reads": "Full 10 KB" }),
  },
  {
    title: "Canonicalize before matching rules",
    text: "A resilient WAF canonicalizes inputs before applying rules: decode URL layers until stable (flagging double encoding), strip comments, collapse whitespace, lowercase, and reject payloads exceeding the inspection limit.",
    scene: draw({
      green: ["waf", "app", "db"],
      pkt: { id: "can", host: "waf", from: "attacker", text: "%2527 uNiOn", lost: true },
      rings: [
        { label: "1. Multi-URL Decode", tone: "done" },
        { label: "2. Strip /**/", tone: "done" },
        { label: "3. Lower + Space", tone: "done" },
        { label: "4. Block 403", tone: "active", pulse: true },
      ],
    }),
    counters: counters({ Pipeline: "Canonicalized", Verdict: "403 Blocked" }),
    lines: [6, 7, 8],
  },
  {
    title: "Negative rules vs positive schemas",
    text: "Signature blacklists chase endless bypass tricks. Combine a positive security model—enforcing strict type schemas like id=^[0-9]+$—with parameterized SQL queries in the app so data can never become code.",
    callout: { kind: "idea", text: "A WAF buys time and stops automated noise; parameterized queries actually fix SQL injection." },
    scene: draw({
      green: ["waf", "app", "db"],
      rows: [
        { id: "h", cells: ["Defense", "Checks", "Strength"], tone: "base" },
        { id: "d1", cells: ["Negative Sig", "Known bad patterns", "Stops scanners"], tone: "done" },
        { id: "d2", cells: ["Positive Schema", "id matches ^[0-9]+$", "Kills evasions"], tone: "done" },
        { id: "d3", cells: ["Param Queries", "Bind variables", "Fixes root bug"], tone: "done" },
      ],
    }),
    counters: counters({ "Schema": "Strict Allowlist", "SQL": "Parameterized" }),
    lines: [9],
  },
  {
    title: "The whole idea",
    text: "Naive WAF regexes break under case mixing, comments, and double encoding whenever WAF and backend parse inputs differently. Canonicalize inputs identically, enforce strict positive schemas, and fix injection bugs in application code.",
    scene: draw({
      green: ["waf", "app", "db"],
      pkt: { id: "fin", host: "waf", from: "attacker", text: "Evasion Blocked", lost: true },
      rings: [
        { label: "Canonicalize", tone: "done" },
        { label: "Positive Schema", tone: "done" },
        { label: "Param SQL", tone: "done" },
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const payload = values.payload.trim();
  const pipeline = values.pipeline.trim().toLowerCase();
  if (!payload) return { error: "Enter a test payload (up to 40 characters)." };
  if (payload.length > 40) return { error: "Keep the payload under 40 characters." };
  if (pipeline !== "naive" && pipeline !== "normalized") {
    return { error: "Pipeline must be naive or normalized." };
  }

  const { inspected, blocked } = evaluateWaf(payload, pipeline);
  const shortIn = payload.slice(0, 14);
  const shortOut = inspected.slice(0, 14);

  return {
    steps: [
      {
        title: "1. Raw payload reaches the WAF",
        text: `The client sends "${payload}" toward the WAF filter using the ${pipeline} inspection pipeline.`,
        scene: draw({
          pulse: ["waf"],
          pkt: { id: "b1", host: "waf", from: "attacker", text: shortIn, tone: "active" },
          words: [
            { text: "Raw:", tone: "base" },
            { text: shortIn, tone: "active" },
          ],
        }),
        counters: counters({ Pipeline: pipeline, Length: payload.length }),
        lines: [0],
      },
      {
        title: blocked ? "2. WAF matches & blocks (403)" : "2. WAF misses obfuscated payload",
        text: blocked
          ? `The ${pipeline} pipeline sees "${inspected}" and blocks it at the edge with 403 Forbidden.`
          : `The naive regex checks raw "${payload}", misses the obfuscated keywords, and forwards it to App Parser!`,
        scene: draw({
          green: blocked ? ["waf", "app", "db"] : [],
          red: blocked ? [] : ["app"],
          pkt: blocked
            ? { id: "b2", host: "waf", from: "attacker", text: "403 Blocked", lost: true }
            : { id: "b2", host: "app", from: "waf", text: shortOut, tone: "active" },
          stack: [
            { label: `Raw: ${shortIn}`, tone: "base" },
            { label: `Seen: ${shortOut}`, tone: blocked ? "done" : "active", height: 0.6 },
            { label: blocked ? "403 Stop" : "200 Pass", tone: blocked ? "done" : "active" },
          ],
        }),
        counters: counters({ Decision: blocked ? "403 Blocked" : "Bypassed!" }),
        lines: pipeline === "naive" ? [1, 2] : [6, 7, 8],
      },
      {
        title: blocked ? "3. Backend protected from evasion" : "3. Backend parser executes payload",
        text: blocked
          ? "No malicious tokens reach the backend. Pairing canonicalized WAF checks with parameterized SQL keeps the database safe."
          : "App Parser decodes and strips comments, handing clean SQL keywords to the database—demonstrating why naive regexes fail.",
        scene: draw({
          green: blocked ? ["waf", "app", "db"] : [],
          red: blocked ? [] : ["app", "db"],
          pkt: blocked ? undefined : { id: "b3", host: "db", from: "app", text: "DB Executed!", tone: "active" },
          rows: [
            { id: "h", cells: ["Pipeline", "Inspected As", "Outcome"], tone: "base" },
            {
              id: "r1",
              cells: [pipeline, shortOut, blocked ? "Blocked (403)" : "Bypassed to DB"],
              tones: ["base", "base", blocked ? "done" : "active"],
            },
          ],
        }),
        counters: counters({ Result: blocked ? "Safe" : "WAF Bypassed" }),
        lines: blocked ? [9] : [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "waf-and-bypass-evasion",
  title: "WAF Signatures & Encoding Evasion",
  seoTitle: "WAF Bypass & Evasion: Case Mixing, Comments & Encoding",
  description:
    "See how case mixing, inline comments, and double-URL encoding bypass naive WAF regexes, and how normalization stops evasion.",
  intro:
    "A Web Application Firewall (WAF) filters Layer-7 HTTP attacks before they reach your application. However, naive regex signatures are routinely bypassed by case mixing, SQL comment splitting, and double-URL encoding whenever the WAF and backend decode payloads differently.",
  code: [
    "req = http_request()",
    "if naive_regex.match(req.raw): return 403",
    "# bypass 1: uNiOn%09sElEcT (case + tab)",
    "# bypass 2: UN/**/ION/**/SEL/**/ECT (comment)",
    "# bypass 3: %2527 -> WAF sees %27 -> App sees '",
    "backend_exec(decode_twice(req.raw)) # PWNED!",
    "norm = recursive_url_decode(req.raw, max=3)",
    "norm = strip_comments(norm).squash_ws().lower()",
    "if strict_rules.match(norm): return 403",
    "db.query('SELECT * WHERE id = $1', [int(id)])",
  ],
  steps,
  input: [
    { name: "payload", label: "Payload (try %2527%20uNiOn/**/sElEcT)", value: "' uNiOn/**/sElEcT 1--" },
    { name: "pipeline", label: "WAF mode: naive or normalized", value: "naive" },
  ],
  questions: [
    {
      after: "SQL comment splitting breaks tokens",
      ask: "Why does 'UN/**/ION/**/SEL/**/ECT' evade a naive literal substring check?",
      options: [
        "The WAF scans the literal string with comments intact, while the SQL parser strips comments and runs UNION SELECT",
        "SQL comments automatically encrypt the HTTP body with TLS",
        "Browsers strip all SQL comments before sending requests",
      ],
      answer: 0,
      why: "Without comment stripping during normalization, the WAF sees broken words while the database treats inline comments as whitespace.",
    },
    {
      after: "Double-URL encoding desyncs parsers",
      ask: "What happens when an attacker sends '%2527' to a WAF that decodes once and an app that decodes twice?",
      options: [
        "The WAF inspects '%27' (no quote found), then the app decodes '%27' into a raw quote (') for SQL",
        "The WAF automatically strips every percent sign from the URL",
        "The database rejects '%2527' before the app sees it",
      ],
      answer: 0,
      why: "%25 decodes to %, turning %2527 into %27 after one pass and into ' after a second decode pass.",
    },
    {
      after: "Canonicalize before matching rules",
      ask: "Even with a normalized WAF, what ultimately eliminates SQL injection in the application?",
      options: [
        "Parameterized queries (prepared statements) that bind input as data, not SQL syntax",
        "Blocking uppercase letters on the load balancer",
        "Increasing the WAF inspection limit to 1 GB",
      ],
      answer: 0,
      why: "WAF rules add defense-in-depth, but parameterized queries prevent user data from ever altering SQL command structure.",
    },
  ],
  notes: [
    {
      title: "OWASP CRS paranoia levels and transformations",
      paragraphs: [
        "Production WAF engines like ModSecurity with the OWASP Core Rule Set (CRS) apply explicit transformation pipelines (t:urlDecodeUni, t:removeComments, t:compressWhitespace, t:lowercase) before evaluating rules, preventing simple encoding mismatches.",
      ],
    },
    {
      title: "Common WAF bypass classes",
      list: [
        "Parser differentials: Content-Type confusion (sending JSON body with application/x-www-form-urlencoded header) so WAF and app parse different keys.",
        "Oversized payload truncation: padding malicious fields past an 8 KB or 64 KB inspection buffer limit.",
        "Origin bypass: discovering the backend server's real IP via historical DNS or leaks and connecting directly, skipping the cloud WAF.",
      ],
    },
    {
      title: "Close the direct-to-origin backdoor",
      paragraphs: [
        "Even the best WAF is useless if attackers can hit your origin IP directly. Lock origin firewall rules to accept port 443 only from the WAF/CDN IP ranges or verify an authenticated mTLS client certificate from the edge.",
      ],
    },
  ],
  keywords: [
    "waf bypass",
    "encoding evasion",
    "double url encoding",
    "sql comment splitting",
    "canonicalization",
    "modsecurity",
    "owasp crs",
    "regex bypass",
  ],
  related: [
    { path: "/security/sql-injection", why: "Understand the underlying SQL parsing flaw and parameterized query fix." },
    { path: "/security/http-request-smuggling", why: "Explore another parser-differential attack between front proxies and backends." },
    { path: "/networking/http", why: "Review HTTP request headers, URL encoding, and message framing." },
  ],
};
