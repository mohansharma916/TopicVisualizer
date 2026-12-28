import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { note, ringStack, theatre } from "../security";

type Scheme = "x25519" | "ml-kem-768" | "hybrid";

const draw = theatre(
  {
    client: { piece: "phone", place: [-10, 3], name: "Client" },
    tap: { piece: "router", place: [-2, 3], name: "Network Tap" },
    server: { piece: "server", place: [6, 3], name: "TLS Server" },
    vault: { piece: "database", place: [-2, 8.2], name: "Quantum Archive", bad: true },
  },
  [
    ["client", "tap"],
    ["tap", "server"],
    ["tap", "vault"],
  ],
);

const rings = (items: { label: string; tone?: Tone; pulse?: boolean }[]): Entity[] =>
  ringStack("pqc-rings", [-5.4, 11.5], items);

const schemeInfo: Record<Scheme, { pkBytes: number; ctBytes: number; shorSafe: boolean; latticeSafe: boolean; label: string }> = {
  x25519: { pkBytes: 32, ctBytes: 32, shorSafe: false, latticeSafe: true, label: "X25519 only" },
  "ml-kem-768": { pkBytes: 1184, ctBytes: 1088, shorSafe: true, latticeSafe: false, label: "ML-KEM-768 only" },
  hybrid: { pkBytes: 1216, ctBytes: 1120, shorSafe: true, latticeSafe: true, label: "X25519+ML-KEM-768" },
};

