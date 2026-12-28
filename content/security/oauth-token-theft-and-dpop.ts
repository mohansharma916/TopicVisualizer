import type { BuildSteps, Exchange, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { http, tcpPacket } from "../packets";

const NODES: Record<string, Place> = {
  client: [-10.5, 2],
  thief: [-10.5, 8],
  auth: [-1, 1.5],
  api: [8.5, 4.5],
};

const LINKS: LinkSpec[] = [
  ["client", "auth"],
  ["client", "api"],
  ["thief", "api"],
  ["auth", "api", { dashed: true, tone: "done" }],
];

const CLIENT_IP = "198.51.100.14";
const THIEF_IP = "198.51.100.99";
const AUTH_IP = "203.0.113.20";
const API_IP = "203.0.113.40";

function makePacket(
  id: number,
  from: keyof typeof NODES,
  to: keyof typeof NODES,
  at: number,
  short: string,
  first: string,
  headers: Record<string, string>,
  body = "",
  lost = false,
): Packet {
  const ipOf: Record<string, string> = { client: CLIENT_IP, thief: THIEF_IP, auth: AUTH_IP, api: API_IP };
  const layers = tcpPacket(
    { from: ipOf[from], to: ipOf[to], fromPort: 54000 + id, toPort: 443, id },
    { seq: 3000 + id * 100, ack: 9000 + id * 50, flags: ["PSH", "ACK"] },
    [http(first, headers, body)],
  );
  return { from, to, at, short, info: first.replace(" HTTP/1.1", "").replace("HTTP/1.1 ", ""), layers, ...(lost ? { lost: true } : {}) };
}

const exchange: Exchange = {
  hosts: [
    { id: "client", name: "SPA / Mobile App" },
    { id: "thief", name: "Token Thief" },
    { id: "auth", name: "Auth Server" },
    { id: "api", name: "Resource API" },
  ],
  packets: [
    makePacket(
      1,
      "client",
      "auth",
      0,
      "TOKN",
      "POST /token HTTP/1.1",
      { Host: "auth.example", DPoP: "eyJ0eXAiOiJkcG9wK2p3dCJ9.htm=POST;htu=/token;jti=a1" },
      "grant_type=authorization_code&code=abc",
    ),
    makePacket(
      2,
      "auth",
      "client",
      35,
      "200",
      "HTTP/1.1 200 OK",
      { "Content-Type": "application/json" },
      '{"access_token":"at_9f","token_type":"DPoP","cnf":{"jkt":"thumb_k1"}}',
    ),
    makePacket(
      3,
      "client",
      "api",
      70,
      "DPoP",
      "GET /balance HTTP/1.1",
      {
        Host: "api.example",
        Authorization: "DPoP at_9f",
        DPoP: "eyJ0eXAiOiJkcG9wK2p3dCJ9.htm=GET;htu=/balance;ath=H(at_9f);jti=b2",
      },
    ),
    makePacket(4, "api", "client", 100, "200", "HTTP/1.1 200 OK", { "Content-Type": "application/json" }, '{"balance":4200}'),
    makePacket(
      5,
      "thief",
      "api",
      130,
      "REPY",
      "GET /balance HTTP/1.1",
      { Host: "api.example", Authorization: "DPoP at_9f" },
      "",
    ),
    makePacket(
      6,
      "api",
      "thief",
      155,
      "401",
      "HTTP/1.1 401 Unauthorized",
      { "WWW-Authenticate": 'DPoP error="invalid_dpop_proof"' },
    ),
  ],
};

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutThief?: boolean;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], withoutThief = false, pkt, pkt2, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: NODES.client, name: "SPA / Mobile App", tone: toneOf("client"), pulse: pulse.includes("client") },
    ...(withoutThief
      ? []
      : [{ id: "thief", piece: "phone" as const, place: NODES.thief, name: "Token Thief", tone: toneOf("thief", true), pulse: pulse.includes("thief") }]),
    { id: "auth", piece: "gate", place: NODES.auth, name: "Auth Server", tone: toneOf("auth"), pulse: pulse.includes("auth") },
    { id: "api", piece: "database", place: NODES.api, name: "Resource API", tone: toneOf("api"), pulse: pulse.includes("api") },
  ];

  const links = withoutThief ? LINKS.filter(([a, b]) => a !== "thief" && b !== "thief") : LINKS;

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, size: 0.72 })] : []),
    ...(stack ? headerStack("dpop", [-6.2, 11.5], stack) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Bearer tokens act like cash",
    text: "Standard OAuth Bearer tokens authorize anyone who possesses the string. If XSS, a compromised browser extension, or debug logs leak the token, a thief replays it straight to the API.",
    scene: draw({
      red: ["api"],
      pulse: ["thief"],
      pkt: { id: "br0", host: "api", from: "thief", text: "Bearer at_9f!", tone: "active" },
      stack: [
        { label: "GET /balance", tone: "base", height: 0.42 },
        { label: "Auth: Bearer at_9f", tone: "active", height: 0.58 },
        { label: "No Key Check -> 200 OK", tone: "active", height: 0.58 },
      ],
    }),
    counters: counters({ Type: "Bearer", Thief: "200 OK (Cash)" }),
    sent: 0,
  },
  {
    title: "Why PKCE alone cannot stop token theft",
    text: "PKCE protects the authorization code exchange at /token, not the access token afterward. Once issued as a plain Bearer token, anyone who captures it later spends it freely.",
    callout: { kind: "watch-out", text: "PKCE binds the login code; DPoP (RFC 9449) binds the resulting access and refresh tokens." },
    scene: draw({
      red: ["api"],
      pkt: { id: "pk0", host: "api", from: "thief", text: "Post-PKCE theft", tone: "active" },
      stack: [
        { label: "PKCE: Code Safe", tone: "done", height: 0.42 },
        { label: "Access Token Leaked", tone: "active", height: 0.58 },
        { label: "Replay Succeeds", tone: "active", height: 0.58 },
      ],
    }),
    counters: counters({ PKCE: " Protects /token", "After issue": "Still Bearer" }),
    sent: 0,
  },
  {
    title: "Client creates a non-exportable keypair",
    text: "Under DPoP, the app generates an asymmetric ES256 keypair inside WebCrypto or a mobile secure enclave. Because the private key is marked non-extractable, JavaScript or log scrapers cannot steal it.",
    scene: draw({
      withoutThief: true,
      green: ["client"],
      stack: [
        { label: "Pub Key: jwk_k1", tone: "done", height: 0.42 },
        { label: "Priv Key: Enclave", tone: "done", height: 0.56 },
        { label: "extractable: false", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Alg: "ES256 (P-256)", "Private key": "Never leaves client" }),
    sent: 0,
    lines: [0],
  },
  {
    title: "Binding cnf.jkt at the Auth Server",
    text: "On POST /token, the client attaches a signed DPoP proof JWT containing its public jwk. The Auth Server hashes that key into cnf.jkt inside the issued access token.",
    callout: { kind: "idea", text: "cnf.jkt turns an anonymous bearer string into a token stamped with the client's public key fingerprint." },
    scene: draw({
      withoutThief: true,
      green: ["client", "auth"],
      pkt: { id: "bn1", host: "auth", from: "client", text: "DPoP(jwk_k1)", tone: "done" },
      pkt2: { id: "bn2", host: "client", from: "auth", text: "cnf.jkt=k1", tone: "done" },
      stack: [
        { label: "DPoP Hdr: jwk_k1", tone: "done", height: 0.42 },
        { label: "Token cnf.jkt: thumb_k1", tone: "done", height: 0.58 },
        { label: "Type: DPoP", tone: "done", height: 0.42 },
      ],
    }),
    counters: counters({ token_type: "DPoP", "cnf.jkt": "SHA256(jwk)" }),
    sent: 2,
    field: "Body",
    lines: [1, 2],
  },
  {
    title: "Signing each API call with htm, htu, ath",
    text: "For every API request, the client signs a fresh dpop+jwt proof header covering HTTP method (htm), URL (htu), access-token SHA-256 hash (ath), iat, and unique jti.",
    scene: draw({
      withoutThief: true,
      green: ["client", "api"],
      pkt: { id: "ap1", host: "api", from: "client", text: "Auth + DPoP", tone: "done" },
      stack: [
        { label: "Auth: DPoP at_9f", tone: "done", height: 0.42 },
        { label: "htm: GET | htu: /bal", tone: "done", height: 0.56 },
        { label: "ath: H(at_9f) | jti", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "Bound to": "GET /balance", "Token hash": "ath = H(at)" }),
    sent: 3,
    field: "Authorization",
    lines: [3],
  },
  {
    title: "Resource API verifies proof and binding",
    text: "The API validates the access token, verifies the DPoP proof signature with its embedded jwk, checks SHA256(jwk) === cnf.jkt, checks ath === SHA256(at_9f), and confirms htm/htu match the request.",
    scene: draw({
      withoutThief: true,
      green: ["client", "auth", "api"],
      pkt: { id: "ok1", host: "client", from: "api", text: "200 OK", tone: "done" },
      stack: [
        { label: "Sig(jwk): OK", tone: "done", height: 0.42 },
        { label: "H(jwk) == cnf.jkt", tone: "done", height: 0.56 },
        { label: "ath + htu == match", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Proof: "Verified", Result: "200 OK" }),
    sent: 4,
    lines: [4, 5],
  },
  {
    title: "Thief steals the token and hits a wall",
    text: "The attacker exfiltrates at_9f from logs or storage and replays GET /balance. Without the client's hardware-bound private key, they cannot sign a matching DPoP proof—so the API returns 401.",
    scene: draw({
      green: ["auth", "api"],
      pulse: ["thief"],
      pkt: { id: "tf1", host: "api", from: "thief", text: "No PrivKey!", lost: true },
      stack: [
        { label: "Auth: DPoP at_9f", tone: "active", height: 0.42 },
        { label: "Proof: Missing / Wrong Key", tone: "active", height: 0.58 },
        { label: "401 invalid_dpop_proof", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "Stolen token": "Useless", HTTP: "401 Unauthorized" }),
    sent: 6,
    field: "WWW-Authenticate",
    lines: [4, 5],
  },
  {
    title: "Closing proof replay with jti and nonces",
    text: "What if a thief intercepts a live DPoP header from the wire too? Strict htm/htu checks stop cross-endpoint reuse, a short-TTL jti cache stops same-URL replay, and server DPoP-Nonce prevents pre-signed proofs.",
    callout: { kind: "cost", text: "DPoP still cannot stop active XSS executing inside the victim's own browser tab using WebCrypto directly." },
    scene: draw({
      green: ["client", "auth", "api"],
      pkt: { id: "nc1", host: "api", from: "thief", text: "Reused jti!", lost: true },
      stack: [
        { label: "jti: seen -> 401", tone: "done", height: 0.56 },
        { label: "DPoP-Nonce: fresh", tone: "done", height: 0.56 },
        { label: "Pre-signing Blocked", tone: "done", height: 0.42 },
      ],
    }),
    counters: counters({ "jti cache": "Blocks replay", Nonce: "Fresh challenge" }),
    sent: 6,
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Bearer tokens grant access to anyone holding the string. DPoP binds each access token to the client's public key thumbprint (cnf.jkt) and requires a signed per-request proof over htm, htu, ath, and jti.",
    scene: draw({
      green: ["client", "auth", "api"],
      pkt: { id: "fin1", host: "api", from: "client", text: "Sender-Bound", tone: "done" },
    }),
    sent: 6,
  },
];

export const build: BuildSteps = (values) => {
  const method = values.method.trim().toUpperCase();
  if (method !== "GET" && method !== "POST") {
    return { error: "HTTP method must be GET or POST." };
  }
  const mode = values.mode.trim().toLowerCase();
  if (mode !== "bearer" && mode !== "dpop") {
    return { error: "Token mode must be bearer or dpop." };
  }
  const hasKey = values.hasKey.trim().toLowerCase();
  if (hasKey !== "yes" && hasKey !== "no") {
    return { error: "Caller has private key must be yes or no." };
  }

  const keyOk = hasKey === "yes";
  const allowed = mode === "bearer" || keyOk;

  return {
    steps: [
      {
        title: `Caller prepares ${method} /transfer (${mode})`,
        text: mode === "bearer"
          ? `The caller attaches Authorization: Bearer at_9f for ${method} /transfer without any cryptographic proof-of-possession.`
          : keyOk
            ? `The legitimate client signs a DPoP proof (htm=${method}, htu=/transfer, ath=H(at_9f)) using its private key.`
            : `A thief replays stolen token at_9f on ${method} /transfer without the client's private key.`,
        scene: draw({
          withoutThief: keyOk,
          green: keyOk ? ["client"] : [],
          pulse: keyOk ? [] : ["thief"],
          pkt: {
            id: "b0",
            host: "api",
            from: keyOk ? "client" : "thief",
            text: `${method} ${mode}`,
            tone: keyOk ? "done" : "active",
          },
          stack: [
            { label: `${method} /transfer`, tone: "base", height: 0.42 },
            { label: `Mode: ${mode.toUpperCase()}`, tone: mode === "dpop" ? "done" : "active", height: 0.56 },
            { label: `PrivKey: ${hasKey}`, tone: keyOk ? "done" : "active", height: 0.56 },
          ],
        }),
        counters: counters({ Method: method, Mode: mode, "Has key": hasKey }),
        lines: mode === "dpop" ? [3] : [0],
      },
      {
        title: allowed ? "Resource API accepts request (200 OK)" : "Resource API rejects replay (401)",
        text: allowed
          ? mode === "bearer"
            ? "Bearer mode checks only the token string. Even without a private key, a stolen Bearer token succeeds!"
            : "Signature, jwk thumbprint (cnf.jkt), ath, and htm/htu all match. The API serves the request."
          : "DPoP verification fails: the caller has no valid proof signed by the private key matching cnf.jkt. The stolen token is useless.",
        scene: draw({
          withoutThief: keyOk,
          green: allowed && keyOk ? ["client", "api"] : !allowed ? ["api"] : [],
          red: allowed && !keyOk ? ["thief", "api"] : [],
          pkt: {
            id: "b1",
            host: "api",
            from: keyOk ? "client" : "thief",
            text: allowed ? "200 OK" : "401 Denied",
            lost: !allowed,
            tone: allowed ? (keyOk ? "done" : "active") : undefined,
          },
          stack: [
            { label: mode === "dpop" ? "Check cnf.jkt + ath" : "No PoP Check", tone: mode === "dpop" ? "done" : "active", height: 0.56 },
            { label: allowed ? "200 OK" : "401 invalid_dpop_proof", tone: allowed ? (keyOk ? "done" : "active") : "done", height: 0.56 },
          ],
        }),
        counters: counters({ HTTP: allowed ? "200 OK" : "401 Unauthorized", Replay: allowed && !keyOk ? "Pwned!" : "Safe" }),
        lines: mode === "dpop" ? [4, 5] : [],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "oauth-token-theft-and-dpop",
  title: "Sender-Constrained Tokens (DPoP)",
  seoTitle: "DPoP Sender-Constrained OAuth Tokens Explained",
  description:
    "See how OAuth Bearer token theft works and how DPoP binds tokens to a client private key (cnf.jkt) with signed per-request proofs.",
  intro:
    "OAuth Bearer tokens act like cash: anyone who steals the string can replay it. Demonstrating Proof-of-Possession (DPoP, RFC 9449) binds tokens to a client's asymmetric keypair so stolen tokens fail without the private key.",
  code: [
    "pub_jwk, priv_key = generate_es256_enclave()",
    "POST /token + DPoP: sign(htm, htu, jwk)",
    "auth: mint token with cnf.jkt = sha256(jwk)",
    "api_call: attach Auth: DPoP <at> + DPoP: proof",
    "api: verify(proof.sig, jwk) + htm/htu/ath",
    "api: require sha256(proof.jwk) == at.cnf.jkt",
    "api: reject replayed jti and stale DPoP-Nonce",
  ],
  steps,
  exchange,
  input: [
    { name: "method", label: "HTTP method: GET or POST", value: "GET" },
    { name: "mode", label: "Token mode: bearer or dpop", value: "dpop" },
    { name: "hasKey", label: "Caller has private key: yes or no", value: "no" },
  ],
  questions: [
    {
      after: "Binding cnf.jkt at the Auth Server",
      ask: "What does the cnf.jkt claim inside a DPoP-bound access token store?",
      options: [
        "The user's plaintext password hash",
        "The SHA-256 thumbprint of the client's public JWK",
        "The client's private signing key",
      ],
      answer: 1,
      why: "cnf.jkt records the JWK thumbprint of the client's public key so the Resource API can verify future DPoP proofs against it.",
    },
    {
      after: "Resource API verifies proof and binding",
      ask: "Why does the DPoP proof JWT include the ath (access token hash) claim on API calls?",
      options: [
        "To bind that proof specifically to the presented access token",
        "To compress the Authorization header",
        "To let the Auth Server decrypt the API response",
      ],
      answer: 0,
      why: "ath = base64url(SHA-256(access_token)) prevents a captured DPoP proof from being paired with a different access token.",
    },
  ],
  notes: [
    {
      title: "DPoP vs mTLS sender-constraining",
      paragraphs: [
        "Mutual TLS (RFC 8705) binds tokens to a client X.509 certificate at the transport layer, which works well for backend services but is hard for browser SPAs.",
        "DPoP (RFC 9449) operates at the HTTP application layer using WebCrypto or mobile enclaves, surviving TLS-terminating reverse proxies intact.",
      ],
    },
    {
      title: "Required DPoP proof checks on the API",
      list: [
        "Verify typ === 'dpop+jwt', asymmetric algorithm (e.g. ES256), and signature against the header's embedded public jwk.",
        "Match htm (HTTP method) and htu (scheme + host + path, without query/fragment) to the incoming request.",
        "Verify SHA-256(jwk) === token.cnf.jkt, ath === SHA-256(access_token), fresh iat/DPoP-Nonce, and unseen jti.",
      ],
    },
    {
      title: "What DPoP does not stop",
      paragraphs: [
        "If an attacker runs persistent JavaScript (XSS) inside your origin, they can ask the browser's WebCrypto key to sign fresh proofs on their behalf—pair DPoP with strict CSP.",
      ],
    },
  ],
  keywords: [
    "DPoP",
    "RFC 9449",
    "sender-constrained tokens",
    "oauth token theft",
    "cnf.jkt",
    "proof of possession",
  ],
  related: [
    { path: "/security/oauth2-authorization-code", why: "Understand PKCE for code exchange before DPoP protects the issued token." },
    { path: "/security/jwt-security-and-pitfalls", why: "Review JWT signature and algorithm verification pitfalls that apply to DPoP proofs too." },
    { path: "/security/cross-site-scripting", why: "See why stopping XSS remains essential even with non-extractable WebCrypto keys." },
  ],
};
