import type { BuildSteps, Exchange, Field, Layer, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { bytes, textToHex, udpPacket } from "../packets";

const NODES: Record<string, Place> = {
  client: [-10.5, 2],
  attacker: [-10.5, 6.5],
  kdc: [0, 1.5],
  files: [10, 4.5],
};

const LINKS: LinkSpec[] = [
  ["client", "kdc"],
  ["client", "files"],
  ["attacker", "kdc"],
  ["attacker", "files"],
  ["kdc", "files", { dashed: true, tone: "done" }],
];

const IPS: Record<keyof typeof NODES, string> = {
  client: "10.10.1.25",
  attacker: "10.10.1.99",
  kdc: "10.10.0.10",
  files: "10.10.0.50",
};

const HOSTS = [
  { id: "client", name: "Workstation" },
  { id: "attacker", name: "Attacker" },
  { id: "kdc", name: "KDC (AD DC)" },
  { id: "files", name: "File Server" },
];

const f = (name: string, value: string, note?: string): Field => ({
  name,
  hex: textToHex(value),
  value,
  ...(note ? { note } : {}),
});

function krbLayer(msgType: string, entries: [string, string, string?][]): Layer {
  return {
    name: "Kerberos",
    fields: [
      f("Msg Type", msgType, "Kerberos v5 message identifier on port 88 or inside SMB."),
      ...entries.map(([k, v, n]) => f(k, v, n)),
    ],
  };
}

function krbPacket(
  id: number,
  at: number,
  from: keyof typeof NODES,
  to: keyof typeof NODES,
  short: string,
  info: string,
  entries: [string, string, string?][],
  msgType: string,
): Packet {
  const toKdc = to === "kdc";
  const fromKdc = from === "kdc";
  const fromPort = toKdc ? 51200 + id : fromKdc ? 88 : 52100 + id;
  const toPort = toKdc ? 88 : fromKdc ? 51200 + id : 445;
  return {
    from,
    to,
    at,
    short,
    info,
    layers: udpPacket({ from: IPS[from], to: IPS[to], fromPort, toPort, id: 900 + id }, [krbLayer(msgType, entries)]),
  };
}

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], pkt, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: NODES.client, name: "Workstation", tone: toneOf("client") },
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "kdc", piece: "gate", place: NODES.kdc, name: "KDC (AD DC)", tone: toneOf("kdc"), pulse: pulse.includes("kdc") },
    { id: "files", piece: "server", place: NODES.files, name: "File Server", tone: toneOf("files"), pulse: pulse.includes("files") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(stack ? headerStack("krb", [-6.2, 11.5], stack) : []),
    ...extra,
  ]);
}

const p1 = krbPacket(1, 0, "client", "kdc", "AS?", "AS-REQ: alice, pre-auth timestamp", [["Principal", "alice@CORP"], ["Pre-Auth", "Enc(aliceKey, ts)"]], "KRB_AS_REQ (10)");
const p2 = krbPacket(2, 12, "kdc", "client", "TGT", "AS-REP: TGT sealed with krbtgt key", [["Ticket Realm", "CORP.LOCAL"], ["Encrypted Ticket", "Enc(krbtgt, TGT+PAC)"]], "KRB_AS_REP (11)");
const p3 = krbPacket(3, 28, "client", "kdc", "TGS?", "TGS-REQ: TGT + want cifs/files", [["Service SPN", "cifs/files.corp"], ["TGT", "Enc(krbtgt, alice)"]], "KRB_TGS_REQ (12)");
const p4 = krbPacket(4, 40, "kdc", "client", "ST", "TGS-REP: Service Ticket for files", [["Service SPN", "cifs/files.corp"], ["Service Ticket", "Enc(filesKey, alice)"]], "KRB_TGS_REP (13)");
const p5 = krbPacket(5, 55, "client", "files", "AP", "AP-REQ: Service Ticket to File Server", [["Service SPN", "cifs/files.corp"], ["Authenticator", "Enc(sessionKey, ts)"]], "KRB_AP_REQ (14)");
const p6 = krbPacket(6, 75, "attacker", "kdc", "GOLD", "TGS-REQ with forged Golden TGT", [["Service SPN", "cifs/files.corp"], ["PAC Groups", "512 (Domain Admins)"]], "KRB_TGS_REQ (12)");
const p7 = krbPacket(7, 88, "kdc", "attacker", "ST!", "TGS-REP: KDC grants Domain Admin ST", [["Service SPN", "cifs/files.corp"], ["Service Ticket", "Enc(filesKey, Admin)"]], "KRB_TGS_REP (13)");
const p8 = krbPacket(8, 102, "attacker", "files", "PWN", "AP-REQ: Attacker opens admin share", [["Service SPN", "cifs/files.corp"], ["PAC Groups", "512 (Domain Admins)"]], "KRB_AP_REQ (14)");

