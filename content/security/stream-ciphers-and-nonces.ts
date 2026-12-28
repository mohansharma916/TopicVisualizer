import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, theatre, wordRow } from "../security";

const KS1 = [0x4a, 0x19, 0x73, 0x2c];
const KS2 = [0x91, 0xe2, 0x0d, 0x64];

const toBytes = (word: string) => [...word].map((ch) => ch.charCodeAt(0));
const xorBytes = (a: number[], b: number[]) => a.map((v, i) => v ^ b[i]);
const hexList = (bytes: number[]) => bytes.map((b) => b.toString(16).toUpperCase().padStart(2, "0"));
const asciiList = (bytes: number[]) =>
  bytes.map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : `x${b.toString(16).padStart(2, "0")}`));

const draw = theatre(
  {
    sender: { piece: "phone", place: [-9, 2.5], name: "sender" },
    wire: { piece: "router", place: [0, 2.5], name: "network" },
    receiver: { piece: "server", place: [9, 2.5], name: "receiver" },
    eve: { piece: "phone", place: [0, 6.2], name: "attacker", bad: true },
  },
  [
    ["sender", "wire"],
    ["wire", "receiver"],
    ["wire", "eve"],
  ],
);

type RowSpec = { id: string; label: string; cells: string[]; tone?: Tone; mark?: number[] };

function streamRows(rows: RowSpec[]): Entity[] {
  return rows.flatMap((r, idx) => {
    const y = 11.5 + idx * 1.5;
    return [
      { kind: "label", id: `lbl-${r.id}`, at: [-6.8, y + 0.4], text: r.label },
      ...wordRow(
        r.id,
        [-4.2, y],
        r.cells.map((text, i) => ({
          text,
          tone: r.mark?.includes(i) ? "active" : r.tone,
        })),
      ),
    ];
  });
}

const P1 = toBytes("PASS");
const P2 = toBytes("BANK");
const C1 = xorBytes(P1, KS1);
const C2Fresh = xorBytes(P2, KS2);
const C2Reused = xorBytes(P2, KS1);
const XorP1P2 = xorBytes(C1, C2Reused);

