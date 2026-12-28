import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const ALLOWED_ORIGINS = ["https://app.bank.test", "https://admin.bank.test"];

const NODES: Record<string, Place> = {
  browser: [-9.5, 4.5],
  evil: [-1, 1],
  api: [6.5, 5],
  exfil: [6.5, 0.5],
};

const LINKS: LinkSpec[] = [
  ["evil", "browser"],
  ["browser", "api"],
  ["evil", "exfil"],
];

type CorsRow = { id: string; cells: string[]; tone?: Tone };
type PolicyMode = "reflect" | "suffix" | "exact";

/** Evaluates a CORS policy against an incoming Origin header. */
export function evaluateCors(origin: string, mode: PolicyMode): {
  acao: string;
  acac: string;
  readable: boolean;
  reason: string;
} {
  if (mode === "reflect") {
    return {
      acao: origin,
      acac: "true",
      readable: true,
      reason: "Server blindly reflects any Origin with Credentials: true.",
    };
  }
  if (mode === "suffix") {
    const matches = origin !== "null" && origin.endsWith("bank.test");
    return {
      acao: matches ? origin : "(omitted)",
      acac: matches ? "true" : "false",
      readable: matches,
      reason: matches
        ? "Suffix check matches lookalike domains like evil-bank.test!"
        : "Origin did not end with bank.test.",
    };
  }
  const exact = ALLOWED_ORIGINS.includes(origin);
  return {
    acao: exact ? origin : "(omitted)",
    acac: exact ? "true" : "false",
    readable: exact,
    reason: exact
      ? "Exact allowlist match for trusted origin."
      : "Origin not in exact HTTPS allowlist; browser blocks JS read.",
  };
}

