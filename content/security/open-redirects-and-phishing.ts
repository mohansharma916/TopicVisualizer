import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, topology, wordRow, type LinkSpec, type NodeSpec, type Place } from "../networking";

const ORIGIN = "https://app.example";
const ROUTES: Record<string, string> = {
  home: "/home",
  billing: "/billing",
  dashboard: "/dashboard",
};

const NODES: Record<string, Place> = {
  victim: [-10.5, 3],
  app: [-1, 1],
  idp: [8.5, 1],
  evil: [4.5, 6.5],
};

const LINKS: LinkSpec[] = [
  ["victim", "app"],
  ["app", "idp", { dashed: true, tone: "done" }],
  ["victim", "evil", { tone: "active" }],
  ["idp", "evil", { tone: "active" }],
];

export function evaluateRedirect(rawNext: string, mode: "naive" | "strict") {
  const next = rawNext.trim();
  if (ROUTES[next]) return { allowed: true, target: ROUTES[next], reason: "Mapped opaque route ID" };
  if (mode === "naive") {
    if (!next) return { allowed: false, target: "/dashboard", reason: "Empty redirect" };
    const looksRelative = next.startsWith("/") || next.includes("app.example");
    return {
      allowed: true,
      target: next,
      reason: looksRelative ? "Naive prefix/substring check passed!" : "Unchecked 302 Location!",
    };
  }
  if (!next.startsWith("/") || next[1] === "/" || next[1] === "\\") {
    return { allowed: false, target: "/dashboard", reason: "Blocked non-relative or // /\\ prefix" };
  }
  try {
    const parsed = new URL(next, ORIGIN);
    if (parsed.origin !== ORIGIN) {
      return { allowed: false, target: "/dashboard", reason: "Origin mismatch blocked" };
    }
    return { allowed: true, target: parsed.pathname + parsed.search, reason: "Same-origin relative path verified" };
  } catch {
    return { allowed: false, target: "/dashboard", reason: "Malformed URL rejected" };
  }
}

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  row?: { text: string; tone?: Tone }[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], pkt, row, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, defaultTone?: Tone): Tone | undefined =>
    red.includes(id) ? "active" : green.includes(id) ? "done" : defaultTone;

  const nodes: NodeSpec[] = [
    { id: "victim", piece: "phone", place: NODES.victim, name: "Victim Browser", tone: toneOf("victim"), pulse: pulse.includes("victim") },
    { id: "app", piece: "server", place: NODES.app, name: "Trusted App", tone: toneOf("app"), pulse: pulse.includes("app") },
    { id: "idp", piece: "gate", place: NODES.idp, name: "OAuth IdP", tone: toneOf("idp"), pulse: pulse.includes("idp") },
    { id: "evil", piece: "phone", place: NODES.evil, name: "Phishing Site", tone: toneOf("evil", "active"), pulse: pulse.includes("evil") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt
      ? [
          packetAt(
            pkt.id,
            pkt.host,
            pkt.from,
            pkt.host === "victim" ? rightOf(NODES.victim) : leftOf(NODES[pkt.host]),
            pkt.text,
            { tone: pkt.tone, lost: pkt.lost, size: 0.72 },
          ),
        ]
      : []),
    ...(row ? wordRow("redir", [-5.4, 11.5], row) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Why login?next= redirects exist",
    text: "When a user opens a bookmark like /billing while signed out, apps bounce them to /login?next=/billing. After signing in, a 302 response returns them straight to /billing.",
    scene: draw({
      green: ["victim", "app"],
      pkt: { id: "s0", host: "app", from: "victim", text: "next=/billing", tone: "done" },
      row: [
        { text: "app.example/login", tone: "done" },
        { text: "?next=/billing", tone: "done" },
        { text: "302 -> /billing", tone: "done" },
      ],
    }),
    counters: counters({ Host: "app.example", Destination: "/billing" }),
    lines: [0, 1],
  },
  {
    title: "Phishers weaponize the trusted brand URL",
    text: "An attacker emails a link starting with the real domain: https://app.example/login?next=https://evil.test. The victim checks the domain before clicking, sees app.example, and logs in.",
    scene: draw({
      pulse: ["evil"],
      pkt: { id: "s1", host: "app", from: "victim", text: "next=evil.test", tone: "active" },
      row: [
        { text: "app.example/login", tone: "done" },
        { text: "?next=https://evil.test", tone: "active" },
      ],
    }),
    counters: counters({ "Link host": "app.example", Target: "https://evil.test" }),
  },
  {
    title: "Unvalidated 302 bounces victim to evil.test",
    text: "Because the server blindly copies req.query.next into the Location header, it finishes authentication and replies 302 Found: Location: https://evil.test—landing the victim on a clone login page.",
    scene: draw({
      red: ["app"],
      pulse: ["evil"],
      pkt: { id: "s2", host: "evil", from: "victim", text: "302 -> evil", tone: "active" },
      row: [
        { text: "302 Location:", tone: "base" },
        { text: "https://evil.test", tone: "active" },
        { text: "Phish Clone!", tone: "active" },
      ],
    }),
    counters: counters({ Status: "302 Found", Location: "https://evil.test" }),
  },
  {
    title: "Chaining open redirects with OAuth IdPs",
    text: "The real danger is OAuth chaining. Suppose the OAuth IdP allows wildcard callbacks like https://app.example/*. The attacker sets redirect_uri to app.example/go?next=https://evil.test.",
    callout: { kind: "watch-out", text: "Prefix or wildcard redirect_uri rules turn any open redirect on your domain into an OAuth token leak." },
    scene: draw({
      red: ["app"],
      pulse: ["idp", "evil"],
      pkt: { id: "s3", host: "idp", from: "app", text: "cb=...go?next=evil", tone: "active" },
      row: [
        { text: "IdP Policy: app.example/*", tone: "active" },
        { text: "Passes Check!", tone: "active" },
      ],
    }),
    counters: counters({ "IdP check": "Prefix match", "Open redirect": "Chained" }),
  },
  {
    title: "Leaking OAuth codes and fragments",
    text: "The IdP trusts app.example and redirects to /go?next=https://evil.test#access_token=... (or ?code=...). Because browsers preserve URL fragments across 302 redirects and send Referer headers, evil.test harvests the credential!",
    scene: draw({
      red: ["app", "victim"],
      pulse: ["evil"],
      pkt: { id: "s4", host: "evil", from: "idp", text: "token leaked!", tone: "active" },
      row: [
        { text: "302 /go?next=evil", tone: "active" },
        { text: "#access_token / Referer", tone: "active" },
        { text: "Stolen!", tone: "active" },
      ],
    }),
    counters: counters({ Impact: "Account takeover", Leak: "Fragment / Referer" }),
  },
  {
    title: "Bypassing naive prefix and host filters",
    text: "Checking next.startsWith('/') or includes('app.example') fails against //evil.test (protocol-relative), /\\evil.test (browser slash normalization), or https://app.example.evil.test (subdomain trick).",
    scene: draw({
      pulse: ["evil"],
      pkt: { id: "s5", host: "app", from: "victim", text: "//evil.test", tone: "active" },
      row: [
        { text: "//evil.test", tone: "active" },
        { text: "/\\evil.test", tone: "active" },
        { text: "app.example.evil.test", tone: "active" },
      ],
    }),
    counters: counters({ "Naive guard": "startsWith('/')", Bypass: "// or /\\" }),
    lines: [2],
  },
  {
    title: "Fix 1: Strict relative-path allowlist",
    text: "Map common destinations to short opaque keys (next=billing -> /billing). When arbitrary paths are needed, require a single leading / and reject // or /\\ right at position 1.",
    callout: { kind: "idea", text: "Opaque route IDs eliminate user-controlled URLs from redirects altogether." },
    scene: draw({
      green: ["app", "victim"],
      pkt: { id: "s6", host: "app", from: "victim", text: "next=billing", tone: "done" },
      row: [
        { text: "ROUTES['billing']", tone: "done" },
        { text: "-> /billing", tone: "done" },
        { text: "// & /\\ Rejected", tone: "done" },
      ],
    }),
    counters: counters({ "Allowlist": "Opaque IDs + /path", Blocked: "// and /\\" }),
    lines: [1, 2, 3, 4],
  },
  {
    title: "Fix 2: URL origin check and exact OAuth URI",
    text: "Parse next with new URL(next, ORIGIN) and verify parsed.origin === ORIGIN before returning pathname + search. On OAuth IdPs, enforce exact string matching on redirect_uri with zero wildcards.",
    callout: { kind: "cost", text: "If partners truly need external redirects, use an allowlisted domain table and show a manual warning interstitial." },
    scene: draw({
      green: ["app", "idp", "victim"],
      pkt: { id: "s7", host: "idp", from: "app", text: "Exact URI match", tone: "done" },
      row: [
        { text: "new URL(next, ORIGIN)", tone: "done" },
        { text: "origin === ORIGIN", tone: "done" },
        { text: "Exact OAuth URI", tone: "done" },
      ],
    }),
    counters: counters({ "Parser": "WHATWG URL", "OAuth": "Exact match + PKCE" }),
    lines: [5, 6, 7],
  },
  {
    title: "The whole idea",
    text: "Never pass unvalidated URLs to 302 Location or wildcard OAuth callbacks. Use opaque route keys or verify a strict same-origin relative path with WHATWG URL parsing.",
    scene: draw({
      green: ["victim", "app", "idp"],
      pkt: { id: "s8", host: "app", from: "victim", text: "Safe /billing", tone: "done" },
      row: [
        { text: "Opaque Route Map", tone: "done" },
        { text: "Origin Verified", tone: "done" },
        { text: "Tokens Safe", tone: "done" },
      ],
    }),
    lines: [0, 1, 5, 6, 7],
  },
];

