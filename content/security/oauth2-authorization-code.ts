import type { BuildSteps, Exchange, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, topology, wordRow, type Place } from "../networking";
import { http, tcpPacket } from "../packets";

type PkceMode = "s256" | "plain" | "none";

const NODES: Record<string, Place> = {
  client: [-10, 3.5],
  auth: [0, 0.5],
  api: [9.5, 3.5],
  attacker: [0, 8],
};

const CLIENT_IP = "198.51.100.10";
const AUTH_IP = "203.0.113.20";
const API_IP = "203.0.113.30";
const ROGUE_IP = "198.51.100.99";

function draw({
  clientTone,
  authTone,
  apiTone,
  attackerTone = "active",
  authPulse = false,
  attackerPulse = false,
  packets = [],
  row,
}: {
  clientTone?: Tone;
  authTone?: Tone;
  apiTone?: Tone;
  attackerTone?: Tone;
  authPulse?: boolean;
  attackerPulse?: boolean;
  packets?: Entity[];
  row?: { text: string; tone?: Tone }[];
}): Scene {
  return topology(
    [
      { id: "client", piece: "phone", place: NODES.client, name: "Client App", tone: clientTone },
      { id: "auth", piece: "server", place: NODES.auth, name: "Auth Server (IdP)", tone: authTone, pulse: authPulse },
      { id: "api", piece: "database", place: NODES.api, name: "Resource API", tone: apiTone },
      { id: "attacker", piece: "phone", place: NODES.attacker, name: "Rogue App", tone: attackerTone, pulse: attackerPulse },
    ],
    [
      ["client", "auth", { tone: authTone ?? "base", flow: 1 }],
      ["client", "api", { tone: apiTone ?? "base", flow: apiTone === "done" ? 1 : 0 }],
      ["auth", "attacker", { tone: "active" }],
      ["client", "attacker", { tone: "active" }],
    ],
    [
      ...(row ? wordRow("pkce-row", [-4.6, 11.5], row) : []),
      ...packets,
    ],
  );
}

function makePacket(
  id: number,
  from: string,
  to: string,
  at: number,
  short: string,
  first: string,
  headers: Record<string, string>,
  body = "",
  lost = false,
): Packet {
  const ipOf: Record<string, string> = { client: CLIENT_IP, auth: AUTH_IP, api: API_IP, attacker: ROGUE_IP };
  const layers = tcpPacket(
    { from: ipOf[from], to: ipOf[to], fromPort: 51200 + id, toPort: 443, id },
    { seq: 1000 + id * 100, ack: 5000 + id * 50, flags: ["PSH", "ACK"] },
    [http(first, headers, body)],
  );
  return { from, to, at, short, info: first.replace(" HTTP/1.1", "").replace("HTTP/1.1 ", ""), layers, ...(lost ? { lost: true } : {}) };
}