function draw({
  green = [],
  red = [],
  pulse = [],
  pkt,
  rows,
  extra = [],
}: {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  rows: CorsRow[];
  extra?: Entity[];
}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "browser", piece: "phone", place: NODES.browser, name: "Victim Browser", tone: toneOf("browser"), pulse: pulse.includes("browser") },
    { id: "evil", piece: "server", place: NODES.evil, name: "evil.example", tone: toneOf("evil", true), pulse: pulse.includes("evil") },
    { id: "api", piece: "server", place: NODES.api, name: "api.bank.test", tone: toneOf("api"), pulse: pulse.includes("api") },
    { id: "exfil", piece: "database", place: NODES.exfil, name: "Loot Store", tone: toneOf("exfil", true), pulse: pulse.includes("exfil") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost })] : []),
    ...ruleTable("cors", [-5.4, 11.5], rows),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "The Same-Origin Policy (SOP)",
    text: "An origin is (scheme, host, port). Under SOP, scripts on evil.example can trigger requests to api.bank.test, but the browser blocks evil.example JS from reading the response.",
    scene: draw({
      green: ["browser", "api"],
      pkt: { id: "sop0", host: "browser", from: "api", text: "SOP blocks read", tone: "done" },
      rows: [
        { id: "h", cells: ["Site", "Origin", "Read /me?"], tone: "base" },
        { id: "r1", cells: ["api.bank.test", "https://api.bank.test:443", "Yes (Same)"], tone: "done" },
        { id: "r2", cells: ["evil.example", "https://evil.example:443", "Blocked by SOP"], tone: "done" },
      ],
    }),
    counters: counters({ Rule: "Same scheme + host + port", Read: "Blocked" }),
  },
  {
    title: "When apps need cross-origin reads",
    text: "When a SPA on app.bank.test calls api.bank.test, CORS headers opt in. Access-Control-Allow-Origin (ACAO) tells the browser which frontends are allowed to read the JSON.",
    scene: draw({
      green: ["browser", "api"],
      pkt: { id: "legit", host: "browser", from: "api", text: "ACAO: app.bank", tone: "done" },
      rows: [
        { id: "h", cells: ["Header", "Value", "Effect"], tone: "base" },
        { id: "r1", cells: ["Origin", "https://app.bank.test", "Sent by browser"], tone: "done" },
        { id: "r2", cells: ["ACAO", "https://app.bank.test", "Allows read"], tone: "done" },
      ],
    }),
    counters: counters({ Caller: "app.bank.test", ACAO: "https://app.bank.test" }),
  },
  {
    title: "The wildcard trap: * vs reflection",
    text: "Browsers forbid pairing ACAO: * with Access-Control-Allow-Credentials: true. To support multiple domains with cookies, careless APIs dynamically copy the request's Origin header right back into ACAO.",
    callout: { kind: "watch-out", text: "Reflecting the Origin header is effectively wildcard access—plus cookies!" },
    scene: draw({
      red: ["api"],
      pkt: { id: "refl0", host: "api", from: "browser", text: "echo Origin?", tone: "active" },
      rows: [
        { id: "h", cells: ["Config", "ACAO", "Credentials"], tone: "base" },
        { id: "r1", cells: ["Wildcard", "*", "true (Rejected)"], tone: "muted" },
        { id: "r2", cells: ["Reflected", "req.headers.origin", "true (Dangerous!)"], tone: "active" },
      ],
    }),
    counters: counters({ Pattern: "ACAO = req.Origin", Credentials: "true" }),
    lines: [0, 1],
  },
  {
    title: "Victim visits evil.example",
    text: "A logged-in user opens evil.example. Its script calls fetch('https://api.bank.test/me', { credentials: 'include' }). The browser attaches bank cookies and sets Origin: https://evil.example.",
    scene: draw({
      pulse: ["evil", "browser"],
      pkt: { id: "fetch1", host: "api", from: "browser", text: "GET /me + cookie", tone: "active" },
      rows: [
        { id: "h", cells: ["Request Field", "Value"], tone: "base" },
        { id: "r1", cells: ["URL", "https://api.bank.test/me"], tone: "base" },
        { id: "r2", cells: ["Origin", "https://evil.example"], tone: "active" },
        { id: "r3", cells: ["Cookie", "session=secret9a"], tone: "active" },
      ],
    }),
    counters: counters({ Origin: "https://evil.example", Credentials: "Included" }),
  },
  {
    title: "Private JSON leaks to evil.example",
    text: "The API echoes ACAO: https://evil.example with ACAC: true. Trusting those headers, the browser hands the user's private JSON—email, API keys, CSRF tokens—to evil.example JS to exfiltrate.",
    scene: draw({
      red: ["api", "browser"],
      pulse: ["evil", "exfil"],
      pkt: { id: "leak1", host: "exfil", from: "evil", text: "private JSON!", tone: "active" },
      rows: [
        { id: "h", cells: ["Response Header", "Value", "Outcome"], tone: "base" },
        { id: "r1", cells: ["ACAO", "https://evil.example", "Matches Origin"], tone: "active" },
        { id: "r2", cells: ["ACAC", "true", "JS reads JSON!"], tone: "active" },
      ],
    }),
    counters: counters({ Status: "SOP Bypassed", Leaked: "Private /me JSON" }),
    lines: [0, 1],
  },
  {
    title: "Weak regex and Origin: null bypasses",
    text: "Naive suffix checks like endsWith('bank.test') match https://evilbank.test. Trusting Origin: null also fails—an attacker can force Origin: null from any sandboxed <iframe sandbox>.",
    callout: { kind: "watch-out", text: "Never allow Origin: null in production CORS policies." },
    scene: draw({
      red: ["api"],
      pkt: { id: "null1", host: "api", from: "browser", text: "Origin: null", tone: "active" },
      rows: [
        { id: "h", cells: ["Bypass Input", "Flawed Check", "Matches?"], tone: "base" },
        { id: "r1", cells: ["evilbank.test", "endsWith('bank.test')", "Yes (Leak!)"], tone: "active" },
        { id: "r2", cells: ["null", "allowNull = true", "Yes (Sandboxed)"], tone: "active" },
      ],
    }),
    counters: counters({ "evilbank.test": "Matched", "Origin: null": "Matched" }),
  },
  {
    title: "Preflight OPTIONS is not a firewall",
    text: "Custom headers or DELETE trigger a preflight OPTIONS check before the request runs. Simple GETs skip preflight completely—so CORS never prevents state-changing requests by itself.",
    scene: draw({
      green: ["api"],
      pkt: { id: "opt1", host: "api", from: "browser", text: "GET skips OPTIONS", tone: "base" },
      rows: [
        { id: "h", cells: ["Request Kind", "Preflight?", "Note"], tone: "base" },
        { id: "r1", cells: ["Simple GET", "No", "Hits server directly"], tone: "active" },
        { id: "r2", cells: ["DELETE + JSON", "Yes (OPTIONS)", "Checks ACAO first"], tone: "done" },
      ],
    }),
    counters: counters({ "Simple GET": "No preflight", CSRF: "Still needs SameSite/token" }),
  },
  {
    title: "Enforce an exact HTTPS allowlist",
    text: "Check the Origin header against an exact set of trusted origins, set Vary: Origin so caches don't mix responses, and avoid Allow-Credentials: true when bearer headers suffice.",
    callout: { kind: "idea", text: "Use exact equality in a fixed allowlist—never regex substrings or blind reflection." },
    scene: draw({
      green: ["browser", "api"],
      pkt: { id: "blk1", host: "browser", from: "api", text: "SOP keeps JSON", tone: "done" },
      rows: [
        { id: "h", cells: ["Header", "Value", "Outcome"], tone: "base" },
        { id: "r1", cells: ["Origin", "https://evil.example", "Not in allowlist"], tone: "base" },
        { id: "r2", cells: ["ACAO", "(omitted)", "SOP blocks read"], tone: "done" },
        { id: "r3", cells: ["Vary", "Origin", "Safe CDN cache"], tone: "done" },
      ],
    }),
    counters: counters({ Allowlist: "Exact match only", Cache: "Vary: Origin" }),
    lines: [2, 3, 4],
  },
  {
    title: "The whole idea",
    text: "The Same-Origin Policy isolates browser tabs unless CORS grants permission. Never reflect arbitrary Origins or trust weak regexes with Allow-Credentials: true—validate against an exact allowlist.",
    scene: draw({
      green: ["browser", "api"],
      pkt: { id: "fin1", host: "browser", from: "api", text: "Exact allowlist", tone: "done" },
      rows: [
        { id: "h", cells: ["Rule", "Policy"], tone: "base" },
        { id: "r1", cells: ["Allowlist", "Exact HTTPS origins only"], tone: "done" },
        { id: "r2", cells: ["Origin: null", "Always rejected"], tone: "done" },
        { id: "r3", cells: ["Caching", "Always send Vary: Origin"], tone: "done" },
      ],
    }),
  },
];