const packets: Packet[] = [p1, p2, p3, p4, p5, p6, p7, p8];

const steps: Step[] = [
  {
    title: "Why Kerberos avoids sending passwords",
    text: "Sending passwords to every server lets one breached host steal credentials. Kerberos uses a central Key Distribution Center (KDC) and symmetric-key tickets so users prove identity once per session.",
    scene: draw({ green: ["client", "kdc", "files"] }),
    sent: 0,
    counters: counters({ Protocol: "Kerberos v5", Port: "88 (KDC)" }),
  },
  {
    title: "AS-REQ and AS-REP: Getting a TGT",
    text: "Workstation sends an AS-REQ with a timestamp encrypted using Alice's password key. The KDC checks it and returns a Ticket Granting Ticket (TGT) sealed with the secret krbtgt key.",
    scene: draw({
      green: ["client", "kdc"],
      pkt: { id: "k1", host: "client", from: "kdc", text: "TGT (krbtgt)", tone: "done" },
    }),
    sent: 2,
    field: "Encrypted Ticket",
    lines: [0, 1],
    counters: counters({ Exchange: "AS-REQ -> AS-REP", "Sealed by": "krbtgt key" }),
  },
  {
    title: "Inside the TGT and its PAC",
    text: "Alice cannot read or alter her TGT because only the KDC holds the krbtgt key. Inside the sealed TGT sits the PAC (Privilege Attribute Certificate) listing Alice's SID and groups.",
    scene: draw({
      green: ["client", "kdc"],
      pkt: { id: "k2", host: "client", from: "kdc", text: "TGT + PAC", tone: "done" },
      stack: [
        { label: "User: alice", tone: "done", height: 0.42 },
        { label: "PAC: Users (513)", tone: "done", height: 0.48 },
        { label: "Session Key", tone: "base", height: 0.48 },
        { label: "Enc(krbtgt key)", tone: "active", height: 0.56 },
      ],
    }),
    sent: 2,
    field: "Encrypted Ticket",
    lines: [1],
    counters: counters({ "Client reads TGT": "No (encrypted)", PAC: "User SID + Groups" }),
  },
  {
    title: "TGS-REQ and TGS-REP: Service ticket",
    text: "To reach the File Server, Alice sends her TGT plus a target SPN (cifs/files.corp) in TGS-REQ. The KDC decrypts the TGT with krbtgt and mints a Service Ticket sealed with File Server's key.",
    scene: draw({
      green: ["client", "kdc"],
      pkt: { id: "k3", host: "client", from: "kdc", text: "Service Ticket", tone: "done" },
    }),
    sent: 4,
    field: "Service Ticket",
    lines: [2, 3],
    counters: counters({ Exchange: "TGS-REQ -> TGS-REP", "Sealed by": "files$ key" }),
  },
  {
    title: "AP-REQ: File Server trusts the ticket",
    text: "Alice sends the Service Ticket (AP-REQ) to File Server. File Server decrypts it with its own key—without calling the KDC—and grants access matching the PAC groups inside.",
    callout: { kind: "idea", text: "Stateless verification makes Kerberos fast, because target servers trust any ticket validly sealed by the KDC." },
    scene: draw({
      green: ["client", "files"],
      pkt: { id: "k4", host: "files", from: "client", text: "AP-REQ OK", tone: "done" },
    }),
    sent: 5,
    field: "Service SPN",
    lines: [4],
    counters: counters({ "Server calls KDC": "No", Access: "Read share" }),
  },
  {
    title: "The single point of trust: krbtgt",
    text: "Because the KDC checks TGTs solely by decrypting them with the krbtgt key—not a session database—anyone who extracts the krbtgt hash via DCSync can mint arbitrary TGTs offline.",
    callout: { kind: "watch-out", text: "Compromising krbtgt gives an attacker master-key forgery across the entire Active Directory domain." },
    scene: draw({
      red: ["kdc"],
      pulse: ["kdc", "attacker"],
      pkt: { id: "k5", host: "attacker", from: "kdc", text: "krbtgt hash!", tone: "active" },
    }),
    sent: 5,
    counters: counters({ Stolen: "krbtgt AES/NTLM", Risk: "Domain-wide forgery" }),
    lines: [5],
  },
  {
    title: "Golden Ticket: Forging an admin TGT",
    text: "Offline, the attacker crafts a Golden Ticket claiming user=Administrator and group=512 (Domain Admins), seals it with the stolen krbtgt key, and skips AS-REQ completely.",
    scene: draw({
      red: ["kdc"],
      pulse: ["attacker"],
      pkt: { id: "k6", host: "kdc", from: "attacker", text: "Golden TGT", tone: "active" },
      stack: [
        { label: "User: Admin (fake)", tone: "active", height: 0.56 },
        { label: "PAC: Group 512", tone: "active", height: 0.62 },
        { label: "Enc(stolen krbtgt)", tone: "active", height: 0.56 },
      ],
    }),
    sent: 6,
    field: "PAC Groups",
    lines: [5],
    counters: counters({ "AS-REQ": "Skipped!", Forged: "Domain Admin (512)" }),
  },
  {
    title: "Why Golden Tickets survive password resets",
    text: "Resetting Alice's or Admin's password does nothing—the forged TGT was signed with krbtgt, not a user password. The KDC accepts the Golden TGT and mints real File Server tickets.",
    scene: draw({
      red: ["kdc", "files"],
      pulse: ["files"],
      pkt: { id: "k7", host: "files", from: "attacker", text: "Admin PWN!", tone: "active" },
    }),
    sent: 8,
    field: "PAC Groups",
    lines: [5, 6],
    counters: counters({ "KDC Verdict": "Valid TGT!", Access: "Domain Admin" }),
  },
  {
    title: "The whole idea",
    text: "Kerberos relies on cryptographic trust rooted in krbtgt. Defend Domain Controllers against DCSync, disable weak RC4 encryption, enable PAC validation, and rotate krbtgt twice to evict Golden Tickets.",
    callout: { kind: "cost", text: "AD keeps two krbtgt keys (current + previous) so rotating only once still leaves the stolen key valid." },
    scene: draw({
      green: ["client", "kdc", "files"],
      pkt: { id: "k8", host: "kdc", from: "client", text: "Rotated x2", tone: "done" },
    }),
    sent: 8,
    lines: [6, 7],
    counters: counters({ Eviction: "Rotate krbtgt x2", Cipher: "AES-256 only" }),
  },
];

