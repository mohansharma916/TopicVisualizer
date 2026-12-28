import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, ringStack, theatre } from "../security";

type Mode = "software" | "tpm" | "hsm";
type Attack = "memory-dump" | "tamper-boot" | "oracle-call";

const draw = theatre(
  {
    attacker: { piece: "phone", place: [-10, 7.8], name: "Attacker", bad: true },
    host: { piece: "server", place: [-2.5, 3], name: "App Server (RAM)" },
    hsm: { piece: "gate", place: [5, 3], name: "HSM / TPM Chip" },
    vault: { piece: "database", place: [11.5, 3], name: "Sealed Key SRAM" },
  },
  [
    ["attacker", "host"],
    ["host", "hsm"],
    ["hsm", "vault"],
  ],
);

const rings = (items: { label: string; tone?: Tone; pulse?: boolean }[]): Entity[] =>
  ringStack("hw-rings", [-5.4, 11.5], items);

const steps: Step[] = [
  {
    title: "Keys in host RAM can be stolen",
    text: "When a private key lives in a .pem file and loads into application RAM, a single buffer over-read, LFI bug, or stolen snapshot copies the raw key bytes. Attackers impersonate your server forever.",
    scene: draw({
      without: ["hsm", "vault"],
      red: ["host"],
      pulse: ["host"],
      props: [
        note("pem-leak", [-6.5, 6], "raw privkey!", { host: "attacker", from: "host", tone: "active" }),
        ...rings([
          { label: "Disk .pem", tone: "active" },
          { label: "Host OS", tone: "active" },
          { label: "App RAM (Stolen)", tone: "active", pulse: true },
        ]),
      ],
    }),
    counters: counters({ Storage: "Host RAM + Disk", Exportable: "Yes", Risk: "Full key theft" }),
    lines: [0],
  },
  {
    title: "Generate keys inside the HSM",
    text: "An HSM generates the keypair on its internal hardware RNG and marks it CKA_EXTRACTABLE = false. The private key is born inside tamper-resistant silicon and never crosses into host CPU memory.",
    callout: { kind: "idea", text: "Non-exportable means even root on the application server cannot read the private key bytes." },
    scene: draw({
      without: ["attacker"],
      green: ["hsm", "vault"],
      tunnels: [["hsm", "vault"]],
      props: [
        note("gen-key", [8.5, 4.4], "RNG -> Key", { host: "vault", from: "hsm", tone: "done" }),
        ...rings([
          { label: "Host RAM (Handle)", tone: "base" },
          { label: "PKCS#11 API", tone: "base" },
          { label: "HSM Boundary", tone: "done" },
          { label: "Key SRAM", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Attribute: "EXTRACTABLE=false", Host: "Handle only", Key: "Inside HSM" }),
    lines: [1],
  },
  {
    title: "Host sends hash, gets signature",
    text: "To sign a TLS handshake or release artifact, the host sends only the 32-byte SHA-256 digest over PKCS#11. The HSM signs inside its boundary and returns only the signature.",
    scene: draw({
      without: ["attacker"],
      green: ["host", "hsm", "vault"],
      tunnels: [["hsm", "vault"]],
      props: [
        note("digest-in", [1.5, 4.4], "SHA256(msg)", { host: "hsm", from: "host", tone: "base" }),
        note("sig-out", [-2.5, 5.8], "Signature", { host: "host", from: "hsm", tone: "done" }),
        ...rings([
          { label: "Send 32B Hash", tone: "base" },
          { label: "HSM C_Sign()", tone: "done" },
          { label: "Return Sig Only", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Input: "32B digest", Output: "Signature", "Key exposed": "0 bytes" }),
    lines: [2, 3],
  },
  {
    title: "Tamper mesh zeroizes on intrusion",
    text: "What if an attacker steals the physical HSM rack unit and tries microprobing or voltage glitching? FIPS 140-3 Level 3/4 enclosures wrap battery-backed SRAM in a tamper mesh that zeroizes keys in microseconds.",
    scene: draw({
      red: ["attacker"],
      green: ["hsm", "vault"],
      pulse: ["hsm"],
      props: [
        note("tamper-trip", [8.5, 4.4], "ZEROIZED!", { host: "vault", from: "hsm", tone: "active" }),
        ...rings([
          { label: "Drill / Glitch", tone: "active", pulse: true },
          { label: "Tamper Mesh", tone: "done" },
          { label: "SRAM Zeroized", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Standard: "FIPS 140-3 L3+", Sensors: "Mesh / Volt / Temp", Response: "Instant zeroize" }),
    lines: [4],
  },
  {
    title: "TPM binds keys to measured boot",
    text: "A motherboard TPM 2.0 chip hashes each boot stage into Platform Configuration Registers (PCRs). Sealed keys—such as disk-encryption keys—only unseal when PCRs match a clean, untampered OS boot chain.",
    callout: { kind: "idea", text: "Evil-maid tampering with the bootloader changes PCR4, so the TPM refuses to release the disk key." },
    scene: draw({
      without: ["attacker"],
      green: ["host", "hsm", "vault"],
      props: [
        ...rings([
          { label: "UEFI (PCR0)", tone: "done" },
          { label: "Bootloader (PCR4)", tone: "done" },
          { label: "TPM SRK", tone: "done" },
          { label: "Sealed Disk Key", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Chip: "TPM 2.0", Policy: "PCR0 + PCR4", "On tamper": "Unseal denied" }),
    lines: [5],
  },
  {
    title: "HSM key wrapping scales storage",
    text: "Hardware SRAM holds a limited number of key slots. To protect millions of tenant keys, the HSM wraps each key under its non-exportable Hardware Master Key and stores encrypted blobs safely in a database.",
    scene: draw({
      without: ["attacker"],
      green: ["hsm", "vault"],
      props: [
        note("wrapped-blob", [1.5, 4.4], "Wrap(MK, DEK)", { host: "host", from: "hsm", tone: "done" }),
        ...rings([
          { label: "DB Encrypted Blob", tone: "base" },
          { label: "Unwrap in HSM", tone: "done" },
          { label: "HSM Master Key", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Master Key": "Inside HSM", "Tenant Keys": "Wrapped blobs", Scale: "Millions" }),
  },
  {
    title: "Watch out: the signing oracle trap",
    text: "Non-exportable stops key theft, not misuse! If an attacker compromises the app server, they can call C_Sign on the local PKCS#11 socket to sign malware or fake tokens—using the HSM as a signing oracle.",
    callout: { kind: "watch-out", text: "Always pair HSMs with mTLS client auth, per-key RBAC, rate limits, and M-of-N quorum approvals." },
    scene: draw({
      red: ["host"],
      pulse: ["host"],
      green: ["vault"],
      props: [
        note("evil-hash", [-6.5, 6], "RCE -> C_Sign()", { host: "host", from: "attacker", tone: "active" }),
        note("oracle-req", [1.5, 4.4], "Evil digest!", { host: "hsm", from: "host", tone: "active" }),
        ...rings([
          { label: "Compromised Host", tone: "active", pulse: true },
          { label: "PKCS#11 Oracle", tone: "active" },
          { label: "Key Still Safe", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Key stolen?": "No", "Misuse risk": "Signing oracle", Fix: "Policy + Quorum" }),
    lines: [6],
  },
  {
    title: "Quorum M-of-N and HSM vs TPM",
    text: "Use HSMs for high-throughput FIPS 140-3 Level 3+ server/CA signing and M-of-N smartcard quorum admin control. Use TPMs for low-cost per-device identity, BitLocker/LUKS, and remote attestation. Tradeoff: HSMs cost more and add network latency.",
    callout: { kind: "cost", text: "Dedicated HSMs cost thousands and require clustered HA; cloud KMS/CloudHSM eases ops with per-call latency." },
    scene: draw({
      without: ["attacker"],
      green: ["host", "hsm", "vault"],
      props: [
        ...rings([
          { label: "M-of-N Quorum", tone: "done" },
          { label: "Audit + Rate Limit", tone: "done" },
          { label: "HSM / TPM Root", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ HSM: "High TPS, FIPS L3", TPM: "1 device, measured boot", Admin: "M-of-N quorum" }),
  },
  {
    title: "The whole idea",
    text: "HSMs and TPMs generate and use private keys strictly inside tamper-resistant hardware so raw secrets never touch host RAM. Pair non-exportable keys with PCR attestation, mTLS, and quorum policies to stop signing-oracle abuse.",
    scene: draw({
      without: ["attacker"],
      green: ["host", "hsm", "vault"],
      tunnels: [["hsm", "vault"]],
      props: [
        note("clean-sig", [1.5, 4.4], "Auth'd Sign()", { host: "hsm", from: "host", tone: "done" }),
        ...rings([
          { label: "App + mTLS Auth", tone: "done" },
          { label: "HSM / TPM Policy", tone: "done" },
          { label: "Non-Exportable Key", tone: "done" },
        ]),
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const mode = values.mode.trim().toLowerCase() as Mode;
  if (!mode) return { error: "Choose mode: software, tpm, or hsm." };
  if (mode !== "software" && mode !== "tpm" && mode !== "hsm") {
    return { error: "Mode must be software, tpm, or hsm." };
  }
  const attack = values.attack.trim().toLowerCase() as Attack;
  if (!attack) return { error: "Choose attack: memory-dump, tamper-boot, or oracle-call." };
  if (attack !== "memory-dump" && attack !== "tamper-boot" && attack !== "oracle-call") {
    return { error: "Attack must be memory-dump, tamper-boot, or oracle-call." };
  }

  const keyLeaked = mode === "software" && attack === "memory-dump";
  const bootBlocked = mode === "tpm" && attack === "tamper-boot";
  const oracleRisk = attack === "oracle-call";

  return {
    steps: [
      {
        title: `Key placement: ${mode.toUpperCase()}`,
        text:
          mode === "software"
            ? "The private key sits in host OS memory as raw bytes so the app can compute signatures directly in CPU RAM."
            : mode === "tpm"
              ? "The key is sealed inside the motherboard TPM 2.0 chip and bound to expected boot PCR measurements."
              : "The key is generated inside a dedicated FIPS 140-3 HSM with CKA_EXTRACTABLE = false.",
        scene: draw({
          without: mode === "software" ? ["hsm", "vault", "attacker"] : ["attacker"],
          green: mode === "software" ? [] : ["hsm", "vault"],
          props: [
            ...rings(
              mode === "software"
                ? [{ label: "Host OS", tone: "base" }, { label: "Raw Key in RAM", tone: "active" }]
                : [{ label: "Host (Handle)", tone: "base" }, { label: mode.toUpperCase(), tone: "done" }, { label: "Sealed Key", tone: "done" }],
            ),
          ],
        }),
        counters: counters({ Mode: mode.toUpperCase(), "In RAM": mode === "software" ? "Raw key" : "Handle only" }),
        lines: mode === "software" ? [0] : mode === "tpm" ? [1, 5] : [1, 2],
      },
      {
        title: `Attack outcome: ${attack}`,
        text: keyLeaked
          ? "Memory dump extracts the raw private key straight from app RAM. The attacker can now forge signatures offline forever."
          : bootBlocked
            ? "Boot tampering alters PCR4. The TPM detects the PCR mismatch and refuses to unseal the key—stopping offline theft."
            : oracleRisk
              ? `Raw key stays safe${mode === "software" ? " only if unpatched; actually software leaks too" : ""}, but host RCE abuses the signing API as an oracle unless mTLS, rate limits, and quorum policy block it.`
              : `Under ${mode.toUpperCase()}, ${attack} fails to extract raw key bytes because secrets never leave hardware silicon.`,
        scene: draw({
          red: keyLeaked || oracleRisk ? ["host"] : [],
          green: keyLeaked ? [] : ["hsm", "vault"],
          pulse: keyLeaked || oracleRisk ? ["host"] : ["hsm"],
          props: [
            note("b-atk", [-6.5, 6], attack, { host: "host", from: "attacker", tone: "active" }),
            ...rings([
              { label: keyLeaked ? "Key Stolen!" : "Key Unexported", tone: keyLeaked ? "active" : "done", pulse: keyLeaked },
              { label: oracleRisk ? "Oracle Misuse!" : bootBlocked ? "PCR Blocked" : "Hardware Guard", tone: oracleRisk ? "active" : "done" },
            ]),
          ],
        }),
        counters: counters({
          "Raw key safe?": keyLeaked ? "NO (stolen)" : "YES",
          "Needs API auth?": oracleRisk ? "YES (oracle)" : "Always good",
        }),
        lines: keyLeaked ? [0] : bootBlocked ? [5] : oracleRisk ? [6] : [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "hardware-security-modules",
  title: "HSMs, TPMs & Non-Exportable Keys",
  seoTitle: "HSMs, TPMs & Non-Exportable Keys Explained",
  description:
    "See why software keys in RAM leak, how HSMs and TPMs keep non-exportable keys inside tamper-resistant silicon, and how to stop signing-oracle abuse.",
  intro:
    "Private keys stored on disk or in application RAM can be stolen through memory bugs, backups, or compromised servers. Hardware Security Modules (HSMs) and TPMs generate keys inside isolated silicon so signing happens inside hardware and raw keys never leave.",
  code: [
    "pem = read('/etc/ssl/key.pem')  # Exposed in RAM",
    "h = hsm.keygen(extractable=False) # Born in HSM",
    "digest = sha256(message)          # 32 bytes",
    "sig = pkcs11.C_Sign(h, digest)    # Inside HSM",
    "on_tamper_mesh(): zeroize_sram()  # FIPS L3+",
    "tpm.unseal(key, expected_pcrs)    # PCR check",
    "require(mtls && quorum_policy)    # Stop oracle",
  ],
  steps,
  input: [
    { name: "mode", label: "Key boundary (software, tpm, hsm)", value: "hsm" },
    { name: "attack", label: "Attack (memory-dump, tamper-boot, oracle-call)", value: "memory-dump" },
  ],
  questions: [
    {
      after: "Host sends hash, gets signature",
      ask: "When an application server uses an HSM over PKCS#11, what actually leaves the HSM during signing?",
      options: [
        "Only the resulting cryptographic signature, never the private key bytes",
        "A temporary copy of the private key encrypted for the host's RAM",
        "Both the private key and the public certificate on every request",
      ],
      answer: 0,
      why: "The host sends the 32-byte digest into the HSM, which computes the signature internally and returns only the signature.",
    },
    {
      after: "Watch out: the signing oracle trap",
      ask: "If an attacker gains remote code execution on a server connected to an HSM, what risk remains even with CKA_EXTRACTABLE = false?",
      options: [
        "They can use the HSM as a signing oracle by calling C_Sign unless access controls and quorum policies stop them",
        "They can dump the HSM's battery-backed SRAM directly over standard HTTP",
        "Non-exportable keys automatically expire after one unauthorized call",
      ],
      answer: 0,
      why: "Non-exportable keys prevent exfiltration, not unauthorized use—compromised hosts can still ask the HSM to sign malicious payloads unless restricted.",
    },
  ],
  notes: [
    {
      title: "HSM vs TPM 2.0",
      list: [
        "HSM: High-throughput cryptographic appliance (FIPS 140-3 Level 3/4) for CAs, payment PINs, and cloud KMS roots.",
        "TPM 2.0: Low-cost motherboard chip tying device identity and disk encryption keys to measured boot PCRs.",
        "Secure Enclave / TEE: CPU-integrated hardware isolation for mobile passkeys and biometrics.",
      ],
    },
    {
      title: "FIPS 140-3 Tamper Response",
      paragraphs: [
        "Level 3 and Level 4 HSMs enclose key SRAM in epoxy potting and fine conductive meshes. Any physical drill attempt, voltage glitch, or extreme temperature shift immediately triggers zeroization.",
      ],
    },
    {
      title: "Stopping Signing-Oracle Abuse",
      paragraphs: [
        "Treat HSM signing calls as privileged operations: authenticate callers with client certificates (mTLS), scope keys per service, enforce rate limits, and require M-of-N smartcard quorum approval for root CA or code-signing actions.",
      ],
    },
  ],
  keywords: [
    "HSM",
    "TPM 2.0",
    "non-exportable keys",
    "PKCS#11",
    "FIPS 140-3",
    "signing oracle",
    "measured boot PCR",
  ],
  related: [
    { path: "/security/envelope-encryption-kms", why: "See how cloud KMS uses HSM-backed master keys to wrap data encryption keys." },
    { path: "/security/trusted-execution-environments", why: "Follow the UEFI-to-kernel boot measurements recorded in TPM PCRs." },
    { path: "/security/side-channel-timing-and-spectre", why: "Explore physical voltage and clock glitch attacks that tamper meshes defend against." },
  ],
};