export const build: BuildSteps = (values) => {
  const next = values.next?.trim() ?? "";
  const mode = values.mode?.trim().toLowerCase() ?? "";
  if (!next) return { error: "Enter a next= parameter value, such as https://evil.test or /billing." };
  if (mode !== "naive" && mode !== "strict") return { error: "Type naive or strict for the validator mode." };

  const res = evaluateRedirect(next, mode);
  const leaked = res.allowed && !res.target.startsWith("/") || res.target.startsWith("//") || res.target.startsWith("/\\") || res.target.includes("evil");
  const bad = mode === "naive" && leaked;

  return {
    steps: [
      {
        title: `Receive login?next=${next.slice(0, 22)}`,
        text: `User visits app.example/login?next=${next}. Validator runs in ${mode} mode before building the 302 Location header.`,
        scene: draw({
          green: ["victim"],
          pkt: { id: "b0", host: "app", from: "victim", text: next.slice(0, 18), tone: bad ? "active" : "base" },
          row: [
            { text: `mode=${mode}`, tone: "base" },
            { text: `next=${next.slice(0, 20)}`, tone: bad ? "active" : "base" },
          ],
        }),
        counters: counters({ Mode: mode, Input: next.slice(0, 24) }),
        lines: [0],
      },
      {
        title: res.allowed ? "Validator allows redirect target" : "Validator blocks unsafe redirect",
        text: `${res.reason}. Server sets Location: ${res.target} instead of trusting arbitrary cross-origin URLs.`,
        scene: draw({
          green: res.allowed && !bad ? ["app", "victim"] : res.allowed ? [] : ["app", "victim"],
          red: bad ? ["app"] : [],
          pulse: bad ? ["evil"] : [],
          pkt: { id: "b1", host: bad ? "evil" : "victim", from: "app", text: res.target.slice(0, 18), tone: bad ? "active" : "done", lost: !res.allowed },
          row: [
            { text: res.allowed ? "Allowed" : "Blocked", tone: bad ? "active" : "done" },
            { text: `-> ${res.target.slice(0, 20)}`, tone: bad ? "active" : "done" },
          ],
        }),
        counters: counters({ Decision: res.allowed ? "Allow" : "Fallback /dashboard", Location: res.target.slice(0, 22) }),
        lines: mode === "strict" ? [1, 2, 3, 5, 6] : [0],
      },
      {
        title: bad ? "Phishing & OAuth token leak!" : "Victim stays on app.example",
        text: bad
          ? `Browser follows Location: ${res.target} off-site, exposing OAuth fragments, Referer URLs, or credentials to the attacker.`
          : `Browser stays on ${ORIGIN}${res.target}. Any OAuth code or session token remains strictly inside app.example.`,
        scene: draw({
          green: bad ? [] : ["victim", "app", "idp"],
          red: bad ? ["victim", "app"] : [],
          pulse: bad ? ["evil"] : [],
          row: [
            { text: bad ? "Off-site Redirect!" : "Same-Origin Safe", tone: bad ? "active" : "done" },
            { text: res.reason, tone: bad ? "active" : "done" },
          ],
        }),
        counters: counters({ Outcome: bad ? "Phishing / Leak" : "Protected", Origin: bad ? "External" : ORIGIN }),
        lines: mode === "strict" ? [7] : [],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "open-redirects-and-phishing",
  title: "Open Redirects & OAuth Chaining",
  seoTitle: "Open Redirects & OAuth Token Chaining Explained",
  description:
    "See how login?next=https://evil.test fuels phishing and OAuth token theft, why //evil bypasses filters, and how strict origin checks stop it.",
  intro:
    "An open redirect happens when a trusted site bounces users to an arbitrary URL supplied in a query parameter like ?next=. Attackers weaponize that trust for convincing phishing links and chain it with permissive OAuth redirect_uri rules to steal authorization codes and tokens.",
  code: [
    "function safeNext(next, ORIGIN) {",
    "  if (ROUTES[next]) return ROUTES[next];",
    "  if (!next.startsWith('/')) return '/';",
    "  if (next[1] === '/' || next[1] === '\\\\')",
    "    return '/';",
    "  const u = new URL(next, ORIGIN);",
    "  if (u.origin !== ORIGIN) return '/';",
    "  return u.pathname + u.search;",
    "}",
  ],
  steps,
  input: [
    { name: "next", label: "next= parameter value", value: "https://evil.test" },
    { name: "mode", label: "Validator: naive or strict", value: "strict" },
  ],
  questions: [
    {
      after: "Bypassing naive prefix and host filters",
      ask: "Your code checks `next.startsWith('/')`. An attacker sends `?next=//evil.test`. What does the browser do?",
      options: [
        "Stays on your domain because it starts with /",
        "Treats //evil.test as a protocol-relative URL and navigates to evil.test",
        "Throws a CORS error before redirecting",
      ],
      answer: 1,
      why: "A leading // tells browsers to keep the current scheme (https:) and switch hosts to evil.test.",
    },
    {
      after: "Chaining open redirects with OAuth IdPs",
      ask: "Why is an open redirect critical when paired with wildcard OAuth `redirect_uri` rules?",
      options: [
        "It leaks the IdP's TLS private key",
        "It lets the IdP bounce codes or URL fragments onward to the attacker's site",
        "It disables HTTPS on the login form",
      ],
      answer: 1,
      why: "The IdP trusts the redirect_uri domain, which then forwards the browser—and URL fragments or Referer—to the attacker.",
    },
  ],
  notes: [
    {
      title: "Tricky parser differentials to test",
      list: [
        "Protocol-relative URLs: //evil.test or ///evil.test.",
        "Backslashes: /\\evil.test (browsers convert \\ to / in URL authorities).",
        "Userinfo authority confusion: https://app.example@evil.test (host is evil.test).",
        "Substring flaws: checking url.includes('app.example') passes https://app.example.evil.test.",
      ],
    },
    {
      title: "Safe Express / Next.js pattern",
      paragraphs: [
        "Never pass raw query strings directly to res.redirect(). Prefer an allowlisted route map, or resolve against your canonical origin and reject backslash or double-slash prefixes.",
      ],
      code: [
        {
          language: "TypeScript",
          source: `const safe = safeNext(String(req.query.next ?? ""), "https://app.example");\nres.redirect(302, safe);`,
        },
      ],
    },
    {
      title: "Hardening OAuth 2.0 against redirect chaining",
      paragraphs: [
        "Register exact callback URLs (no path wildcards) on the authorization server, require PKCE with S256, and use Authorization Code flow rather than Implicit flow so tokens never appear in URL fragments.",
      ],
    },
  ],
  keywords: [
    "open redirect",
    "oauth chaining",
    "phishing",
    "redirect_uri",
    "protocol relative url",
    "url validation",
    "cwe-601",
  ],
  related: [
    { path: "/security/oauth2-authorization-code", why: "How OAuth authorization codes and PKCE protect callbacks." },
    { path: "/security/phishing-and-passkeys", why: "How origin-bound WebAuthn passkeys defeat lookalike phishing clones." },
    { path: "/security/oidc-identity-tokens", why: "Why OIDC tokens and redirect validation prevent confused deputy bugs." },
  ],
};
