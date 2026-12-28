import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, rightOf, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  app: [-8, 2.5],
  kms: [0, 2.5],
  db: [8, 2.5],
  attacker: [0, 7],
};

type LayerSpec = { label: string; tone?: Tone; height?: number };
type PktSpec = { id: string; host: keyof typeof PLACES; from: keyof typeof PLACES; text: string; tone?: Tone; lost?: boolean };

function draw({
  appTone,
  kmsTone,
  dbTone,
  appRed,
  attackerPulse,
  tunnels = [],
  pkts = [],
  stack,
  extra = [],
}: {
  appTone?: Tone;
  kmsTone?: Tone;
  dbTone?: Tone;
  appRed?: boolean;
  attackerPulse?: boolean;
  tunnels?: [keyof typeof PLACES, keyof typeof PLACES][];
  pkts?: PktSpec[];
  stack?: LayerSpec[];
  extra?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "app", piece: "server", place: PLACES.app, name: "App Server", tone: appRed ? "active" : appTone, pulse: appRed },
    { id: "kms", piece: "gate", place: PLACES.kms, name: "KMS (HSM KEK)", tone: kmsTone },
    { id: "db", piece: "database", place: PLACES.db, name: "Object / DB Store", tone: dbTone },
    { id: "attacker", piece: "phone", place: PLACES.attacker, name: "attacker", tone: "active", pulse: attackerPulse },
  ];
  const isT = (a: string, b: string) => tunnels.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const links: LinkSpec[] = [
    ["app", "kms", isT("app", "kms") ? { dashed: true, tone: "done" } : {}],
    ["app", "db", isT("app", "db") ? { dashed: true, tone: "done" } : { flow: 1 }],
    ["kms", "db", {}],
    ["attacker", "app", {}],
    ["attacker", "db", {}],
  ];
  return topology(nodes, links, [
    ...pkts.map((p) =>
      packetAt(p.id, p.host, p.from, p.host === "app" ? rightOf(PLACES.app) : leftOf(PLACES[p.host]), p.text, {
        tone: p.tone,
        lost: p.lost,
      }),
    ),
    ...(stack ? headerStack("env", [-6.5, 11.5], stack) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Why not send all data to KMS?",
    text: "Hardware-backed KMS keys never leave the HSM, which makes them safe—but KMS APIs cap payloads at ~4 KB and charge network latency and quotas per call. Encrypting 1 GB files directly through KMS stalls your app.",
    scene: draw({
      kmsTone: "active",
      pkts: [{ id: "big", host: "kms", from: "app", text: "50 MB file!", lost: true }],
      stack: [{ label: "50 MB Payload", tone: "active" }, { label: "KMS 4 KB Limit!", tone: "active" }],
    }),
    counters: counters({ "KMS limit": "4 KB / call", Payload: "50 MB" }),
    lines: [0],
  },
  {
    title: "Why not keep one static AES key on disk?",
    text: "Encrypting locally with a hardcoded AES key is fast, yet one leaked server snapshot, backup, or memory dump gives an attacker that key and unlocks every record ever encrypted.",
    callout: { kind: "watch-out", text: "Never store plaintext long-term encryption keys alongside the app or database." },
    scene: draw({
      appRed: true,
      attackerPulse: true,
      pkts: [{ id: "dump", host: "attacker", from: "app", text: "Static AES key!", tone: "active" }],
      stack: [{ label: "Static Key", tone: "active" }, { label: "All Records Exposed", tone: "active" }],
    }),
    counters: counters({ "Blast radius": "All data forever" }),
  },
  {
    title: "Two-tier keys: DEK and KEK",
    text: "Envelope encryption separates roles: a fresh 256-bit Data Encryption Key (DEK) encrypts data fast locally; a Key Encryption Key (KEK) stays inside the KMS HSM and wraps only the 32-byte DEK.",
    callout: { kind: "idea", text: "The KEK protects keys (32 B). DEKs protect bulk data (MBs–GBs) at CPU speed." },
    scene: draw({
      appTone: "done",
      kmsTone: "done",
      stack: [
        { label: "KEK (HSM only)", tone: "done", height: 0.6 },
        { label: "wraps ->", tone: "muted" },
        { label: "DEK (32 B local)", tone: "done", height: 0.5 },
        { label: "encrypts ->", tone: "muted" },
        { label: "Bulk Data" },
      ],
    }),
    lines: [1, 2],
  },
  {
    title: "Step 1: KMS generates and wraps DEK",
    text: "Before writing an object, the app calls kms.GenerateDataKey with an EncryptionContext (like tenant=42). KMS creates a random DEK, wraps it under KEK into EDEK, and returns both (DEK + EDEK).",
    scene: draw({
      appTone: "done",
      kmsTone: "done",
      tunnels: [["app", "kms"]],
      pkts: [{ id: "gdk", host: "app", from: "kms", text: "DEK + EDEK", tone: "done" }],
      stack: [
        { label: "Plaintext DEK (RAM)", tone: "done" },
        { label: "EDEK = Wrap(KEK, DEK)", tone: "done" },
      ],
    }),
    counters: counters({ "KMS call": "1 per object", Payload: "32 B key" }),
    lines: [1, 2],
  },
  {
    title: "Step 2: Encrypt locally and wipe DEK",
    text: "The app encrypts the 50 MB payload locally with AES-256-GCM using the plaintext DEK and binds tenant=42 as AAD, then immediately zeroes the plaintext DEK from RAM.",
    scene: draw({
      appTone: "done",
      dbTone: "done",
      tunnels: [["app", "db"]],
      pkts: [{ id: "write", host: "db", from: "app", text: "EDEK + Ciphertext", tone: "done" }],
      stack: [
        { label: "EDEK (Wrapped)", tone: "done", height: 0.56 },
        { label: "Nonce (12 B)" },
        { label: "AES-GCM Data", tone: "done" },
        { label: "Auth Tag + AAD", tone: "done" },
      ],
    }),
    counters: counters({ "Local cipher": "AES-256-GCM", "Plain DEK": "Wiped" }),
    lines: [3, 4],
  },
  {
    title: "Step 3: EDEK sits safely beside data",
    text: "The wrapped EDEK is stored right in the database row or file header. Even if an attacker steals the entire database backup, EDEK is useless without IAM permission to call kms.Decrypt.",
    scene: draw({
      dbTone: "done",
      attackerPulse: true,
      pkts: [{ id: "theft", host: "attacker", from: "db", text: "EDEK (opaque!)", tone: "active" }],
      stack: [
        { label: "EDEK (Needs KMS)", tone: "done" },
        { label: "Nonce" },
        { label: "Ciphertext" },
        { label: "GCM Tag" },
      ],
    }),
    counters: counters({ "DB leaked": "Yes", "Readable?": "No (no KMS)" }),
    lines: [4],
  },
  {
    title: "Decrypt and AAD context binding",
    text: "To read, the app sends EDEK and expected context (tenant=42) to kms.Decrypt. If an attacker moves tenant=99's EDEK into tenant=42's row, AAD verification rejects the swap!",
    scene: draw({
      appTone: "done",
      kmsTone: "done",
      attackerPulse: true,
      tunnels: [["app", "kms"]],
      pkts: [
        { id: "unwrap", host: "kms", from: "app", text: "EDEK + tenant=42", tone: "done" },
        { id: "swap", host: "app", from: "attacker", text: "Swap tenant=99!", lost: true },
      ],
      stack: [
        { label: "EDEK (tenant=99)", tone: "active" },
        { label: "Context: tenant=42", tone: "active" },
        { label: "KMS AAD Mismatch!", tone: "active" },
      ],
    }),
    lines: [5, 6],
  },
  {
    title: "Key rotation without re-encrypting PB",
    text: "When you rotate the KEK in KMS, KMS creates KEK v2 for new DEKs while keeping KEK v1 internally to unwrap older EDEKs. You get fresh key rotation with zero petabyte-scale re-encryption!",
    callout: { kind: "cost", text: "Rotating a KEK is instant; re-wrapping old EDEKs only happens if you retire KEK v1." },
    scene: draw({
      kmsTone: "done",
      dbTone: "done",
      stack: [
        { label: "KEK v2 -> New EDEK", tone: "done", height: 0.56 },
        { label: "KEK v1 -> Old EDEK", tone: "done" },
        { label: "PB Data Untouched" },
      ],
    }),
    counters: counters({ "KEK version": "v2 (v1 kept)", "Re-encrypt": "0 bytes" }),
  },
  {
    title: "The whole idea",
    text: "Encrypt bulk data at wire speed with per-object local DEKs, wrap only the 32-byte DEKs under a hardware-backed KMS KEK bound to AAD context, and wipe plaintext DEKs from memory.",
    scene: draw({
      appTone: "done",
      kmsTone: "done",
      dbTone: "done",
      tunnels: [
        ["app", "kms"],
        ["app", "db"],
      ],
      stack: [
        { label: "EDEK (KEK)", tone: "done", height: 0.56 },
        { label: "Nonce", tone: "done" },
        { label: "Ciphertext", tone: "done" },
        { label: "Tag + AAD", tone: "done" },
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const sizeMb = Number(values.sizeMb.trim());
  const ctx = values.context.trim();
  if (!Number.isInteger(sizeMb) || sizeMb < 1 || sizeMb > 10_000) {
    return { error: "Payload size must be a whole number from 1 to 10,000 MB." };
  }
  if (!ctx || ctx.length > 24 || !/^[a-zA-Z0-9_=:-]+$/.test(ctx)) {
    return { error: "Enter a short EncryptionContext like tenant=42." };
  }

  return {
    steps: [
      {
        title: "Step 1: KMS wraps 32-byte DEK",
        text: `Instead of sending ${sizeMb} MB to KMS, the app calls GenerateDataKey with context "${ctx}". KMS returns a 32-byte DEK and wrapped EDEK.`,
        scene: draw({
          appTone: "done",
          kmsTone: "done",
          tunnels: [["app", "kms"]],
          pkts: [{ id: "b-gdk", host: "app", from: "kms", text: `DEK + EDEK (${ctx})`, tone: "done" }],
          stack: [
            { label: "DEK (32 B)", tone: "done" },
            { label: `EDEK [${ctx}]`, tone: "done" },
          ],
        }),
        counters: counters({ "Sent to KMS": "32 B context", File: `${sizeMb} MB` }),
        lines: [1, 2],
      },
      {
        title: "Step 2: Local AES-GCM encryption",
        text: `The app encrypts all ${sizeMb} MB locally with AES-256-GCM, binds "${ctx}" as AAD, stores [EDEK, Nonce, Ciphertext, Tag], and wipes the DEK.`,
        scene: draw({
          appTone: "done",
          dbTone: "done",
          tunnels: [["app", "db"]],
          pkts: [{ id: "b-store", host: "db", from: "app", text: `${sizeMb} MB + EDEK`, tone: "done" }],
          stack: [
            { label: `EDEK [${ctx}]`, tone: "done" },
            { label: "Nonce" },
            { label: `${sizeMb} MB Cipher`, tone: "done" },
            { label: "GCM Tag", tone: "done" },
          ],
        }),
        counters: counters({ "KMS bytes": "32 B", "Local bytes": `${sizeMb} MB` }),
        lines: [3, 4],
      },
      {
        title: "Step 3: Context-verified unwrap",
        text: `On read, KMS unwraps EDEK only if the caller has IAM kms:Decrypt permission AND passes matching context "${ctx}".`,
        scene: draw({
          appTone: "done",
          kmsTone: "done",
          tunnels: [["app", "kms"]],
          pkts: [{ id: "b-unw", host: "kms", from: "app", text: `Unwrap (${ctx})`, tone: "done" }],
          stack: [
            { label: `AAD Match: ${ctx}`, tone: "done" },
            { label: "DEK Restored", tone: "done" },
          ],
        }),
        counters: counters({ Context: ctx, Status: "Decrypted safely" }),
        lines: [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "envelope-encryption-kms",
  title: "KMS Envelope Encryption (DEK/KEK)",
  seoTitle: "KMS Envelope Encryption (DEK & KEK), Animated",
  description:
    "See how envelope encryption uses a fast local DEK wrapped by a hardware-backed KMS KEK, and how AAD context binding blocks swapped ciphertexts.",
  intro:
    "Envelope encryption pairs local speed with hardware-backed key control. Each record is encrypted locally with a fresh Data Encryption Key (DEK), and only that 32-byte DEK is wrapped by a non-exportable Key Encryption Key (KEK) inside KMS.",
  code: [
    "kms.encrypt(50MB) -> FAILS (4 KB limit!)",
    "(dek, edek) = kms.generateDataKey(ctx)",
    "edek = wrap(kek, dek, aad=ctx)",
    "ct, tag = aesGcmEncrypt(dek, nonce, data, ctx)",
    "store(edek, nonce, ct, tag); zero(dek)",
    "dek = kms.decrypt(edek, aad=ctx)",
    "data = aesGcmDecrypt(dek, nonce, ct, tag, ctx)",
  ],
  steps,
  input: [
    { name: "sizeMb", label: "Payload size (MB, 1–10000)", value: "250" },
    { name: "context", label: "EncryptionContext (AAD)", value: "tenant=42" },
  ],
  questions: [
    {
      after: "Step 3: EDEK sits safely beside data",
      ask: "Why is it safe to store the encrypted DEK (EDEK) right next to the ciphertext in the database?",
      options: [
        "Only KMS holds the KEK needed to unwrap EDEK, gated by IAM and AAD context",
        "EDEK is hashed with SHA-256 and cannot be reversed",
        "The database automatically hides EDEK from backups",
      ],
      answer: 0,
      why: "Without access to the KMS KEK (and matching EncryptionContext), EDEK is indistinguishable from random bytes.",
    },
    {
      after: "Decrypt and AAD context binding",
      ask: "What attack does passing tenant=42 as EncryptionContext (AAD) prevent?",
      options: [
        "An attacker swapping another tenant's ciphertext and EDEK into tenant 42's row",
        "Brute-forcing AES-256 keys offline",
        "Exceeding the 4 KB KMS payload limit",
      ],
      answer: 0,
      why: "Binding tenant ID into both KMS EDEK wrapping and local AEAD AAD prevents cross-tenant ciphertext substitution.",
    },
  ],
  notes: [
    {
      title: "Data key caching tradeoffs",
      list: [
        "Calling GenerateDataKey on every tiny row can hit KMS rate limits at high QPS.",
        "Data key caching reuses a DEK for a bounded time/message cap (with unique nonces!) to cut KMS calls.",
        "Use a fresh 96-bit random nonce or counter per encryption under the same DEK—never reuse an AES-GCM nonce.",
      ],
    },
    {
      title: "AWS KMS envelope flow in practice",
      paragraphs: ["Cloud SDKs automate GenerateDataKey, AES-GCM framing, and EncryptionContext verification."],
      code: [
        {
          language: "Python",
          source: `res = kms.generate_data_key(KeyId=KEK_ID, KeySpec="AES_256",\n  EncryptionContext={"tenant": "42"})\n# Encrypt locally with res["Plaintext"], store res["CiphertextBlob"]`,
        },
      ],
    },
    {
      title: "Defense-in-depth checklist",
      list: [
        "Enforce IAM least privilege so backup roles cannot call kms:Decrypt.",
        "Always pass record-specific EncryptionContext (tenant_id, table, column) as AAD.",
        "Monitor CloudTrail for anomalous kms:Decrypt spikes across tenants.",
      ],
    },
  ],
  keywords: ["envelope encryption", "kms", "dek", "kek", "aes-gcm", "aad", "encryption context", "key rotation"],
  related: [
    { path: "/security/symmetric-aes-gcm", why: "How the local DEK encrypts and authenticates data with AES-GCM." },
    { path: "/security/hardware-security-modules", why: "Inside the tamper-resistant HSMs that hold the KEK." },
    { path: "/security/service-accounts-and-workload-id", why: "Managing credentials and KMS access without leaking secrets." },
  ],
};
