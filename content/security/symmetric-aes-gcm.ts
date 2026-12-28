import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, spot } from "../kit";
import { note, ringStack, theatre, wordRow } from "../security";

type Cell = { text: string; tone?: Tone };

/** Deterministic short hex tag so repeated plaintext blocks reveal ECB collisions clearly. */
function fakeBlockHex(word: string, tweak = 0): string {
  let h = (0x811c9dc5 ^ tweak) >>> 0;
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).toUpperCase().padStart(4, "0").slice(0, 4);
}

const draw = theatre(
  {
    sender: { piece: "phone", place: [-9, 2.5], name: "sender" },
    wire: { piece: "router", place: [0, 2.5], name: "network" },
    receiver: { piece: "server", place: [9, 2.5], name: "receiver" },
    sniffer: { piece: "phone", place: [0, 6.2], name: "eavesdropper", bad: true },
  },
  [
    ["sender", "wire"],
    ["wire", "receiver"],
    ["wire", "sniffer"],
  ],
);

const PLAIN = ["HEAD", "BODY", "BODY", "TAIL"];
const ECB_CIPHER = PLAIN.map((w) => fakeBlockHex(w));
const CBC_CIPHER = ["8A11", "F309", "2D7C", "C540"];
const GCM_CIPHER = ["3B92", "D10E", "6F4A", "91B7"];
const TAG_OK = "TAG:9E4A";
const TAG_BAD = "TAG:FAIL";

function blockRows(plain: Cell[], cipher: Cell[], extra: Entity[] = []): Entity[] {
  return [
    { kind: "label", id: "lbl-pt", at: [-6.8, 11.9], text: "Plain" },
    ...wordRow("pt", [-4.6, 11.5], plain),
    { kind: "label", id: "lbl-ct", at: [-6.8, 13.4], text: "Cipher" },
    ...wordRow("ct", [-4.6, 13.0], cipher),
    ...extra,
  ];
}

const asCells = (items: string[], tone?: Tone, markIdx?: number[]): Cell[] =>
  items.map((text, i) => ({
    text,
    tone: markIdx?.includes(i) ? "active" : tone,
  }));

