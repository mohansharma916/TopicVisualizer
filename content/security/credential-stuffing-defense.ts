import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  bot: [-10.5, 4],
  waf: [-1.5, 4],
  auth: [6.5, 4],
  breach: [6.5, -0.5],
};

const LINKS: LinkSpec[] = [
  ["bot", "waf"],
  ["waf", "auth"],
  ["auth", "breach", { dashed: true, tone: "done" }],
];

type TableRow = { id: string; cells: string[]; tone?: Tone };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  down?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  botName?: string;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone };
  rows?: TableRow[];
  extra?: Entity[];
};

function draw({
  green = [],
  red = [],
  down = [],
  pulse = [],
  botName = "Botnet Proxies",
  pkt,
  pkt2,
  rows,
  extra = [],
}: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "bot", piece: "phone", place: NODES.bot, name: botName, tone: toneOf("bot", true), down: down.includes("bot"), pulse: pulse.includes("bot") },
    { id: "waf", piece: "gate", place: NODES.waf, name: "Bot & Rate Gate", tone: toneOf("waf"), down: down.includes("waf"), pulse: pulse.includes("waf") },
    { id: "auth", piece: "server", place: NODES.auth, name: "Login Service", tone: toneOf("auth"), down: down.includes("auth"), pulse: pulse.includes("auth") },
    { id: "breach", piece: "database", place: NODES.breach, name: "Breach Hash Check", tone: toneOf("breach"), down: down.includes("breach"), pulse: pulse.includes("breach") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, size: 0.72 })] : []),
    ...(rows ? ruleTable("cs", [-5.4, 11.5], rows) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Breached lists fuel automated replay",
    text: "Attackers do not brute-force random characters. They download millions of leaked email:password pairs from another breached site and replay them against your login page, banking on password reuse.",
    scene: draw({
      red: ["auth"],
      pulse: ["bot"],
      pkt: { id: "cs0", host: "auth", from: "waf", text: "alice:Sun24!", tone: "active" },
      rows: [
        { id: "h", cells: ["Leaked Pair", "Source", "Reused?"], tone: "base" },
        { id: "r1", cells: ["alice:Sun24!", "Forum Dump", "Match -> Login!"], tone: "active" },
        { id: "r2", cells: ["bob:P@ss99", "Shop Breach", "401 Miss"], tone: "muted" },
      ],
    }),
    counters: counters({ Corpus: "100M pairs", Reuse: "~2-5% hit" }),
    lines: [0],
  },
  {
    title: "Residential proxies defeat IP limits",
    text: "Simple per-IP rate limits fail when bots spray through 50,000 residential proxy IPs. Each IP makes only one or two requests, staying quietly below per-IP thresholds.",
    callout: { kind: "watch-out", text: "Trusting X-Forwarded-For or blocking by single IP lets distributed proxy botnets slip right past." },
    scene: draw({
      red: ["waf", "auth"],
      pulse: ["bot"],
      pkt: { id: "cs1", host: "auth", from: "waf", text: "IP #41920", tone: "active" },
      rows: [
        { id: "h", cells: ["Proxy IP", "Req/min", "IP Limit (10/m)"], tone: "base" },
        { id: "p1", cells: ["203.0.113.14", "1", "PASS"], tone: "active" },
        { id: "p2", cells: ["198.51.100.88", "1", "PASS"], tone: "active" },
      ],
    }),
    counters: counters({ "Proxy pool": "50,000 IPs", "IP limit": "Bypassed" }),
  },
  {
    title: "Why hard account lockouts backfire",
    text: "Locking an account permanently after 5 wrong guesses lets attackers intentionally lock out thousands of legitimate customers, turning your defense into an automated denial-of-service tool.",
    scene: draw({
      botName: "DoS Spray",
      red: ["auth"],
      pulse: ["auth"],
      pkt: { id: "cs2", host: "auth", from: "waf", text: "5 bad tries", tone: "active" },
      rows: [
        { id: "h", cells: ["Defense", "5 Fails", "Side Effect"], tone: "base" },
        { id: "d1", cells: ["Hard Lockout", "Account Locked", "Users locked out!"], tone: "active" },
        { id: "d2", cells: ["Sliding Throttle", "Slow + Step-up", "Owner stays in"], tone: "done" },
      ],
    }),
    counters: counters({ "Hard lock": "Self-DoS risk", Fix: "Throttle + challenge" }),
  },
  {
    title: "Layer 1: Bot signals and JA4 fingerprints",
    text: "The edge gate inspects TLS JA4 fingerprints, headless browser traits, and missing mouse or keystroke cadence. Automated scripts pretending to be mobile Chrome get flagged before reaching auth.",
    scene: draw({
      green: ["waf"],
      pulse: ["bot"],
      pkt: { id: "cs3", host: "waf", from: "bot", text: "JA4 mismatch", lost: true },
      rows: [
        { id: "h", cells: ["Signal", "Bot Claim", "Observed"], tone: "base" },
        { id: "s1", cells: ["User-Agent", "Chrome iOS", "Python TLS JA4"], tone: "active" },
        { id: "s2", cells: ["Action", "Drop / Challenge", "Blocked at Edge"], tone: "done" },
      ],
    }),
    counters: counters({ Layer: "Edge Bot Gate", "Auth load": "-90%" }),
    lines: [1],
  },
  {
    title: "Layer 2: Per-account sliding-window limit",
    text: "Keying rate limits on the normalized account identifier (not just IP) catches distributed spraying against alice@example.com. After a burst, requests face progressive backoff or proof-of-work.",
    callout: { kind: "idea", text: "Count failures per normalized username in a sliding window so rotating 50,000 IPs gives zero extra guesses." },
    scene: draw({
      green: ["waf", "auth"],
      pkt: { id: "cs4", host: "waf", from: "bot", text: "alice #6 -> 429", lost: true },
      rows: [
        { id: "h", cells: ["Bucket Key", "Window", "Decision"], tone: "base" },
        { id: "k1", cells: ["acct:alice", "5 / 10m", "429 + Challenge"], tone: "done" },
        { id: "k2", cells: ["ip:203.0.113.14", "1 / 10m", "Ignored alone"], tone: "muted" },
      ],
    }),
    counters: counters({ "Keyed by": "Account ID", Outcome: "Proxy-proof limit" }),
    lines: [2, 3],
  },
  {
    title: "Layer 3: k-Anonymity breach password check",
    text: "For credentials that pass rate checks, auth computes SHA-1(password) and queries the breach service with only the first 5 hex chars (k-anonymity). Matching suffixes locally reveals reuse privately.",
    scene: draw({
      green: ["waf", "auth", "breach"],
      pkt: { id: "cs5", host: "breach", from: "auth", text: "Prefix 21bd1", tone: "done" },
      rows: [
        { id: "h", cells: ["Step", "Data Sent", "Exposure"], tone: "base" },
        { id: "b1", cells: ["1. Hash", "SHA1('Sun24!')", "Stays on auth"], tone: "done" },
        { id: "b2", cells: ["2. Query", "Prefix 21bd1", "~500 matches"], tone: "done" },
        { id: "b3", cells: ["3. Match", "Local suffix check", "Breach HIT!"], tone: "active" },
      ],
    }),
    counters: counters({ Sent: "5 hex chars", Plaintext: "Never sent" }),
    lines: [4, 5],
  },
  {
    title: "Quarantining compromised password hits",
    text: "When a login matches a valid password that also appears in the breach list, auth refuses silent login, quarantines the session, and sends the owner an out-of-band reset link.",
    scene: draw({
      green: ["waf", "auth", "breach"],
      pkt: { id: "cs6", host: "auth", from: "waf", text: "Leaked Pass!", lost: true },
      rows: [
        { id: "h", cells: ["Password Valid?", "In Breach DB?", "Action"], tone: "base" },
        { id: "q1", cells: ["Yes", "Yes (HIT)", "Block + Force Reset"], tone: "active" },
        { id: "q2", cells: ["Yes", "No", "Check MFA / Risk"], tone: "done" },
      ],
    }),
    counters: counters({ "Breached hit": "Reset forced", Takeover: "Stopped" }),
    lines: [6],
  },
  {
    title: "MFA and passkeys close remaining reuse",
    text: "Some users reuse passwords from unpublicized breaches. Requiring phishing-resistant MFA or passkeys blocks unfamiliar devices even when a bot happens to guess the right password.",
    callout: { kind: "cost", text: "Keep a local Bloom filter or prefix cache of top breached hashes so auth never blocks on third-party API downtime." },
    scene: draw({
      green: ["waf", "auth", "breach"],
      pkt: { id: "cs7", host: "auth", from: "waf", text: "No Passkey", lost: true },
      rows: [
        { id: "h", cells: ["Defense", "Stops Bot Spray?", "Stops Unlisted Reuse?"], tone: "base" },
        { id: "m1", cells: ["Breach Check", "Yes (known dumps)", "No"], tone: "done" },
        { id: "m2", cells: ["Passkey / MFA", "Yes", "Yes"], tone: "done" },
      ],
    }),
    counters: counters({ "Unknown breach": "MFA blocks", Availability: "Local cache" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Credential stuffing replays leaked passwords across distributed proxies. Combine edge bot telemetry, account-keyed sliding limits, k-anonymity breach checks, and strong MFA so reused passwords cannot open accounts.",
    scene: draw({
      green: ["waf", "auth", "breach"],
      pkt: { id: "cs8", host: "waf", from: "bot", text: "Blocked", lost: true },
    }),
  },
];

export const build: BuildSteps = (values) => {
  const rate = readNumber(values.rate, "Attempts per minute", 10, 5000);
  if (typeof rate === "string") return { error: rate };
  const mode = values.mode.trim().toLowerCase();
  if (mode !== "open" && mode !== "ip-only" && mode !== "layered") {
    return { error: "Mode must be open, ip-only, or layered." };
  }

  const hits = Math.max(1, Math.round(rate * 0.03));
  const blockedByWaf = mode === "layered" ? Math.round(rate * 0.85) : 0;
  const blockedByAcct = mode === "layered" ? rate - blockedByWaf : mode === "ip-only" ? Math.round(rate * 0.05) : 0;
  const compromised = mode === "layered" ? 0 : Math.max(1, Math.round((rate - blockedByAcct) * 0.03));

  return {
    steps: [
      {
        title: `Botnet replays ${rate} pairs per minute`,
        text: `A proxy pool distributes ${rate} breached email:password attempts across thousands of residential IPs against your Login Service.`,
        scene: draw({
          pulse: ["bot"],
          red: mode === "open" ? ["waf", "auth"] : ["auth"],
          pkt: { id: "b0", host: "waf", from: "bot", text: `${rate}/min`, tone: "active" },
        }),
        counters: counters({ "Replay rate": `${rate}/min`, "Expected hits": hits }),
        lines: [0],
      },
      {
        title: mode === "layered" ? "Edge gate + account limits absorb spray" : mode === "ip-only" ? "Residential proxies evade IP-only limits" : "No limits: auth checks every guess",
        text: mode === "layered"
          ? `Edge bot checks drop ${blockedByWaf} requests, and per-account sliding limits throttle the remaining ${blockedByAcct} distributed guesses.`
          : mode === "ip-only"
            ? `IP-only throttling catches just ${blockedByAcct} noisy nodes while ${rate - blockedByAcct} single-request proxy calls reach auth.`
            : `Without bot defense or rate limits, all ${rate} attempts reach password hashing and verify against live accounts.`,
        scene: draw({
          green: mode === "layered" ? ["waf", "auth"] : mode === "ip-only" ? ["waf"] : [],
          red: mode === "layered" ? [] : ["auth"],
          pkt: { id: "b1", host: mode === "layered" ? "waf" : "auth", from: mode === "layered" ? "bot" : "waf", text: mode === "layered" ? "Blocked" : `${hits} hits!`, lost: mode === "layered", tone: mode === "layered" ? undefined : "active" },
        }),
        counters: counters({ Mode: mode, "Reached auth": mode === "layered" ? 0 : rate - blockedByAcct }),
        lines: mode === "layered" ? [1, 2, 3] : [0],
      },
      {
        title: compromised === 0 ? "Breach checks stop leaked reuse" : `${compromised} accounts compromised`,
        text: compromised === 0
          ? "Any remaining leaked passwords fail the SHA-1 k-anonymity breach check and trigger mandatory resets—zero accounts taken over."
          : `At a 3% reuse rate, ${compromised} accounts suffer immediate takeover. Add account-keyed limits, breach checks, and MFA.`,
        scene: draw({
          green: compromised === 0 ? ["waf", "auth", "breach"] : [],
          red: compromised === 0 ? [] : ["auth"],
          pkt: { id: "b2", host: "auth", from: "waf", text: compromised === 0 ? "0 Takeovers" : `${compromised} Pwned`, tone: compromised === 0 ? "done" : "active" },
        }),
        counters: counters({ Compromised: compromised, Protected: rate - compromised }),
        lines: compromised === 0 ? [4, 5, 6, 7] : [0],
      },
    ],
  };
};

type StuffState = { blocked: number; compromised: number; tick: number };

export const live: Live<StuffState> = {
  machines: [
    { id: "waf", name: "Bot & Rate Gate" },
    { id: "breach", name: "Breach Hash Check" },
  ],
  every: 1.5,
  start: { blocked: 0, compromised: 0, tick: 0 },
  next: (state, [wafUp, breachUp]) => {
    const incoming = 200;
    const leakedHits = 6; // 3% password reuse per wave
    const passedGate = wafUp ? 12 : incoming;
    const stolen = breachUp ? 0 : wafUp ? 1 : leakedHits;
    const stopped = incoming - stolen;
    return {
      blocked: state.blocked + stopped,
      compromised: state.compromised + stolen,
      tick: state.tick + 1,
    };
  },
  show: (state, [wafUp, breachUp]) => {
    const status = wafUp && breachUp ? "Full layered defense" : wafUp ? "Gate on, breach DB off" : breachUp ? "Gate off, breach DB on" : "Both defenses offline";
    return {
      title: wafUp && breachUp ? "Layered defense stops stuffing spray" : "Gaps let credential stuffing slip through",
      text: wafUp && breachUp
        ? "Bot telemetry and account limits drop most proxy traffic, and k-anonymity breach checks catch reused leaked passwords before login."
        : !wafUp && !breachUp
          ? "With both the bot gate and breach database offline, distributed proxy sprays hit Login Service unchecked and hijack reused accounts."
          : wafUp
            ? "The bot gate absorbs automated noise, but slow proxy sprays with reused passwords succeed without breach checks."
            : "Breach checks stop known dumps, but Login Service absorbs full proxy flood load without the bot gate.",
      scene: draw({
        down: [...(wafUp ? [] : (["waf"] as const)), ...(breachUp ? [] : (["breach"] as const))],
        green: [...(wafUp ? (["waf"] as const) : []), ...(breachUp ? (["breach"] as const) : []), ...(wafUp && breachUp ? (["auth"] as const) : [])],
        red: wafUp && breachUp ? [] : ["auth"],
        pulse: ["bot"],
        pkt: {
          id: `live-${state.tick % 2}`,
          host: wafUp ? "waf" : "auth",
          from: wafUp ? "bot" : "waf",
          text: wafUp && breachUp ? "Blocked" : "Spray!",
          lost: wafUp && breachUp,
          tone: wafUp && breachUp ? undefined : "active",
        },
      }),
      counters: counters({ Status: status, Blocked: state.blocked, Compromised: state.compromised }),
    };
  },
};

export const lesson: Lesson = {
  subject: "security",
  slug: "credential-stuffing-defense",
  title: "Credential Stuffing & Breach Checks",
  seoTitle: "Credential Stuffing Defense & k-Anonymity Breach Checks",
  description:
    "See how proxy botnets replay leaked passwords and how edge bot detection, per-account limits, and k-anonymity breach checks stop account takeovers.",
  intro:
    "Credential stuffing replays millions of breached email and password pairs across unrelated sites. Stopping distributed proxy sprays takes edge bot detection, per-account sliding limits, SHA-1 k-anonymity breach checks, and phishing-resistant MFA.",
  code: [
    "for (email, pass) in proxy_spray:",
    "  if bot_score(req) > threshold: challenge()",
    "  if acct_failures(email) > 5: backoff_429()",
    "  # never key limits on IP address alone",
    "  pfx, sfx = sha1(pass)[:5], sha1(pass)[5:]",
    "  if sfx in breach_api(pfx):",
    "    block_login() + force_password_reset(email)",
    "  if verify_hash(pass): require_mfa_or_passkey()",
  ],
  steps,
  input: [
    { name: "rate", label: "Replayed pairs/min (10 to 5000)", value: "600" },
    { name: "mode", label: "Mode: open, ip-only, or layered", value: "layered" },
  ],
  live: true,
  questions: [
    {
      after: "Residential proxies defeat IP limits",
      ask: "Why does adding a strict 5-failure permanent account lockout hurt security operations?",
      options: [
        "Attackers can intentionally lock out legitimate users",
        "It leaks the user's password hash in HTTP headers",
        "Residential proxies bypass account usernames too",
      ],
      answer: 0,
      why: "Hard account lockouts let anyone who knows a victim's email lock them out on demand; sliding throttling plus MFA avoids self-DoS.",
    },
    {
      after: "Layer 3: k-Anonymity breach password check",
      ask: "Why does k-anonymity send only the first 5 hex characters of SHA-1(password)?",
      options: [
        "To shorten the HTTP URL length",
        "So the breach API never learns which password was checked",
        "Because SHA-1 is broken after 5 characters",
      ],
      answer: 1,
      why: "Many unrelated hashes share the same 5-char prefix, so the remote service cannot deduce the user's actual password while the server matches locally.",
    },
  ],
  notes: [
    {
      title: "Credential stuffing vs password spraying",
      paragraphs: [
        "Password spraying tries one common password across many usernames; credential stuffing replays exact leaked email:password pairs from third-party breaches.",
        "Both bypass naive per-IP limits by rotating through residential proxy pools or cloud functions.",
      ],
    },
    {
      title: "Defense-in-depth checklist",
      list: [
        "Normalize identifiers (lowercased email, strip Gmail dots/plus aliases where applicable) before counting per-account failures.",
        "Check passwords against compromised corpora at signup, password change, and login using k-anonymity.",
        "Prefer passkeys or WebAuthn hardware tokens so even a reused password cannot open an account.",
      ],
    },
    {
      title: "Protecting availability of breach checks",
      paragraphs: [
        "Cache top prefix buckets locally or embed a Bloom filter inside your auth tier so remote breach-API latency never stalls logins.",
      ],
    },
  ],
  keywords: [
    "credential stuffing",
    "breach password check",
    "k-anonymity",
    "account takeover",
    "bot defense",
    "password reuse",
  ],
  related: [
    { path: "/security/rate-limiting", why: "Understand the token bucket mechanics behind sliding-window login throttling." },
    { path: "/security/key-derivation-argon2", why: "Keep password hashes memory-hard so leaked databases stay expensive to crack." },
    { path: "/security/mfa-fatigue-and-aitm", why: "See why MFA choice matters when stolen passwords still attempt login." },
  ],
};