function buildScenario(pkce: PkceMode, intercepted: boolean): { steps: Step[]; exchange: Exchange } {
  const hosts = [
    { id: "client", name: "Client App" },
    { id: "auth", name: "Auth Server (IdP)" },
    { id: "attacker", name: "Rogue App" },
    { id: "api", name: "Resource API" },
  ];
  const packets: Packet[] = [];
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = pkce === "s256" ? "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM" : pkce === "plain" ? verifier : "";
  const challengeQuery =
    pkce === "none" ? "" : `&code_challenge=${challenge}&code_challenge_method=${pkce === "s256" ? "S256" : "plain"}`;

  // Packet 1: /authorize
  packets.push(
    makePacket(
      1,
      "client",
      "auth",
      0,
      "GET /auth",
      `GET /authorize?response_type=code&client_id=app1&state=xyz99${challengeQuery} HTTP/1.1`,
      { Host: "idp.example" },
    ),
  );
  // Packet 2: 302 callback with code
  packets.push(
    makePacket(
      2,
      "auth",
      "client",
      40,
      "302 code",
      "HTTP/1.1 302 Found",
      { Location: "myapp://cb?code=SplxlOBeZQQYbYS6WxSbIA&state=xyz99" },
    ),
  );

  const rogueWins = intercepted && pkce !== "s256";
  if (intercepted) {
    // Packet 3: Rogue intercepts code and tries POST /token
    const rogueBody =
      pkce === "plain"
        ? `grant_type=authorization_code&code=SplxlOBeZQQYbYS6WxSbIA&code_verifier=${verifier}`
        : "grant_type=authorization_code&code=SplxlOBeZQQYbYS6WxSbIA";
    packets.push(
      makePacket(
        3,
        "attacker",
        "auth",
        70,
        "POST /token",
        "POST /token HTTP/1.1",
        { Host: "idp.example", "Content-Type": "application/x-www-form-urlencoded" },
        rogueBody,
      ),
    );
    // Packet 4: Auth server reply to rogue
    packets.push(
      makePacket(
        4,
        "auth",
        "attacker",
        100,
        rogueWins ? "200 Token!" : "400 Reject",
        rogueWins ? "HTTP/1.1 200 OK" : "HTTP/1.1 400 Bad Request",
        { "Content-Type": "application/json" },
        rogueWins ? '{"access_token":"stolen_tok"}' : '{"error":"invalid_grant"}',
      ),
    );
  }

  // Legit token exchange if rogue did not steal single-use code
  const legitBody =
    pkce === "none"
      ? "grant_type=authorization_code&code=SplxlOBeZQQYbYS6WxSbIA"
      : `grant_type=authorization_code&code=SplxlOBeZQQYbYS6WxSbIA&code_verifier=${verifier}`;
  packets.push(
    makePacket(
      5,
      "client",
      "auth",
      130,
      "POST /token",
      "POST /token HTTP/1.1",
      { Host: "idp.example", "Content-Type": "application/x-www-form-urlencoded" },
      legitBody,
    ),
  );
  packets.push(
    makePacket(
      6,
      "auth",
      "client",
      160,
      rogueWins ? "400 Used" : "200 Token",
      rogueWins ? "HTTP/1.1 400 Bad Request" : "HTTP/1.1 200 OK",
      { "Content-Type": "application/json" },
      rogueWins ? '{"error":"code_reused"}' : '{"access_token":"eyJ_ok","token_type":"Bearer"}',
    ),
  );
  // API call
  packets.push(
    makePacket(
      7,
      rogueWins ? "attacker" : "client",
      "api",
      200,
      "GET /me",
      "GET /me HTTP/1.1",
      { Host: "api.example", Authorization: rogueWins ? "Bearer stolen_tok" : "Bearer eyJ_ok" },
    ),
  );

  const steps: Step[] = [
    {
      title: `Authorize sends ${pkce === "none" ? "no PKCE" : `${pkce.toUpperCase()} challenge`}`,
      text:
        pkce === "s256"
          ? "Client keeps random code_verifier in memory and sends SHA-256 code_challenge plus CSRF state to /authorize."
          : pkce === "plain"
            ? "With method=plain, code_challenge equals raw code_verifier in the URL—exposing the verifier on the front channel."
            : "Without PKCE, /authorize carries only client_id and state. Any app stealing the callback code can redeem it.",
      scene: draw({
        clientTone: "done",
        authTone: "done",
        packets: [packetAt("b-auth", "auth", "client", leftOf(NODES.auth), pkce === "none" ? "no PKCE" : pkce.toUpperCase(), { tone: pkce === "s256" ? "done" : "active" })],
        row: [
          { text: `PKCE: ${pkce.toUpperCase()}`, tone: pkce === "s256" ? "done" : "active" },
          { text: "state=xyz99", tone: "done" },
        ],
      }),
      counters: counters({ PKCE: pkce.toUpperCase(), Verifier: pkce === "s256" ? "Hidden in RAM" : pkce === "plain" ? "Leaked in URL" : "None" }),
      lines: pkce === "none" ? [2] : [0, 1, 2],
      sent: 1,
      field: "Request line",
    },
    {
      title: intercepted ? "Code intercepted on redirect!" : "Callback returns one-time code",
      text: intercepted
        ? "IdP returns 302 myapp://cb?code=...&state=xyz99. A rogue app steals the code and calls POST /token."
        : "IdP redirects back with a short-lived single-use code. Client verifies state=xyz99 matches its session.",
      scene: draw({
        authTone: "done",
        attackerPulse: intercepted,
        packets: [
          packetAt("b-cb", "client", "auth", rightOf(NODES.client), "302 code", { tone: "base" }),
          ...(intercepted ? [packetAt("b-steal", "attacker", "client", leftOf(NODES.attacker), "Stolen code!", { tone: "active" })] : []),
        ],
        row: [
          { text: "302 code=...", tone: "base" },
          { text: intercepted ? "Rogue Redeems" : "No Intercept", tone: intercepted ? "active" : "done" },
        ],
      }),
      counters: counters({ Intercepted: intercepted ? "Yes" : "No", "Code used by": intercepted ? "Rogue tries first" : "Client" }),
      lines: [3, 4],
      sent: intercepted ? 4 : 2,
      field: intercepted ? "Body" : "Location",
    },
    {
      title: rogueWins ? "Rogue app steals access token!" : "Client gets token, API grants access",
      text: rogueWins
        ? `Because PKCE was ${pkce}, the rogue app gets 200 OK with access_token and calls /me. The legit client's code is now spent.`
        : intercepted
          ? "IdP rejects the rogue app (400 invalid_grant) without code_verifier. Legit client proves SHA256(verifier)==challenge, gets token, and calls /me."
          : "Client exchanges code + code_verifier at /token, receives a Bearer token, and calls the Resource API.",
      scene: draw({
        clientTone: rogueWins ? "active" : "done",
        authTone: rogueWins ? "active" : "done",
        apiTone: rogueWins ? "active" : "done",
        attackerPulse: rogueWins,
        packets: [
          packetAt(
            "b-api",
            "api",
            rogueWins ? "attacker" : "client",
            leftOf(NODES.api),
            rogueWins ? "Stolen Token!" : "200 Bearer OK",
            { tone: rogueWins ? "active" : "done" },
          ),
        ],
        row: [
          { text: rogueWins ? "400? NO -> 200!" : "SHA256 Verified", tone: rogueWins ? "active" : "done" },
          { text: rogueWins ? "API Breached" : "Protected OK", tone: rogueWins ? "active" : "done" },
        ],
      }),
      counters: counters({ Result: rogueWins ? "Account hijacked" : "Protected", API: rogueWins ? "Rogue access" : "Client only" }),
      lines: rogueWins ? [4] : [5, 6],
      sent: packets.length,
      field: "Authorization",
    },
  ];

  return { steps, exchange: { hosts, packets } };
}