const steps: Step[] = [
  {
    title: "Encrypting more than one block",
    text: "AES only encrypts one 16-byte block at a time. Real payloads—images, tokens, database rows—span many blocks, so a mode of operation defines how those blocks connect.",
    scene: draw({
      without: ["sniffer"],
      props: [
        ...blockRows(asCells(PLAIN, "done"), asCells(["????", "????", "????", "????"], "muted")),
        note("pkt-1", [-4.5, 3.6], "AES(16B)", { host: "wire", from: "sender" }),
      ],
    }),
    counters: counters({ "AES block": "16 bytes", Blocks: 4 }),
    lines: [0],
  },
  {
    title: "ECB: identical inputs, identical blocks",
    text: `Electronic Codebook (ECB) encrypts each block independently with the same key. Both "BODY" blocks produce the exact same ciphertext "${ECB_CIPHER[1]}", exposing where data repeats.`,
    scene: draw({
      props: [
        ...blockRows(asCells(PLAIN), asCells(ECB_CIPHER, undefined, [1, 2])),
        note("pkt-ecb", [4.5, 3.6], `${ECB_CIPHER[1]} ${ECB_CIPHER[1]}`, { host: "wire", from: "sender", tone: "active" }),
      ],
    }),
    counters: counters({ Mode: "AES-ECB", Leak: `${ECB_CIPHER[1]} repeats` }),
    lines: [1, 2],
  },
  {
    title: "The ECB penguin leaks the shape",
    text: "A passive sniffer on the wire sees identical ciphertext blocks across pixels or fields. Without touching the key, attackers spot flat backgrounds, borders, or repeated roles like ADMIN.",
    callout: { kind: "watch-out", text: "ECB hides individual letters, not patterns. Never use ECB for messages over one block." },
    scene: draw({
      red: ["wire"],
      pulse: ["sniffer"],
      props: [
        ...blockRows(asCells(PLAIN), asCells(ECB_CIPHER, undefined, [1, 2])),
        note("leak", [2.6, 5.6], `${ECB_CIPHER[1]} = same!`, { host: "sniffer", from: "wire", tone: "active" }),
      ],
    }),
    counters: counters({ "Repeated blocks": "2 of 4", "Key broken?": "No" }),
    lines: [1, 2],
  },
  {
    title: "CBC chains each block with XOR",
    text: `Cipher Block Chaining (CBC) mixes a fresh random IV into block 1, then XORs each block with the previous ciphertext. Now the two "BODY" blocks turn into "${CBC_CIPHER[1]}" and "${CBC_CIPHER[2]}".`,
    callout: { kind: "idea", text: "Chaining breaks block repetition, so identical plaintexts encrypt differently." },
    scene: draw({
      green: ["sender", "receiver"],
      props: [
        ...blockRows(asCells(["IV", ...PLAIN], "done"), asCells(["IV", ...CBC_CIPHER], "done")),
        note("pkt-cbc", [4.5, 3.6], `${CBC_CIPHER[1]} != ${CBC_CIPHER[2]}`, { host: "receiver", from: "sender", tone: "done" }),
      ],
    }),
    counters: counters({ Mode: "AES-CBC", Pattern: "Hidden" }),
    lines: [3, 4],
  },
  {
    title: "CBC fails on tampering and padding",
    text: "CBC encrypts without an integrity seal. An active attacker flips bits in ciphertext block 1 to alter plaintext block 2 predictably, or probes padding errors via a padding oracle.",
    callout: { kind: "watch-out", text: "Encryption alone is malleable: an attacker can modify bytes without knowing the key." },
    scene: draw({
      red: ["wire"],
      pulse: ["sniffer"],
      props: [
        ...blockRows(
          asCells(["HEAD", "TAMPER", "BODY", "TAIL"], undefined, [1]),
          asCells(["8A11^X", "F309", "2D7C", "C540"], undefined, [0]),
        ),
        note("tamper", [2.6, 5.6], "flip byte 0", { host: "wire", from: "sniffer", tone: "active" }),
      ],
    }),
    counters: counters({ Integrity: "None", Oracle: "Vulnerable" }),
    lines: [3, 4],
  },
  {
    title: "GCM adds counter stream plus GHASH tag",
    text: "Galois/Counter Mode (GCM) encrypts a 96-bit Nonce + Counter with AES, XORs the keystream, and computes a 128-bit GHASH tag covering both ciphertext and AAD headers.",
    scene: draw({
      green: ["sender", "receiver"],
      tunnels: [
        ["sender", "wire"],
        ["wire", "receiver"],
      ],
      props: [
        ...blockRows(
          asCells(["NONCE", ...PLAIN], "done"),
          asCells(["NONCE", ...GCM_CIPHER, TAG_OK], "done"),
        ),
        note("pkt-gcm", [4.5, 3.6], "AEAD + TAG", { host: "receiver", from: "sender", tone: "done" }),
      ],
    }),
    counters: counters({ Mode: "AES-GCM", Protection: "AEAD" }),
    lines: [5, 6, 7],
  },
  {
    title: "Tampering fails the authentication tag",
    text: "The attacker flips a byte in transit. Before decrypting a single byte, the receiver recomputes GHASH over AAD and ciphertext, rejects the mismatched tag, and drops the packet.",
    scene: draw({
      red: ["wire"],
      green: ["receiver"],
      pulse: ["receiver"],
      props: [
        ...blockRows(
          asCells(["DROPPED"], "active"),
          asCells(["NONCE", "3B92", "D10F!", "6F4A", TAG_BAD], undefined, [2, 4]),
        ),
        note("forged", [4.5, 3.6], "TAG mismatch", { host: "receiver", from: "sniffer", tone: "active" }),
      ],
    }),
    counters: counters({ Tag: "Rejected", Plaintext: "Never released" }),
    lines: [7, 8],
  },
  {
    title: "Nonce reuse in GCM is catastrophic",
    text: "GCM's strength vanishes if a 96-bit nonce ever repeats under the same key. Reused nonces leak XORed plaintexts AND expose the GHASH key H, letting attackers forge valid tags.",
    callout: { kind: "cost", text: "Use a monotonic counter per key, or AES-GCM-SIV if random nonces could collide." },
    scene: draw({
      without: ["sniffer"],
      props: ringStack("layers", [-4.8, 11.5], [
        { label: "Unique Nonce", tone: "active", pulse: true },
        { label: "AES-CTR Stream", tone: "done" },
        { label: "GHASH AAD+CT", tone: "done" },
        { label: "128-bit Tag", tone: "done" },
      ]),
    }),
    counters: counters({ "Max random msgs": "2^32", "Safe way": "Counter / SIV" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Never use ECB—identical blocks leak structure. Unauthenticated CBC is malleable and risks padding oracles. Choose AEAD modes like AES-GCM with unique nonces so confidentiality and integrity stay locked together.",
    scene: draw({
      without: ["sniffer"],
      green: ["sender", "receiver"],
      tunnels: [
        ["sender", "wire"],
        ["wire", "receiver"],
      ],
      props: blockRows(asCells(["AAD", ...PLAIN], "done"), asCells(["NONCE", ...GCM_CIPHER, TAG_OK], "done")),
    }),
    lines: [5, 6, 7, 8],
  },
];

const VALID_MODES = ["ECB", "CBC", "GCM"] as const;
type Mode = (typeof VALID_MODES)[number];

export const build: BuildSteps = (values) => {
  const rawMode = (values.mode ?? "").trim().toUpperCase();
  if (!VALID_MODES.includes(rawMode as Mode)) {
    return { error: "Choose ECB, CBC, or GCM for the mode." };
  }
  const mode = rawMode as Mode;
  const words = (values.blocks ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.slice(0, 6).toUpperCase());
  if (words.length < 2 || words.length > 4) {
    return { error: "Enter 2 to 4 short words separated by spaces (e.g. HDR BODY BODY END)." };
  }

  const ecbOut = words.map((w) => fakeBlockHex(w, 0));
  const cbcOut = words.reduce<string[]>((acc, w, i) => {
    const prev = i === 0 ? 0x1337 : parseInt(acc[i - 1], 16);
    acc.push(fakeBlockHex(w, prev));
    return acc;
  }, []);
  const gcmOut = words.map((w, i) => fakeBlockHex(w, 0x9000 + i * 71));

  const out = mode === "ECB" ? ecbOut : mode === "CBC" ? cbcOut : gcmOut;
  const hasDup = new Set(ecbOut).size < ecbOut.length;
  const dupWord = words.find((w, i) => words.indexOf(w) !== i);

  const step1: Step = {
    title: `${mode} encrypts ${words.length} blocks`,
    text:
      mode === "ECB"
        ? `ECB runs AES directly on each block. ${hasDup ? `Notice "${dupWord}" encrypts identically both times.` : "Try repeating a word like BODY BODY to watch blocks collide."}`
        : mode === "CBC"
          ? "CBC XORs each block with the previous ciphertext (starting from a random IV), so repeated words produce distinct ciphertexts."
          : "GCM derives a unique keystream from Nonce + Counter and appends a GHASH authentication tag.",
    scene: draw({
      without: ["sniffer"],
      green: mode === "GCM" ? ["sender", "receiver"] : undefined,
      props: blockRows(
        asCells(words, "done"),
        asCells(mode === "GCM" ? [...out, TAG_OK] : out, mode === "ECB" ? undefined : "done"),
      ),
    }),
    counters: counters({ Mode: `AES-${mode}`, Blocks: words.length }),
    lines: mode === "ECB" ? [1, 2] : mode === "CBC" ? [3, 4] : [5, 6, 7],
  };

  const step2: Step = {
    title: mode === "GCM" ? "Tampering fails the GCM tag" : `Attacker probes ${mode} weakness`,
    text:
      mode === "ECB"
        ? hasDup
          ? `The eavesdropper spots matching "${fakeBlockHex(dupWord!, 0)}" blocks on the wire and learns those fields contain identical data.`
          : "Even without repeats here, any future identical block leaks its match across messages—and ECB has zero integrity protection."
        : mode === "CBC"
          ? "Without an HMAC or AEAD tag, flipping bits in block 1 corrupts block 1 and predictably flips bits in plaintext block 2."
          : "Flipping a ciphertext byte in transit breaks the GHASH tag; the receiver discards the tampered packet immediately.",
    scene: draw({
      red: ["wire"],
      green: mode === "GCM" ? ["receiver"] : undefined,
      pulse: [mode === "GCM" ? "receiver" : "sniffer"],
      props: [
        ...blockRows(
          asCells(mode === "GCM" ? ["DROPPED"] : words, mode === "GCM" ? "active" : undefined),
          asCells(mode === "GCM" ? [...out, TAG_BAD] : out, mode === "GCM" ? undefined : "active"),
        ),
        note("probe", [4.5, 3.6], mode === "GCM" ? "TAG mismatch" : "pattern / flip", {
          host: mode === "GCM" ? "receiver" : "sniffer",
          from: "wire",
          tone: "active",
        }),
      ],
    }),
    counters: counters({
      Confidentiality: mode === "ECB" && hasDup ? "Leaks repeats" : "Protected",
      Integrity: mode === "GCM" ? "Tag verified" : "Missing!",
    }),
    lines: mode === "GCM" ? [7, 8] : mode === "ECB" ? [2] : [4],
  };

  return { steps: [step1, step2] };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "symmetric-aes-gcm",
  title: "AES Modes: ECB vs CBC vs GCM",
  seoTitle: "AES Modes Explained: ECB vs CBC vs GCM (AEAD)",
  description:
    "See why AES-ECB leaks the penguin pattern, how CBC chains blocks yet allows tampering, and how AES-GCM seals data with an AEAD tag.",
  intro:
    "AES encrypts only one 16-byte block at a time, so multi-block messages require a mode of operation. Choosing the wrong mode—like ECB or unauthenticated CBC—exposes patterns or allows silent tampering, whereas AES-GCM provides authenticated encryption.",
  code: [
    "split message into 16-byte blocks B[1..n]",
    "ECB: C[i] = AES(K, B[i])  // leaks repeats!",
    "  identical B[i] -> identical C[i]",
    "CBC: C[i] = AES(K, B[i] XOR C[i-1]), C[0]=IV",
    "  no tag -> flips and padding oracle risks",
    "GCM: S[i] = AES(K, Nonce || i)",
    "  C[i] = B[i] XOR S[i]   // never reuse Nonce!",
    "  Tag  = GHASH(H, AAD, C[1..n])",
    "recv: verify Tag before decrypting any block",
  ],
  steps,
  input: [
    { name: "mode", label: "Mode: ECB, CBC, or GCM", value: "ECB" },
    { name: "blocks", label: "2 to 4 short words", value: "HDR BODY BODY END" },
  ],
  questions: [
    {
      after: "The ECB penguin leaks the shape",
      ask: "Why does AES-ECB leak visual patterns in an image or repeated database fields?",
      options: [
        "ECB uses a shorter 64-bit key",
        "Identical 16-byte plaintext blocks produce identical ciphertext blocks",
        "ECB sends the key inside the first block",
      ],
      answer: 1,
      why: "Without chaining or a nonce, equal inputs under the same key always produce equal outputs.",
    },
    {
      after: "CBC fails on tampering and padding",
      ask: "Which security property does plain AES-CBC lack on its own?",
      options: [
        "Random initialization vectors",
        "Integrity and authenticity verification",
        "Block-level confusion",
      ],
      answer: 1,
      why: "CBC has no authentication tag, so an attacker can flip ciphertext bits or exploit padding errors.",
    },
    {
      after: "Tampering fails the authentication tag",
      ask: "What happens if an attacker alters one byte of an AES-GCM packet in transit?",
      options: [
        "Only that single block decrypts to garbage",
        "The GHASH tag check fails and the packet is rejected",
        "The key automatically rotates",
      ],
      answer: 1,
      why: "GCM verifies the authentication tag over AAD and ciphertext before releasing plaintext.",
    },
  ],
  notes: [
    {
      title: "Using AES-256-GCM safely in Python",
      paragraphs: [
        "Modern crypto libraries expose AEAD primitives directly so encryption and tag verification happen in one call. Never slice or ignore the authentication tag, and always pass context like user IDs or protocol headers as AAD.",
      ],
      code: [
        {
          language: "Python",
          source: `import os
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

key = AESGCM.generate_key(bit_length=256)
nonce = os.urandom(12)  # unique 96-bit nonce per message
aad = b"user=42;v=1"
ct = AESGCM(key).encrypt(nonce, b"secret payload", aad)
pt = AESGCM(key).decrypt(nonce, ct, aad)`,
        },
      ],
    },
    {
      title: "Quick comparison of AES modes",
      list: [
        "ECB: Broken for multi-block data; identical blocks collide.",
        "CBC: Needs unpredictable IVs plus Encrypt-then-MAC (HMAC); vulnerable to padding oracles if MAC is missing or checked last.",
        "CTR: Turns AES into a stream cipher; fast and parallel, but still needs a MAC and unique nonces.",
        "AES-GCM: Fast, parallel AEAD standard in TLS 1.3 and IPsec; fatal if a (key, nonce) pair ever repeats.",
        "AES-GCM-SIV: Misuse-resistant AEAD that stays safe even if a nonce accidentally repeats.",
      ],
    },
    {
      title: "Nonce management rules",
      list: [
        "Under one key, random 96-bit nonces hit birthday collision limits around 2^32 messages.",
        "Prefer a monotonic 64-bit or 96-bit counter per session key, or rotate keys well before 2^32 encryptions.",
        "If encrypting statelessly without a counter, use AES-GCM-SIV or XChaCha20-Poly1305 (192-bit nonce).",
      ],
    },
  ],
  keywords: ["aes", "ecb", "cbc", "gcm", "aead", "ecb penguin", "padding oracle", "nonce reuse"],
  related: [
    { path: "/security/stream-ciphers-and-nonces", why: "See how nonce reuse destroys stream cipher XOR security too." },
    { path: "/security/padding-oracle-attacks", why: "Watch how unauthenticated CBC padding errors leak plaintext byte by byte." },
    { path: "/networking/tls", why: "How TLS 1.3 uses AEAD ciphers like AES-GCM on every HTTPS packet." },
  ],
};
