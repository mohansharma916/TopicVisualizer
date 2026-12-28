import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  ca: [-10, 2],
  ct: [-2, 1.5],
  server: [6, 2],
  browser: [13, 5],
  attacker: [2, 8.5],
};

type PktSpec = { id: string; host: keyof typeof PLACES; from: keyof typeof PLACES; text: string; tone?: Tone; lost?: boolean };

function draw({
  caTone,
  ctTone,
  serverTone,
  browserTone,
  attackerPulse,
  caDown,
  tunnels = [],
  pkts = [],
  extra = [],
}: {
  caTone?: Tone;
  ctTone?: Tone;
  serverTone?: Tone;
  browserTone?: Tone;
  attackerPulse?: boolean;
  caDown?: boolean;
  tunnels?: [keyof typeof PLACES, keyof typeof PLACES][];
  pkts?: PktSpec[];
  extra?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "ca", piece: "server", place: PLACES.ca, name: "CA / OCSP Responder", tone: caTone, down: caDown },
    { id: "ct", piece: "database", place: PLACES.ct, name: "CT Log (Merkle)", tone: ctTone },
    { id: "server", piece: "server", place: PLACES.server, name: "shop.example", tone: serverTone },
    { id: "browser", piece: "phone", place: PLACES.browser, name: "your browser", tone: browserTone },
    { id: "attacker", piece: "phone", place: PLACES.attacker, name: "attacker", tone: "active", pulse: attackerPulse },
  ];
  const isT = (a: string, b: string) => tunnels.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const links: LinkSpec[] = [
    ["ca", "ct", isT("ca", "ct") ? { dashed: true, tone: "done" } : {}],
    ["ca", "server", isT("ca", "server") ? { dashed: true, tone: "done" } : {}],
    ["ca", "browser", isT("ca", "browser") ? { dashed: true, tone: "done" } : {}],
    ["ct", "server", isT("ct", "server") ? { dashed: true, tone: "done" } : {}],
    ["server", "browser", isT("server", "browser") ? { dashed: true, tone: "done" } : { flow: 1 }],
    ["attacker", "browser", {}],
    ["attacker", "ca", {}],
  ];
  return topology(nodes, links, [
    ...pkts.map((p) =>
      packetAt(p.id, p.host, p.from, p.host === "ca" ? rightOf(PLACES.ca) : leftOf(PLACES[p.host]), p.text, {
        tone: p.tone,
        lost: p.lost,
      }),
    ),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Stolen keys stay valid until expiry",
    text: "An attacker steals shop.example's TLS private key from a backup. Because the certificate's NotAfter date is still months away, every browser still accepts it unless told the serial is revoked.",
    scene: draw({
      serverTone: "active",
      attackerPulse: true,
      pkts: [{ id: "stolen", host: "browser", from: "attacker", text: "Valid cert #42!", tone: "active" }],
    }),
    counters: counters({ "Cert #42": "NotAfter +90d", Status: "Compromised!" }),
  },
  {
    title: "CRLs: a giant blocklist download",
    text: "Originally, CAs published a Certificate Revocation List (CRL) of revoked serial numbers. Downloading multi-megabyte CRLs before loading a page slows every connection and breaks when files go stale.",
    scene: draw({
      caTone: "done",
      pkts: [{ id: "crl", host: "browser", from: "ca", text: "CRL (18 MB)" }],
    }),
    counters: counters({ "CRL size": "18 MB", Overhead: "High latency" }),
    lines: [0],
  },
  {
    title: "OCSP: live per-cert status queries",
    text: "OCSP lets the browser query the CA responder: 'Is serial #42 good?' Responses are tiny, but live queries leak every site you visit to the CA and stall the TLS handshake.",
    callout: { kind: "watch-out", text: "Real-time OCSP leaks browsing history to the CA and creates a single point of failure." },
    scene: draw({
      pkts: [
        { id: "ocsp-q", host: "ca", from: "browser", text: "Is #42 good?" },
        { id: "ocsp-r", host: "browser", from: "ca", text: "#42: REVOKED", tone: "done" },
      ],
    }),
    lines: [1],
  },
  {
    title: "Soft-fail bypass: blocking the responder",
    text: "An attacker in the café drops your OCSP packets to the CA. Most browsers 'soft-fail' and accept the cert anyway so captive portals don't break—letting the stolen key work silently!",
    callout: { kind: "watch-out", text: "Soft-fail turns revocation off the moment an attacker blocks port 80 to the CA." },
    scene: draw({
      caDown: true,
      attackerPulse: true,
      pkts: [
        { id: "blocked", host: "ca", from: "browser", text: "OCSP?", lost: true },
        { id: "mitm", host: "browser", from: "attacker", text: "Stolen #42 OK", tone: "active" },
      ],
    }),
    counters: counters({ "OCSP reply": "Dropped", "Soft-fail": "Accepts revoked!" }),
    lines: [2],
  },
  {
    title: "OCSP stapling and Must-Staple",
    text: "With OCSP stapling, shop.example fetches a signed, short-lived OCSP response from the CA and staples it to the TLS handshake. Adding Must-Staple forces browsers to hard-fail if the staple is absent.",
    callout: { kind: "idea", text: "Stapling fixes both privacy and latency: the browser never contacts the CA." },
    scene: draw({
      caTone: "done",
      serverTone: "done",
      browserTone: "done",
      tunnels: [
        ["ca", "server"],
        ["server", "browser"],
      ],
      pkts: [
        { id: "fetch-s", host: "server", from: "ca", text: "Signed Staple", tone: "done" },
        { id: "tls-s", host: "browser", from: "server", text: "Cert + Staple", tone: "done" },
      ],
    }),
    lines: [3, 4],
  },
  {
    title: "Pushed filters: CRLite and CRLSets",
    text: "Because stapling is optional on many sites, browsers also ship compact revocation filters (CRLite / CRLSets) in background updates, checking revoked certs locally in microseconds with zero network leak.",
    scene: draw({
      ctTone: "done",
      browserTone: "done",
      extra: ruleTable("rev-table", [-5.5, 11.5], [
        { id: "hdr", cells: ["Mechanism", "Privacy", "Blocked?"], tone: "muted" },
        { id: "ocsp", cells: ["Live OCSP", "Leaks site", "Soft-fails"], tone: "active" },
        { id: "staple", cells: ["Must-Staple", "Private", "Hard-fails"], tone: "done" },
        { id: "crlite", cells: ["CRLite Filter", "Local", "Offline OK"], tone: "done" },
      ]),
    }),
    lines: [4],
  },
  {
    title: "Rogue certs before revocation: CT logs",
    text: "Revocation only works after you notice an abuse. What if a compromised CA secretly issues a valid cert for shop.example to an attacker? Without public auditing, nobody knows it exists.",
    scene: draw({
      caTone: "active",
      attackerPulse: true,
      pkts: [{ id: "rogue", host: "browser", from: "attacker", text: "Rogue valid cert", tone: "active" }],
    }),
    counters: counters({ "Rogue cert": "Valid sig!", Visibility: "Hidden" }),
  },
  {
    title: "SCTs and append-only Merkle logs",
    text: "Certificate Transparency requires CAs to submit every cert to append-only Merkle logs. Logs issue Signed Certificate Timestamps (SCTs) required by browsers, while monitors alert shop.example within hours.",
    scene: draw({
      caTone: "done",
      ctTone: "done",
      serverTone: "done",
      browserTone: "done",
      tunnels: [
        ["ca", "ct"],
        ["ct", "server"],
        ["server", "browser"],
      ],
      pkts: [
        { id: "log-in", host: "ct", from: "ca", text: "Log Cert -> SCT", tone: "done" },
        { id: "alert", host: "server", from: "ct", text: "Monitor Alert", tone: "active" },
        { id: "sct-out", host: "browser", from: "server", text: "Cert + 2 SCTs", tone: "done" },
      ],
    }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Stop stolen certs with OCSP stapling (enforced via Must-Staple) plus pushed browser revocation filters. Stop secret rogue issuance with Certificate Transparency logs and mandatory SCTs.",
    scene: draw({
      caTone: "done",
      ctTone: "done",
      serverTone: "done",
      browserTone: "done",
      tunnels: [
        ["ca", "ct"],
        ["ca", "server"],
        ["server", "browser"],
      ],
      pkts: [{ id: "final", host: "browser", from: "server", text: "Cert + Staple + SCT", tone: "done" }],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const mode = values.mode.trim().toLowerCase();
  const network = values.network.trim().toLowerCase();
  if (mode !== "ocsp-live" && mode !== "stapled" && mode !== "must-staple") {
    return { error: "Mode must be ocsp-live, stapled, or must-staple." };
  }
  if (network !== "open" && network !== "blocked") {
    return { error: "Network must be open or blocked." };
  }
  const blocked = network === "blocked";
  const caught = !blocked || mode === "must-staple";

  return {
    steps: [
      {
        title: "Step 1: Attacker replays revoked cert #42",
        text: "The attacker intercepted private key #42 and presents the revoked certificate to your browser.",
        scene: draw({
          attackerPulse: true,
          pkts: [{ id: "b-replay", host: "browser", from: "attacker", text: "Revoked cert #42", tone: "active" }],
        }),
        counters: counters({ Mode: mode, Network: network }),
        lines: [0],
      },
      {
        title: mode === "ocsp-live" ? "Step 2: Browser queries OCSP live" : "Step 2: Browser checks OCSP staple",
        text:
          mode === "ocsp-live"
            ? blocked
              ? "The attacker drops packets to the CA OCSP responder, causing a timeout."
              : "Your browser reaches the CA responder and learns serial #42 is REVOKED."
            : blocked
              ? "The attacker omits the OCSP staple in the handshake. Must-Staple decides what happens next."
              : "Even if the attacker replays an older staple, a fresh staple or responder reveals REVOKED.",
        scene: draw({
          caDown: blocked,
          attackerPulse: blocked,
          pkts:
            mode === "ocsp-live"
              ? [{ id: "b-q", host: "ca", from: "browser", text: "Is #42 good?", lost: blocked, tone: blocked ? "active" : "done" }]
              : [{ id: "b-st", host: "browser", from: "attacker", text: blocked ? "No staple!" : "Cert + Staple", tone: blocked ? "active" : "done" }],
        }),
        counters: counters({ "CA reachable": blocked ? "No" : "Yes" }),
        lines: mode === "ocsp-live" ? [1, 2] : [3, 4],
      },
      {
        title: caught ? "Step 3: Revoked cert blocked!" : "Step 3: Soft-fail lets attacker in",
        text: caught
          ? mode === "must-staple" && blocked
            ? "Because the cert carries Must-Staple and no valid staple is attached, the browser hard-fails and blocks the attack."
            : "The browser receives the REVOKED status and aborts the TLS handshake immediately."
          : "With no Must-Staple extension and a blocked OCSP responder, the browser soft-fails and accepts the stolen certificate!",
        scene: draw({
          caDown: blocked,
          browserTone: caught ? "done" : "active",
          attackerPulse: !caught,
          pkts: [
            {
              id: "b-res",
              host: "browser",
              from: "attacker",
              text: caught ? "BLOCKED" : "ACCEPTED!",
              tone: caught ? "done" : "active",
            },
          ],
        }),
        counters: counters({ Verdict: caught ? "Hard-fail (safe)" : "Soft-fail (breach)" }),
        lines: caught ? [4] : [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "certificate-revocation-ocsp",
  title: "CRLs, OCSP Stapling & CT Logs",
  seoTitle: "CRLs, OCSP Stapling & Certificate Transparency",
  description:
    "See why live OCSP soft-fails under attack, how OCSP stapling and CRLite stop stolen keys, and how CT logs catch rogue certificates.",
  intro:
    "A compromised certificate remains valid until expiry unless browsers learn it was revoked. Modern TLS pairs OCSP stapling and pushed browser filters with Certificate Transparency logs to catch both stolen keys and secret rogue issuance.",
  code: [
    "crl = ca.downloadList()          // MBs, stale",
    "status = queryOCSP(ca, serial)   // privacy leak",
    "if timeout && !mustStaple: allow // soft-fail!",
    "server: staple = ca.signOCSP(serial, 7d)",
    "browser: require staple if Must-Staple",
    "ca: submit(cert) -> ctLog -> signed SCT",
    "monitor: alert owner on any new SAN cert",
  ],
  steps,
  input: [
    { name: "mode", label: "Mode: ocsp-live, stapled, must-staple", value: "must-staple" },
    { name: "network", label: "OCSP path: open or blocked", value: "blocked" },
  ],
  questions: [
    {
      after: "Soft-fail bypass: blocking the responder",
      ask: "Why does soft-fail live OCSP fail to stop an active network attacker?",
      options: [
        "The attacker drops OCSP queries so the browser falls back to trusting the stolen cert",
        "OCSP responses are not signed by the CA",
        "CRLs expire faster than OCSP staples",
      ],
      answer: 0,
      why: "Active MitM attackers simply block traffic to the OCSP responder; soft-fail browsers continue anyway.",
    },
    {
      after: "SCTs and append-only Merkle logs",
      ask: "What threat does Certificate Transparency (CT) solve that OCSP stapling cannot?",
      options: [
        "Detecting rogue certificates secretly issued without the domain owner's knowledge",
        "Encrypting the SNI hostname inside ClientHello",
        "Replacing Intermediate CAs in the trust store",
      ],
      answer: 0,
      why: "You cannot revoke a rogue cert you do not know exists; CT logs force every public cert into an auditable append-only log.",
    },
  ],
  notes: [
    {
      title: "Why short-lived certs + CRLite are replacing live OCSP",
      list: [
        "Let's Encrypt announced ending live OCSP responders in favor of short-lived certs and CRLite.",
        "CRLite compresses every revoked cert worldwide into a tiny ~1 MB filter pushed with browser updates.",
        "Shorter cert lifetimes (e.g. 6–47 days) shrink the blast window even if revocation fails.",
      ],
    },
    {
      title: "Enabling OCSP stapling in Nginx",
      paragraphs: ["Servers fetch and cache the CA's signed OCSP response so clients verify revocation locally inside the handshake."],
      code: [
        {
          language: "Nginx",
          source: `ssl_stapling on;\nssl_stapling_verify on;\nssl_trusted_certificate /etc/ssl/chain.pem;`,
        },
      ],
    },
    {
      title: "Monitoring CT logs for your domains",
      list: [
        "Subscribe to CT monitors (crt.sh, Facebook CT, or Cloudflare CT alerts) for every domain you own.",
        "Pair CT alerts with strict CAA DNS records (0 issue \"letsencrypt.org\") so unauthorized CAs refuse issuance.",
      ],
    },
  ],
  keywords: ["ocsp stapling", "crl", "certificate transparency", "sct", "revocation", "crlite", "must-staple", "caa"],
  related: [
    { path: "/security/x509-certificates-and-ca", why: "How the certificate chain itself is constructed and verified." },
    { path: "/security/man-in-the-middle", why: "What a network attacker can do once a stolen or rogue cert is accepted." },
    { path: "/networking/tls", why: "Where stapled OCSP responses and SCTs travel inside the handshake." },
  ],
};
