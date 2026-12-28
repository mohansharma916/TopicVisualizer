import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack } from "../security";

const NODES: Record<string, Place> = {
  user: [-11, 4],
  app: [-2, 1.5],
  evil: [-2, 7],
  idp: [6.5, 4],
  api: [13, 4],
};

const LINKS: LinkSpec[] = [
  ["user", "app"],
  ["user", "evil"],
  ["user", "idp"],
  ["app", "idp", { dashed: true, tone: "done" }],
  ["evil", "idp", { dashed: true, tone: "muted" }],
  ["app", "api"],
];

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutEvil?: boolean;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], withoutEvil = false, pkt, pkt2, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "user", piece: "phone", place: NODES.user, name: "User Browser", tone: toneOf("user"), pulse: pulse.includes("user") },
    { id: "app", piece: "server", place: NODES.app, name: "Target App (RP)", tone: toneOf("app"), pulse: pulse.includes("app") },
    ...(withoutEvil
      ? []
      : [{ id: "evil", piece: "server" as const, place: NODES.evil, name: "Evil App (RP)", tone: toneOf("evil", true), pulse: pulse.includes("evil") }]),
    { id: "idp", piece: "gate", place: NODES.idp, name: "IdP (oidc.example)", tone: toneOf("idp"), pulse: pulse.includes("idp") },
    { id: "api", piece: "database", place: NODES.api, name: "Resource API", tone: toneOf("api"), pulse: pulse.includes("api") },
  ];

  const links = withoutEvil ? LINKS.filter(([a, b]) => a !== "evil" && b !== "evil") : LINKS;

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, size: 0.72 })] : []),
    ...(stack ? headerStack("oidc", [-6.2, 11.5], stack) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Authentication vs API authorization",
    text: "OAuth 2.0 issues access tokens for APIs, not login proof. OpenID Connect layers a signed id_token JWT on top so Target App knows who logged in without guessing from API responses.",
    scene: draw({
      withoutEvil: true,
      green: ["app", "idp"],
      pkt: { id: "tok0", host: "app", from: "idp", text: "id + access", tone: "done" },
      stack: [
        { label: "access_token -> API", tone: "base", height: 0.42 },
        { label: "id_token -> App Login", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "id_token": "Identity (RP)", "access_token": "API scope" }),
  },
  {
    title: "Anatomy of an OIDC id_token",
    text: "The IdP signs an id_token carrying iss (issuer URL), sub (user ID), aud (client_id), exp (expiry), and nonce. Unlike opaque access tokens, the app verifies these claims locally.",
    scene: draw({
      withoutEvil: true,
      green: ["idp", "app"],
      pkt: { id: "tok1", host: "app", from: "idp", text: "JWT id_token", tone: "done" },
      stack: [
        { label: "Hdr: RS256", tone: "done", height: 0.42 },
        { label: "iss + sub", tone: "done", height: 0.56 },
        { label: "aud + nonce", tone: "active", height: 0.56 },
        { label: "IdP Sig", tone: "done", height: 0.42 },
      ],
    }),
    counters: counters({ aud: "target-app", iss: "oidc.example" }),
    lines: [0, 1],
  },
  {
    title: "Confused-deputy token substitution",
    text: "Alice logs into Evil App using the same IdP. Evil App captures a valid token minted for aud=evil-app, then replays that genuine IdP token into Target App's login callback.",
    scene: draw({
      pulse: ["evil"],
      pkt: { id: "atk1", host: "evil", from: "idp", text: "aud:evil-app", tone: "active" },
      pkt2: { id: "atk2", host: "app", from: "user", text: "replayed!", tone: "active" },
      stack: [
        { label: "iss: oidc.example", tone: "done", height: 0.42 },
        { label: "sub: alice", tone: "base", height: 0.42 },
        { label: "aud: evil-app", tone: "active", height: 0.62 },
        { label: "Valid IdP Sig", tone: "done", height: 0.42 },
      ],
    }),
    counters: counters({ Signature: "Valid!", Audience: "evil-app" }),
  },
  {
    title: "What breaks when aud is ignored",
    text: "Target App verifies the IdP signature and sees it is authentic, but never checks aud. It mistakes a token meant for Evil App as Alice logging into Target App.",
    callout: { kind: "watch-out", text: "Signature verification alone only proves who signed the token, never who it was issued for." },
    scene: draw({
      red: ["app"],
      pulse: ["app"],
      pkt: { id: "pwn", host: "app", from: "user", text: "Alice login!", tone: "active" },
      stack: [
        { label: "Sig Check: PASS", tone: "done", height: 0.42 },
        { label: "aud Check: SKIPPED", tone: "active", height: 0.62 },
        { label: "Logged in as Alice", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ "Logged in": "Attacker as Alice", Flaw: "Confused deputy" }),
    lines: [3],
  },
  {
    title: "Never treat access_token as login proof",
    text: "Some apps accept a raw access_token and call /userinfo to identify users. If an attacker steals an access_token issued to another app, /userinfo still returns Alice's profile, enabling takeover.",
    scene: draw({
      red: ["app"],
      pulse: ["api"],
      pkt: { id: "at1", host: "api", from: "app", text: "GET /userinfo", tone: "active" },
      stack: [
        { label: "Bearer access_token", tone: "active", height: 0.56 },
        { label: "/userinfo -> alice", tone: "active", height: 0.56 },
        { label: "No app aud binding", tone: "active", height: 0.42 },
      ],
    }),
    counters: counters({ "Token type": "access_token", Risk: "Cross-app replay" }),
  },
  {
    title: "Verify iss, aud, exp, and signature",
    text: "Pin the expected iss URL, fetch keys only from that issuer's JWKS, verify the signature, reject expired exp claims, and require aud === YOUR_CLIENT_ID (plus azp if multiple audiences exist).",
    callout: { kind: "idea", text: "Strict aud matching shuts down cross-client token substitution across shared IdPs." },
    scene: draw({
      green: ["app", "idp"],
      pkt: { id: "chk", host: "app", from: "user", text: "aud:evil-app", lost: true },
      stack: [
        { label: "iss == pinned", tone: "done", height: 0.56 },
        { label: "aud == target-app", tone: "done", height: 0.56 },
        { label: "exp > now", tone: "done", height: 0.56 },
        { label: "Sig == JWKS", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "Evil token": "401 Rejected", Reason: "aud mismatch" }),
    lines: [2, 3, 4],
  },
  {
    title: "Bind login sessions with a random nonce",
    text: "Even with aud checked, an intercepted id_token for Target App could be replayed into another session. Send a hashed random nonce in /authorize and verify id_token.nonce matches the cookie.",
    scene: draw({
      withoutEvil: true,
      green: ["user", "app", "idp"],
      pkt: { id: "nonce1", host: "app", from: "idp", text: "nonce=9f3a", tone: "done" },
      stack: [
        { label: "Session Cookie: H(9f3a)", tone: "done", height: 0.56 },
        { label: "id_token.nonce: 9f3a", tone: "done", height: 0.56 },
        { label: "Replay Blocked", tone: "done", height: 0.42 },
      ],
    }),
    counters: counters({ Replay: "Blocked", Binding: "nonce + session" }),
    lines: [5],
  },
  {
    title: "Use Auth Code + PKCE, never Implicit",
    text: "Implicit flow (response_type=id_token) leaks tokens in browser URL fragments. Use Authorization Code with PKCE (S256) and exact redirect_uri matching so id_tokens arrive over back-channel TLS.",
    callout: { kind: "cost", text: "Rotating IdP keys requires caching JWKS with a short TTL and handling unknown kid refreshes." },
    scene: draw({
      withoutEvil: true,
      green: ["user", "app", "idp"],
      pkt: { id: "code", host: "app", from: "idp", text: "Back-channel", tone: "done" },
      extra: ringStack("def", [-5.8, 11.5], [
        { label: "Auth Code + PKCE", tone: "done" },
        { label: "Exact redirect_uri", tone: "done" },
        { label: "iss + aud + nonce", tone: "done" },
      ]),
    }),
    counters: counters({ Flow: "Code + PKCE", Channel: "Back-channel TLS" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Never use access_tokens as login proof. Verify the OIDC id_token signature using the pinned issuer's JWKS, require aud to equal your client_id, and bind nonce to the browser session.",
    scene: draw({
      withoutEvil: true,
      green: ["user", "app", "idp", "api"],
      pkt: { id: "ok", host: "app", from: "idp", text: "Verified ID", tone: "done" },
      stack: [
        { label: "Pinned iss", tone: "done", height: 0.56 },
        { label: "Exact aud", tone: "done", height: 0.56 },
        { label: "Fresh nonce", tone: "done", height: 0.56 },
        { label: "Short exp", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Identity: "Verified", Access: "Scoped API token" }),
  },
];

export const build: BuildSteps = (values) => {
  const tokenAud = values.tokenAud.trim();
  const clientAud = values.clientAud.trim();
  const nonceOk = values.nonceOk.trim().toLowerCase();
  if (!tokenAud || !clientAud) return { error: "Enter non-empty values for both client_id and token aud." };
  if (nonceOk !== "yes" && nonceOk !== "no") return { error: "Nonce match must be yes or no." };

  const audMatch = tokenAud === clientAud;
  const accepted = audMatch && nonceOk === "yes";

  return {
    steps: [
      {
        title: "Verify IdP signature and pinned iss",
        text: `Target App (${clientAud}) receives an id_token signed by oidc.example. The signature matches the issuer's JWKS, proving the IdP created it—but not who may accept it.`,
        scene: draw({
          green: ["idp"],
          pkt: { id: "b1", host: "app", from: "user", text: `aud:${tokenAud.slice(0, 8)}`, tone: "base" },
          stack: [
            { label: "iss: oidc.example", tone: "done", height: 0.56 },
            { label: `aud: ${tokenAud.slice(0, 12)}`, tone: audMatch ? "done" : "active", height: 0.56 },
            { label: "IdP Sig: OK", tone: "done", height: 0.42 },
          ],
        }),
        counters: counters({ "IdP Sig": "Valid", "Token aud": tokenAud }),
        lines: [1, 2],
      },
      {
        title: audMatch ? "aud matches client_id" : "aud mismatch blocks confused deputy",
        text: audMatch
          ? `Token aud (${tokenAud}) equals ${clientAud}, so this token was minted specifically for Target App.`
          : `Token aud is "${tokenAud}", not "${clientAud}". Strict audience validation rejects the cross-app token substitution immediately.`,
        scene: draw({
          green: audMatch ? ["app", "idp"] : ["app"],
          red: audMatch ? [] : ["evil"],
          pkt: { id: "b2", host: "app", from: "user", text: audMatch ? "aud OK" : "aud mismatch", tone: audMatch ? "done" : "active", lost: !audMatch },
          stack: [
            { label: `Expected: ${clientAud.slice(0, 10)}`, tone: "done", height: 0.42 },
            { label: `Got: ${tokenAud.slice(0, 10)}`, tone: audMatch ? "done" : "active", height: 0.62 },
            { label: audMatch ? "aud PASS" : "aud REJECT", tone: audMatch ? "done" : "active", height: 0.56 },
          ],
        }),
        counters: counters({ "aud Check": audMatch ? "PASS" : "FAIL" }),
        lines: [3, 4],
      },
      {
        title: accepted ? "nonce bound: login succeeds" : "Session rejected safely",
        text: accepted
          ? "The id_token nonce matches the user's session cookie, blocking replay. Target App establishes a fresh local session for Alice."
          : `Login is denied (${!audMatch ? "wrong aud" : "nonce mismatch"}). Even though the IdP signature was real, no confused-deputy session is created.`,
        scene: draw({
          green: accepted ? ["user", "app", "idp"] : ["app"],
          pulse: accepted ? [] : ["app"],
          pkt: { id: "b3", host: "app", from: "user", text: accepted ? "Login OK" : "401 Deny", tone: accepted ? "done" : "active", lost: !accepted },
          stack: [
            { label: `aud: ${audMatch ? "PASS" : "FAIL"}`, tone: audMatch ? "done" : "active", height: 0.56 },
            { label: `nonce: ${nonceOk === "yes" ? "PASS" : "FAIL"}`, tone: nonceOk === "yes" ? "done" : "active", height: 0.56 },
            { label: accepted ? "Session Issued" : "401 Rejected", tone: accepted ? "done" : "active", height: 0.56 },
          ],
        }),
        counters: counters({ Decision: accepted ? "ALLOW" : "DENY", "nonce": nonceOk }),
        lines: [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "oidc-identity-tokens",
  title: "OpenID Connect ID vs Access Tokens",
  seoTitle: "OIDC ID Tokens vs Access Tokens: Stopping Confused Deputy",
  description:
    "Learn why OAuth access tokens are not proof of login and how verifying OIDC id_token aud, iss, and nonce claims stops confused-deputy attacks.",
  intro:
    "OAuth 2.0 access tokens authorize API calls, while OpenID Connect (OIDC) adds a signed id_token to prove who logged in. Failing to validate id_token aud, iss, and nonce claims lets attackers replay tokens from another app into your login flow.",
  code: [
    "id_token = exchangeCodeWithPKCE(code, verifier)",
    "claims = verifySig(id_token, pinnedIssuerJWKS)",
    "require claims.iss === EXPECTED_ISSUER",
    "require claims.aud.includes(MY_CLIENT_ID)",
    "require claims.exp > now()",
    "require sha256(session.nonce) === claims.nonce",
    "createLocalSession(claims.sub)",
  ],
  steps,
  input: [
    { name: "tokenAud", label: "Token aud claim", value: "evil-app" },
    { name: "clientAud", label: "Your app client_id", value: "target-app" },
    { name: "nonceOk", label: "Nonce matches cookie (yes or no)", value: "yes" },
  ],
  questions: [
    {
      after: "What breaks when aud is ignored",
      ask: "An attacker logs into Evil App and submits that IdP-signed id_token to Target App. Why does Target App get fooled if it only checks the signature?",
      options: [
        "The IdP signed the token with a valid key, so only checking aud reveals it was meant for Evil App",
        "The attacker forged the IdP's private RSA signature",
        "The id_token does not include a sub claim",
      ],
      answer: 0,
      why: "Both apps share the same IdP, so the signature is completely valid; only the aud claim binds the token to a specific client app.",
    },
    {
      after: "Never treat access_token as login proof",
      ask: "Why should a relying party never rely solely on /userinfo with an incoming bearer access_token to log a user in?",
      options: [
        "Access tokens do not work over HTTPS",
        "An access_token issued to another client still resolves the user's profile, enabling confused-deputy logins",
        "The /userinfo endpoint returns the user's password",
      ],
      answer: 1,
      why: "Access tokens are bearer credentials scoped to APIs, not login assertions bound to your app's client_id and session nonce.",
    },
    {
      after: "Bind login sessions with a random nonce",
      ask: "What attack does verifying the OIDC nonce claim prevent?",
      options: [
        "SQL injection inside the authorization code",
        "Replaying a stolen id_token into a different browser login session",
        "Expired TLS certificates on the resource API",
      ],
      answer: 1,
      why: "Binding the id_token's nonce claim to a secret stored in the browser's login session ensures the token belongs to that exact login attempt.",
    },
  ],
  notes: [
    {
      title: "ID token vs access token at a glance",
      list: [
        "id_token: always a JWT meant for the Client App (RP) to authenticate the user; aud equals your client_id.",
        "access_token: opaque or JWT meant for a Resource API; never verify login identity from it alone.",
        "If multiple audiences appear in aud, OIDC Core requires checking that azp (authorized party) equals your client_id.",
      ],
    },
    {
      title: "OIDC validation checklist",
      list: [
        "Pin the trusted iss URL and load JWKS keys only from its HTTPS metadata.",
        "Verify signature with a strict asymmetric algorithm allowlist (such as RS256 or ES256).",
        "Check exp, iat, aud, and azp before creating a session cookie.",
        "Require a cryptographically random nonce bound to an HttpOnly SameSite cookie.",
      ],
    },
    {
      title: "Migration from Implicit flow",
      paragraphs: [
        "Legacy OIDC Implicit flow returned id_token directly in the URL hash fragment, exposing tokens to browser history, Referer headers, and XSS scripts. Modern apps should use Authorization Code flow with PKCE (S256) so tokens are retrieved securely over TLS from the token endpoint.",
      ],
    },
  ],
  keywords: ["OpenID Connect", "OIDC", "id_token", "access_token", "confused deputy", "aud claim", "nonce"],
  related: [
    { path: "/security/oauth2-authorization-code", why: "See how Authorization Code and PKCE fetch tokens safely." },
    { path: "/security/jwt-security-and-pitfalls", why: "Learn the signature and header pitfalls inside JWTs." },
    { path: "/security/sessions", why: "Protect the local session cookie created after OIDC login." },
  ],
};
