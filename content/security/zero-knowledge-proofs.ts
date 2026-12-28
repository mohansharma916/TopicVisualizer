import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, topology, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  issuer: [-10, 1],
  prover: [-10, 7],
  verifier: [1, 4],
  service: [10, 1],
  attacker: [10, 7],
};

type DrawOpts = {
  proverTone?: Tone;
  verifierTone?: Tone;
  serviceTone?: Tone;
  attackerTone?: Tone;
  verifierPulse?: boolean;
  attackerPulse?: boolean;
  packets?: Entity[];
  row?: { text: string; tone?: Tone }[];
};

function draw({
  proverTone,
  verifierTone,
  serviceTone,
  attackerTone = "active",
  verifierPulse = false,
  attackerPulse = false,
  packets = [],
  row,
}: DrawOpts = {}): Scene {
  return topology(
    [
      { id: "issuer", piece: "server", place: NODES.issuer, name: "Trusted Issuer", tone: "done" },
      { id: "prover", piece: "phone", place: NODES.prover, name: "Prover (Wallet)", tone: proverTone },
      { id: "verifier", piece: "gate", place: NODES.verifier, name: "Verifier Gate", tone: verifierTone, pulse: verifierPulse },
      { id: "service", piece: "database", place: NODES.service, name: "Protected Service", tone: serviceTone },
      { id: "attacker", piece: "phone", place: NODES.attacker, name: "Spy / Forger", tone: attackerTone, pulse: attackerPulse },
    ],
    [
      ["issuer", "prover", { tone: "done", dashed: true }],
      ["prover", "verifier", { tone: proverTone ?? "base", flow: 1 }],
      ["verifier", "service", { tone: serviceTone ?? "base", flow: serviceTone === "done" ? 1 : 0 }],
      ["verifier", "attacker", { tone: "active" }],
      ["prover", "attacker", { tone: "active" }],
    ],
    [
      ...(row ? wordRow("zkp-row", [-4.6, 11.5], row) : []),
      ...packets,
    ],
  );
}