export const build: BuildSteps = (values) => {
  const claimed = values.claimed.trim();
  const stolen = values.stolen.trim().toLowerCase();
  const rotated = values.rotated.trim().toLowerCase();
  if (!claimed) return { error: "Enter a claimed username for the ticket." };
  if (stolen !== "yes" && stolen !== "no") return { error: "krbtgt stolen must be yes or no." };
  if (rotated !== "yes" && rotated !== "no") return { error: "Rotated twice must be yes or no." };

  const forgedValid = stolen === "yes" && rotated === "no";
  const bP1 = krbPacket(10, 0, "attacker", "kdc", "TGT?", `TGS-REQ with forged TGT (${claimed.slice(0, 12)})`, [["Principal", claimed.slice(0, 16)], ["PAC Groups", "512 (Domain Admins)"]], "KRB_TGS_REQ (12)");
  const bP2 = krbPacket(11, 15, "kdc", "attacker", forgedValid ? "ST!" : "ERR", forgedValid ? "TGS-REP: KDC issues Admin ticket" : "KRB-ERROR: KDC_ERR_BADMATCH", [["Verdict", forgedValid ? "VALID" : "REJECTED"], ["Key Version", rotated === "yes" ? "kvno+2" : "kvno"]], forgedValid ? "KRB_TGS_REP (13)" : "KRB_ERROR (30)");
  const bP3 = krbPacket(12, 30, "attacker", "files", forgedValid ? "PWN" : "DENY", forgedValid ? "AP-REQ: Forged admin access!" : "AP-REQ blocked: invalid TGT", [["Service SPN", "cifs/files.corp"], ["Outcome", forgedValid ? "Admin Access" : "Denied"]], "KRB_AP_REQ (14)");
  const bEx: Exchange = { hosts: HOSTS, packets: [bP1, bP2, bP3] };

  return {
    exchange: bEx,
    steps: [
      {
        title: stolen === "yes" ? `Craft Golden TGT as ${claimed.slice(0, 16)}` : "Attempt TGT without krbtgt key",
        text:
          stolen === "yes"
            ? `Attacker seals a forged TGT claiming user=${claimed} and Group 512 using the stolen krbtgt key, then sends it in TGS-REQ.`
            : `Without the krbtgt secret key, the attacker can only guess random bytes—never producing valid AES ciphertext.`,
        scene: draw({
          pulse: ["attacker"],
          pkt: { id: "b1", host: "kdc", from: "attacker", text: stolen === "yes" ? "Golden TGT" : "Bad TGT", tone: "active" },
          stack: [
            { label: `Claimed: ${claimed.slice(0, 10)}`, tone: "active", height: 0.56 },
            { label: stolen === "yes" ? "Key: krbtgt (stolen)" : "Key: guessed", tone: "active", height: 0.56 },
          ],
        }),
        sent: 1,
        field: "PAC Groups",
        counters: counters({ Claimed: claimed, "krbtgt stolen": stolen }),
        lines: [5],
      },
      {
        title: forgedValid ? "KDC decrypts and accepts Golden TGT" : "KDC rejects unrecognized TGT key",
        text: forgedValid
          ? "Because krbtgt was not rotated twice, the KDC decrypts the forged TGT cleanly and issues a genuine File Server Service Ticket."
          : rotated === "yes"
            ? "Rotating krbtgt twice flushed both old key slots. The KDC fails to decrypt the forged TGT and rejects the TGS-REQ."
            : "The KDC fails to decrypt the guessed TGT and returns KRB-ERROR.",
        scene: draw({
          red: forgedValid ? ["kdc"] : [],
          green: forgedValid ? [] : ["kdc"],
          pkt: { id: "b2", host: "attacker", from: "kdc", text: forgedValid ? "ST Granted" : "BADMATCH", tone: forgedValid ? "active" : "done" },
        }),
        sent: 2,
        field: "Key Version",
        counters: counters({ "KDC Check": forgedValid ? "VALID" : "REJECTED" }),
        lines: [6, 7],
      },
      {
        title: forgedValid ? "File Server compromised as Domain Admin" : "Domain protected against forgery",
        text: forgedValid
          ? `Attacker presents the real Service Ticket to File Server and gains full ${claimed} privileges. Rotate krbtgt twice to evict.`
          : "With no valid Service Ticket issued, File Server denies access and the Golden Ticket is neutralized.",
        scene: draw({
          red: forgedValid ? ["kdc", "files"] : [],
          green: forgedValid ? [] : ["kdc", "files"],
          pkt: { id: "b3", host: "files", from: "attacker", text: forgedValid ? "PWNED" : "Blocked", tone: forgedValid ? "active" : "done", lost: !forgedValid },
        }),
        sent: 3,
        field: "Outcome",
        counters: counters({ Result: forgedValid ? "Compromised" : "Blocked" }),
        lines: [7],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "kerberos-and-tickets",
  title: "Kerberos KDC, TGT & Golden Tickets",
  seoTitle: "Kerberos KDC, TGT Exchange & Golden Ticket Attacks",
  description:
    "Trace the Kerberos AS-REQ, TGS-REQ, and AP-REQ ticket flow, see how stealing krbtgt enables Golden Tickets, and learn how rotation restores trust.",
  intro:
    "Kerberos authenticates users to network services using short-lived cryptographic tickets from a Key Distribution Center rather than sending passwords everywhere. Because every Ticket Granting Ticket is sealed by the krbtgt account, stealing krbtgt lets attackers forge arbitrary Domain Admin Golden Tickets.",
  code: [
    "AS-REQ: send Enc(userKey, timestamp) -> KDC",
    "AS-REP: KDC seals TGT+PAC with krbtgtKey",
    "TGS-REQ: send TGT + SPN -> KDC",
    "TGS-REP: KDC decrypts TGT -> seals ST(svcKey)",
    "AP-REQ: server decrypts ST(svcKey) locally",
    "ATTACK: steal krbtgtKey -> forge Admin TGT",
    "DEFENSE: rotate krbtgt twice (clear N-1 slot)",
    "DEFENSE: AES-256 + PAC validation + Tier-0 DC",
  ],
  steps,
  exchange: { hosts: HOSTS, packets },
  input: [
    { name: "claimed", label: "Claimed username in forged TGT", value: "Administrator" },
    { name: "stolen", label: "krbtgt key compromised (yes or no)", value: "yes" },
    { name: "rotated", label: "krbtgt rotated twice (yes or no)", value: "no" },
  ],
  questions: [
    {
      after: "AP-REQ: File Server trusts the ticket",
      ask: "How does the File Server verify Alice's Service Ticket during AP-REQ?",
      options: [
        "It asks Alice for her plaintext password",
        "It decrypts the Service Ticket using its own server key shared with the KDC",
        "It queries a public JWKS endpoint over HTTP",
      ],
      answer: 1,
      why: "The KDC encrypted the Service Ticket with the File Server's secret key, so the server verifies it locally without contacting the KDC.",
    },
    {
      after: "Golden Ticket: Forging an admin TGT",
      ask: "Why can an attacker with the krbtgt key skip AS-REQ and still receive valid Service Tickets from the KDC?",
      options: [
        "The KDC trusts any TGT that decrypts cleanly with krbtgt without tracking issued TGTs in a database",
        "AS-REQ is only used for Linux clients",
        "Service Tickets do not require encryption",
      ],
      answer: 0,
      why: "Because TGT validation is stateless and depends solely on decrypting with krbtgt, any offline-forged TGT encrypted with krbtgt looks real to the KDC.",
    },
    {
      after: "Why Golden Tickets survive password resets",
      ask: "After a krbtgt compromise, why must administrators rotate the krbtgt password TWICE (with replication time between)?",
      options: [
        "Active Directory only hashes passwords on even rotations",
        "The KDC keeps both the current and one previous krbtgt key; rotating twice clears the stolen key from history",
        "Rotating twice deletes all Service Principal Names",
      ],
      answer: 1,
      why: "To avoid breaking active sessions during rotation, AD retains N and N-1 krbtgt keys—so one rotation still honors the stolen key.",
    },
  ],
  notes: [
    {
      title: "Kerberos exchanges summarized",
      list: [
        "AS-REQ / AS-REP (port 88): proves user key -> returns TGT sealed with krbtgt.",
        "TGS-REQ / TGS-REP (port 88): presents TGT + target SPN -> returns Service Ticket sealed with service key.",
        "AP-REQ / AP-REP (service port, e.g. 445): presents Service Ticket directly to the target server.",
      ],
    },
    {
      title: "Golden Ticket vs Silver Ticket",
      paragraphs: [
        "A Golden Ticket forges a TGT using the domain's krbtgt hash, granting impersonation of any user to any service in the domain. A Silver Ticket steals a single service account's hash (such as cifs/files) to forge Service Tickets directly for that host without touching the KDC.",
      ],
    },
    {
      title: "Hardening Active Directory Kerberos",
      list: [
        "Restrict DCSync replication rights strictly to Domain Controllers (Tier-0 isolation).",
        "Disable RC4-HMAC in favor of AES-256-CTS-HMAC-SHA1 and Protected Users group membership.",
        "Enable strict PAC signature validation (KB5008380) and monitor Event IDs 4768/4769 for anomalies.",
      ],
    },
  ],
  keywords: ["Kerberos", "KDC", "TGT", "Golden Ticket", "krbtgt", "TGS-REQ", "Active Directory"],
  related: [
    { path: "/security/directory-services-and-ad", why: "Understand Active Directory domains, Tier-0 assets, and DCSync." },
    { path: "/security/lateral-movement-and-pth", why: "See how attackers pivot using harvested hashes and tickets." },
    { path: "/security/symmetric-aes-gcm", why: "Explore the symmetric cryptography that seals tickets." },
  ],
};