export const build: BuildSteps = ({ origin, mode }) => {
  const cleanOrigin = origin.trim();
  if (!cleanOrigin) return { error: "Enter an Origin header, e.g. https://evil-bank.test or https://app.bank.test" };
  if (cleanOrigin.length > 42) return { error: `Use at most 42 characters (entered ${cleanOrigin.length}).` };

  const cleanMode = mode.trim().toLowerCase();
  if (cleanMode !== "reflect" && cleanMode !== "suffix" && cleanMode !== "exact") {
    return { error: "Policy must be reflect, suffix, or exact." };
  }

  const res = evaluateCors(cleanOrigin, cleanMode);
  const trusted = ALLOWED_ORIGINS.includes(cleanOrigin);
  const leaked = res.readable && !trusted;

  return {
    steps: [
      {
        title: "Browser sends cross-origin request",
        text: `A page at ${cleanOrigin} calls fetch('https://api.bank.test/me', { credentials: 'include' }).`,
        scene: draw({
          pkt: { id: "b-req", host: "api", from: "browser", text: cleanOrigin, tone: trusted ? "done" : "active" },
          rows: [
            { id: "h", cells: ["Request Header", "Value"], tone: "base" },
            { id: "r1", cells: ["Origin", cleanOrigin], tone: trusted ? "done" : "active" },
            { id: "r2", cells: ["Credentials", "include (cookies)"], tone: "base" },
          ],
        }),
        counters: counters({ Origin: cleanOrigin, Mode: cleanMode }),
      },
      {
        title: res.readable ? "CORS headers allow reading" : "CORS header omitted",
        text: res.reason,
        scene: draw({
          red: leaked ? ["api", "browser"] : [],
          green: !leaked ? ["api", "browser"] : [],
          pulse: leaked ? ["evil", "exfil"] : [],
          pkt: {
            id: "b-res",
            host: leaked ? "exfil" : "browser",
            from: leaked ? "evil" : "api",
            text: leaked ? "JSON leaked!" : res.readable ? "trusted read" : "SOP blocked",
            tone: leaked ? "active" : "done",
          },
          rows: [
            { id: "h", cells: ["Response Header", "Value", "JS Reads JSON?"], tone: "base" },
            { id: "r1", cells: ["ACAO", res.acao, res.readable ? "Yes" : "No"], tone: leaked ? "active" : "done" },
            { id: "r2", cells: ["ACAC", res.acac, leaked ? "LEAK!" : "Safe"], tone: leaked ? "active" : "done" },
          ],
        }),
        counters: counters({ Readable: res.readable ? "Yes" : "Blocked", Verdict: leaked ? "Private data leaked!" : "Safe" }),
        lines: cleanMode === "exact" ? [2, 3, 4] : [0, 1],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "cors-and-same-origin",
  title: "Same-Origin Policy & CORS Bugs",
  seoTitle: "Same-Origin Policy & CORS Misconfigurations",
  description:
    "See how the Same-Origin Policy isolates tabs, how reflected Origin + Allow-Credentials: true leaks private API JSON, and how to lock down CORS.",
  intro:
    "The Same-Origin Policy prevents one website's JavaScript from reading private responses returned by another origin. Misconfigured CORS policies—especially reflecting untrusted Origin headers alongside Allow-Credentials: true—punch a hole straight through that boundary.",
  code: [
    "// Vulnerable: blind Origin reflection",
    "res.set('ACAO', origin); res.set('ACAC','true')",
    "// Safe: exact HTTPS origin allowlist",
    "if (ALLOWLIST.has(origin))",
    "  res.set('ACAO', origin); set('Vary','Origin')",
  ],
  steps,
  input: [
    { name: "origin", label: "Request Origin header", value: "https://evil-bank.test" },
    { name: "mode", label: "Policy: reflect, suffix, or exact", value: "suffix" },
  ],
  questions: [
    {
      after: "Private JSON leaks to evil.example",
      ask: "Why does the victim's browser allow evil.example JavaScript to read private JSON from api.bank.test?",
      options: [
        "The API reflected evil.example in ACAO with Allow-Credentials: true",
        "Cookies automatically disable the Same-Origin Policy for JSON",
        "HTTPS certificates allow any site on port 443 to read responses",
      ],
      answer: 0,
      why: "The browser sees matching ACAO and ACAC: true headers and exposes the credentialed response to the calling script.",
    },
    {
      after: "Weak regex and Origin: null bypasses",
      ask: "Why is trusting `Origin: null` in a CORS allowlist dangerous?",
      options: [
        "Any malicious page can generate `Origin: null` using a sandboxed iframe",
        "`Origin: null` forces the browser to clear all session cookies",
        "It turns simple GET requests into cached OPTIONS preflights",
      ],
      answer: 0,
      why: "An attacker page can wrap fetch() inside `<iframe sandbox>` so the browser sends `Origin: null`.",
    },
  ],
  notes: [
    {
      title: "CORS is not CSRF protection",
      list: [
        "Simple requests (GET, form POST) reach your backend before CORS blocks reading the response.",
        "Always enforce SameSite cookies and CSRF tokens on state-changing endpoints.",
      ],
    },
    {
      title: "Common allowlist pitfalls",
      list: [
        "Substring/suffix matches: `bank.test` matches `attacker-bank.test`; unescaped dots in regex match `bankXtest`.",
        "Missing `Vary: Origin`: shared CDNs may cache a response with one origin's ACAO header for everyone.",
        "Mixing wildcards and secrets: never expose authenticated PII under `ACAO: *`.",
      ],
    },
    {
      title: "Hardening checklist",
      paragraphs: [
        "Parse the Origin with a URL parser, compare scheme + hostname + port against an exact allowlist set, reject `null`, and omit CORS headers entirely on sensitive endpoints that only need same-origin access.",
      ],
    },
  ],
  keywords: [
    "CORS",
    "Same-Origin Policy",
    "Access-Control-Allow-Origin",
    "Allow-Credentials",
    "Origin reflection",
    "CORS misconfiguration",
    "preflight OPTIONS",
  ],
  related: [
    { path: "/security/cross-site-request-forgery", why: "See how cross-site writes happen even when CORS blocks reading." },
    { path: "/security/cross-site-scripting", why: "Understand why XSS on a whitelisted origin defeats any CORS policy." },
    { path: "/security/cookie-security-attributes", why: "Pair strict CORS with SameSite, HttpOnly, and Secure cookies." },
  ],
};
