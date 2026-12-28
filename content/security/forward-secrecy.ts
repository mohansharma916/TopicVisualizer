import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { wordRow } from "../security";

const PLACES: Record<string, Place> = {
  client: [-10, 2.5],
  tap: [-1, 2.5],
  server: [8, 2.5],
  archive: [-1, 7.5],
  attacker: [8, 7.5],
};

type PktSpec = { id: string; host: keyof typeof PLACES; from: keyof typeof PLACES; text: string; tone?: Tone; lost?: boolean };

function draw({
  clientTone,
  tapTone,
  serverTone,
  archiveTone,
  serverRed,
  tapPulse,
  archivePulse,
  attackerPulse,
  tunnelOn,
  pkts = [],
  row,
  extra = [],
}: {
  clientTone?: Tone;
  tapTone?: Tone;
  serverTone?: Tone;
  archiveTone?: Tone;
  serverRed?: boolean;
  tapPulse?: boolean;
  archivePulse?: boolean;
  attackerPulse?: boolean;
  tunnelOn?: boolean;
  pkts?: PktSpec[];
  row?: { text: string; tone?: Tone }[];
  extra?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: PLACES.client, name: "client", tone: clientTone },
    { id: "tap", piece: "router", place: PLACES.tap, name: "passive wiretap", tone: tapTone, pulse: tapPulse },
    { id: "server", piece: "server", place: PLACES.server, name: "bank.example", tone: serverRed ? "active" : serverTone, pulse: serverRed },
    { id: "archive", piece: "database", place: PLACES.archive, name: "recorded traffic", tone: archiveTone, pulse: archivePulse },
    { id: "attacker", piece: "phone", place: PLACES.attacker, name: "attacker", tone: "active", pulse: attackerPulse },
  ];
  const links: LinkSpec[] = [
    ["client", "tap", { flow: 1 }],
    ["tap", "server", { flow: 1 }],
    ...(tunnelOn ? ([["client", "server", { dashed: true, tone: "done" as const }]] as LinkSpec[]) : []),
    ["tap", "archive", {}],
    ["server", "attacker", {}],
    ["attacker", "archive", {}],
  ];
  return topology(nodes, links, [
    ...pkts.map((p) =>
      packetAt(p.id, p.host, p.from, p.host === "client" ? rightOf(PLACES.client) : leftOf(PLACES[p.host]), p.text, {
        tone: p.tone,
        lost: p.lost,
      }),
    ),
    ...(row ? wordRow("pfs-row", [-6.5, 11.5], row, row.map((c) => Math.max(1.5, c.text.length * 0.25 + 0.55))) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Harvest now, decrypt later",
    text: "An attacker taps an ISP fiber link. They cannot crack strong AES traffic today, so they record gigabytes of encrypted TLS handshakes and ciphertexts onto disk—waiting for one future mistake.",
    scene: draw({
      tapTone: "active",
      tapPulse: true,
      archiveTone: "active",
      pkts: [{ id: "cap", host: "archive", from: "tap", text: "Save Sess #1..9", tone: "active" }],
    }),
    counters: counters({ Recorded: "9 TLS sessions", Readable: "Not yet" }),
  },
  {
    title: "Static RSA key transport (no PFS)",
    text: "In legacy TLS_RSA cipher suites, the client picks a secret, encrypts it directly under the server's long-term RSA public key, and sends RSA_Enc(secret) across the wire.",
    scene: draw({
      clientTone: "done",
      serverTone: "done",
      pkts: [{ id: "rsa-kex", host: "server", from: "client", text: "RSA_Enc(PMS)" }],
      row: [{ text: "Client PMS" }, { text: "Server RSA Pub", tone: "active" }, { text: "Same key all year" }],
    }),
    lines: [0, 1],
  },
  {
    title: "One stolen key unlocks every archive",
    text: "A year later, the attacker steals the server's RSA private key from an old backup or Heartbleed bug. Feeding that single key into the recorded archive immediately decrypts every past session!",
    callout: { kind: "watch-out", text: "Without forward secrecy, compromising one long-term key destroys years of past privacy." },
    scene: draw({
      serverRed: true,
      archiveTone: "active",
      archivePulse: true,
      attackerPulse: true,
      pkts: [
        { id: "steal-rsa", host: "attacker", from: "server", text: "RSA Priv Key", tone: "active" },
        { id: "unlock-all", host: "archive", from: "attacker", text: "ALL DECRYPTED!", tone: "active" },
      ],
      row: [
        { text: "RSA Priv", tone: "active" },
        { text: "-> Unlocks #1", tone: "active" },
        { text: "-> Unlocks #9", tone: "active" },
      ],
    }),
    counters: counters({ "Past sessions exposed": "9 of 9 (100%)" }),
    lines: [1],
  },
  {
    title: "Ephemeral ECDHE: fresh keys per session",
    text: "With Ephemeral Elliptic-Curve Diffie-Hellman (ECDHE), client and server generate throwaway secrets x and y for a single handshake, exchanging only public shares g^x and g^y over the wire.",
    callout: { kind: "idea", text: "Ephemeral means temporary: every new TLS connection creates a brand-new x and y." },
    scene: draw({
      clientTone: "done",
      serverTone: "done",
      pkts: [
        { id: "gx", host: "server", from: "client", text: "g^x", tone: "done" },
        { id: "gy", host: "client", from: "server", text: "g^y", tone: "done" },
      ],
      row: [
        { text: "Client secret x", tone: "done" },
        { text: "Public g^x, g^y" },
        { text: "Server secret y", tone: "done" },
      ],
    }),
    lines: [2, 3],
  },
  {
    title: "Identity key signs, never encrypts",
    text: "The server's long-term private key only signs its ephemeral g^y share to stop MitM tampering. It never encrypts or derives the session traffic key itself.",
    scene: draw({
      clientTone: "done",
      serverTone: "done",
      tunnelOn: true,
      pkts: [{ id: "sig-gy", host: "client", from: "server", text: "g^y + Sign(g^y)", tone: "done" }],
      row: [
        { text: "Sign Key: Auth only", tone: "done" },
        { text: "ECDHE: Traffic Key", tone: "done" },
      ],
    }),
    lines: [4],
  },
  {
    title: "Derive session key and wipe RAM",
    text: "Both peers compute shared secret g^(xy), derive symmetric keys via HKDF, finish the session, and immediately wipe x, y, and g^(xy) from memory. Nothing that can reconstruct the key remains on disk.",
    scene: draw({
      clientTone: "done",
      serverTone: "done",
      tunnelOn: true,
      row: [
        { text: "Session Key = HKDF(g^xy)", tone: "done" },
        { text: "x, y Wiped from RAM", tone: "done" },
      ],
    }),
    counters: counters({ "Server disk": "Sign key only", "x, y": "Erased" }),
    lines: [5],
  },
  {
    title: "Steal the server key: past stays sealed",
    text: "Now the attacker compromises bank.example and steals the long-term signing key. Against yesterday's archive, that key is useless: signatures verify past g^y values, they cannot recover wiped x or y!",
    scene: draw({
      serverRed: true,
      archiveTone: "done",
      attackerPulse: true,
      pkts: [
        { id: "steal-ec", host: "attacker", from: "server", text: "Sign Priv Key", tone: "active" },
        { id: "fail-dec", host: "archive", from: "attacker", text: "Cannot decrypt!", lost: true },
      ],
      row: [
        { text: "Sign Key stolen", tone: "active" },
        { text: "g^x, g^y public only" },
        { text: "Archive stays locked", tone: "done" },
      ],
    }),
    counters: counters({ "Past sessions exposed": "0 of 9 (0%)" }),
    lines: [5],
  },
  {
    title: "Pitfall: static TLS session ticket keys",
    text: "TLS session resumption tickets encrypt session state under a server Session Ticket Encryption Key (STEK). If you never rotate the STEK—or share one across fleets for months—stealing it breaks PFS for resumed sessions!",
    callout: { kind: "watch-out", text: "Rotate TLS session ticket keys hourly, or disable tickets if you cannot rotate them safely." },
    scene: draw({
      serverRed: true,
      attackerPulse: true,
      pkts: [{ id: "stek", host: "attacker", from: "server", text: "Static STEK!", tone: "active" }],
      row: [
        { text: "Static STEK", tone: "active" },
        { text: "Resumed sessions exposed", tone: "active" },
      ],
    }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Decouple identity from confidentiality: sign handshakes with long-term keys, derive traffic keys from ephemeral ECDHE exchanges, wipe ephemeral secrets after each session, and rotate session ticket keys frequently.",
    scene: draw({
      clientTone: "done",
      serverTone: "done",
      archiveTone: "done",
      tunnelOn: true,
      row: [
        { text: "Long-term: Sign only", tone: "done" },
        { text: "Ephemeral: ECDHE + Wipe", tone: "done" },
        { text: "STEK: Rotate hourly", tone: "done" },
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const cipher = values.cipher.trim().toUpperCase();
  const sessions = Number(values.sessions.trim());
  if (cipher !== "ECDHE" && cipher !== "RSA") {
    return { error: "Cipher must be ECDHE or RSA." };
  }
  if (!Number.isInteger(sessions) || sessions < 1 || sessions > 10_000) {
    return { error: "Recorded sessions must be a whole number from 1 to 10,000." };
  }
  const isPfs = cipher === "ECDHE";

  return {
    steps: [
      {
        title: `Step 1: Wiretap records ${sessions} sessions`,
        text: isPfs
          ? `Clients connect using ECDHE. The tap records ${sessions} handshakes containing public ephemeral shares g^x and signed g^y.`
          : `Clients connect using static RSA key transport. The tap records ${sessions} ciphertexts carrying RSA_Enc(PMS).`,
        scene: draw({
          tapPulse: true,
          archiveTone: "active",
          pkts: [{ id: "b-rec", host: "archive", from: "tap", text: `${sessions}x ${cipher}`, tone: "active" }],
        }),
        counters: counters({ Cipher: cipher, Recorded: sessions }),
        lines: isPfs ? [2, 3, 4] : [0],
      },
      {
        title: "Step 2: Long-term server key stolen",
        text: `Months later, an attacker leaks bank.example's long-term private key and tests it against the ${sessions} archived sessions.`,
        scene: draw({
          serverRed: true,
          attackerPulse: true,
          pkts: [{ id: "b-steal", host: "attacker", from: "server", text: "Server PrivKey", tone: "active" }],
        }),
        counters: counters({ "Server key": "Compromised" }),
        lines: isPfs ? [5] : [1],
      },
      {
        title: isPfs ? "Step 3: 0 past sessions decrypted" : `Step 3: All ${sessions} sessions exposed`,
        text: isPfs
          ? `Because x and y were wiped after each handshake, the stolen signing key cannot compute g^(xy). All ${sessions} past sessions remain safe.`
          : `Using the stolen RSA key, the attacker decrypts every RSA_Enc(PMS) and reads all ${sessions} recorded sessions.`,
        scene: draw({
          serverRed: true,
          archiveTone: isPfs ? "done" : "active",
          archivePulse: !isPfs,
          pkts: [
            {
              id: "b-try",
              host: "archive",
              from: "attacker",
              text: isPfs ? "Sealed (0 read)" : `${sessions} Decrypted!`,
              tone: isPfs ? "done" : "active",
              lost: isPfs,
            },
          ],
        }),
        counters: counters({ "Exposed sessions": isPfs ? `0 of ${sessions}` : `${sessions} of ${sessions}` }),
        lines: isPfs ? [5] : [1],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "forward-secrecy",
  title: "Perfect Forward Secrecy (PFS)",
  seoTitle: "Perfect Forward Secrecy (PFS) & ECDHE Explained",
  description:
    "See how recording TLS traffic unlocks past sessions under static RSA, and how ephemeral ECDHE protects history even when the server key leaks.",
  intro:
    "Perfect Forward Secrecy guarantees that stealing a server's long-term private key today cannot decrypt traffic recorded yesterday. TLS 1.3 enforces PFS by dropping static RSA key transport and deriving every session key from ephemeral ECDHE.",
  code: [
    "legacy RSA: client sends Enc(serverPub, pms)",
    "  if serverPriv stolen -> decrypt all past!",
    "ECDHE: client picks x, sends g^x",
    "ECDHE: server picks y, sends g^y",
    "server signs g^y with long-term privKey",
    "key = HKDF(g^(xy)); wipe x, y, g^(xy)",
    "rotate session ticket keys (STEK) hourly",
  ],
  steps,
  input: [
    { name: "cipher", label: "Key exchange: ECDHE or RSA", value: "ECDHE" },
    { name: "sessions", label: "Recorded sessions (1–10000)", value: "50" },
  ],
  questions: [
    {
      after: "One stolen key unlocks every archive",
      ask: "Why does static RSA key transport fail forward secrecy?",
      options: [
        "Every session's pre-master secret is encrypted under the same long-term RSA key",
        "RSA keys are shorter than elliptic curve keys",
        "RSA signatures cannot be verified offline",
      ],
      answer: 0,
      why: "Anyone recording RSA_Enc(PMS) can decrypt it years later as soon as the single RSA private key leaks.",
    },
    {
      after: "Steal the server key: past stays sealed",
      ask: "What happens if an attacker steals the server's long-term signing key under ECDHE?",
      options: [
        "They can impersonate future connections until revoked, but cannot decrypt past recorded sessions",
        "They can decrypt both past and future sessions",
        "They can reconstruct ephemeral secrets x and y from the signature",
      ],
      answer: 0,
      why: "A signing key lets an attacker MitM future sessions until revoked, but past g^(xy) secrets are unrecoverable once wiped.",
    },
  ],
  notes: [
    {
      title: "TLS 1.3 made PFS mandatory",
      list: [
        "TLS 1.3 removed static RSA and static DH cipher suites completely.",
        "Only ephemeral key exchanges (ECDHE over X25519 / P-256, plus post-quantum hybrid ML-KEM) remain.",
        "In TLS 1.2, disable TLS_RSA_* suites and prefer ECDHE-ECDSA or ECDHE-RSA suites.",
      ],
    },
    {
      title: "Checking your server's TLS 1.2 / 1.3 suites",
      paragraphs: ["Verify that static RSA key exchange is disabled so legacy clients cannot negotiate a non-PFS cipher."],
      code: [
        {
          language: "Nginx",
          source: `ssl_protocols TLSv1.2 TLSv1.3;\nssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256;\nssl_session_tickets off; # unless STEK rotates hourly`,
        },
      ],
    },
    {
      title: "Forward secrecy vs Post-Compromise Security",
      list: [
        "Forward Secrecy protects past sessions if a key leaks today.",
        "Post-Compromise Security (e.g. Signal's Double Ratchet) heals future sessions after a temporary compromise.",
        "Always check session ticket rotation and memory zeroing in long-running proxies.",
      ],
    },
  ],
  keywords: ["perfect forward secrecy", "pfs", "ecdhe", "ephemeral keys", "tls 1.3", "harvest now decrypt later", "stek"],
  related: [
    { path: "/security/diffie-hellman-key-exchange", why: "How two parties agree on g^(xy) over a public channel." },
    { path: "/security/man-in-the-middle", why: "Why ephemeral shares still need a long-term signature." },
    { path: "/networking/tls", why: "See ECDHE and CertificateVerify inside the TLS 1.3 handshake." },
  ],
};
