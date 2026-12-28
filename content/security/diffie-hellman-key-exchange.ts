import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { note, ringStack, theatre, wordRow } from "../security";

const P = 23;
const G = 5;

function modPow(base: number, exp: number, mod = P): number {
  let res = 1;
  for (let i = 0; i < exp; i++) res = (res * base) % mod;
  return res;
}

const draw = theatre(
  {
    alice: { piece: "phone", place: [-9, 2.5], name: "Alice" },
    wire: { piece: "router", place: [0, 2.5], name: "public wire" },
    bob: { piece: "server", place: [9, 2.5], name: "Bob" },
    eve: { piece: "phone", place: [0, 6.2], name: "eavesdropper", bad: true },
  },
  [
    ["alice", "wire"],
    ["wire", "bob"],
    ["wire", "eve"],
  ],
);

type RowSpec = { id: string; label: string; cells: { text: string; tone?: Tone }[] };

function dhRows(rows: RowSpec[]): Entity[] {
  return rows.flatMap((r, idx) => {
    const y = 11.5 + idx * 1.5;
    return [
      { kind: "label", id: `lbl-${r.id}`, at: [-6.8, y + 0.4], text: r.label },
      ...wordRow(r.id, [-4.2, y], r.cells),
    ];
  });
}

const A_SEC = 6;
const B_SEC = 15;
const A_PUB = modPow(G, A_SEC); // 8
const B_PUB = modPow(G, B_SEC); // 19
const SHARED = modPow(B_PUB, A_SEC); // 2