const initialExchange = buildScenario("s256", true).exchange;

const steps: Step[] = [
  {
    title: "Why Implicit tokens leak in URLs",
    text: "Legacy OAuth Implicit flow returned #access_token=... directly in the browser redirect URL. Browser history, Referer headers, and malicious scripts could read the long-lived bearer token immediately.",
    callout: { kind: "watch-out", text: "OAuth 2.1 removes the Implicit flow completely in favor of Authorization Code + PKCE." },
    scene: draw({
      clientTone: "active",
      attackerPulse: true,
      packets: [packetAt("imp-tok", "attacker", "client", leftOf(NODES.attacker), "#access_token=!", { tone: "active" })],
      row: [
        { text: "URL #access_token", tone: "active" },
        { text: "Leaks in History", tone: "active" },
      ],
    }),
    counters: counters({ Flow: "Implicit (Legacy)", Token: "In URL fragment", Risk: "Immediate leak" }),
    sent: 0,
  },
  {
    title: "PKCE starts with secret verifier",
    text: "Public SPAs and mobile apps cannot hide a static client_secret. Instead, the client generates a fresh high-entropy code_verifier in memory and hashes it with SHA-256 into a code_challenge, alongside a random CSRF state.",
    scene: draw({
      attackerTone: "muted",
      clientTone: "done",
      row: [
        { text: "code_verifier (RAM)", tone: "done" },
        { text: "S256(verifier)", tone: "done" },
        { text: "random state", tone: "done" },
      ],
    }),
    counters: counters({ Method: "S256 (SHA-256)", Secret: "code_verifier in RAM", CSRF: "Random state" }),
    lines: [0, 1],
    sent: 0,
  },
  {
    title: "Authorize request sends challenge",
    text: "The client sends the user's browser to GET /authorize with response_type=code, state, code_challenge, and code_challenge_method=S256. The raw code_verifier never leaves the client on the front channel.",
    scene: draw({
      attackerTone: "muted",
      clientTone: "done",
      authTone: "done",
      packets: [packetAt("auth-req", "auth", "client", leftOf(NODES.auth), "code_challenge", { tone: "done" })],
      row: [
        { text: "GET /authorize", tone: "base" },
        { text: "S256 Challenge", tone: "done" },
      ],
    }),
    counters: counters({ Channel: "Front (browser)", Sent: "code_challenge", Stored: "By IdP" }),
    lines: [2],
    sent: 1,
    field: "Request line",
  },
  {
    title: "User logs in and gets short code",
    text: "After login and consent, the Auth Server stores the code_challenge bound to a one-time authorization code, and redirects to myapp://cb?code=...&state=xyz99.",
    scene: draw({
      authTone: "done",
      clientTone: "done",
      packets: [packetAt("cb-code", "client", "auth", rightOf(NODES.client), "302 code + state", { tone: "base" })],
      row: [
        { text: "302 Redirect", tone: "base" },
        { text: "Single-use code", tone: "done" },
      ],
    }),
    counters: counters({ Returned: "One-time code", Bound: "code_challenge + URI" }),
    lines: [3],
    sent: 2,
    field: "Location",
  },
  {
    title: "Rogue app intercepts the code",
    text: "On mobile or desktop, a malicious app registered for the same custom URI scheme (myapp://) intercepts the OS redirect and grabs the authorization code. Without PKCE, it could exchange that code directly for tokens.",
    scene: draw({
      authTone: "base",
      attackerPulse: true,
      packets: [packetAt("rogue-grab", "attacker", "client", leftOf(NODES.attacker), "Intercepted code!", { tone: "active" })],
      row: [
        { text: "Custom URI Hijack", tone: "active" },
        { text: "Has: code", tone: "active" },
        { text: "Lacks: verifier", tone: "done" },
      ],
    }),
    counters: counters({ Attack: "URI scheme hijack", Stolen: "code only", Missing: "code_verifier" }),
    lines: [4],
    sent: 3,
    field: "Body",
  },
  {
    title: "PKCE blocks stolen code at /token",
    text: "The rogue app calls POST /token with the stolen code, guessing or omitting code_verifier. The IdP hashes what arrived, sees a mismatch against stored code_challenge, and rejects with 400 invalid_grant.",
    callout: { kind: "idea", text: "One-way SHA-256 ensures observing code_challenge on /authorize never reveals code_verifier." },
    scene: draw({
      authTone: "done",
      authPulse: true,
      attackerPulse: true,
      packets: [packetAt("reject-rogue", "attacker", "auth", leftOf(NODES.attacker), "400 invalid_grant", { tone: "done" })],
      row: [
        { text: "No code_verifier", tone: "active" },
        { text: "400 invalid_grant", tone: "done" },
      ],
    }),
    counters: counters({ "IdP check": "SHA256(v) == ch", Outcome: "400 Rejected", "Token leaked": "None" }),
    lines: [5],
    sent: 4,
    field: "Status line",
  },
  {
    title: "Legit client proves code_verifier",
    text: "Now the real client sends POST /token over TLS with code plus raw code_verifier. The Auth Server verifies SHA256(code_verifier) == stored code_challenge, marks code spent, and issues access + refresh tokens.",
    scene: draw({
      clientTone: "done",
      authTone: "done",
      apiTone: "done",
      packets: [
        packetAt("legit-tok", "auth", "client", leftOf(NODES.auth), "code + verifier", { tone: "done" }),
        packetAt("api-call", "api", "client", leftOf(NODES.api), "Bearer Token", { tone: "done" }),
      ],
      row: [
        { text: "SHA256 Match", tone: "done" },
        { text: "200 access_token", tone: "done" },
        { text: "API Authorized", tone: "done" },
      ],
    }),
    counters: counters({ Grant: "200 OK", "Token type": "Bearer", Replay: "Code invalidated" }),
    lines: [5, 6],
    sent: 7,
    field: "Authorization",
  },
  {
    title: "State CSRF & token replay limits",
    text: "PKCE stops code interception, while state stops Login CSRF—forcing the callback to match the user's browser session. Also pin exact redirect_uri strings, reject method=plain, and enforce short-lived single-use codes.",
    callout: { kind: "cost", text: "PKCE protects the code exchange; combine with DPoP or mTLS if tokens themselves might be stolen later." },
    scene: draw({
      attackerTone: "muted",
      clientTone: "done",
      authTone: "done",
      apiTone: "done",
      row: [
        { text: "PKCE = S256", tone: "done" },
        { text: "Exact redirect_uri", tone: "done" },
        { text: "Verify state CSRF", tone: "done" },
      ],
    }),
    counters: counters({ "Code reuse": "Revoke tokens", Redirect: "Exact match", PKCE: "Required (OAuth 2.1)" }),
  },
  {
    title: "The whole idea",
    text: "OAuth 2.0 Authorization Code + PKCE keeps tokens off browser URLs and defeats code interception. The client hashes a secret code_verifier with S256 up front and proves it at /token, turning stolen codes useless without the verifier.",
    scene: draw({
      attackerTone: "muted",
      clientTone: "done",
      authTone: "done",
      apiTone: "done",
      packets: [packetAt("end-api", "api", "client", leftOf(NODES.api), "Verified API", { tone: "done" })],
      row: [
        { text: "S256 Challenge", tone: "done" },
        { text: "Back-channel /token", tone: "done" },
        { text: "state CSRF Guard", tone: "done" },
      ],
    }),
    sent: 7,
    field: "Authorization",
  },
];

