import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  client: [-10.5, 2],
  attacker: [-10.5, 6.5],
  api: [0, 4.2],
  jwks: [10, 4.2],
};

const LINKS: LinkSpec[] = [
  ["client", "api"],
  ["attacker", "api"],
  ["api", "jwks", { dashed: true, tone: "done" }],
];

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], pkt, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: NODES.client, name: "Client", tone: toneOf("client") },
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "api", piece: "server", place: NODES.api, name: "API Verifier", tone: toneOf("api"), pulse: pulse.includes("api") },
    { id: "jwks", piece: "database", place: NODES.jwks, name: "JWKS / Keys", tone: toneOf("jwks"), pulse: pulse.includes("jwks") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(stack ? headerStack("jwt", [-6.2, 11.5], stack) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Anatomy of a JSON Web Token",
    text: "A JWT joins three Base64URL segments with dots: Header (alg, kid), Payload (sub, role, exp), and Signature. Base64URL is encoding, not encryption—anyone can decode and rewrite the first two parts.",
    scene: draw({
      green: ["client", "api"],
      pkt: { id: "jwt0", host: "api", from: "client", text: "RS256 JWT", tone: "done" },
      stack: [
        { label: "Header: alg=RS256", tone: "done", height: 0.48 },
        { label: "Payload: sub=ann", tone: "base", height: 0.48 },
        { label: "Signature (RSA)", tone: "done", height: 0.48 },
      ],
    }),
    counters: counters({ Encoding: "Base64URL", Confidentiality: "None (unless JWE)" }),
  },
  {
    title: "Attack 1: The alg=none signature bypass",
    text: "An attacker decodes their token, edits role to admin, sets header alg to none, and drops the signature bytes while keeping the trailing dot. No private key is needed at all.",
    scene: draw({
      pulse: ["attacker"],
      pkt: { id: "none1", host: "api", from: "attacker", text: "alg=none", tone: "active" },
      stack: [
        { label: "Header: alg=none", tone: "active", height: 0.62 },
        { label: "Payload: role=admin", tone: "active", height: 0.56 },
        { label: "Signature: (empty)", tone: "muted", height: 0.2 },
      ],
    }),
    counters: counters({ Header: "alg: none", Signature: "Stripped" }),
  },
  {
    title: "Why naive libraries accept alg=none",
    text: "If the server trusts the token's own alg field or calls jwt.decode() instead of jwt.verify(), alg=none bypasses cryptographic verification completely and logs the attacker in as admin.",
    callout: { kind: "watch-out", text: "Case variants like NoNe or NONE also slipped past naive string checks in older JWT libraries." },
    scene: draw({
      red: ["api"],
      pulse: ["api"],
      pkt: { id: "none2", host: "api", from: "attacker", text: "role=admin!", tone: "active" },
      stack: [
        { label: "verify(tok) -> skip sig", tone: "active", height: 0.62 },
        { label: "Trusted role=admin", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ Result: "Admin takeover", Cause: "Header alg trusted" }),
    lines: [0, 1],
  },
  {
    title: "Attack 2: HS256 vs RS256 key confusion",
    text: "Suppose the server signs tokens with an RSA private key (RS256) and publishes the RSA public key. The attacker flips alg to HS256 and computes an HMAC using that public key as the shared secret.",
    scene: draw({
      pulse: ["attacker"],
      pkt: { id: "conf1", host: "api", from: "attacker", text: "alg=HS256", tone: "active" },
      stack: [
        { label: "Header: alg=HS256", tone: "active", height: 0.62 },
        { label: "Payload: role=admin", tone: "active", height: 0.56 },
        { label: "HMAC(rsaPublicKey)", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ Expected: "RS256 (RSA)", Forged: "HS256 (HMAC)" }),
  },
  {
    title: "What breaks in key confusion",
    text: "Vulnerable verifiers pass one generic key parameter into verify(token, publicKey). Seeing alg=HS256, the library treats publicKey bytes as an HMAC secret—which matches the attacker's forged MAC!",
    scene: draw({
      red: ["api"],
      pulse: ["api"],
      pkt: { id: "conf2", host: "api", from: "attacker", text: "HMAC matches!", tone: "active" },
      stack: [
        { label: "alg=HS256", tone: "active", height: 0.56 },
        { label: "key = rsaPublicKey", tone: "active", height: 0.56 },
        { label: "HMAC == Forged: TRUE", tone: "active", height: 0.62 },
      ],
    }),
    counters: counters({ "HMAC Check": "Passes!", Bug: "Asymmetric/HMAC mixup" }),
    lines: [0, 1],
  },
  {
    title: "Attack 3: kid header path traversal",
    text: "The header kid (Key ID) tells the server which key to load. Sending kid: ../../dev/null tricks a filesystem loader into reading zero bytes, letting the attacker sign HS256 tokens with an empty secret.",
    scene: draw({
      red: ["api"],
      pulse: ["jwks"],
      pkt: { id: "kid1", host: "jwks", from: "api", text: "../../dev/null", tone: "active" },
      stack: [
        { label: "kid: ../../dev/null", tone: "active", height: 0.62 },
        { label: "Loaded Secret: \"\"", tone: "active", height: 0.56 },
        { label: "HMAC(\"\") Verified", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ "kid lookup": "Filesystem traversal", Secret: "Empty string" }),
    lines: [2],
  },
  {
    title: "Fix: Pin algorithms and validate kid",
    text: "Never let the token header select the algorithm or file path. Enforce a server-side allowlist like algorithms: [\"RS256\"] and resolve kid strictly against a static in-memory JWKS key map.",
    callout: { kind: "idea", text: "The verifier decides the algorithm and key type; the JWT header only names which pinned key ID to fetch." },
    scene: draw({
      green: ["api", "jwks"],
      pkt: { id: "fix1", host: "api", from: "attacker", text: "HS256 blocked", lost: true },
      stack: [
        { label: "allow=[RS256]", tone: "done", height: 0.56 },
        { label: "kid in JWKS map", tone: "done", height: 0.56 },
        { label: "RSA Public Key Only", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Allowlist: "RS256 only", "kid lookup": "JWKS allowlist" }),
    lines: [0, 1, 2, 3],
  },
  {
    title: "Short exp, clock skew, and revocation",
    text: "Because stateless JWTs remain valid until exp even after logout, keep access token exp short (5–15 min) and validate exp, nbf, iss, and aud with small clock skew (<= 60s). Use short-lived tokens plus revocable refresh tokens.",
    callout: { kind: "cost", text: "Adding a Redis jti revocation list restores instant logout, trading away pure statelessness." },
    scene: draw({
      green: ["client", "api", "jwks"],
      pkt: { id: "exp1", host: "api", from: "client", text: "exp +10m", tone: "done" },
      stack: [
        { label: "exp <= 15m", tone: "done", height: 0.56 },
        { label: "iss + aud checked", tone: "done", height: 0.56 },
        { label: "jti revocable", tone: "done", height: 0.42 },
      ],
    }),
    counters: counters({ "Access exp": "5-15 min", "Skew leeway": "<= 60s" }),
    lines: [4, 5, 6],
  },
  {
    title: "The whole idea",
    text: "Treat JWT headers as untrusted input. Pin one asymmetric algorithm allowlist on the server, map kid strictly to known JWKS keys, and enforce short exp plus iss and aud checks.",
    scene: draw({
      green: ["client", "api", "jwks"],
      pkt: { id: "ok", host: "api", from: "client", text: "Verified", tone: "done" },
      stack: [
        { label: "Pin alg=[RS256]", tone: "done", height: 0.56 },
        { label: "Safe kid Map", tone: "done", height: 0.56 },
        { label: "Verify RSA Sig", tone: "done", height: 0.56 },
        { label: "Short exp + aud", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Status: "Hardened", Attacks: "Blocked" }),
  },
];

export const build: BuildSteps = (values) => {
  const alg = values.alg.trim();
  const kid = values.kid.trim();
  const ttl = readNumber(values.ttl, "Token age in minutes", 0, 120);
  if (!alg || !kid) return { error: "Enter values for alg and kid." };
  if (typeof ttl === "string") return { error: ttl };

  const algOk = alg === "RS256";
  const kidOk = kid === "key-1" || kid === "key-2";
  const ttlOk = ttl <= 15;
  const accepted = algOk && kidOk && ttlOk;

  return {
    steps: [
      {
        title: algOk ? "alg=RS256 matches server allowlist" : `Rejected untrusted alg=${alg}`,
        text: algOk
          ? "Header declares RS256, matching the server's pinned asymmetric allowlist. Key confusion and alg=none attacks are prevented."
          : `Server strictly allows ["RS256"]. Header alg "${alg}" is rejected before touching any key or signature check.`,
        scene: draw({
          green: algOk ? ["api"] : ["api"],
          red: algOk ? [] : ["attacker"],
          pkt: { id: "b1", host: "api", from: algOk ? "client" : "attacker", text: `alg=${alg.slice(0, 6)}`, tone: algOk ? "done" : "active", lost: !algOk },
          stack: [
            { label: `Header alg: ${alg.slice(0, 8)}`, tone: algOk ? "done" : "active", height: 0.56 },
            { label: "Allowlist: [RS256]", tone: "done", height: 0.42 },
            { label: algOk ? "Alg PASS" : "Alg REJECT", tone: algOk ? "done" : "active", height: 0.62 },
          ],
        }),
        counters: counters({ Allowlist: "RS256", Result: algOk ? "PASS" : "FAIL" }),
        lines: [0, 1],
      },
      {
        title: kidOk ? `kid=${kid} mapped in JWKS` : `Blocked unsafe kid=${kid}`,
        text: kidOk
          ? `Server looks up "${kid}" in its static JWKS map (no filesystem path join) and verifies the RSA signature.`
          : `Header kid "${kid}" is not in the static JWKS key map. Path traversal and arbitrary file key loading fail immediately.`,
        scene: draw({
          green: kidOk && algOk ? ["api", "jwks"] : ["api"],
          pkt: { id: "b2", host: "jwks", from: "api", text: kid.slice(0, 12), tone: kidOk ? "done" : "active", lost: !kidOk },
          stack: [
            { label: `kid: ${kid.slice(0, 12)}`, tone: kidOk ? "done" : "active", height: 0.56 },
            { label: kidOk ? "JWKS Key Found" : "Not in JWKS Map", tone: kidOk ? "done" : "active", height: 0.62 },
          ],
        }),
        counters: counters({ "kid Lookup": kidOk ? "JWKS Hit" : "Blocked" }),
        lines: [2, 3],
      },
      {
        title: accepted ? "Short exp valid: request allowed" : "Token rejected by verifier",
        text: accepted
          ? `Token age (${ttl}m) is within the 15-minute window, signature is verified with RS256, and claims are trusted.`
          : `Verifier rejects the token (${!algOk ? "bad alg" : !kidOk ? "bad kid" : `expired: ${ttl}m > 15m`}), denying forged or stale access.`,
        scene: draw({
          green: accepted ? ["client", "api", "jwks"] : ["api"],
          pkt: { id: "b3", host: "api", from: accepted ? "client" : "attacker", text: accepted ? "200 OK" : "401 Deny", tone: accepted ? "done" : "active", lost: !accepted },
          stack: [
            { label: `alg: ${algOk ? "OK" : "FAIL"}`, tone: algOk ? "done" : "active", height: 0.48 },
            { label: `kid: ${kidOk ? "OK" : "FAIL"}`, tone: kidOk ? "done" : "active", height: 0.48 },
            { label: `age ${ttl}m: ${ttlOk ? "OK" : "EXP"}`, tone: ttlOk ? "done" : "active", height: 0.56 },
          ],
        }),
        counters: counters({ Decision: accepted ? "ALLOW" : "401 DENY", "Token age": `${ttl}m` }),
        lines: [4, 5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "jwt-security-and-pitfalls",
  title: "JWT Security: Signatures & Claims",
  seoTitle: "JWT Security: alg=none, Key Confusion, kid & Claims",
  description:
    "Explore real JWT vulnerabilities—alg=none bypasses, RS256/HS256 key confusion, and kid traversal—and learn how allowlists and short exp stop them.",
  intro:
    "JSON Web Tokens let services verify claims statelessly, but trusting fields inside an unverified JWT header opens critical bypasses. Secure verifiers enforce strict algorithm allowlists, static JWKS lookups, and short token lifetimes.",
  code: [
    "const ALLOWED_ALGS = ['RS256']",
    "hdr = parseHeader(tok); require ALLOWED_ALGS",
    "key = JWKS_MAP.get(header.kid); require key",
    "claims = verifyAsymmetric(token, key, 'RS256')",
    "require claims.iss === ISS && claims.aud === AUD",
    "require claims.exp > now() && ttl <= 15m",
    "require !revokedJti.has(claims.jti)",
  ],
  steps,
  input: [
    { name: "alg", label: "Header alg (RS256, HS256, or none)", value: "HS256" },
    { name: "kid", label: "Header kid (key-1 or ../../dev/null)", value: "key-1" },
    { name: "ttl", label: "Token age in minutes (0 to 120)", value: "5" },
  ],
  questions: [
    {
      after: "What breaks in key confusion",
      ask: "How does an RS256-to-HS256 key confusion attack succeed against a vulnerable JWT library?",
      options: [
        "The attacker cracks the server's private RSA key",
        "The attacker signs an HS256 HMAC using the server's public RSA key, and the server passes that public key to HMAC verification",
        "Base64URL strips the signature automatically",
      ],
      answer: 1,
      why: "Because the server's RSA public key is meant to be public, passing it as the secret into an HMAC verifier lets anyone forge matching MACs.",
    },
    {
      after: "Attack 3: kid header path traversal",
      ask: "Why is passing header.kid directly into a filesystem read path dangerous?",
      options: [
        "An attacker can point kid at a predictable file like /dev/null and forge an HS256 signature with an empty key",
        "It makes the JWT payload encrypted",
        "It increases the token's exp timestamp",
      ],
      answer: 0,
      why: "If kid traverses to a known or empty file, the attacker knows the exact bytes loaded as the verification key.",
    },
    {
      after: "Fix: Pin algorithms and validate kid",
      ask: "Which verifier change prevents both alg=none and HS256/RS256 key confusion?",
      options: [
        "Check that the signature segment is non-empty",
        "Enforce a server-side algorithm allowlist such as ['RS256'] and ignore client-supplied alg choices",
        "Encrypt the JWT header with Base64",
      ],
      answer: 1,
      why: "Pinning an explicit asymmetric algorithm allowlist on the server ensures neither none nor HS256 is ever accepted.",
    },
  ],
  notes: [
    {
      title: "Classic JWT implementation traps",
      list: [
        "alg=none: skipping signature checks when the header claims no algorithm is used.",
        "Algorithm confusion: accepting HS256 when the configured key is an RSA/ECDSA public key.",
        "kid / jku / x5u injection: fetching verification keys from attacker-controlled URLs or traversal paths.",
      ],
    },
    {
      title: "Token storage and lifetime tradeoffs",
      list: [
        "Keep access JWT lifetimes short (5–15 minutes) since stateless JWTs cannot be cancelled before exp without a blocklist.",
        "Store browser tokens in HttpOnly, Secure, SameSite cookies rather than localStorage to reduce XSS theft.",
        "Remember JWS is signed, not encrypted: never put passwords, PII, or secrets in unencrypted payloads.",
      ],
    },
    {
      title: "Hardened verification order",
      paragraphs: [
        "Always parse the header solely to check against a hardcoded algorithm allowlist and look up a key ID in a trusted local JWKS cache. Reject any unknown jku/x5u remote URLs, then verify the signature before trusting a single payload claim.",
      ],
    },
  ],
  keywords: ["JWT", "JSON Web Token", "alg none", "key confusion", "kid traversal", "JWKS", "exp claim"],
  related: [
    { path: "/security/oidc-identity-tokens", why: "See how OIDC uses JWT id_tokens and checks aud, iss, and nonce." },
    { path: "/security/digital-signatures", why: "Understand the asymmetric signatures behind RS256 and ES256." },
    { path: "/security/sessions", why: "Compare stateless JWTs with revocable server-side sessions." },
  ],
};
