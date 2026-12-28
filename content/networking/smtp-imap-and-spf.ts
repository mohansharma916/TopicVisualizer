import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type Place } from "../networking";

const NODES: Record<string, Place> = {
  sender: [-10, 4],
  msa: [-4, 4],
  dns: [2.5, -2],
  mta: [2.5, 4],
  imap: [9, 4],
  bob: [9, 9.5],
};

type Pkt = {
  id: string;
  host: keyof typeof NODES;
  from: keyof typeof NODES;
  place: Place;
  text: string;
  tone?: Tone;
  lost?: boolean;
};

type DrawOpts = {
  active?: keyof typeof NODES;
  pulse?: keyof typeof NODES;
  badMta?: boolean;
  packets?: Pkt[];
  extra?: Entity[];
};

function draw({ active, pulse, badMta, packets = [], extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined => (active === id ? "done" : undefined);
  return topology(
    [
      { id: "sender", piece: "phone", place: NODES.sender, name: "alice@a.test", tone: toneOf("sender") },
      { id: "msa", piece: "server", place: NODES.msa, name: "a.test MSA (:587)", tone: toneOf("msa") },
      { id: "dns", piece: "database", place: NODES.dns, name: "DNS (MX/TXT)", tone: toneOf("dns") },
      {
        id: "mta",
        piece: "gate",
        place: NODES.mta,
        name: "b.test MX (:25)",
        tone: badMta ? "active" : toneOf("mta"),
        pulse: pulse === "mta",
      },
      { id: "imap", piece: "server", place: NODES.imap, name: "IMAP Store (:993)", tone: toneOf("imap") },
      { id: "bob", piece: "phone", place: NODES.bob, name: "bob@b.test", tone: toneOf("bob") },
    ],
    [
      ["sender", "msa", { dashed: true, tone: "done" }],
      ["msa", "dns"],
      ["msa", "mta", { tone: "done", flow: 1 }],
      ["mta", "dns"],
      ["mta", "imap"],
      ["imap", "bob", { dashed: true, tone: "done" }],
    ],
    [
      ...packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, lost: p.lost, size: 0.72 })),
      ...extra,
    ],
  );
}

const envelopeTable = () =>
  ruleTable("env", [-3.5, 11.5], [
    { id: "hdr", cells: ["Layer", "Field", "Value"], tone: "muted" },
    { id: "env", cells: ["SMTP Env", "MAIL FROM", "<bounce@a.test>"], tone: "done" },
    { id: "mime", cells: ["MIME Header", "From:", "Alice <alice@a.test>"], tone: "active" },
  ]);

const authTable = (spf: "pass" | "fail", dkim: "pass" | "fail", verdict: string, verdictTone: Tone) =>
  ruleTable("auth", [-3.5, 11.5], [
    { id: "hdr", cells: ["Check", "Inspects", "Result"], tone: "muted" },
    { id: "spf", cells: ["SPF", "TCP IP vs TXT", spf.toUpperCase()], tone: spf === "pass" ? "done" : "active" },
    { id: "dkim", cells: ["DKIM", "RSA body sig", dkim.toUpperCase()], tone: dkim === "pass" ? "done" : "active" },
    { id: "dmarc", cells: ["DMARC", "From: aligned?", verdict], tone: verdictTone },
  ]);