export const build: BuildSteps = (values) => {
  const pkce = values.pkce.trim().toLowerCase() as PkceMode;
  if (!pkce) return { error: "Choose PKCE mode: s256, plain, or none." };
  if (pkce !== "s256" && pkce !== "plain" && pkce !== "none") {
    return { error: "PKCE mode must be s256, plain, or none." };
  }
  const interceptRaw = values.intercepted.trim().toLowerCase();
  if (!interceptRaw) return { error: "Choose whether code is intercepted: yes or no." };
  if (interceptRaw !== "yes" && interceptRaw !== "no") {
    return { error: "Intercepted must be yes or no." };
  }
  return buildScenario(pkce, interceptRaw === "yes");
};

export const lesson: Lesson = {
  subject: "security",
  slug: "oauth2-authorization-code",
  title: "OAuth 2.0 Auth Code Flow & PKCE",
  seoTitle: "OAuth 2.0 Auth Code Flow & PKCE Explained",
  description:
    "Follow the OAuth 2.0 Authorization Code flow with PKCE packet by packet, and see how S256 code_challenge stops stolen authorization codes.",
  intro:
    "Returning OAuth access tokens directly in browser URLs leaks credentials through history and scripts. The Authorization Code flow with PKCE swaps a short-lived code on a back channel and binds it to a SHA-256 code_challenge so intercepted codes cannot be redeemed.",
  code: [
    "verifier = random_urlsafe(32)   # Kept in client",
    "challenge = b64url(sha256(verifier))",
    "GET /authorize?code_challenge&method=S256&state",
    "302 Location: myapp://cb?code=123&state=xyz99",
    "rogue: POST /token (code, no verifier) -> 400",
    "POST /token (code, verifier) -> check sha256",
    "GET /api/me (Authorization: Bearer <token>)",
  ],
  steps,
  exchange: initialExchange,
  input: [
    { name: "pkce", label: "PKCE method (s256, plain, none)", value: "s256" },
    { name: "intercepted", label: "Code intercepted? (yes, no)", value: "yes" },
  ],
  questions: [
    {
      after: "Authorize request sends challenge",
      ask: "Why must code_challenge_method use S256 instead of plain?",
      options: [
        "With plain, code_challenge equals code_verifier in the URL so any observer can replay it at /token",
        "S256 compresses the authorization code to fit inside a 16-byte cookie",
        "Plain mode disables HTTPS encryption on the /token endpoint",
      ],
      answer: 0,
      why: "S256 sends only SHA-256(code_verifier) on the front channel; an attacker who intercepts both the request and the code still cannot invert SHA-256.",
    },
    {
      after: "PKCE blocks stolen code at /token",
      ask: "Which attack does the OAuth state parameter prevent that PKCE alone does not?",
      options: [
        "Login CSRF, where an attacker forces a victim's browser to redeem the attacker's authorization code",
        "Brute-forcing the Auth Server's RSA signing key",
        "Stripping TLS certificates from the back-channel /token request",
      ],
      answer: 0,
      why: "PKCE binds /authorize to /token for the same client instance, while state binds the callback to the user's own browser session.",
    },
  ],
  notes: [
    {
      title: "Why OAuth 2.1 Mandates PKCE Everywhere",
      paragraphs: [
        "Originally built for native mobile apps vulnerable to custom URI scheme hijacking, PKCE is now required for SPAs and confidential server apps alike because it also prevents authorization code injection.",
      ],
    },
    {
      title: "Critical OAuth 2.0 Hardening Checklist",
      list: [
        "Always enforce code_challenge_method=S256 and reject plain or missing challenges.",
        "Validate exact redirect_uri string equality—never allow wildcard or open-redirect paths.",
        "Make authorization codes single-use and short-lived (under 60 seconds); revoke issued tokens if a code is replayed.",
      ],
    },
    {
      title: "Auth Code + PKCE vs Token Theft",
      paragraphs: [
        "PKCE secures obtaining the token, not using it afterward. High-security APIs pair PKCE with sender-constrained tokens (DPoP or mTLS) so stolen bearer tokens cannot be replayed from another host.",
      ],
    },
  ],
  keywords: [
    "OAuth 2.0",
    "PKCE",
    "RFC 7636",
    "authorization code flow",
    "code_verifier",
    "code_challenge",
    "S256",
  ],
  related: [
    { path: "/security/oidc-identity-tokens", why: "See how OpenID Connect builds ID Tokens on top of the Authorization Code + PKCE flow." },
    { path: "/security/oauth-token-theft-and-dpop", why: "Learn how DPoP sender-constrains the Bearer tokens issued by /token." },
    { path: "/security/cross-site-request-forgery", why: "Understand why the OAuth state parameter stops Login CSRF attacks." },
  ],
};