const steps: Step[] = [
  {
    title: "Turning key and nonce into a stream",
    text: "ChaCha20 mixes a 256-bit key, a 96-bit nonce, and a 32-bit block counter through 20 ARX rounds to generate a pseudorandom keystream—no S-boxes, immune to cache-timing leaks.",
    scene: draw({
      without: ["eve"],
      green: ["sender"],
      props: [
        ...streamRows([{ id: "ks", label: "KS(N=1)", cells: hexList(KS1), tone: "done" }]),
        note("gen", [-4.5, 3.6], "ChaCha20(K, N=1)", { host: "sender" }),
      ],
    }),
    counters: counters({ Key: "256 bits", Nonce: "96 bits", Rounds: 20 }),
    lines: [0],
  },
  {
    title: "XOR locks each byte once cleanly",
    text: 'Sender XORs plaintext "PASS" byte-by-byte with keystream KS(N=1). Receiver runs the same ChaCha20 keystream and XORs again to recover "PASS". To Eve, ciphertext C1 looks uniform.',
    scene: draw({
      green: ["sender", "receiver"],
      tunnels: [
        ["sender", "wire"],
        ["wire", "receiver"],
      ],
      props: [
        ...streamRows([
          { id: "p1", label: "P1", cells: ["P", "A", "S", "S"], tone: "done" },
          { id: "ks1", label: "KS(N=1)", cells: hexList(KS1) },
          { id: "c1", label: "C1", cells: hexList(C1), tone: "done" },
        ]),
        note("m1", [4.5, 3.6], `N=1: ${hexList(C1).join(" ")}`, { host: "receiver", from: "sender", tone: "done" }),
      ],
    }),
    counters: counters({ Nonce: 1, Plaintext: "PASS", Cipher: hexList(C1).join(" ") }),
    lines: [1, 2],
  },
  {
    title: "A fresh nonce makes a fresh stream",
    text: 'Before sending "BANK", sender increments the nonce to N=2. ChaCha20 outputs a completely unrelated keystream KS(N=2), so C1 and C2 share zero keystream correlation.',
    callout: { kind: "idea", text: "One unique nonce per message keeps every keystream completely independent." },
    scene: draw({
      green: ["sender", "receiver"],
      tunnels: [
        ["sender", "wire"],
        ["wire", "receiver"],
      ],
      props: [
        ...streamRows([
          { id: "p2", label: "P2", cells: ["B", "A", "N", "K"], tone: "done" },
          { id: "ks2", label: "KS(N=2)", cells: hexList(KS2) },
          { id: "c2", label: "C2", cells: hexList(C2Fresh), tone: "done" },
        ]),
        note("m2", [4.5, 3.6], `N=2: ${hexList(C2Fresh).join(" ")}`, { host: "receiver", from: "sender", tone: "done" }),
      ],
    }),
    counters: counters({ Nonce: 2, Plaintext: "BANK", Cipher: hexList(C2Fresh).join(" ") }),
    lines: [0, 1],
  },
  {
    title: "The two-time pad: reusing a nonce",
    text: 'A VM snapshot restore or counter reset reuses N=1 when encrypting "BANK". Now both C1 and C2 are locked with the exact same keystream bytes KS(N=1).',
    callout: { kind: "watch-out", text: "Never reset a nonce counter after a crash, clone, or VM rollback." },
    scene: draw({
      red: ["wire"],
      pulse: ["eve"],
      props: [
        ...streamRows([
          { id: "c1", label: "C1(N=1)", cells: hexList(C1), tone: "active" },
          { id: "c2", label: "C2(N=1)", cells: hexList(C2Reused), tone: "active" },
        ]),
        note("dup", [2.6, 5.6], "Both use N=1!", { host: "eve", from: "wire", tone: "active" }),
      ],
    }),
    counters: counters({ Nonce: "1 (REUSED!)", Collision: "Fatal" }),
    lines: [3],
  },
  {
    title: "XOR cancels the keystream completely",
    text: "Eve XORs C1 and C2 together. Because KS XOR KS equals zero, the secret keystream cancels out—leaving raw P1 XOR P2 exposed without ever guessing the key!",
    scene: draw({
      red: ["wire"],
      pulse: ["eve"],
      props: [
        ...streamRows([
          { id: "c1", label: "C1", cells: hexList(C1) },
          { id: "c2", label: "C2", cells: hexList(C2Reused) },
          { id: "x12", label: "P1^P2", cells: hexList(XorP1P2), tone: "active", mark: [1] },
        ]),
        note("xor", [2.6, 5.6], "KS ^ KS = 00", { host: "eve", from: "wire", tone: "active" }),
      ],
    }),
    counters: counters({ "C1 ^ C2": hexList(XorP1P2).join(" "), "Byte 1": "00 -> match!" }),
    lines: [4],
  },
  {
    title: "Crib-dragging recovers both secrets",
    text: 'Notice byte 1 is 00, proving both plaintexts have the same second letter ("A"). Guessing a known header or word ("PASS") and XORing with P1 XOR P2 immediately reveals "BANK".',
    callout: { kind: "idea", text: "In real protocols (HTTP, JSON, SQL), predictable headers give attackers free cribs." },
    scene: draw({
      red: ["wire"],
      pulse: ["eve"],
      props: [
        ...streamRows([
          { id: "x12", label: "P1^P2", cells: hexList(XorP1P2) },
          { id: "crib", label: "Guess", cells: ["P", "A", "S", "S"], tone: "done" },
          { id: "rec", label: "Leaked", cells: asciiList(P2), tone: "active" },
        ]),
        note("crib", [2.6, 5.6], "Recovered: BANK", { host: "eve", from: "wire", tone: "active" }),
      ],
    }),
    counters: counters({ Crib: "PASS", Recovered: "BANK" }),
    lines: [4, 5],
  },
  {
    title: "Poly1305 stops bit-flipping tampering",
    text: "Even with fresh nonces, raw stream XOR is malleable: flipping bit k in C flips bit k in P. Pairing ChaCha20 with a one-time Poly1305 MAC rejects any tampered bytes.",
    scene: draw({
      red: ["wire"],
      green: ["receiver"],
      props: [
        ...streamRows([
          { id: "c1", label: "Tamper", cells: ["1A", "58", "20", "7E!"], mark: [3] },
          { id: "mac", label: "Poly1305", cells: ["TAG", "FAIL", "DROP"], tone: "active" },
        ]),
        note("bad-mac", [4.5, 3.6], "Poly1305 FAIL", { host: "receiver", from: "eve", tone: "active" }),
      ],
    }),
    counters: counters({ Integrity: "Poly1305 MAC", Forgery: "Rejected" }),
    lines: [6, 7],
  },
  {
    title: "How to guarantee unique nonces",
    text: "Random 96-bit nonces risk collisions after ~2^32 messages under one key. Use a monotonic per-session counter, or switch to XChaCha20-Poly1305 (192-bit nonce) when generating nonces randomly.",
    callout: { kind: "cost", text: "192-bit nonces in XChaCha20 push random collision risk past 2^96 messages." },
    scene: draw({
      green: ["sender", "receiver"],
      without: ["eve"],
      tunnels: [
        ["sender", "wire"],
        ["wire", "receiver"],
      ],
      props: streamRows([
        { id: "opt1", label: "Session", cells: ["Counter", "0, 1, 2", "Safe"], tone: "done" },
        { id: "opt2", label: "Stateless", cells: ["XChaCha20", "192-bit", "Safe"], tone: "done" },
      ]),
    }),
    counters: counters({ "96-bit random": "Unsafe >2^32", "192-bit XChaCha": "Safe random" }),
    lines: [8],
  },
  {
    title: "The whole idea",
    text: "ChaCha20-Poly1305 gives fast, constant-time authenticated encryption without AES hardware. Keep Poly1305 tag checks first, and never reuse a (key, nonce) pair—or XOR erases your keystream completely.",
    scene: draw({
      without: ["eve"],
      green: ["sender", "receiver"],
      tunnels: [
        ["sender", "wire"],
        ["wire", "receiver"],
      ],
      props: streamRows([
        { id: "ok1", label: "Msg 1", cells: ["N=1", ...hexList(C1), "MAC"], tone: "done" },
        { id: "ok2", label: "Msg 2", cells: ["N=2", ...hexList(C2Fresh), "MAC"], tone: "done" },
      ]),
    }),
    lines: [1, 6, 7],
  },
];

