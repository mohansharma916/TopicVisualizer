import type { BuildSteps, Exchange, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { http, tcpPacket } from "../packets";

const NODES: Record<string, Place> = {
  victim: [-11, 4],
  proxy: [-1.5, 1.5],
  idp: [7.5, 1.5],
  app: [7.5, 7.5],
};

const LINKS: LinkSpec[] = [
  ["victim", "proxy"],
  ["proxy", "idp"],
  ["victim", "idp", { dashed: true, tone: "done" }],
  ["proxy", "app"],
  ["idp", "app"],
];

const VICTIM_IP = "198.51.100.22";
const PROXY_IP = "203.0.113.99";
const IDP_IP = "203.0.113.10";
const APP_IP = "203.0.113.30";

function makePacket(
  id: number,
  from: keyof typeof NODES,
  to: keyof typeof NODES,
  at: number,
  short: string,
  first: string,
  headers: Record<string, string>,
  body = "",
): Packet {
  const ipOf: Record<string, string> = { victim: VICTIM_IP, proxy: PROXY_IP, idp: IDP_IP, app: APP_IP };
  const layers = tcpPacket(
    { from: ipOf[from], to: ipOf[to], fromPort: 53000 + id, toPort: 443, id },
    { seq: 2000 + id * 100, ack: 8000 + id * 50, flags: ["PSH", "ACK"] },
    [http(first, headers, body)],
  );
  return { from, to, at, short, info: first.replace(" HTTP/1.1", "").replace("HTTP/1.1 ", ""), layers };
}

const exchange: Exchange = {
  hosts: [
    { id: "victim", name: "Victim Browser" },
    { id: "proxy", name: "AiTM Proxy" },
    { id: "idp", name: "Real IdP" },
    { id: "app", name: "SaaS Mailbox" },
  ],
  packets: [
    makePacket(1, "victim", "proxy", 0, "LOGN", "POST /login HTTP/1.1", { Host: "login-corp.co" }, "user=alice&pass=Summer24!"),
    makePacket(2, "proxy", "idp", 25, "RLY1", "POST /login HTTP/1.1", { Host: "idp.corp.com" }, "user=alice&pass=Summer24!"),
    makePacket(3, "victim", "proxy", 60, "OTP", "POST /mfa HTTP/1.1", { Host: "login-corp.co" }, "otp=492817"),
    makePacket(4, "proxy", "idp", 85, "RLY2", "POST /mfa HTTP/1.1", { Host: "idp.corp.com" }, "otp=492817"),
    makePacket(5, "idp", "proxy", 115, "COOK", "HTTP/1.1 302 Found", { "Set-Cookie": "sid=live_9f2a; HttpOnly; Secure" }),
    makePacket(6, "proxy", "app", 150, "MAIL", "GET /mail HTTP/1.1", { Host: "mail.corp.com", Cookie: "sid=live_9f2a" }),
  ],
};

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutProxy?: boolean;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], withoutProxy = false, pkt, pkt2, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "victim", piece: "phone", place: NODES.victim, name: "Victim Browser", tone: toneOf("victim"), pulse: pulse.includes("victim") },
    ...(withoutProxy
      ? []
      : [{ id: "proxy", piece: "server" as const, place: NODES.proxy, name: "AiTM Proxy", tone: toneOf("proxy", true), pulse: pulse.includes("proxy") }]),
    { id: "idp", piece: "gate", place: NODES.idp, name: "Real IdP", tone: toneOf("idp"), pulse: pulse.includes("idp") },
    { id: "app", piece: "database", place: NODES.app, name: "SaaS Mailbox", tone: toneOf("app"), pulse: pulse.includes("app") },
  ];

  const links = withoutProxy ? LINKS.filter(([a, b]) => a !== "proxy" && b !== "proxy") : LINKS;

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, size: 0.72 })] : []),
    ...(stack ? headerStack("aitm", [-6.0, 11.5], stack) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Push MFA fatigue: bombing at 2 AM",
    text: "An attacker holding a stolen password floods the user's phone with 40 MFA push prompts overnight. Half-asleep, the victim taps Approve just to silence the buzzing—handing over a live session.",
    scene: draw({
      withoutProxy: true,
      red: ["idp"],
      pulse: ["victim"],
      pkt: { id: "fat1", host: "victim", from: "idp", text: "Push #38!", tone: "active" },
      stack: [
        { label: "Password: Valid", tone: "active", height: 0.42 },
        { label: "Push Flood x38", tone: "active", height: 0.58 },
        { label: "Sleepy Tap: YES", tone: "active", height: 0.58 },
      ],
    }),
    counters: counters({ Prompts: "38 sent", Defense: "None (Approve/Deny)" }),
    sent: 0,
    lines: [0],
  },
  {
    title: "Number matching slows blind push taps",
    text: "Replacing single-tap Approve with number matching forces the user to type a 2-digit code displayed on the login page. Blind 2 AM push spam stops—until attackers proxy the login page live.",
    callout: { kind: "idea", text: "Number matching blocks blind fatigue, yet any secret typed or copied by a human can still be phished live." },
    scene: draw({
      withoutProxy: true,
      green: ["victim", "idp"],
      pkt: { id: "nm1", host: "idp", from: "victim", text: "Code: 47", tone: "done" },
      stack: [
        { label: "Screen Shows: 47", tone: "done", height: 0.42 },
        { label: "Phone Input: 47", tone: "done", height: 0.56 },
        { label: "Blind Tap: Blocked", tone: "done", height: 0.42 },
      ],
    }),
    counters: counters({ "Blind push": "Blocked", "Next threat": "AiTM proxy" }),
    sent: 0,
  },
  {
    title: "AiTM proxy sits in the middle",
    text: "Victim clicks a lure pointing to login-corp.co. That Evilginx-style reverse proxy holds its own valid TLS certificate, terminates the browser's TLS connection, and opens a fresh TLS session to idp.corp.com.",
    scene: draw({
      pulse: ["proxy"],
      pkt: { id: "px1", host: "proxy", from: "victim", text: "POST /login", tone: "active" },
      pkt2: { id: "px2", host: "idp", from: "proxy", text: "Relay login", tone: "active" },
      stack: [
        { label: "URL: login-corp.co", tone: "active", height: 0.56 },
        { label: "TLS -> Proxy", tone: "active", height: 0.42 },
        { label: "Proxy -> Real IdP", tone: "base", height: 0.42 },
      ],
    }),
    counters: counters({ "Browser TLS": "Valid padlock!", Host: "login-corp.co" }),
    sent: 2,
    lines: [1],
  },
  {
    title: "Credentials and TOTP pass right through",
    text: "The proxy strips security headers, rewrites links, and shows the real OTP prompt. Victim types 492817; the proxy reads the 6-digit TOTP in plaintext and relays it within milliseconds.",
    scene: draw({
      pulse: ["proxy"],
      pkt: { id: "otp1", host: "proxy", from: "victim", text: "otp=492817", tone: "active" },
      pkt2: { id: "otp2", host: "idp", from: "proxy", text: "Relay 492817", tone: "active" },
      stack: [
        { label: "Pass: Summer24!", tone: "active", height: 0.42 },
        { label: "TOTP: 492817", tone: "active", height: 0.58 },
        { label: "Relayed in 25ms", tone: "active", height: 0.42 },
      ],
    }),
    counters: counters({ "TOTP window": "30s", "Proxy relay": "25ms" }),
    sent: 4,
    lines: [1, 2],
  },
  {
    title: "The real prize: the session cookie",
    text: "Satisfied by the valid OTP, the IdP returns Set-Cookie: sid=live_9f2a; HttpOnly. The proxy intercepts and stores that authenticated session cookie, bypassing MFA completely from now on.",
    callout: { kind: "watch-out", text: "HttpOnly protects cookies from client XSS, not from a reverse proxy sitting in front of the IdP." },
    scene: draw({
      red: ["proxy"],
      pulse: ["proxy"],
      pkt: { id: "ck1", host: "proxy", from: "idp", text: "sid=live_9f2a", tone: "active" },
      stack: [
        { label: "302 Found", tone: "base", height: 0.42 },
        { label: "Set-Cookie: sid=9f2a", tone: "active", height: 0.62 },
        { label: "MFA: Bypassed!", tone: "active", height: 0.58 },
      ],
    }),
    counters: counters({ Captured: "sid=live_9f2a", "6-digit OTP": "No longer needed" }),
    sent: 5,
    field: "Set-Cookie",
    lines: [2],
  },
  {
    title: "Replaying the stolen cookie to SaaS",
    text: "The attacker loads Cookie: sid=live_9f2a into their own browser and opens SaaS Mailbox directly. Even resetting the victim's password later may fail to evict an active session unless tokens are revoked.",
    scene: draw({
      red: ["proxy", "app"],
      pulse: ["app"],
      pkt: { id: "rp1", host: "app", from: "proxy", text: "Cookie: 9f2a", tone: "active" },
      stack: [
        { label: "GET /mail", tone: "base", height: 0.42 },
        { label: "Cookie: sid=9f2a", tone: "active", height: 0.58 },
        { label: "200 OK Mailbox!", tone: "active", height: 0.58 },
      ],
    }),
    counters: counters({ Target: "SaaS Mailbox", Access: "Full Takeover" }),
    sent: 6,
    field: "Cookie",
  },
  {
    title: "Why origin-bound passkeys stop AiTM",
    text: "FIDO2/WebAuthn passkeys bind keys to the true RP ID (idp.corp.com). The browser—never the proxy HTML—supplies origin=https://login-corp.co inside clientDataJSON, refusing to match idp.corp.com.",
    callout: { kind: "idea", text: "A reverse proxy cannot spoof the browser's true address-bar origin inside WebAuthn's signed clientDataJSON." },
    scene: draw({
      green: ["victim", "idp"],
      pkt: { id: "pk1", host: "victim", from: "proxy", text: "Challenge?", tone: "base" },
      stack: [
        { label: "Passkey RP: idp.corp.com", tone: "done", height: 0.56 },
        { label: "Bar Origin: login-corp.co", tone: "active", height: 0.56 },
        { label: "No Credential Found", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Origin: "login-corp.co", "Key RP ID": "idp.corp.com" }),
    sent: 6,
    lines: [3, 4],
  },
  {
    title: "IdP rejects mismatched origin signature",
    text: "Even if the attacker rewrites rpId or tricks another domain, the real IdP checks clientDataJSON.origin === https://idp.corp.com and rejects any assertion signed for another host. Pair with device-bound cookies.",
    callout: { kind: "cost", text: "Legacy SMS, TOTP, and push fallbacks re-open the AiTM hole—disable weak MFA for privileged accounts." },
    scene: draw({
      green: ["victim", "idp", "app"],
      pkt: { id: "rj1", host: "idp", from: "proxy", text: "403 Bad Origin", lost: true },
      stack: [
        { label: "Expected: idp.corp.com", tone: "done", height: 0.56 },
        { label: "Signed: login-corp.co", tone: "active", height: 0.56 },
        { label: "403 Session Denied", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Result: "403 Rejected", Cookie: "Never issued" }),
    sent: 6,
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "MFA push fatigue wears humans down, and AiTM reverse proxies capture session cookies straight past TOTP. Enforce origin-bound FIDO2 passkeys, disable weak fallback factors, and bind sessions to device posture.",
    scene: draw({
      green: ["victim", "idp", "app"],
      pkt: { id: "fin1", host: "idp", from: "victim", text: "Direct FIDO2", tone: "done" },
    }),
    sent: 6,
  },
];

export const build: BuildSteps = (values) => {
  const mfa = values.mfa.trim().toLowerCase();
  if (mfa !== "push" && mfa !== "totp" && mfa !== "passkey") {
    return { error: "MFA must be push, totp, or passkey." };
  }
  const site = values.site.trim().toLowerCase();
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(site)) {
    return { error: "Enter a hostname like login-corp.co or idp.corp.com." };
  }

  const isReal = site === "idp.corp.com";
  const blocked = !isReal && mfa === "passkey";

  return {
    steps: [
      {
        title: `User opens ${site} with ${mfa}`,
        text: isReal
          ? `The browser connects directly to the genuine IdP (${site}) and presents credentials plus ${mfa}.`
          : `The browser lands on AiTM proxy ${site}, which relays every HTTP request and response to idp.corp.com in real time.`,
        scene: draw({
          withoutProxy: isReal,
          green: isReal ? ["victim", "idp"] : [],
          pulse: isReal ? [] : ["proxy"],
          pkt: { id: "b0", host: isReal ? "idp" : "proxy", from: "victim", text: mfa.toUpperCase(), tone: isReal ? "done" : "active" },
        }),
        counters: counters({ Host: site, Method: mfa }),
        lines: isReal ? [3] : [1],
      },
      {
        title: blocked ? "Passkey refuses to sign for proxy" : isReal ? "IdP grants direct session" : "Proxy captures session cookie",
        text: blocked
          ? `The browser binds the WebAuthn prompt to origin=${site}. No passkey exists for ${site} (only idp.corp.com), and the IdP rejects mismatched origins.`
          : isReal
            ? "Origin and credentials match idp.corp.com. Only the user's browser receives the session cookie."
            : `Because ${mfa} has no browser origin binding, the proxy forwards it to idp.corp.com and steals the returned Set-Cookie session token.`,
        scene: blocked
          ? draw({
              green: ["victim", "idp", "app"],
              pkt: { id: "b1", host: "idp", from: "proxy", text: "Origin Denied", lost: true },
              stack: [
                { label: `Bar: ${site}`, tone: "active", height: 0.56 },
                { label: "RP: idp.corp.com", tone: "done", height: 0.56 },
                { label: "Cookie: Not Issued", tone: "done", height: 0.42 },
              ],
            })
          : draw({
              withoutProxy: isReal,
              green: isReal ? ["victim", "idp", "app"] : [],
              red: isReal ? [] : ["proxy", "app"],
              pkt: { id: "b1", host: isReal ? "app" : "proxy", from: isReal ? "idp" : "idp", text: isReal ? "Safe Session" : "sid=stolen", tone: isReal ? "done" : "active" },
            }),
        counters: counters({ Outcome: blocked ? "AiTM Blocked" : isReal ? "Safe Login" : "Cookie Stolen" }),
        lines: blocked ? [3, 4, 5] : [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "mfa-fatigue-and-aitm",
  title: "MFA Fatigue & AiTM Phishing Proxies",
  seoTitle: "MFA Fatigue & AiTM Phishing Proxies vs Passkeys",
  description:
    "Watch an AiTM reverse proxy steal session cookies past 6-digit TOTP codes, and see why origin-bound FIDO2 passkeys stop the relay cold.",
  intro:
    "MFA push fatigue wears down users with nonstop approval prompts, while Adversary-in-the-Middle (AiTM) proxies capture session cookies straight past TOTP codes. Only origin-bound FIDO2 passkeys verify the true browser host cryptographically.",
  code: [
    "push_fatigue: flood_prompts() until tap_yes",
    "aitm_proxy: relay(victim <-> real_idp) live",
    "  steal_header('Set-Cookie: sid=...') # no MFA",
    "passkey_sign(challenge, browser_origin):",
    "  if browser_origin != 'https://idp.corp.com':",
    "    abort_or_fail_rp_verification()",
    "bind_session(cookie, device_cert + short_ttl)",
  ],
  steps,
  exchange,
  input: [
    { name: "mfa", label: "MFA: push, totp, or passkey", value: "passkey" },
    { name: "site", label: "Login host", value: "login-corp.co" },
  ],
  questions: [
    {
      after: "The real prize: the session cookie",
      ask: "Why doesn't the HttpOnly cookie flag stop an AiTM phishing proxy?",
      options: [
        "HttpOnly only blocks client-side JS, not a TLS reverse proxy",
        "HttpOnly only applies to HTTP, not HTTPS",
        "Browsers send HttpOnly cookies in DNS queries",
      ],
      answer: 0,
      why: "The AiTM proxy sits in the HTTP response path between the IdP and the victim browser, reading Set-Cookie headers directly.",
    },
    {
      after: "Why origin-bound passkeys stop AiTM",
      ask: "What prevents an AiTM proxy from simply rewriting the WebAuthn origin inside HTML?",
      options: [
        "The proxy cannot see HTML forms",
        "The browser itself injects the address-bar origin before signing",
        "TOTP codes include the domain hash",
      ],
      answer: 1,
      why: "The browser builds clientDataJSON from the true address-bar origin outside the webpage's control, so proxied domains never match.",
    },
  ],
  notes: [
    {
      title: "Why OTP and push MFA fall to AiTM",
      paragraphs: [
        "Six-digit TOTP codes and push prompts verify that a user possesses a second factor, not which website they are talking to.",
        "When an AiTM proxy terminates TLS for a lookalike domain and forwards traffic to the real IdP, it captures the post-MFA session cookie.",
      ],
    },
    {
      title: "Layered defenses against session theft",
      list: [
        "Require phishing-resistant FIDO2/WebAuthn passkeys or client-certificate mTLS for logins and high-risk actions.",
        "Remove legacy SMS, voice, and push fallbacks that let attackers downgrade authentication.",
        "Bind issued session tokens to device identity (TPM/DBSC) and shorten idle lifetimes.",
      ],
    },
    {
      title: "Post-incident response for AiTM",
      paragraphs: [
        "Resetting a password after an AiTM phish is not enough: immediately revoke all active refresh tokens and session cookies for the affected user.",
      ],
    },
  ],
  keywords: [
    "MFA fatigue",
    "AiTM phishing",
    "Evilginx",
    "session cookie theft",
    "FIDO2 passkeys",
    "origin binding",
  ],
  related: [
    { path: "/security/phishing-and-passkeys", why: "See step-by-step how WebAuthn public-key challenges are scoped to an origin." },
    { path: "/security/two-factor-codes", why: "Understand how 6-digit TOTP codes are generated and why they remain phishable." },
    { path: "/security/sessions", why: "Review how session cookies work once issued by an identity provider." },
  ],
};