const steps: Step[] = [
  {
    title: "Mail submission separates from relay",
    text: "Alice's app never dials Bob's server directly. It submits mail over authenticated TLS on TCP port 587 to its own Mail Submission Agent (MSA), which queues retries and signs messages.",
    scene: draw({
      active: "msa",
      packets: [{ id: "sub", host: "msa", from: "sender", place: leftOf(NODES.msa), text: "587 Auth", tone: "done" }],
    }),
    counters: counters({ Port: "587 (TLS)", Role: "MSA" }),
    lines: [0],
  },
  {
    title: "MX lookup locates the recipient domain",
    text: "To reach bob@b.test, a.test's MSA queries DNS for b.test's MX records: priority 10 mx1.b.test and priority 20 mx2.b.test. Lowest preference wins (10), resolving to 203.0.113.25.",
    scene: draw({
      active: "dns",
      packets: [{ id: "mx", host: "msa", from: "dns", place: rightOf(NODES.msa), text: "MX 10 mx1", tone: "done" }],
    }),
    counters: counters({ Query: "b.test MX", Preferred: "10 mx1.b.test" }),
    lines: [1],
  },
  {
    title: "SMTP envelope vs visible From: header",
    text: "SMTP sends MAIL FROM and RCPT TO commands outside the body (the envelope), then DATA carries the MIME From: header inside. Anyone can type a forged From: header without cryptographic proof.",
    callout: { kind: "watch-out", text: "MAIL FROM routes bounces; the user's inbox displays the MIME From: header." },
    scene: draw({
      active: "msa",
      extra: envelopeTable(),
    }),
    counters: counters({ Protocol: "SMTP :25", Extension: "STARTTLS" }),
    lines: [2],
  },
  {
    title: "DKIM signs headers and body with RSA",
    text: "Before relaying over port 25, a.test hashes From:, Subject:, and body, signs with its private key, and adds DKIM-Signature (d=a.test, s=k1). Any tampering breaks the signature.",
    scene: draw({
      active: "mta",
      packets: [{ id: "relay", host: "mta", from: "msa", place: leftOf(NODES.mta), text: "DKIM Sig", tone: "done" }],
    }),
    counters: counters({ Selector: "k1._domainkey", Algo: "RSA-SHA256" }),
    lines: [3],
  },
  {
    title: "SPF verifies the sending server IP",
    text: "Bob's MX reads a.test's DNS TXT record: v=spf1 ip4:198.51.100.10 -all. Because the incoming TCP peer IP matches 198.51.100.10, SPF passes for the SMTP MAIL FROM domain.",
    callout: { kind: "idea", text: "SPF checks the connecting IP against MAIL FROM, not the visible MIME From: header." },
    scene: draw({
      active: "dns",
      packets: [{ id: "spf", host: "mta", from: "dns", place: leftOf(NODES.mta), text: "SPF Pass", tone: "done" }],
      extra: authTable("pass", "pass", "PASS", "done"),
    }),
    counters: counters({ SPF: "PASS", DKIM: "PASS" }),
    lines: [4, 5],
  },
  {
    title: "DMARC blocks unaligned spoofing",
    text: "A phisher sends From: alice@a.test using a random IP and no valid DKIM signature. Both SPF and DKIM fail alignment with a.test, so DMARC policy p=reject triggers a 550 rejection at MX.",
    callout: { kind: "cost", text: "Forwarders often rewrite MAIL FROM (breaking SPF), making DKIM vital for forwarded mail." },
    scene: draw({
      badMta: true,
      pulse: "mta",
      packets: [{ id: "spam", host: "mta", from: "msa", place: leftOf(NODES.mta), text: "550 Spoof", lost: true }],
      extra: authTable("fail", "fail", "REJECT", "active"),
    }),
    counters: counters({ DMARC: "p=reject", Action: "550 Drop" }),
    lines: [6],
  },
  {
    title: "IMAP syncs folders across devices",
    text: "Verified mail lands in Bob's mailbox store. Bob's phone and laptop connect over IMAPS (port 993) to sync folders, flags (\\Seen), and UIDs—unlike POP3, messages stay on the server.",
    scene: draw({
      active: "bob",
      packets: [{ id: "sync", host: "bob", from: "imap", place: leftOf(NODES.bob), text: "UID 482", tone: "done" }],
    }),
    counters: counters({ Protocol: "IMAPS :993", Sync: "Flags + UIDs" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Email splits client submission (587), DNS-routed MTA relay (25), and server-side mailbox access (993), while SPF, DKIM, and DMARC bind sender IPs and signatures to the visible From: domain.",
    scene: draw({
      active: "bob",
      extra: authTable("pass", "pass", "DELIVER", "done"),
    }),
    counters: counters({ Submit: "587", Relay: "25", Fetch: "993" }),
  },
];

export const build: BuildSteps = (values) => {
  const spf = values.spf.trim().toLowerCase();
  const dkim = values.dkim.trim().toLowerCase();
  const policy = values.policy.trim().toLowerCase();

  if (spf !== "pass" && spf !== "fail") return { error: "SPF must be pass or fail." };
  if (dkim !== "pass" && dkim !== "fail") return { error: "DKIM must be pass or fail." };
  if (!["none", "quarantine", "reject"].includes(policy)) {
    return { error: "DMARC policy must be none, quarantine, or reject." };
  }

  const alignedPass = spf === "pass" || dkim === "pass";
  const verdict = alignedPass ? "PASS" : policy.toUpperCase();
  const verdictTone: Tone = alignedPass ? "done" : "active";

  return {
    steps: [
      {
        title: "MSA relays message to b.test MX",
        text: `After querying MX for b.test, the sender connects to mx1.b.test on port 25 with SPF=${spf.toUpperCase()} and DKIM=${dkim.toUpperCase()}.`,
        scene: draw({
          active: "mta",
          packets: [{ id: "m1", host: "mta", from: "msa", place: leftOf(NODES.mta), text: "SMTP 25", tone: "done" }],
        }),
        lines: [1, 2, 3],
      },
      {
        title: `SPF ${spf.toUpperCase()} & DKIM ${dkim.toUpperCase()} checked`,
        text: `b.test MX evaluates DNS TXT records for SPF and the public key under _domainkey for DKIM signature verification.`,
        scene: draw({
          active: "dns",
          extra: authTable(spf, dkim, verdict, verdictTone),
        }),
        lines: [4, 5],
      },
      {
        title: alignedPass ? "DMARC passes -> deliver to IMAP" : `DMARC fails -> apply p=${policy}`,
        text: alignedPass
          ? "At least one aligned check passed, so b.test accepts the message into Bob's IMAP store for port 993 sync."
          : policy === "reject"
            ? "Both SPF and DKIM failed alignment; MX returns SMTP 550 and drops the message immediately."
            : policy === "quarantine"
              ? "Both checks failed; MX accepts the message into Bob's Spam/Junk IMAP folder."
              : "Both checks failed, but p=none monitors without blocking, so the message reaches Inbox.",
        scene: draw({
          badMta: !alignedPass && policy === "reject",
          pulse: !alignedPass && policy === "reject" ? "mta" : undefined,
          active: alignedPass ? "bob" : undefined,
          packets:
            !alignedPass && policy === "reject"
              ? [{ id: "drop", host: "mta", from: "msa", place: leftOf(NODES.mta), text: "550 Drop", lost: true }]
              : [{ id: "ok", host: "bob", from: "imap", place: leftOf(NODES.bob), text: alignedPass ? "Inbox" : policy, tone: verdictTone }],
          extra: authTable(spf, dkim, verdict, verdictTone),
        }),
        lines: [6, 7],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "smtp-imap-and-spf",
  title: "Email Transport: SMTP, SPF & DKIM",
  seoTitle: "SMTP, IMAP, SPF, DKIM & DMARC Email Transport Explained",
  description:
    "Follow an email across port 587 submission, MX lookup, port 25 SMTP relay, SPF/DKIM/DMARC verification, and IMAP port 993 sync.",
  intro:
    "Sending an email involves multiple servers and protocols working together. SMTP relays mail between domains using DNS MX records, IMAP syncs mailboxes across devices, and SPF, DKIM, and DMARC prevent domain spoofing.",
  code: [
    "client -> MSA (:587 TLS): submit message",
    "MSA: query DNS MX(recipient_domain)",
    "MSA -> MX (:25 STARTTLS): MAIL FROM / RCPT TO",
    "MSA: attach DKIM-Signature(headers + body)",
    "MX: check SPF(peer_ip, MAIL FROM TXT)",
    "MX: verify DKIM(pub_key in _domainkey TXT)",
    "MX: if !aligned(SPF, DKIM) apply DMARC(p)",
    "IMAP (:993): sync UIDs and folder flags",
  ],
  steps,
  input: [
    { name: "spf", label: "SPF result (pass or fail)", value: "pass" },
    { name: "dkim", label: "DKIM result (pass or fail)", value: "fail" },
    { name: "policy", label: "DMARC policy (none / quarantine / reject)", value: "reject" },
  ],
  questions: [
    {
      after: "SPF verifies the sending server IP",
      ask: "Which identity does SPF validate using the domain's DNS TXT record?",
      options: [
        "The connecting server IP against the SMTP MAIL FROM domain",
        "The recipient's IMAP password",
        "The SHA-256 hash of every attached file",
      ],
      answer: 0,
      why: "SPF authorizes which IP addresses may send mail for the envelope MAIL FROM domain, not the MIME From: header.",
    },
    {
      after: "DMARC blocks unaligned spoofing",
      ask: "Why does DMARC require alignment in addition to raw SPF or DKIM passes?",
      options: [
        "To compress email attachments automatically",
        "To stop attackers from passing SPF/DKIM on their own domain while forging the visible From: header",
        "To convert IMAP port 993 into UDP",
      ],
      answer: 1,
      why: "Without alignment, a spammer could pass SPF for evil.test while displaying From: bank.test to the user.",
    },
  ],
  notes: [
    {
      title: "Email Ports at a Glance",
      list: [
        "TCP 25 — Server-to-server SMTP relay (often with opportunistic STARTTLS).",
        "TCP 587 / 465 — Authenticated client-to-MSA mail submission over TLS.",
        "TCP 993 — IMAPS (encrypted folder/flag sync across multiple devices).",
      ],
    },
    {
      title: "Why Both SPF and DKIM Are Needed",
      paragraphs: [
        "Mailing lists and mail forwarders frequently change the connecting IP (breaking SPF) while preserving the message headers and body so DKIM still passes. Conversely, SPF protects bounce addresses and detects unauthorized IPs.",
      ],
    },
    {
      title: "DMARC Policies (p=none, quarantine, reject)",
      paragraphs: [
        "Domain owners roll out DMARC with p=none to collect aggregate XML reports, move to p=quarantine to send failures to Spam, and enforce p=reject to drop unauthenticated mail at SMTP time.",
      ],
    },
  ],
  keywords: ["SMTP", "IMAP", "MX record", "SPF", "DKIM", "DMARC", "email authentication"],
  related: [
    { path: "/networking/dns", why: "MX, TXT, and _domainkey lookups are all standard DNS queries." },
    { path: "/networking/tls", why: "STARTTLS on port 25 and IMAPS on 993 rely on TLS encryption." },
    { path: "/security/digital-signatures", why: "DKIM uses asymmetric digital signatures to prove header and body integrity." },
  ],
};