const steps: Step[] = [
  {
    title: "How to share a secret in public",
    text: "Alice and Bob need a symmetric session key, but Eve taps every packet on the wire. Sending an AES key directly hands it straight to Eve.",
    scene: draw({
      red: ["wire"],
      pulse: ["eve"],
      props: [
        ...dhRows([{ id: "prob", label: "Wire", cells: [{ text: "Raw Key?", tone: "active" }, { text: "Eve reads it!", tone: "active" }] }]),
        note("raw", [2.6, 5.6], "AES key stolen", { host: "eve", from: "wire", tone: "active" }),
      ],
    }),
    counters: counters({ Wire: "Untrusted", Goal: "Shared secret" }),
  },
  {
    title: "Paint mixing: one-way combination",
    text: `Both agree publicly on base paint Yellow (g=${G}, p=${P}). Alice mixes secret Red (a=${A_SEC}) to make Orange (${A_PUB}). Bob mixes secret Blue (b=${B_SEC}) to make Teal (${B_PUB}).`,
    callout: { kind: "idea", text: "Mixing paint is easy; un-mixing a final color back into its ingredients is hard." },
    scene: draw({
      without: ["eve"],
      green: ["alice", "bob"],
      props: dhRows([
        { id: "alice-m", label: "Alice", cells: [{ text: `g=${G}`, tone: "base" }, { text: `sec=${A_SEC}`, tone: "active" }, { text: `pub=${A_PUB}`, tone: "done" }] },
        { id: "bob-m", label: "Bob", cells: [{ text: `g=${G}`, tone: "base" }, { text: `sec=${B_SEC}`, tone: "active" }, { text: `pub=${B_PUB}`, tone: "done" }] },
      ]),
    }),
    counters: counters({ "Public g,p": `${G}, ${P}`, "Alice mix": A_PUB, "Bob mix": B_PUB }),
    lines: [0, 1],
  },
  {
    title: "Swapping public halves over the wire",
    text: `Alice sends A=${A_PUB} and Bob sends B=${B_PUB} in the open. Eve captures g=${G}, p=${P}, A=${A_PUB}, and B=${B_PUB}—yet mixing A and B together does not give the secret!`,
    scene: draw({
      pulse: ["eve"],
      props: [
        ...dhRows([
          { id: "wire-v", label: "Public", cells: [{ text: `g=${G}` }, { text: `p=${P}` }, { text: `A=${A_PUB}`, tone: "done" }, { text: `B=${B_PUB}`, tone: "done" }] },
        ]),
        note("to-bob", [4.5, 3.6], `A = ${A_PUB}`, { host: "bob", from: "alice", tone: "done" }),
        note("to-alice", [-4.5, 3.6], `B = ${B_PUB}`, { host: "alice", from: "bob", tone: "done" }),
        note("eve-see", [2.6, 5.6], `A=${A_PUB}, B=${B_PUB}`, { host: "eve", from: "wire", tone: "active" }),
      ],
    }),
    counters: counters({ "Eve sees": `${G}, ${P}, ${A_PUB}, ${B_PUB}`, "Eve knows": "Neither secret" }),
    lines: [1, 2],
  },
  {
    title: "Both compute the exact same secret",
    text: `Alice mixes her secret ${A_SEC} with Bob's ${B_PUB}: ${B_PUB}^${A_SEC} mod ${P} = ${SHARED}. Bob mixes ${B_SEC} with Alice's ${A_PUB}: ${A_PUB}^${B_SEC} mod ${P} = ${SHARED}. Both reach g^(ab) mod p = ${SHARED}!`,
    scene: draw({
      green: ["alice", "bob"],
      tunnels: [
        ["alice", "wire"],
        ["wire", "bob"],
      ],
      props: dhRows([
        { id: "alice-k", label: "Alice", cells: [{ text: `${B_PUB}^${A_SEC} mod ${P}`, tone: "done" }, { text: `Key = ${SHARED}`, tone: "done" }] },
        { id: "bob-k", label: "Bob", cells: [{ text: `${A_PUB}^${B_SEC} mod ${P}`, tone: "done" }, { text: `Key = ${SHARED}`, tone: "done" }] },
      ]),
    }),
    counters: counters({ "Alice key": SHARED, "Bob key": SHARED, Match: "Identical" }),
    lines: [3, 4],
  },
  {
    title: "Why Eve is stuck: discrete logarithms",
    text: `With tiny p=${P}, Eve could test 2..21 quickly. With a 2048-bit prime—or 256-bit elliptic curve—reversing g^a mod p (the Discrete Logarithm Problem) takes longer than Earth's lifetime.`,
    scene: draw({
      pulse: ["eve"],
      props: [
        ...dhRows([
          { id: "eve-try", label: "Eve", cells: [{ text: "5^? = 8 mod p", tone: "active" }, { text: "2^128 steps!", tone: "active" }] },
        ]),
        note("stuck", [2.6, 5.6], "Infeasible!", { host: "eve", from: "wire", tone: "active" }),
      ],
    }),
    counters: counters({ "Toy p": 23, "Real DH": "2048+ bits", "X25519": "256 bits" }),
    lines: [2],
  },
  {
    title: "ECDHE: smaller keys, faster handshakes",
    text: "Elliptic-Curve Diffie-Hellman Ephemeral (ECDHE) swaps huge modular powers for point multiplication a·G on Curve25519. 32-byte public keys reach 128-bit security in microseconds.",
    callout: { kind: "idea", text: "X25519 also runs in constant time, preventing cache-timing attacks." },
    scene: draw({
      without: ["eve"],
      green: ["alice", "bob"],
      tunnels: [
        ["alice", "wire"],
        ["wire", "bob"],
      ],
      props: dhRows([
        { id: "ec", label: "X25519", cells: [{ text: "a·G (32B)", tone: "done" }, { text: "b·G (32B)", tone: "done" }, { text: "ab·G -> HKDF", tone: "done" }] },
      ]),
    }),
    counters: counters({ Curve: "X25519", "Pub key": "32 bytes", Security: "128-bit" }),
    lines: [5, 6],
  },
  {
    title: "Ephemeral keys give forward secrecy",
    text: "If a server reuses one static DH key for years, Eve records ciphertext today and decrypts it later if that key leaks. Ephemeral ECDHE generates fresh keys per session and deletes them.",
    scene: draw({
      green: ["alice", "bob"],
      props: [
        ...ringStack("fs", [-4.6, 11.5], [
          { label: "New a,b / conn", tone: "done" },
          { label: "HKDF -> AES Key", tone: "done" },
          { label: "Zeroize a,b", tone: "active", pulse: true },
          { label: "Past logs safe", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Static DH": "No forward secrecy", ECDHE: "Forward secret" }),
    lines: [5, 7],
  },
  {
    title: "Passive safety needs active signatures",
    text: "Unauthenticated DH stops passive listeners, NOT an active Man-in-the-Middle who replaces A and B with their own keys. Always sign the ECDHE public shares with a certificate (ECDSA/Ed25519).",
    callout: { kind: "watch-out", text: "DH creates confidentiality; signatures prove who you mixed keys with." },
    scene: draw({
      red: ["wire"],
      pulse: ["eve"],
      props: [
        ...dhRows([
          { id: "mitm", label: "Defense", cells: [{ text: "X25519 Share", tone: "done" }, { text: "+ Cert Sig", tone: "done" }, { text: "MitM Blocked", tone: "done" }] },
        ]),
        note("mitm-blk", [2.6, 5.6], "Sig invalid!", { host: "eve", from: "wire", tone: "active" }),
      ],
    }),
    counters: counters({ "Passive tap": "Blocked by ECDHE", "Active MitM": "Blocked by Sig" }),
    lines: [8],
  },
  {
    title: "The whole idea",
    text: "Diffie-Hellman lets two strangers derive the same secret across a tapped wire using one-way math. Pair ephemeral ECDHE (X25519 + HKDF) with signed certificates for authenticated, forward-secret sessions.",
    scene: draw({
      without: ["eve"],
      green: ["alice", "bob"],
      tunnels: [
        ["alice", "wire"],
        ["wire", "bob"],
      ],
      props: dhRows([
        { id: "done", label: "TLS 1.3", cells: [{ text: "ECDHE", tone: "done" }, { text: "Cert Sig", tone: "done" }, { text: "HKDF", tone: "done" }, { text: "AEAD", tone: "done" }] },
      ]),
    }),
    lines: [5, 6, 7, 8],
  },
];

export const build: BuildSteps = (values) => {
  const a = readNumber(values.alice, "Alice's secret", 2, 21);
  if (typeof a === "string") return { error: a };
  const b = readNumber(values.bob, "Bob's secret", 2, 21);
  if (typeof b === "string") return { error: b };

  const aPub = modPow(G, a);
  const bPub = modPow(G, b);
  const sharedA = modPow(bPub, a);
  const sharedB = modPow(aPub, b);

  return {
    steps: [
      {
        title: `Swap halves: A=${aPub}, B=${bPub}`,
        text: `With public g=${G}, p=${P}: Alice sends ${G}^${a} mod ${P} = ${aPub}, and Bob sends ${G}^${b} mod ${P} = ${bPub}. Eve sees both numbers on the wire.`,
        scene: draw({
          props: [
            ...dhRows([
              { id: "pub", label: "Wire", cells: [{ text: `g=${G}` }, { text: `p=${P}` }, { text: `A=${aPub}`, tone: "done" }, { text: `B=${bPub}`, tone: "done" }] },
            ]),
            note("a-send", [4.5, 3.6], `A=${aPub}`, { host: "bob", from: "alice", tone: "done" }),
            note("b-send", [-4.5, 3.6], `B=${bPub}`, { host: "alice", from: "bob", tone: "done" }),
          ],
        }),
        counters: counters({ "Alice sends": aPub, "Bob sends": bPub }),
        lines: [0, 1, 2],
      },
      {
        title: `Both arrive at shared key ${sharedA}`,
        text: `Alice computes ${bPub}^${a} mod ${P} = ${sharedA}. Bob computes ${aPub}^${b} mod ${P} = ${sharedB}. Eve still lacks ${a} and ${b}, so she cannot compute ${sharedA}.`,
        scene: draw({
          green: ["alice", "bob"],
          tunnels: [
            ["alice", "wire"],
            ["wire", "bob"],
          ],
          props: dhRows([
            { id: "ka", label: "Alice", cells: [{ text: `${bPub}^${a} mod ${P}`, tone: "done" }, { text: `Key=${sharedA}`, tone: "done" }] },
            { id: "kb", label: "Bob", cells: [{ text: `${aPub}^${b} mod ${P}`, tone: "done" }, { text: `Key=${sharedB}`, tone: "done" }] },
          ]),
        }),
        counters: counters({ "Alice key": sharedA, "Bob key": sharedB, "Eve's view": `${aPub}, ${bPub}` }),
        lines: [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "diffie-hellman-key-exchange",
  title: "Diffie-Hellman & ECDHE Key Exchange",
  seoTitle: "Diffie-Hellman & ECDHE Key Exchange Explained",
  description:
    "Watch Alice and Bob mix a shared secret over a tapped wire like paint, see why Eve is stuck, and learn why TLS 1.3 uses ephemeral ECDHE.",
  intro:
    "Diffie-Hellman lets two parties agree on a shared secret across an insecure public network without sending the secret itself. Modern protocols use ephemeral Elliptic-Curve Diffie-Hellman (ECDHE) with signatures to achieve compact keys, authentication, and forward secrecy.",
  code: [
    "public parameters: base g = 5, prime p = 23",
    "Alice picks secret a -> sends A = g^a mod p",
    "Bob picks secret b   -> sends B = g^b mod p",
    "Alice computes shared = B^a mod p",
    "Bob computes shared   = A^b mod p  // equal!",
    "ECDHE (X25519): replace g^a with scalar a*G",
    "session_key = HKDF(shared_secret, transcript)",
    "ephemeral: discard a and b after handshake",
    "authenticate: sign A and B with cert key",
  ],
  steps,
  input: [
    { name: "alice", label: "Alice's secret (2 to 21)", value: "6" },
    { name: "bob", label: "Bob's secret (2 to 21)", value: "15" },
  ],
  questions: [
    {
      after: "Swapping public halves over the wire",
      ask: "Eve records g, p, A = g^a mod p, and B = g^b mod p. Why can't she multiply A * B to get the shared key?",
      options: [
        "A * B mod p equals g^(a+b), not g^(ab)",
        "The prime p changes mid-flight",
        "Multiplying public numbers is forbidden by TCP",
      ],
      answer: 0,
      why: "You need one secret exponent (a or b) to raise the other party's half to g^(ab) mod p.",
    },
    {
      after: "Ephemeral keys give forward secrecy",
      ask: "What does the second 'E' (Ephemeral) in ECDHE protect against?",
      options: [
        "Weak user passwords in a login form",
        "Future key theft decrypting recorded past traffic",
        "DNS cache poisoning on UDP port 53",
      ],
      answer: 1,
      why: "Destroying temporary session exponents after each handshake keeps past captures unreadable even if the server's signing key leaks later.",
    },
  ],
  notes: [
    {
      title: "X25519 ECDHE + HKDF in Python",
      paragraphs: [
        "Never pass raw Diffie-Hellman output straight into AES or ChaCha20—always run it through a Key Derivation Function like HKDF to extract uniform key material bound to the handshake transcript.",
      ],
      code: [
        {
          language: "Python",
          source: `from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes

alice_priv = X25519PrivateKey.generate()
bob_priv = X25519PrivateKey.generate()
shared = alice_priv.exchange(bob_priv.public_key())
session_key = HKDF(hashes.SHA256(), 32, None, b"tls13").derive(shared)`,
        },
      ],
    },
    {
      title: "Classic DH vs ECDHE",
      list: [
        "Classic MODP DH needs 2048–3072 bits for 112–128 bits of security and slow exponentiation.",
        "X25519 (Curve25519 ECDHE) uses 256-bit (32-byte) keys for ~128-bit security in microseconds.",
        "Both classical DH and ECDHE will eventually be broken by large quantum computers, which is why TLS 1.3 adds hybrid ML-KEM + X25519.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using unauthenticated DH without certificates or pre-shared keys (vulnerable to MitM).",
        "Using static DH keys instead of ephemeral keys (no forward secrecy).",
        "Reusing small or custom primes instead of audited curves like X25519 or P-256.",
      ],
    },
  ],
  keywords: ["diffie-hellman", "ecdhe", "x25519", "key exchange", "forward secrecy", "discrete logarithm", "hkdf"],
  related: [
    { path: "/security/man-in-the-middle", why: "See how an active attacker breaks unauthenticated Diffie-Hellman." },
    { path: "/security/forward-secrecy", why: "Deep dive into why ephemeral keys protect past captures." },
    { path: "/security/post-quantum-cryptography", why: "How ML-KEM hybridizes with X25519 against Shor's algorithm." },
  ],
};
