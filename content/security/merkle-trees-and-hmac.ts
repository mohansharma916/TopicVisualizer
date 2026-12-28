import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, topology, type Place } from "../networking";

const CLIENT: Place = [-9.5, 2.5];
const LOG: Place = [0, 2.5];
const AUDITOR: Place = [9.5, 2.5];
const ATTACKER: Place = [0, 6.2];

function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).toUpperCase().padStart(4, "0").slice(0, 4);
}

const LEAVES = ["tx0:pay", "tx1:buy", "tx2:ssh", "tx3:cfg"];
const H = LEAVES.map((l) => shortHash(l));
const H01 = shortHash(`${H[0]}|${H[1]}`);
const H23 = shortHash(`${H[2]}|${H[3]}`);
const ROOT = shortHash(`${H01}|${H23}`);

type Layer = { label: string; tone?: Tone; height?: number };

function draw({
  stack,
  active,
  bad,
  pulse,
  pkt,
  extra = [],
}: {
  stack?: Layer[];
  active?: "client" | "log" | "auditor";
  bad?: "log" | "attacker";
  pulse?: "attacker" | "auditor" | "log";
  pkt?: { host: "client" | "log" | "auditor" | "attacker"; from: "client" | "log" | "auditor" | "attacker"; text: string; tone?: Tone };
  extra?: Entity[];
}): Scene {
  const tone = (id: string): Tone | undefined => (bad === id ? "active" : active === id ? "done" : undefined);
  return topology(
    [
      { id: "client", piece: "phone", place: CLIENT, name: "service", tone: tone("client") },
      { id: "log", piece: "database", place: LOG, name: "log / API", tone: tone("log"), pulse: pulse === "log" },
      { id: "auditor", piece: "server", place: AUDITOR, name: "auditor", tone: tone("auditor"), pulse: pulse === "auditor" },
      { id: "attacker", piece: "phone", place: ATTACKER, name: "attacker", tone: "active", pulse: pulse === "attacker" },
    ],
    [
      ["client", "log", { flow: 1 }],
      ["log", "auditor", { flow: 1 }],
      ["attacker", "log"],
    ],
    [
      ...(pkt ? [packetAt("pkt", pkt.host, pkt.from, leftOf(pkt.host === "log" ? LOG : pkt.host === "auditor" ? AUDITOR : CLIENT), pkt.text, { tone: pkt.tone })] : []),
      ...(stack ? headerStack("stk", [-6.2, 11.5], stack) : []),
      ...extra,
    ],
  );
}