export const build: BuildSteps = (values) => {
  const clean = (raw: string | undefined, label: string) => {
    const w = (raw ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(w)) {
      return `${label} must be exactly 4 letters or digits (A-Z, 0-9).`;
    }
    return w;
  };
  const w1 = clean(values.word1, "Word 1");
  if (w1.length > 4) return { error: w1 };
  const w2 = clean(values.word2, "Word 2");
  if (w2.length > 4) return { error: w2 };
  const nonce = (values.nonce ?? "").trim().toLowerCase();
  if (nonce !== "fresh" && nonce !== "reused") {
    return { error: "Nonce must be 'fresh' or 'reused'." };
  }

  const b1 = toBytes(w1);
  const b2 = toBytes(w2);
  const c1 = xorBytes(b1, KS1);
  const ks2 = nonce === "reused" ? KS1 : KS2;
  const c2 = xorBytes(b2, ks2);
  const xored = xorBytes(c1, c2);
  const guessed = xorBytes(xored, b1);

  return {
    steps: [
      {
        title: `Encrypt "${w1}" and "${w2}" (${nonce} nonce)`,
        text:
          nonce === "fresh"
            ? `Message 1 uses N=1 and Message 2 uses N=2. Their keystreams KS1 and KS2 are independent, so C1 and C2 share no key material.`
            : `Both "${w1}" and "${w2}" encrypt under N=1 with the same keystream KS1.`,
        scene: draw({
          green: nonce === "fresh" ? ["sender", "receiver"] : undefined,
          red: nonce === "reused" ? ["wire"] : undefined,
          props: streamRows([
            { id: "c1", label: "C1", cells: hexList(c1), tone: nonce === "fresh" ? "done" : "active" },
            { id: "c2", label: "C2", cells: hexList(c2), tone: nonce === "fresh" ? "done" : "active" },
          ]),
        }),
        counters: counters({ Nonce: nonce, C1: hexList(c1).join(" "), C2: hexList(c2).join(" ") }),
        lines: [0, 1, 2],
      },
      {
        title: nonce === "fresh" ? "XOR reveals nothing to attacker" : "XOR cancels keystream and leaks both",
        text:
          nonce === "fresh"
            ? `Eve computes C1 XOR C2, leaving P1 XOR P2 XOR KS1 XOR KS2. Because KS1 and KS2 are unrelated, guessing "${w1}" yields random garbage.`
            : `Eve computes C1 XOR C2 = P1 XOR P2. Guessing "${w1}" and XORing immediately recovers "${asciiList(guessed).join("")}" without knowing the key!`,
        scene: draw({
          red: nonce === "reused" ? ["wire"] : undefined,
          pulse: nonce === "reused" ? ["eve"] : undefined,
          props: [
            ...streamRows([
              { id: "x", label: "C1^C2", cells: hexList(xored), tone: nonce === "reused" ? "active" : "base" },
              {
                id: "g",
                label: `^ ${w1}`,
                cells: nonce === "reused" ? asciiList(guessed) : hexList(guessed),
                tone: nonce === "reused" ? "active" : "done",
              },
            ]),
            note("eve-res", [2.6, 5.6], nonce === "reused" ? `Leaked: ${w2}` : "Blocked!", {
              host: "eve",
              from: "wire",
              tone: nonce === "reused" ? "active" : "done",
            }),
          ],
        }),
        counters: counters({
          "C1 ^ C2": hexList(xored).join(" "),
          Outcome: nonce === "reused" ? `Recovered ${w2}` : "Keystream intact",
        }),
        lines: nonce === "fresh" ? [1, 8] : [3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "stream-ciphers-and-nonces",
  title: "ChaCha20-Poly1305 & Nonce Reuse",
  seoTitle: "ChaCha20-Poly1305 & Nonce Reuse Attack Explained",
  description:
    "Watch ChaCha20 XOR a keystream byte-by-byte, see how reusing a nonce cancels the keystream to leak plaintext, and learn Poly1305 and XChaCha20.",
  intro:
    "Stream ciphers like ChaCha20 encrypt by XORing plaintext with a keystream derived from a key and a nonce. If a nonce is ever reused under the same key, XORing two ciphertexts cancels the keystream completely and exposes both plaintexts.",
  code: [
    "KS = ChaCha20(key, nonce, counter)",
    "C1 = P1 XOR KS(key, nonce=1)",
    "C2 = P2 XOR KS(key, nonce=2)  // safe",
    "bad: C2 = P2 XOR KS(key, nonce=1) // reused!",
    "C1 XOR C2 = P1 XOR P2         // KS cancels!",
    "P2 = C1 XOR C2 XOR known_P1   // crib attack",
    "tag = Poly1305(one_time_key, AAD, ciphertext)",
    "if !ct_equal(tag, received): drop()",
    "random nonces? use 192-bit XChaCha20",
  ],
  steps,
  input: [
    { name: "word1", label: "First 4-char message", value: "PASS" },
    { name: "word2", label: "Second 4-char message", value: "BANK" },
    { name: "nonce", label: "Nonce: fresh or reused", value: "reused" },
  ],
  questions: [
    {
      after: "XOR cancels the keystream completely",
      ask: "Why does reusing a ChaCha20 nonce for two messages leak data without cracking the key?",
      options: [
        "ChaCha20 halves its key size on the second call",
        "XORing C1 and C2 cancels KS XOR KS to zero, leaving P1 XOR P2",
        "Poly1305 prints the key inside the tag",
      ],
      answer: 1,
      why: "(P1 XOR KS) XOR (P2 XOR KS) equals P1 XOR P2 because KS XOR KS = 0.",
    },
    {
      after: "Poly1305 stops bit-flipping tampering",
      ask: "Why must ChaCha20 be paired with an authenticator like Poly1305?",
      options: [
        "To make random 96-bit nonces impossible to collide",
        "Because raw stream XOR lets an attacker flip arbitrary plaintext bits undetected",
        "To compress long plaintexts before encryption",
      ],
      answer: 1,
      why: "Without a MAC, flipping bit i of ciphertext flips bit i of plaintext cleanly.",
    },
  ],
  notes: [
    {
      title: "ChaCha20-Poly1305 in Go / libsodium",
      paragraphs: [
        "Use standard AEAD APIs so Poly1305 keys are derived automatically per nonce (via ChaCha20 block 0) and verified in constant time. Prefer XChaCha20-Poly1305 whenever you generate random nonces without a persistent counter.",
      ],
      code: [
        {
          language: "Python",
          source: `import os
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305

key = ChaCha20Poly1305.generate_key()
nonce = os.urandom(12)  # safe only with counter or key rotation
ct = ChaCha20Poly1305(key).encrypt(nonce, b"transfer 50", b"hdr")
pt = ChaCha20Poly1305(key).decrypt(nonce, ct, b"hdr")`,
        },
      ],
    },
    {
      title: "Real-world causes of nonce reuse",
      list: [
        "VM snapshots or container forks restoring an old counter state.",
        "Restarting a device whose counter lives only in RAM instead of flash.",
        "Multiple workers encrypting with the same shared key and random 96-bit nonces.",
        "Passing a constant zero nonce in test code that ships to production.",
      ],
    },
    {
      title: "How to pick a nonce strategy",
      list: [
        "In a stateful session (TLS 1.3, WireGuard, SSH): increment a 64-bit sequence counter per packet.",
        "In stateless storage or distributed queues: use XChaCha20-Poly1305 (24-byte random nonce) or derive a unique key per item via HKDF.",
        "Always check the Poly1305 tag before reading or parsing a single decrypted byte.",
      ],
    },
  ],
  keywords: ["chacha20", "poly1305", "xchacha20", "stream cipher", "nonce reuse", "two-time pad", "crib dragging", "xor"],
  related: [
    { path: "/security/symmetric-aes-gcm", why: "See how AES-GCM nonce reuse also leaks XORed data and breaks GHASH." },
    { path: "/networking/tls", why: "How TLS 1.3 pairs ChaCha20-Poly1305 with per-record sequence numbers." },
  ],
};