const steps: Step[] = [
  {
    title: "Sharing raw IDs leaks private data",
    text: "Proving you are 18+ by uploading a driver's license gives every website your birthdate, address, and ID number. A single database breach or wiretap exposes permanent identity records.",
    scene: draw({
      proverTone: "active",
      verifierTone: "active",
      attackerPulse: true,
      packets: [
        packetAt("raw-id", "verifier", "prover", leftOf(NODES.verifier), "DOB: 1998-04-12", { tone: "active" }),
        packetAt("leak-id", "attacker", "verifier", leftOf(NODES.attacker), "Stolen PII!", { tone: "active" }),
      ],
      row: [
        { text: "DOB Exposed", tone: "active" },
        { text: "Name & ID Leaked", tone: "active" },
      ],
    }),
    counters: counters({ Shared: "Full DOB + ID", Breach: "PII exposed" }),
  },
  {
    title: "Issuer seals secret in commitment",
    text: "A government issuer signs a cryptographic commitment C = H(age, salt) onto the user's wallet. The verifier trusts the issuer's public key and never needs to see the underlying age value.",
    callout: { kind: "idea", text: "A commitment locks in a secret value without revealing it, like a sealed opaque envelope." },
    scene: draw({
      proverTone: "done",
      packets: [
        packetAt("cred", "prover", "issuer", rightOf(NODES.prover), "Signed C(age,r)", { tone: "done" }),
      ],
      row: [
        { text: "Private: age, salt", tone: "base" },
        { text: "Signed C = Commit", tone: "done" },
      ],
    }),
    counters: counters({ Wallet: "Signed C", Verifier: "Knows Issuer PK" }),
    lines: [0],
  },
  {
    title: "Prover commits with fresh randomness",
    text: "To prove knowledge of witness x without revealing x, the prover picks a fresh random blinding nonce k, computes R = g^k mod p, and sends R to the verifier. R looks uniformly random.",
    scene: draw({
      proverTone: "done",
      packets: [
        packetAt("commit-r", "verifier", "prover", leftOf(NODES.verifier), "Commit R = g^k", { tone: "done" }),
      ],
      row: [
        { text: "Secret x", tone: "base" },
        { text: "Nonce k", tone: "done" },
        { text: "Send R = g^k", tone: "done" },
      ],
    }),
    counters: counters({ Witness: "Hidden x", Blinding: "Fresh k", Sent: "R" }),
    lines: [1],
  },
  {
    title: "Verifier sends unpredictable challenge",
    text: "The verifier picks an unpredictable random challenge c and sends it back. Because R was already committed before c was known, a cheating prover without x cannot work backward to fake a valid reply.",
    scene: draw({
      verifierTone: "done",
      packets: [
        packetAt("chal-c", "prover", "verifier", rightOf(NODES.prover), "Challenge c", { tone: "base" }),
      ],
      row: [
        { text: "R committed", tone: "done" },
        { text: "Random c", tone: "base" },
        { text: "Cannot pre-bake", tone: "done" },
      ],
    }),
    counters: counters({ Challenge: "Random c", Role: "Blocks forgery" }),
    lines: [2],
  },
  {
    title: "Response proves truth, hides secret",
    text: "The prover returns s = k + c*x. The verifier checks g^s == R * Y^c mod p (or circuit age >= 18). Because k masks x like a one-time pad, the verifier learns zero bits of x.",
    scene: draw({
      proverTone: "done",
      verifierTone: "done",
      serviceTone: "done",
      packets: [
        packetAt("resp-s", "verifier", "prover", leftOf(NODES.verifier), "s = k + c*x", { tone: "done" }),
        packetAt("ok-grant", "service", "verifier", leftOf(NODES.service), "Age >= 18: TRUE", { tone: "done" }),
      ],
      row: [
        { text: "g^s == R * Y^c", tone: "done" },
        { text: "Age >= 18 Verified", tone: "done" },
        { text: "0 bits leaked", tone: "done" },
      ],
    }),
    counters: counters({ Equation: "g^s == R*Y^c", Result: "TRUE", "Leaked bits": 0 }),
    lines: [3, 4],
  },
  {
    title: "Reusing nonce k leaks the secret",
    text: "If a buggy wallet reuses the same blinding nonce k across two proofs (c1, s1) and (c2, s2), an eavesdropper subtracts s1 - s2 = (c1 - c2)*x and divides to extract the private key x instantly.",
    callout: { kind: "watch-out", text: "Always generate a CSPRNG or deterministic RFC 6979 nonce per proof—never reuse k." },
    scene: draw({
      proverTone: "active",
      attackerPulse: true,
      packets: [
        packetAt("reuse1", "attacker", "prover", leftOf(NODES.attacker), "(c1, s1) same k", { tone: "active" }),
      ],
      row: [
        { text: "s1 = k + c1*x", tone: "active" },
        { text: "s2 = k + c2*x", tone: "active" },
        { text: "x = ds / dc !", tone: "active" },
      ],
    }),
    counters: counters({ Bug: "Repeated k", Outcome: "Secret x recovered" }),
    lines: [5],
  },
  {
    title: "Fiat-Shamir & circuit soundness",
    text: "Non-interactive ZKPs replace the live verifier with c = H(R, statement, domain) via Fiat-Shamir. Missing domain tags allow cross-site replay, and under-constrained arithmetic circuits let attackers wrap negative ages mod p.",
    scene: draw({
      verifierTone: "done",
      verifierPulse: true,
      packets: [
        packetAt("nizk", "verifier", "prover", leftOf(NODES.verifier), "NIZK (R, s, ctx)", { tone: "done" }),
      ],
      row: [
        { text: "c = H(R, ctx)", tone: "done" },
        { text: "Range Check >= 18", tone: "done" },
        { text: "Replay Blocked", tone: "done" },
      ],
    }),
    counters: counters({ Transform: "Fiat-Shamir", Guard: "Domain + Range" }),
    lines: [6],
  },
  {
    title: "Three guarantees: C, S, ZK",
    text: "Every ZKP satisfies Completeness (honest prover passes), Soundness (cheater cannot forge), and Zero-Knowledge (transcript reveals nothing). Tradeoffs include prover CPU cost and trusted setup ceremonies in SNARKs versus transparent STARKs.",
    callout: { kind: "cost", text: "Groth16 proofs are tiny (~200 B) but need a per-circuit trusted setup; STARKs skip setup with larger proofs." },
    scene: draw({
      proverTone: "done",
      verifierTone: "done",
      serviceTone: "done",
      row: [
        { text: "Completeness", tone: "done" },
        { text: "Soundness", tone: "done" },
        { text: "Zero-Knowledge", tone: "done" },
      ],
    }),
    counters: counters({ SNARK: "~200 B, setup", STARK: "~50 KB, transparent" }),
  },
  {
    title: "The whole idea",
    text: "Zero-knowledge proofs verify mathematical statements—like age >= 18 or secret ownership—without revealing the witness. Fresh randomness, domain-bound Fiat-Shamir challenges, and strict range constraints keep secrets private and proofs unforgeable.",
    scene: draw({
      proverTone: "done",
      verifierTone: "done",
      serviceTone: "done",
      packets: [
        packetAt("final-zkp", "verifier", "prover", leftOf(NODES.verifier), "ZK Proof", { tone: "done" }),
        packetAt("final-ok", "service", "verifier", leftOf(NODES.service), "Access OK", { tone: "done" }),
      ],
      row: [
        { text: "Private Witness", tone: "base" },
        { text: "Sound Proof", tone: "done" },
        { text: "Zero PII Shared", tone: "done" },
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const age = readNumber(values.age, "Prover's private age", 10, 99);
  if (typeof age === "string") return { error: age };
  const minAge = readNumber(values.minAge, "Minimum required age", 13, 65);
  if (typeof minAge === "string") return { error: minAge };

  const diff = age - minAge;
  const valid = diff >= 0;

  return {
    steps: [
      {
        title: `Wallet seals age ${age} in commitment`,
        text: `The issuer signs a commitment over private age ${age} and random salt. The verifier only learns the issuer's signature is valid and waits for a proof that age >= ${minAge}.`,
        scene: draw({
          proverTone: "done",
          packets: [packetAt("b-cred", "prover", "issuer", rightOf(NODES.prover), `C(age=${age})`, { tone: "done" })],
          row: [
            { text: `Private: ${age}`, tone: "base" },
            { text: `Rule >= ${minAge}`, tone: "done" },
          ],
        }),
        counters: counters({ "Private age": age, Requirement: `>= ${minAge}` }),
        lines: [0],
      },
      {
        title: valid ? "Range proof passes with 0 bits leaked" : "Soundness rejects under-age prover",
        text: valid
          ? `Delta = ${diff} >= 0 fits the bit-decomposed range circuit. With fresh nonce k and Fiat-Shamir challenge c, the verifier accepts age >= ${minAge} without learning ${age}.`
          : `Delta = ${diff} < 0 fails the bit-range constraint in the circuit. Soundness guarantees no valid witness exists, so the verifier blocks access.`,
        scene: draw({
          proverTone: valid ? "done" : "active",
          verifierTone: valid ? "done" : "active",
          serviceTone: valid ? "done" : undefined,
          verifierPulse: !valid,
          packets: [
            packetAt("b-proof", "verifier", "prover", leftOf(NODES.verifier), valid ? "Valid ZK Proof" : "Bad Witness", { tone: valid ? "done" : "active" }),
            ...(valid ? [packetAt("b-allow", "service", "verifier", leftOf(NODES.service), "Access OK", { tone: "done" })] : []),
          ],
          row: [
            { text: `Delta = ${diff}`, tone: valid ? "done" : "active" },
            { text: valid ? "Accepted" : "Rejected", tone: valid ? "done" : "active" },
            { text: "Age Hidden", tone: "done" },
          ],
        }),
        counters: counters({ "age - min": diff, Outcome: valid ? "Verified" : "Rejected", "Age leaked": "None" }),
        lines: valid ? [3, 4, 6] : [4, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "zero-knowledge-proofs",
  title: "Zero-Knowledge Proofs (ZKP)",
  seoTitle: "Zero-Knowledge Proofs (ZKP) Explained Step by Step",
  description:
    "Learn how zero-knowledge proofs verify secret knowledge or age >= 18 without exposing private data, and see why nonce reuse breaks them.",
  intro:
    "Zero-knowledge proofs let a prover convince a verifier that a statement is true without revealing the secret behind it. Instead of uploading raw IDs or passwords, cryptographic commitments and randomized challenges verify eligibility while keeping private values hidden.",
  code: [
    "C = Commit(age, salt)       # Signed by Issuer",
    "k = csprng(); R = g^k mod p # Fresh blinding",
    "c = random_challenge()      # Unpredictable",
    "s = k + c * x               # Masked response",
    "verify: g^s == R * Y^c && range(age - 18)",
    "if k1 == k2: x = (s1 - s2) / (c1 - c2) # Leak",
    "c = Hash(R, statement, domain) # Fiat-Shamir",
  ],
  steps,
  input: [
    { name: "age", label: "Prover's private age (10-99)", value: "24" },
    { name: "minAge", label: "Required minimum age (13-65)", value: "18" },
  ],
  questions: [
    {
      after: "Response proves truth, hides secret",
      ask: "Why does sending s = k + c*x not reveal the secret x to the verifier?",
      options: [
        "The fresh random nonce k masks x like a one-time pad while still satisfying g^s == R * Y^c",
        "The verifier only hashes s and discards it before checking the equation",
        "The challenge c is always zero so c*x vanishes",
      ],
      answer: 0,
      why: "Because k is uniformly random and unknown to the verifier, s = k + c*x is uniformly distributed and reveals zero information about x.",
    },
    {
      after: "Reusing nonce k leaks the secret",
      ask: "What goes wrong if a prover reuses the same random nonce k across two proofs with different challenges c1 and c2?",
      options: [
        "An attacker subtracts s1 - s2 and divides by c1 - c2 to recover the secret x",
        "The verifier crashes with a division-by-zero error",
        "The trusted issuer's public key expires immediately",
      ],
      answer: 0,
      why: "With two linear equations in two unknowns (k and x), k cancels out in s1 - s2 = (c1 - c2)*x, completely exposing x.",
    },
  ],
  notes: [
    {
      title: "The Three ZKP Properties",
      list: [
        "Completeness: an honest prover with a valid witness always convinces an honest verifier.",
        "Soundness: a cheating prover without a valid witness cannot forge a proof except with negligible probability.",
        "Zero-Knowledge: the verifier learns only that the statement is true—nothing about the witness itself.",
      ],
    },
    {
      title: "Interactive vs Non-Interactive (Fiat-Shamir)",
      paragraphs: [
        "In interactive proofs, the verifier sends a live random challenge c. The Fiat-Shamir heuristic makes proofs non-interactive by computing c = H(commitment, statement, context), so anyone can verify the proof offline—provided the hash binds context to prevent cross-site replay.",
      ],
    },
    {
      title: "Common ZKP Implementation Bugs",
      paragraphs: [
        "Real-world ZK vulnerabilities rarely break the underlying elliptic curve. They come from nonce reuse, missing domain separation in Fiat-Shamir hashes, or under-constrained circuits where an attacker picks field-wrapping inputs.",
      ],
    },
  ],
  keywords: [
    "zero-knowledge proof",
    "ZKP",
    "Fiat-Shamir",
    "zk-SNARK",
    "zk-STARK",
    "commitment scheme",
    "privacy-preserving identity",
  ],
  related: [
    { path: "/security/digital-signatures", why: "Understand Schnorr-style signatures, which are Fiat-Shamir zero-knowledge proofs of key knowledge." },
    { path: "/security/pii-anonymization-and-k-anonymity", why: "Compare zero-knowledge minimization with dataset anonymization techniques." },
    { path: "/security/oidc-identity-tokens", why: "Contrast traditional identity claims in OIDC tokens with minimal-disclosure ZK credentials." },
  ],
};