const steps: Step[] = [
  {
    title: "TLS 1.3 protects traffic today",
    text: "A client and server negotiate an X25519 Diffie-Hellman key exchange and encrypt traffic with AES-256-GCM. Passive eavesdroppers on the wire cannot solve the elliptic-curve discrete log today.",
    scene: draw({
      without: ["vault"],
      green: ["client", "server"],
      tunnels: [
        ["client", "tap"],
        ["tap", "server"],
      ],
      props: [
        note("tls-hello", [2.5, 4.4], "X25519 + AES-256", { host: "server", from: "client", tone: "done" }),
        ...rings([
          { label: "X25519 ECDH", tone: "done" },
          { label: "HKDF Session Key", tone: "done" },
          { label: "AES-256-GCM", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Key exchange": "32 B", Encryption: "AES-256-GCM", Status: "Safe today" }),
    lines: [0],
  },
  {
    title: "Harvest Now, Decrypt Later tap",
    text: "State-level attackers tap backbone fiber today and archive encrypted handshakes plus ciphertext onto petabyte storage. They do not need to break X25519 right now—only wait until quantum hardware matures.",
    callout: { kind: "watch-out", text: "Data needing 10–25 years of secrecy (health records, defense secrets, keys) is already exposed to HNDL." },
    scene: draw({
      red: ["tap"],
      pulse: ["vault"],
      tunnels: [
        ["client", "tap"],
        ["tap", "server"],
      ],
      props: [
        note("wire-pkt", [2.5, 4.4], "ECDHE + Cipher", { host: "server", from: "client" }),
        note("hndl-copy", [-5.6, 8.2], "Saved 2026", { host: "vault", from: "tap", tone: "active" }),
        ...rings([
          { label: "Captured Wire", tone: "active", pulse: true },
          { label: "X25519 Share", tone: "base" },
          { label: "Archived Cipher", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Threat: "HNDL", Stored: "Handshake + Data", Horizon: "10-20 yrs" }),
    lines: [1],
  },
  {
    title: "Shor's algorithm breaks RSA and ECDH",
    text: "A Cryptographically Relevant Quantum Computer runs Shor's algorithm using Quantum Fourier Transforms to find hidden periods in polynomial time. It factors RSA moduli and solves ECDLP, deriving old session keys.",
    scene: draw({
      red: ["vault"],
      pulse: ["vault"],
      props: [
        note("shor-break", [-5.6, 8.2], "QFT -> Secret Key", { host: "vault", tone: "active" }),
        ...rings([
          { label: "RSA-2048 (Broken)", tone: "active", pulse: true },
          { label: "X25519 (Broken)", tone: "active", pulse: true },
          { label: "ECDSA (Broken)", tone: "active", pulse: true },
        ]),
      ],
    }),
    counters: counters({ Algorithm: "Shor QFT", "RSA / ECC": "Polynomial break", Impact: "Past HNDL read" }),
    lines: [2],
  },
  {
    title: "Symmetric AES-256 stays resilient",
    text: "Grover's quantum search only gives a quadratic speedup against symmetric ciphers and hashes, halving effective bit strength. Doubling keys—AES-256 and SHA-384—leaves 128+ bits of quantum security intact.",
    callout: { kind: "idea", text: "Public-key key exchange and signatures are the urgent bottleneck, not AES-256 or SHA-256." },
    scene: draw({
      green: ["client", "server"],
      tunnels: [
        ["client", "tap"],
        ["tap", "server"],
      ],
      props: [
        ...rings([
          { label: "X25519 (Broken)", tone: "active" },
          { label: "SHA-384 (192b PQ)", tone: "done" },
          { label: "AES-256 (128b PQ)", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Grover speedup": "Sqrt(2^n)", "AES-256 PQ bits": "128 bits", "Asymmetric ECDH": "Broken" }),
  },
  {
    title: "Module lattices hide secrets in noise",
    text: "ML-KEM (NIST FIPS 203, formerly Kyber) relies on Module Learning With Errors (MLWE). Adding small secret noise vectors to linear matrix equations over a polynomial ring defeats both classical and Shor quantum attacks.",
    scene: draw({
      without: ["vault"],
      green: ["client", "server"],
      props: [
        ...rings([
          { label: "Matrix A (Public)", tone: "base" },
          { label: "Secret s + Noise e", tone: "done" },
          { label: "t = A*s + e (MLWE)", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Standard: "FIPS 203", Problem: "Module-LWE", "Period finding": "Immune" }),
    lines: [3],
  },
  {
    title: "ML-KEM encapsulation replaces ECDH",
    text: "The server sends an ML-KEM-768 encapsulation key (1,184 B). The client generates a fresh secret, encapsulates it into a 1,088 B ciphertext using the public key, and the server decapsulates with its secret key.",
    scene: draw({
      green: ["client", "server"],
      tunnels: [
        ["client", "tap"],
        ["tap", "server"],
      ],
      props: [
        note("ml-pk", [-6.2, 4.4], "ek (1184 B)", { host: "client", from: "server", tone: "done" }),
        note("ml-ct", [2.5, 4.4], "ct (1088 B)", { host: "server", from: "client", tone: "done" }),
        ...rings([
          { label: "KeyGen -> (ek, dk)", tone: "base" },
          { label: "Encaps(ek) -> ct", tone: "done" },
          { label: "Decaps(dk, ct) -> ss", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Public key": "1,184 B", Ciphertext: "1,088 B", "Shared secret": "32 B" }),
    lines: [4, 5],
  },
  {
    title: "Hybrid X25519 + ML-KEM-768 defense",
    text: "What if a new mathematical flaw breaks ML-KEM? Hybrid X25519MLKEM768 runs both exchanges in parallel and mixes both secrets via HKDF. Traffic stays safe unless both classical ECC and lattices fall.",
    callout: { kind: "cost", text: "Tradeoff: ClientHello grows by ~1.2 KB, which can push a single TCP packet past the 1,460 B MSS." },
    scene: draw({
      green: ["client", "server"],
      tunnels: [
        ["client", "tap"],
        ["tap", "server"],
      ],
      props: [
        note("hyb-msg", [2.5, 4.4], "X25519 || ML-KEM", { host: "server", from: "client", tone: "done" }),
        note("hndl-fail", [-5.6, 8.2], "No QFT / Lattice", { host: "vault", from: "tap", tone: "muted" }),
        ...rings([
          { label: "X25519 Secret", tone: "done" },
          { label: "ML-KEM-768 Secret", tone: "done" },
          { label: "HKDF Combiner", tone: "done" },
          { label: "TLS 1.3 Key", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Combiner: "HKDF(ss1 || ss2)", "Key share": "1,216 B", "Defense in depth": "Dual" }),
    lines: [6, 7],
  },
  {
    title: "Quantum-safe signatures seal certs",
    text: "Authentication cannot be broken retroactively—only impersonated once a CRQC arrives. Migrating TLS certificates and code signing to ML-DSA (FIPS 204) or stateless hash-based SLH-DSA (FIPS 205) stops quantum forgery.",
    scene: draw({
      without: ["vault"],
      green: ["client", "server"],
      tunnels: [
        ["client", "tap"],
        ["tap", "server"],
      ],
      props: [
        ...rings([
          { label: "ML-DSA (FIPS 204)", tone: "done" },
          { label: "SLH-DSA (FIPS 205)", tone: "done" },
          { label: "Hybrid X25519+KEM", tone: "done" },
          { label: "AES-256-GCM", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Signatures: "ML-DSA / SLH-DSA", KEM: "X25519MLKEM768", Agility: "Required" }),
  },
  {
    title: "The whole idea",
    text: "Shor's algorithm breaks RSA and ECC retroactively against recorded traffic. Deploy hybrid X25519 + ML-KEM-768 key exchange now to stop Harvest Now, Decrypt Later while preserving classical security and cryptographic agility.",
    scene: draw({
      green: ["client", "server"],
      tunnels: [
        ["client", "tap"],
        ["tap", "server"],
      ],
      props: [
        note("safe-wire", [2.5, 4.4], "Hybrid PQ TLS", { host: "server", from: "client", tone: "done" }),
        ...rings([
          { label: "X25519 + ML-KEM", tone: "done" },
          { label: "HKDF-SHA384", tone: "done" },
          { label: "AES-256-GCM", tone: "done" },
        ]),
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const rawScheme = values.scheme.trim().toLowerCase();
  if (!rawScheme) return { error: "Choose a key exchange: x25519, ml-kem-768, or hybrid." };
  if (rawScheme !== "x25519" && rawScheme !== "ml-kem-768" && rawScheme !== "hybrid") {
    return { error: "Scheme must be x25519, ml-kem-768, or hybrid." };
  }
  const years = readNumber(values.years, "Data secrecy lifetime (years)", 1, 50);
  if (typeof years === "string") return { error: years };

  const info = schemeInfo[rawScheme];
  const crqcRisk = years >= 10;
  const hndlBroken = !info.shorSafe && crqcRisk;

  return {
    steps: [
      {
        title: `Handshake with ${info.label}`,
        text: `Client and server run ${info.label}. The client share is ${info.pkBytes} bytes and server reply is ${info.ctBytes} bytes, deriving a 32-byte shared secret for AES-256-GCM.`,
        scene: draw({
          without: ["vault"],
          green: ["client", "server"],
          tunnels: [
            ["client", "tap"],
            ["tap", "server"],
          ],
          props: [
            note("b-share", [2.5, 4.4], `${info.pkBytes} B share`, { host: "server", from: "client", tone: "done" }),
            ...rings([
              { label: info.label, tone: "done" },
              { label: `${info.pkBytes + info.ctBytes} B wire`, tone: "base" },
            ]),
          ],
        }),
        counters: counters({ Scheme: info.label, "Wire bytes": info.pkBytes + info.ctBytes, "Secrecy target": `${years} yrs` }),
        lines: rawScheme === "x25519" ? [0] : rawScheme === "ml-kem-768" ? [4, 5] : [6, 7],
      },
      {
        title: `HNDL archive held ${years} years`,
        text: `An attacker taps the wire and stores the handshake for ${years} years. ${hndlBroken ? "Because X25519 falls to Shor's QFT once a CRQC arrives, archived sessions decrypt later." : info.shorSafe ? "Even if a CRQC arrives during those years, Shor's algorithm cannot break Module-LWE." : "Short lifetime lowers CRQC odds, though X25519 remains vulnerable once quantum machines scale."}`,
        scene: draw({
          red: hndlBroken ? ["tap", "vault"] : ["tap"],
          pulse: hndlBroken ? ["vault"] : [],
          tunnels: [
            ["client", "tap"],
            ["tap", "server"],
          ],
          props: [
            note("b-archive", [-5.6, 8.2], `${years}y archive`, { host: "vault", from: "tap", tone: hndlBroken ? "active" : "base" }),
            ...rings([
              { label: info.shorSafe ? "Shor Safe" : "Shor Vulnerable", tone: info.shorSafe ? "done" : "active", pulse: hndlBroken },
              { label: info.latticeSafe ? "ECC Fallback Safe" : "Lattice Only", tone: info.latticeSafe ? "done" : "base" },
            ]),
          ],
        }),
        counters: counters({ "Shor safe": info.shorSafe ? "Yes" : "No", "Lattice safe": info.latticeSafe ? "Yes" : "No", Verdict: info.shorSafe && info.latticeSafe ? "Dual-protected" : info.shorSafe ? "PQ only" : "HNDL risk" }),
        lines: info.shorSafe ? [6, 7] : [1, 2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "post-quantum-cryptography",
  title: "Post-Quantum Crypto & ML-KEM",
  seoTitle: "Post-Quantum Cryptography: Shor's Attack & ML-KEM",
  description:
    "See how Shor's quantum algorithm breaks RSA and ECDH via Harvest Now, Decrypt Later, and how hybrid X25519 + ML-KEM-768 defends TLS.",
  intro:
    "Large quantum computers running Shor's algorithm will break RSA and elliptic-curve cryptography, letting attackers decrypt traffic they record today. Post-quantum schemes like ML-KEM use hard lattice problems—often paired with X25519 in hybrid TLS—to keep data safe now and later.",
  code: [
    "ss_ecc = X25519(sk_client, pk_server)  # 32B",
    "tap.store(handshake, ciphertext)       # HNDL",
    "quantum_shor(pk_server) -> sk_server   # Broken",
    "pk, dk = MLKEM768.KeyGen()             # MLWE",
    "ct, ss_pq = MLKEM768.Encaps(pk)        # 1088B",
    "ss_pq = MLKEM768.Decaps(dk, ct)        # 32B",
    "ss = HKDF(ss_ecc || ss_pq, transcript) # Hybrid",
    "key = HKDF_Expand(ss, 'aes-256-gcm')",
  ],
  steps,
  input: [
    { name: "scheme", label: "Key exchange (x25519, ml-kem-768, hybrid)", value: "hybrid" },
    { name: "years", label: "Secrecy lifetime in years (1-50)", value: "15" },
  ],
  questions: [
    {
      after: "Harvest Now, Decrypt Later tap",
      ask: "Why must organizations migrate key exchange to post-quantum algorithms before large quantum computers exist?",
      options: [
        "Attackers can archive encrypted traffic today and decrypt it once a quantum computer arrives",
        "Quantum computers can already factor RSA-2048 keys in real time over the internet",
        "AES-256 keys shrink to 32 bits against Shor's algorithm",
      ],
      answer: 0,
      why: "Harvest Now, Decrypt Later means confidentiality lifetime starts today: recorded ECDH/RSA handshakes can be decrypted years later.",
    },
    {
      after: "Hybrid X25519 + ML-KEM-768 defense",
      ask: "Why does TLS 1.3 pair X25519 with ML-KEM-768 instead of immediately dropping X25519?",
      options: [
        "Hybrid key derivation stays secure as long as at least one of ECC or Module-LWE remains unbroken",
        "ML-KEM-768 cannot derive a 256-bit key on its own",
        "Combining them shrinks the TLS ClientHello below 64 bytes",
      ],
      answer: 0,
      why: "Hybridization protects against both future quantum computers (via ML-KEM) and any unforeseen classical cryptanalysis of new lattice assumptions (via X25519).",
    },
  ],
  notes: [
    {
      title: "NIST Post-Quantum Standards (2024)",
      list: [
        "FIPS 203 (ML-KEM / Kyber): Module-Lattice Key-Encapsulation Mechanism for key exchange (ML-KEM-512, 768, 1024).",
        "FIPS 204 (ML-DSA / Dilithium): Lattice-based digital signatures for TLS certificates and code signing.",
        "FIPS 205 (SLH-DSA / SPHINCS+): Stateless hash-based signatures as a conservative non-lattice backup.",
      ],
    },
    {
      title: "Hybrid Key Exchange in TLS 1.3",
      paragraphs: [
        "Browsers and CDNs deploy X25519MLKEM768 (draft-ietf-tls-ecdhe-mlkem). Both shared secrets are concatenated and fed into the TLS 1.3 key schedule, requiring only ~1.2 KB extra bandwidth per handshake with sub-millisecond lattice math.",
      ],
    },
    {
      title: "Grover vs Shor: Asymmetric vs Symmetric",
      paragraphs: [
        "Shor's algorithm gives an exponential speedup against integer factorization (RSA) and discrete logarithms (DH, ECDH, ECDSA). Grover's algorithm offers at most a quadratic speedup for brute-force search, so AES-256 and SHA-384 remain quantum-safe.",
      ],
    },
  ],
  keywords: [
    "post-quantum cryptography",
    "ML-KEM",
    "Kyber",
    "Shor algorithm",
    "X25519MLKEM768",
    "harvest now decrypt later",
    "lattice cryptography",
  ],
  related: [
    { path: "/security/diffie-hellman-key-exchange", why: "Review classical Diffie-Hellman key exchange that ML-KEM replaces or augments." },
    { path: "/security/cryptographic-agility", why: "Learn how to inventory and swap algorithms cleanly without breaking clients." },
    { path: "/security/forward-secrecy", why: "Understand why ephemeral key exchange matters alongside post-quantum resistance." },
  ],
};
