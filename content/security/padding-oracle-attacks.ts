import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, theatre, wordRow } from "../security";

const draw = theatre(
  {
    client: { piece: "phone", place: [-9, 2.5], name: "victim client" },
    attacker: { piece: "phone", place: [-1, 5.5], name: "attacker", bad: true },
    server: { piece: "server", place: [7, 2.5], name: "decrypt oracle" },
  },
  [
    ["client", "attacker"],
    ["attacker", "server"],
  ],
);

type Cell = { text: string; tone?: Tone };
const rowAt = (id: string, y: number, cells: Cell[]): Entity[] =>
  wordRow(id, [-6.5, y], cells, cells.map((c) => Math.max(1.4, c.text.length * 0.25 + 0.5)));

const msg = (id: string, host: "attacker" | "server", from: "client" | "attacker" | "server", text: string, tone?: Tone) =>
  note(id, host === "server" ? [4.5, 3.6] : [-3, 4.6], text, { host, from, tone });

const hex = (n: number) => `0x${n.toString(16).padStart(2, "0")}`;

const steps: Step[] = [
  {
    title: "CBC chains each block with XOR",
    text: "In AES-CBC, decrypting block C1 runs the block cipher D_k(C1) and XORs the result with the previous ciphertext block C0 (or IV): P1 = D_k(C1) XOR C0. Changing C0 changes P1 predictably!",
    scene: draw({
      without: ["attacker"],
      green: ["client", "server"],
      props: [
        ...rowAt("cbc-c", 11.5, [{ text: "C0: 0x24" }, { text: "C1: [cipher]" }, { text: "P1 = D(C1)^C0", tone: "done" }]),
      ],
    }),
    lines: [0],
  },
  {
    title: "PKCS#7 padding fills the last block",
    text: "CBC works on 16-byte blocks, so PKCS#7 pads the end with N bytes of value N: 0x01 for 1 byte, 0x02 0x02 for 2 bytes, up to 16x 0x10. The server validates padding on decrypt.",
    scene: draw({
      without: ["attacker"],
      green: ["server"],
      props: [
        ...rowAt("pad-ex", 11.5, [
          { text: "b12: 0x4f" },
          { text: "b13: 0x4b" },
          { text: "b14: 0x02", tone: "done" },
          { text: "b15: 0x02", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Valid 1B pad": "0x01", "Valid 2B pad": "0x02 0x02" }),
    lines: [1],
  },
  {
    title: "Two error messages leak a 1-bit oracle",
    text: "A server using MAC-then-Encrypt decrypts CBC first, checks padding ('500 Invalid Padding'), and then checks the HMAC ('400 Bad MAC'). That single distinction leaks whether modified padding was valid!",
    callout: { kind: "watch-out", text: "Any visible difference—status code, message, or timing—between pad error and MAC error is an oracle." },
    scene: draw({
      pulse: ["attacker"],
      props: [
        msg("probe-err", "server", "attacker", "Forged C0', C1", "active"),
        ...rowAt("oracle-r", 11.5, [
          { text: "Bad Pad -> 500", tone: "active" },
          { text: "Good Pad, Bad MAC -> 400", tone: "done" },
        ]),
      ],
    }),
    lines: [1, 2],
  },
  {
    title: "Probing the last byte for 0x01",
    text: "The attacker intercepts (C0=0x24, C1) and sends forged (C0', C1), testing C0'[15] from 0x00 to 0xff. 255 guesses return 500 Invalid Padding, while 0x76 returns 400 Bad MAC—proving P1'[15] = 0x01!",
    scene: draw({
      pulse: ["attacker"],
      props: [
        msg("hit", "server", "attacker", "C0'[15]=0x76 -> 400!", "done"),
        ...rowAt("probe-row", 11.5, [
          { text: "C0': 0x76", tone: "active" },
          { text: "D(C1): ??" },
          { text: "P1': 0x01 (Valid!)", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Guesses: "119 of 256", Response: "400 Bad MAC" }),
    lines: [3],
  },
  {
    title: "XOR recovers the plaintext byte",
    text: "Because D(C1)[15] XOR 0x76 = 0x01, the intermediate byte is D(C1)[15] = 0x76 XOR 0x01 = 0x77. XORing with original C0[15] = 0x24 gives P1[15] = 0x77 XOR 0x24 = 0x53 ('S')!",
    callout: { kind: "idea", text: "Zero AES key knowledge needed: XOR algebra solves P1[15] in under 256 oracle calls." },
    scene: draw({
      pulse: ["attacker"],
      props: [
        ...rowAt("xor-c", 11.5, [
          { text: "C0': 0x76" },
          { text: "D(C1): 0x77", tone: "done" },
          { text: "C0: 0x24" },
          { text: "P1: 0x53 ('S')", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "D(C1)[15]": "0x77", "P1[15]": "0x53 ('S')" }),
    lines: [4],
  },
  {
    title: "Walking backward byte by byte",
    text: "To crack byte 14, the attacker sets C0'[15] = 0x77 XOR 0x02 = 0x75 so the last byte becomes 0x02, then probes C0'[14] until Bad MAC signals 0x02 0x02. At most 4,096 queries decrypt any 16-byte block.",
    scene: draw({
      pulse: ["attacker"],
      props: [
        ...rowAt("walk-c", 11.5, [
          { text: "b13: ??" },
          { text: "b14: 0x02 (probe)", tone: "active" },
          { text: "b15: 0x02 (locked)", tone: "done" },
        ]),
        ...rowAt("walk-p", 13.0, [
          { text: "P1[14]: 0x53 ('S')", tone: "done" },
          { text: "P1[15]: 0x53 ('S')", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Worst case / block": "4,096 queries", Recovered: "...SS" }),
    lines: [3, 4],
  },
  {
    title: "Why Encrypt-then-MAC stops it cold",
    text: "With Encrypt-then-MAC (or AEAD like AES-GCM), the server verifies the authentication tag over (IV, Ciphertext) BEFORE running CBC decryption. Every tampered C0' fails the MAC check instantly—no byte ever hits padding.",
    scene: draw({
      green: ["server"],
      props: [
        msg("blocked", "server", "attacker", "Forged C0' -> Reject", "done"),
        ...rowAt("etm", 11.5, [
          { text: "1. Verify Tag(IV, C)", tone: "done" },
          { text: "Invalid -> Abort", tone: "done" },
          { text: "2. Never decrypts!", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Oracle: "Closed", "Decryption reached": "Never" }),
    lines: [5, 6],
  },
  {
    title: "Timing leaks even with one error code",
    text: "Returning '400 Bad Request' for both failures is NOT enough if the server skips HMAC when padding fails—the timing difference still acts as a padding oracle! Always use AEAD (AES-GCM or ChaCha20-Poly1305).",
    callout: { kind: "watch-out", text: "Do not try to patch CBC error strings; migrate to AEAD (AES-GCM) or constant-time Encrypt-then-MAC." },
    scene: draw({
      green: ["client", "server"],
      without: ["attacker"],
      props: [
        ...rowAt("aead", 11.5, [
          { text: "AES-GCM / ChaCha20", tone: "done" },
          { text: "No padding", tone: "done" },
          { text: "Tag before plaintext", tone: "done" },
        ]),
      ],
    }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Unauthenticated CBC lets an attacker twist C0 to force valid PKCS#7 padding and leak plaintext one byte at a time via XOR. Always authenticate ciphertext before decrypting using AEAD like AES-GCM.",
    scene: draw({
      without: ["attacker"],
      green: ["client", "server"],
      props: [
        ...rowAt("summary", 11.5, [
          { text: "Verify MAC/Tag first", tone: "done" },
          { text: "Prefer AEAD (AES-GCM)", tone: "done" },
        ]),
      ],
    }),
  },
];

const parseHexByte = (raw: string): number | null => {
  const clean = raw.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{1,2}$/.test(clean)) return null;
  return parseInt(clean, 16);
};

export const build: BuildSteps = (values) => {
  const c0 = parseHexByte(values.c0);
  const guess = parseHexByte(values.guess);
  if (c0 === null) return { error: "Original C0 byte must be hex from 0x00 to 0xff." };
  if (guess === null) return { error: "Oracle hit byte C0' must be hex from 0x00 to 0xff." };

  const inter = guess ^ 0x01;
  const plain = inter ^ c0;
  const printable = plain >= 0x20 && plain <= 0x7e ? ` ('${String.fromCharCode(plain)}')` : "";

  return {
    steps: [
      {
        title: `Step 1: Intercept C0=${hex(c0)} and probe`,
        text: `The attacker captures original byte C0=${hex(c0)} and sweeps forged C0' values against the decrypt oracle until padding passes.`,
        scene: draw({
          pulse: ["attacker"],
          props: [
            msg("b-probe", "server", "attacker", `Test C0'=${hex(guess)}`, "active"),
            ...rowAt("b-r1", 11.5, [{ text: `C0: ${hex(c0)}` }, { text: `Try C0': ${hex(guess)}`, tone: "active" }]),
          ],
        }),
        counters: counters({ "Original C0": hex(c0), "Probe C0'": hex(guess) }),
        lines: [3],
      },
      {
        title: `Step 2: ${hex(guess)} triggers Bad MAC (pad 0x01)`,
        text: `Oracle returns Bad MAC instead of Invalid Padding for C0'=${hex(guess)}, proving D(C1) XOR ${hex(guess)} = 0x01, so D(C1) = ${hex(inter)}.`,
        scene: draw({
          pulse: ["attacker"],
          props: [
            msg("b-hit", "attacker", "server", "400 Bad MAC!", "done"),
            ...rowAt("b-r2", 11.5, [
              { text: `C0': ${hex(guess)}` },
              { text: "P1': 0x01", tone: "done" },
              { text: `D(C1): ${hex(inter)}`, tone: "done" },
            ]),
          ],
        }),
        counters: counters({ Intermediate: `${hex(guess)} ^ 0x01 = ${hex(inter)}` }),
        lines: [4],
      },
      {
        title: `Step 3: Recover plaintext ${hex(plain)}${printable}`,
        text: `XORing D(C1)=${hex(inter)} with original C0=${hex(c0)} recovers secret plaintext byte ${hex(plain)}${printable} without the AES key.`,
        scene: draw({
          pulse: ["attacker"],
          props: [
            ...rowAt("b-r3", 11.5, [
              { text: `D(C1): ${hex(inter)}`, tone: "done" },
              { text: `C0: ${hex(c0)}` },
              { text: `P1: ${hex(plain)}${printable}`, tone: "active" },
            ]),
          ],
        }),
        counters: counters({ "Recovered P1": `${hex(plain)}${printable}` }),
        lines: [4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "padding-oracle-attacks",
  title: "Padding Oracle Attacks Against CBC",
  seoTitle: "Padding Oracle Attacks Against AES-CBC Explained",
  description:
    "Watch a padding oracle leak secret AES-CBC plaintext one byte at a time via XOR, and see why Encrypt-then-MAC and AES-GCM close the leak.",
  intro:
    "A padding oracle attack exploits any server that reveals whether decrypted AES-CBC padding was valid before authentication. By flipping ciphertext bytes and watching for Bad MAC vs Invalid Padding, an attacker recovers plaintext byte by byte.",
  code: [
    "P1 = D_k(C1) XOR C0",
    "if !validPKCS7(P1): return '500 Invalid Pad'",
    "if !validHMAC(P1):  return '400 Bad MAC'",
    "for g in 0..255: if oracle(g, C1) != PadErr:",
    "  D = g XOR 0x01; P1 = D XOR C0",
    "fix: verifyMAC(IV, C) BEFORE decrypt()",
    "best: use AEAD (AES-GCM / ChaCha20-Poly1305)",
  ],
  steps,
  input: [
    { name: "c0", label: "Original C0 byte (hex 0x00–0xff)", value: "0x24" },
    { name: "guess", label: "Oracle hit C0' (hex 0x00–0xff)", value: "0x76" },
  ],
  questions: [
    {
      after: "Two error messages leak a 1-bit oracle",
      ask: "What creates a padding oracle on a CBC endpoint?",
      options: [
        "Decrypting unauthenticated ciphertext and leaking whether PKCS#7 padding passed",
        "Using a 128-bit AES key instead of 256-bit",
        "Sending the IV in plaintext beside the ciphertext",
      ],
      answer: 0,
      why: "Revealing padding validity (via error code, body, or timing) before checking a MAC lets attackers solve intermediate bytes.",
    },
    {
      after: "Why Encrypt-then-MAC stops it cold",
      ask: "Why does Encrypt-then-MAC prevent padding oracle attacks?",
      options: [
        "The MAC covers the ciphertext and rejects tampered blocks before CBC decryption runs",
        "Encrypt-then-MAC removes the XOR step from CBC",
        "PKCS#7 padding is encrypted twice",
      ],
      answer: 0,
      why: "Tampered blocks fail authentication immediately, so the decryption and padding checker never execute.",
    },
  ],
  notes: [
    {
      title: "Famous real-world padding oracles",
      list: [
        "ASP.NET (2010): distinct error details leaked ViewState/cookie decryption keys.",
        "Lucky 13 (TLS 1.1/1.2 CBC): subtle timing differences in HMAC computation after padding checks.",
        "POODLE (SSL 3.0) and Zombie/GOLDENDOODLE: protocol variants reviving CBC padding checks.",
      ],
    },
    {
      title: "Watch out for the 0x02 0x02 edge case",
      paragraphs: ["If the original plaintext ends in 0x02, flipping C0'[15] might produce 0x02 0x02 (valid) instead of 0x01. Flip C0'[14] and re-check to confirm you really hit 0x01."],
      code: [
        {
          language: "Python",
          source: `# Confirm 0x01 by flipping byte 14; if still Bad MAC, byte 15 really is 0x01\ntest[14] ^= 0xff`,
        },
      ],
    },
    {
      title: "How to eliminate the vulnerability permanently",
      list: [
        "Replace AES-CBC + HMAC with an AEAD cipher (AES-GCM or ChaCha20-Poly1305).",
        "If legacy CBC is unavoidable, enforce Encrypt-then-MAC and verify the HMAC in constant time before decrypting.",
        "Never compress secrets before encrypting alongside attacker-controlled input (CRIME/BREACH).",
      ],
    },
  ],
  keywords: ["padding oracle", "aes-cbc", "pkcs7", "mac-then-encrypt", "encrypt-then-mac", "aead", "aes-gcm", "xor"],
  related: [
    { path: "/security/symmetric-aes-gcm", why: "How AEAD authenticates ciphertext before releasing plaintext." },
    { path: "/security/merkle-trees-and-hmac", why: "How HMAC protects integrity when computed over ciphertext." },
    { path: "/security/sessions", why: "Encrypted session cookies are a classic target of padding oracles." },
  ],
};