const steps: Step[] = [
  {
    title: "Naive H(secret || msg) leaks state",
    text: 'An API authenticates tokens with SHA256(secret || "user=ann"). Because SHA-256 processes blocks sequentially, its output digest equals the internal chaining state after the final block.',
    scene: draw({
      active: "client",
      pkt: { host: "log", from: "client", text: "SHA(K||msg)" },
      stack: [
        { label: "Secret K", tone: "done" },
        { label: "user=ann" },
        { label: "SHA-256 State", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ Token: "user=ann", Construction: "H(K || msg)" }),
    lines: [0],
  },
  {
    title: "Length-extension forges admin rights",
    text: 'Knowing only the digest and key length, an attacker feeds the digest as SHA-256 state, appends padding + "&role=admin", and computes a valid SHA256(secret || msg || pad || "&role=admin")!',
    callout: { kind: "watch-out", text: "Any Merkle-Damgard hash (MD5, SHA-1, SHA-256, SHA-512) allows length extension on H(K || m)." },
    scene: draw({
      bad: "attacker",
      pulse: "attacker",
      pkt: { host: "log", from: "attacker", text: "+&role=admin!", tone: "active" },
      stack: [
        { label: "Digest State", tone: "active", height: 0.54 },
        { label: "MD Pad" },
        { label: "&role=admin", tone: "active", height: 0.56 },
        { label: "Valid MAC!", tone: "active" },
      ],
    }),
    counters: counters({ Forged: "&role=admin", "Key known?": "No!" }),
    lines: [1],
  },
  {
    title: "HMAC wraps the secret key twice",
    text: "HMAC computes H((K XOR opad) || H((K XOR ipad) || msg)). The outer hash seals the inner chaining state with a second secret mix, slamming the door on length extensions.",
    callout: { kind: "idea", text: "Never invent H(K || m). Always use HMAC-SHA256." },
    scene: draw({
      active: "log",
      pkt: { host: "log", from: "client", text: "HMAC OK", tone: "done" },
      stack: [
        { label: "K ^ opad", tone: "done", height: 0.54 },
        { label: "H(K^ipad || msg)", tone: "done", height: 0.5 },
        { label: "Outer SHA-256", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Inner: "H(K^ipad || m)", Outer: "Seals state" }),
    lines: [2, 3],
  },
  {
    title: "Compare MAC tags in constant time",
    text: "Checking tag == expected with == exits on the first wrong byte. Timing thousands of requests reveals valid tag bytes one by one. Always use constant-time comparison.",
    scene: draw({
      active: "log",
      pulse: "attacker",
      pkt: { host: "log", from: "attacker", text: "timing probe", tone: "active" },
      stack: [
        { label: "HMAC Tag", tone: "done" },
        { label: "ct_equal()", tone: "done", height: 0.56 },
        { label: "No timing leak", tone: "done" },
      ],
    }),
    counters: counters({ "Naive ==": "Leaks prefix", "ct_equal": "Constant time" }),
    lines: [4],
  },
  {
    title: "Single MACs do not anchor log history",
    text: "An insider or attacker with DB access can delete an audit row—or claim an entry never existed. To detect silent history edits, we organize all entries into a Merkle tree.",
    scene: draw({
      bad: "log",
      pulse: "log",
      stack: [
        { label: `L0:${H[0]}` },
        { label: `L1:${H[1]}` },
        { label: "L2:DELETED!", tone: "active", height: 0.54 },
        { label: `L3:${H[3]}` },
      ],
    }),
    counters: counters({ Threat: "Silent deletion", Entries: 4 }),
  },
  {
    title: "Merkle trees hash pairs to one root",
    text: `Leaves hash to ${H[0]}..${H[3]}, pairs hash to H01=${H01} and H23=${H23}, and the top hashes to a single Merkle Root ${ROOT} anchored externally.`,
    scene: draw({
      active: "auditor",
      pkt: { host: "auditor", from: "log", text: `Root ${ROOT}`, tone: "done" },
      stack: [
        { label: `H2:${H[2]}`, tone: "done" },
        { label: `H3:${H[3]}`, tone: "done" },
        { label: `H23:${H23}`, tone: "done", height: 0.5 },
        { label: `Root:${ROOT}`, tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ H01, H23, Root: ROOT }),
    lines: [5, 6],
  },
  {
    title: "Inclusion proofs need only O(log n) hashes",
    text: `To prove entry L2 (${LEAVES[2]}) is inside Root ${ROOT}, the auditor only receives H2 plus sibling hashes [H3=${H[3]}, H01=${H01}]—just 20 hashes even for 1 million logs!`,
    callout: { kind: "idea", text: "Certificate Transparency and Sigstore Rekor rely on Merkle inclusion proofs." },
    scene: draw({
      active: "auditor",
      pkt: { host: "auditor", from: "log", text: "Proof [H3, H01]", tone: "done" },
      stack: [
        { label: `Leaf H2:${H[2]}`, tone: "done" },
        { label: `Sib H3:${H[3]}`, tone: "base" },
        { label: `Sib H01:${H01}`, tone: "base" },
        { label: `Root=${ROOT}`, tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "1M logs": "20 hashes", Proof: "O(log n)" }),
    lines: [7],
  },
  {
    title: "Tampering one leaf breaks the pinned root",
    text: "If an attacker edits L2 in the database, H2 flips, changing H23 and producing Root' != Root. Because the old Root is pinned outside, the edit fails verification immediately.",
    scene: draw({
      bad: "log",
      pulse: "auditor",
      pkt: { host: "auditor", from: "log", text: "Root MISMATCH", tone: "active" },
      stack: [
        { label: "H2':DEAD", tone: "active" },
        { label: `Sib H3:${H[3]}` },
        { label: "H23':BEEF", tone: "active", height: 0.5 },
        { label: `Root'!=${ROOT}`, tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ Expected: ROOT, Computed: "MISMATCH" }),
    lines: [7, 8],
  },
  {
    title: "The whole idea",
    text: "Use HMAC with constant-time equality to authenticate messages without length-extension bugs. Anchor append-only audit logs with Merkle trees so any alteration invalidates the published root in O(log n) steps.",
    scene: draw({
      active: "auditor",
      pkt: { host: "auditor", from: "log", text: "Verified", tone: "done" },
      stack: [
        { label: "HMAC Auth", tone: "done" },
        { label: "ct_equal", tone: "done" },
        { label: "Merkle Proof", tone: "done", height: 0.5 },
        { label: `Root:${ROOT}`, tone: "done", height: 0.56 },
      ],
    }),
    lines: [2, 4, 7, 8],
  },
];

export const build: BuildSteps = (values) => {
  const idx = readNumber(values.leafIndex, "Leaf index", 0, 3);
  if (typeof idx === "string") return { error: idx };
  const mode = (values.tamper ?? "").trim().toLowerCase();
  if (mode !== "clean" && mode !== "tamper") {
    return { error: "State must be 'clean' or 'tamper'." };
  }

  const leafHash = mode === "tamper" ? shortHash(`${LEAVES[idx]}-EVIL`) : H[idx];
  const sib1Idx = idx ^ 1;
  const sib1Hash = H[sib1Idx];
  const pairHash = idx < 2 ? shortHash(idx === 0 ? `${leafHash}|${sib1Hash}` : `${sib1Hash}|${leafHash}`) : shortHash(idx === 2 ? `${leafHash}|${sib1Hash}` : `${sib1Hash}|${leafHash}`);
  const sib2Label = idx < 2 ? `H23:${H23}` : `H01:${H01}`;
  const computedRoot = idx < 2 ? shortHash(`${pairHash}|${H23}`) : shortHash(`${H01}|${pairHash}`);
  const ok = computedRoot === ROOT;

  return {
    steps: [
      {
        title: `Inclusion proof for leaf L${idx} (${LEAVES[idx]})`,
        text: `To verify L${idx} without reading all 4 logs, the verifier starts with ${mode === "tamper" ? "tampered " : ""}leaf hash ${leafHash} and sibling hashes L${sib1Idx} (${sib1Hash}) and ${sib2Label}.`,
        scene: draw({
          active: ok ? "auditor" : undefined,
          bad: ok ? undefined : "log",
          pkt: { host: "auditor", from: "log", text: `Proof L${idx}`, tone: ok ? "done" : "active" },
          stack: [
            { label: `L${idx}:${leafHash}`, tone: ok ? "done" : "active" },
            { label: `Sib L${sib1Idx}:${sib1Hash}`, tone: "base" },
            { label: `Sib ${sib2Label}`, tone: "base" },
          ],
        }),
        counters: counters({ Leaf: `L${idx} (${LEAVES[idx]})`, Siblings: 2 }),
        lines: [5, 7],
      },
      {
        title: ok ? `Root ${computedRoot} matches pinned ${ROOT}` : `Tampered root ${computedRoot} != ${ROOT}`,
        text: ok
          ? `Hashing up yields pair ${pairHash} and Root ${computedRoot}, matching the anchored Root ${ROOT}. Log inclusion is cryptographically proven.`
          : `Hashing up yields pair ${pairHash} and Root ${computedRoot}, which mismatches pinned Root ${ROOT}. Tampering at L${idx} is caught immediately.`,
        scene: draw({
          active: ok ? "auditor" : undefined,
          bad: ok ? undefined : "log",
          pulse: ok ? undefined : "auditor",
          pkt: { host: "auditor", from: "log", text: ok ? "Root OK" : "Root FAIL", tone: ok ? "done" : "active" },
          stack: [
            { label: `L${idx}:${leafHash}`, tone: ok ? "done" : "active" },
            { label: `Pair:${pairHash}`, tone: ok ? "done" : "active", height: 0.48 },
            { label: `Got:${computedRoot}`, tone: ok ? "done" : "active", height: 0.56 },
            { label: `Pin:${ROOT}`, tone: "done", height: 0.56 },
          ],
        }),
        counters: counters({ Computed: computedRoot, Pinned: ROOT, Valid: ok ? "Yes" : "No" }),
        lines: [6, 7, 8],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "merkle-trees-and-hmac",
  title: "HMAC Authentication & Merkle Logs",
  seoTitle: "HMAC Authentication & Merkle Tree Proofs Explained",
  description:
    "See why naive H(key || msg) falls to length-extension attacks, how HMAC seals messages safely, and how Merkle trees prove audit log integrity.",
  intro:
    "Naive keyed hashes leak their internal state and let attackers extend messages without knowing the secret key. HMAC eliminates length-extension attacks with a nested two-key wrap, while Merkle trees let auditors verify log entries against one pinned root in logarithmic time.",
  code: [
    "bad: tag = SHA256(key || msg) // state exposed!",
    "attack: SHA256_resume(tag, pad || '&admin=1')",
    "HMAC(K, m) = H((K^opad) || H((K^ipad) || m))",
    "  outer hash seals inner chaining state",
    "verify: use constant_time_equal(got, expected)",
    "Merkle leaf: H_i = SHA256(0x00 || entry_i)",
    "Merkle node: H_ab = SHA256(0x01 || H_a || H_b)",
    "proof(i): return sibling hashes up to Root",
    "check: computed_root == pinned_root",
  ],
  steps,
  input: [
    { name: "leafIndex", label: "Audit log entry (0 to 3)", value: "2" },
    { name: "tamper", label: "State: clean or tamper", value: "tamper" },
  ],
  questions: [
    {
      after: "Length-extension forges admin rights",
      ask: "Why does SHA256(secret || msg) fall to a length-extension attack?",
      options: [
        "SHA-256 outputs only 64 bits",
        "The digest reveals the internal hash state so anyone can append padded data",
        "SHA-256 keys must be prime numbers",
      ],
      answer: 1,
      why: "Merkle-Damgard hashes output their final chaining registers directly, letting an attacker resume hashing.",
    },
    {
      after: "Inclusion proofs need only O(log n) hashes",
      ask: "Roughly how many sibling hashes are needed to prove one entry in a Merkle tree of 1,048,576 logs?",
      options: ["20 hashes", "524,288 hashes", "1,048,575 hashes"],
      answer: 0,
      why: "A binary Merkle tree of 2^20 leaves has height 20, so an inclusion proof contains just 20 sibling hashes.",
    },
  ],
  notes: [
    {
      title: "HMAC verification in Python",
      paragraphs: [
        "Always generate keys with a CSPRNG (at least 32 bytes for HMAC-SHA256) and compare digests with hmac.compare_digest so wrong bytes cannot leak through timing differences.",
      ],
      code: [
        {
          language: "Python",
          source: `import hashlib, hmac

def sign(key: bytes, msg: bytes) -> bytes:
    return hmac.new(key, msg, hashlib.sha256).digest()

def verify(key: bytes, msg: bytes, tag: bytes) -> bool:
    expected = sign(key, msg)
    return hmac.compare_digest(expected, tag)`,
        },
      ],
    },
    {
      title: "Domain separation in Merkle trees",
      list: [
        "Prefix leaf hashes with 0x00 and internal nodes with 0x01 (RFC 6962 style) so an attacker cannot submit a 64-byte leaf that impersonates an internal node.",
        "Anchor the Merkle Root in an external, tamper-resistant place (witness network, signed timestamp, or WORM storage).",
        "To prove logs were only appended—never rewritten—use a Merkle consistency proof between old Root and new Root.",
      ],
    },
    {
      title: "Where you see this in production",
      list: [
        "Webhook signatures (Stripe, GitHub) use HMAC-SHA256 + timestamp to prevent replay and tampering.",
        "Certificate Transparency (CT) logs use Merkle trees so browsers verify every TLS certificate was publicly logged.",
        "Software supply chains (Sigstore Rekor) record release signatures in Merkle-backed transparency logs.",
      ],
    },
  ],
  keywords: ["hmac", "length extension", "merkle tree", "inclusion proof", "audit log", "constant time", "sha-256"],
  related: [
    { path: "/security/webhook-signature-verification", why: "Apply HMAC + timestamps to authenticate incoming webhooks safely." },
    { path: "/security/digital-signatures", why: "Compare symmetric HMAC secrets with public-key signatures." },
    { path: "/security/supply-chain-attacks", why: "How transparency logs verify artifact integrity." },
  ],
};
