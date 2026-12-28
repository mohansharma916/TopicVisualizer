import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  laptop: [-10, 4],
  wan: [-2.5, 4],
  bastion: [4.5, 4],
  db: [11, 0],
  web: [11, 8],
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
  tunnel?: boolean;
  active?: keyof typeof NODES;
  pulse?: keyof typeof NODES;
  packets?: Pkt[];
  extra?: Entity[];
};

function draw({ tunnel = true, active, pulse, packets = [], extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined => (active === id ? "done" : undefined);
  const links: LinkSpec[] = [
    ["laptop", "wan"],
    ["wan", "bastion"],
    ...(tunnel ? ([["laptop", "bastion", { dashed: true, tone: "done" as const, flow: 1 }]] as LinkSpec[]) : []),
    ["bastion", "db"],
    ["bastion", "web"],
  ];

  return topology(
    [
      { id: "laptop", piece: "phone", place: NODES.laptop, name: "laptop", tone: toneOf("laptop"), pulse: pulse === "laptop" },
      { id: "wan", piece: "router", place: NODES.wan, name: "untrusted WAN", tone: toneOf("wan") },
      { id: "bastion", piece: "gate", place: NODES.bastion, name: "bastion (:22)", tone: toneOf("bastion"), pulse: pulse === "bastion" },
      { id: "db", piece: "database", place: NODES.db, name: "internal DB (:5432)", tone: toneOf("db") },
      { id: "web", piece: "server", place: NODES.web, name: "app server (:443)", tone: toneOf("web") },
    ],
    links,
    [
      ...packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, lost: p.lost, size: 0.72 })),
      ...extra,
    ],
  );
}

const channelTable = (rows: { id: string; cells: string[]; tone?: Tone }[]) =>
  ruleTable("mux", [-3.5, 11.5], [
    { id: "hdr", cells: ["Channel", "Type", "Endpoint"], tone: "muted" },
    ...rows,
  ]);

const steps: Step[] = [
  {
    title: "Blocked internal ports and plaintext risk",
    text: "Database 10.0.2.5:5432 sits inside a private subnet reachable only from the bastion host. Direct connections from your laptop are blocked at the perimeter, and plaintext protocols leak credentials across public Wi-Fi.",
    scene: draw({
      tunnel: false,
      active: "bastion",
      packets: [{ id: "blk", host: "bastion", from: "wan", place: leftOf(NODES.bastion), text: "5432 drop", lost: true }],
    }),
    counters: counters({ "Direct :5432": "Blocked", Transport: "TCP :22" }),
  },
  {
    title: "Host key check and X25519 key exchange",
    text: "On connecting to TCP port 22, the laptop verifies the bastion's host key fingerprint against ~/.ssh/known_hosts to block MITM servers, then runs X25519 Diffie-Hellman to derive symmetric encryption keys.",
    callout: { kind: "watch-out", text: "Never ignore a 'REMOTE HOST IDENTIFICATION HAS CHANGED' warning without verifying out-of-band." },
    scene: draw({
      active: "bastion",
      packets: [{ id: "kex", host: "bastion", from: "laptop", place: leftOf(NODES.bastion), text: "X25519", tone: "done" }],
    }),
    counters: counters({ KEX: "curve25519-sha256", Cipher: "chacha20-poly1305" }),
    lines: [0, 1],
  },
  {
    title: "Ed25519 public-key authentication",
    text: "Rather than sending a reusable password, the laptop signs a session-unique challenge using its private Ed25519 key. The bastion verifies the signature against ~/.ssh/authorized_keys.",
    callout: { kind: "idea", text: "Because the private key never leaves the laptop, even a compromised bastion cannot steal your key." },
    scene: draw({
      active: "laptop",
      packets: [{ id: "sig", host: "bastion", from: "laptop", place: leftOf(NODES.bastion), text: "Ed25519 sig", tone: "done" }],
    }),
    counters: counters({ Auth: "Ed25519", "Key size": "256-bit" }),
    lines: [2],
  },
  {
    title: "Multiplexed channels inside one TCP stream",
    text: "Once encrypted, SSH opens numbered channels over that single TCP/22 socket. Shell session (ch 0), SFTP (ch 1), and port forwards (ch 2) share one connection with independent flow-control windows.",
    scene: draw({
      active: "bastion",
      extra: channelTable([
        { id: "c0", cells: ["ch 0", "session", "bash shell"], tone: "done" },
        { id: "c1", cells: ["ch 1", "subsystem", "sftp upload"] },
        { id: "c2", cells: ["ch 2", "direct-tcpip", "tunnel stream"], tone: "active" },
      ]),
    }),
    counters: counters({ "TCP sockets": 1, "Mux channels": 3 }),
    lines: [3],
  },
  {
    title: "Local port forwarding (-L 5432:db:5432)",
    text: "With -L 5432:db:5432, the laptop binds 127.0.0.1:5432. SQL queries sent locally are encrypted through the SSH tunnel and opened by the bastion toward internal db:5432.",
    scene: draw({
      active: "db",
      packets: [
        { id: "l1", host: "bastion", from: "laptop", place: leftOf(NODES.bastion), text: "SSH ch 2", tone: "done" },
        { id: "l2", host: "db", from: "bastion", place: leftOf(NODES.db), text: "-> :5432", tone: "active" },
      ],
      extra: channelTable([{ id: "c2", cells: ["ch 2", "-L forward", "127.0.0.1:5432 -> db:5432"], tone: "done" }]),
    }),
    counters: counters({ Flag: "-L (Local)", Bind: "laptop:5432" }),
    lines: [4],
  },
  {
    title: "Remote port forwarding (-R 8080:local:3000)",
    text: "With -R 8080:127.0.0.1:3000, the bastion binds :8080 and forwards incoming requests backward inside the SSH tunnel to a dev server running on your laptop at :3000.",
    scene: draw({
      active: "laptop",
      packets: [{ id: "r1", host: "laptop", from: "bastion", place: rightOf(NODES.laptop), text: "<- :8080", tone: "active" }],
      extra: channelTable([{ id: "c3", cells: ["ch 3", "-R reverse", "bastion:8080 -> :3000"], tone: "active" }]),
    }),
    counters: counters({ Flag: "-R (Remote)", Bind: "bastion:8080" }),
    lines: [5],
  },
  {
    title: "Dynamic SOCKS5 proxy (-D 1080)",
    text: "With -D 1080, SSH runs a local SOCKS5 proxy on the laptop. Browsers or curl send any target hostname per connection, and the bastion opens channels dynamically to db:5432 or web:443.",
    callout: { kind: "cost", text: "Multiplexing many TCP apps over one outer TCP/22 stream can cause head-of-line blocking if packets drop." },
    scene: draw({
      active: "web",
      packets: [
        { id: "d1", host: "bastion", from: "laptop", place: leftOf(NODES.bastion), text: "SOCKS5", tone: "done" },
        { id: "d2", host: "web", from: "bastion", place: leftOf(NODES.web), text: "-> :443", tone: "done" },
      ],
      extra: channelTable([{ id: "c4", cells: ["ch 4", "-D SOCKS5", ":1080 -> any host:port"], tone: "done" }]),
    }),
    counters: counters({ Flag: "-D (SOCKS5)", Bind: "laptop:1080" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "SSH verifies host identity, negotiates session keys via X25519, authenticates users with Ed25519 signatures, and multiplexes interactive shells plus -L, -R, and -D tunnels over one encrypted TCP/22 socket.",
    scene: draw({
      active: "bastion",
      extra: channelTable([
        { id: "l", cells: ["-L", "Local -> Remote", "Reach internal DB"], tone: "done" },
        { id: "r", cells: ["-R", "Remote -> Local", "Expose local dev"], tone: "active" },
        { id: "d", cells: ["-D", "SOCKS5 proxy", "Route any target"], tone: "done" },
      ]),
    }),
    counters: counters({ Transport: "TCP :22", Auth: "Ed25519" }),
  },
];

export const build: BuildSteps = (values) => {
  const mode = values.mode.trim();
  if (!["-L", "-R", "-D"].includes(mode)) return { error: "Mode must be -L, -R, or -D." };
  const localPort = readNumber(values.localPort, "Local port", 1024, 65535);
  if (typeof localPort === "string") return { error: localPort };
  const targetPort = readNumber(values.targetPort, "Target port", 1, 65535);
  if (typeof targetPort === "string") return { error: targetPort };

  const cmd =
    mode === "-L"
      ? `ssh -L ${localPort}:db:${targetPort} bastion`
      : mode === "-R"
        ? `ssh -R ${targetPort}:localhost:${localPort} bastion`
        : `ssh -D ${localPort} bastion`;

  return {
    steps: [
      {
        title: `Open SSH tunnel (${mode} :${localPort})`,
        text: `Laptop checks the bastion host key, performs X25519 key exchange, and authenticates via Ed25519 before opening multiplexed channel support on TCP/22.`,
        scene: draw({
          active: "bastion",
          packets: [{ id: "auth", host: "bastion", from: "laptop", place: leftOf(NODES.bastion), text: "Ed25519", tone: "done" }],
        }),
        lines: [0, 1, 2],
      },
      {
        title: mode === "-L" ? `Bind laptop :${localPort}` : mode === "-R" ? `Bind bastion :${targetPort}` : `Start SOCKS5 on :${localPort}`,
        text:
          mode === "-L"
            ? `Laptop listens on 127.0.0.1:${localPort}. Local connections open direct-tcpip SSH channels targeting db:${targetPort}.`
            : mode === "-R"
              ? `Bastion listens on :${targetPort}. Remote traffic enters a forwarded-tcpip SSH channel bound for laptop:${localPort}.`
              : `Laptop opens SOCKS5 proxy at 127.0.0.1:${localPort} so apps can tunnel arbitrary hosts through the bastion.`,
        scene: draw({
          active: mode === "-R" ? "bastion" : "laptop",
          extra: channelTable([{ id: "m", cells: ["ch 1", mode, cmd], tone: "done" }]),
        }),
        lines: [3, mode === "-L" ? 4 : mode === "-R" ? 5 : 6],
      },
      {
        title: "Encrypted tunnel forwards payload",
        text:
          mode === "-L"
            ? `Data sent to localhost:${localPort} rides encrypted over WAN and exits the bastion to db:${targetPort}.`
            : mode === "-R"
              ? `Requests hitting bastion:${targetPort} ride backward through the SSH tunnel to localhost:${localPort}.`
              : `SOCKS5 asks the bastion to open connections to web:${targetPort} on the laptop's behalf.`,
        scene: draw({
          active: mode === "-R" ? "laptop" : mode === "-L" ? "db" : "web",
          packets:
            mode === "-R"
              ? [{ id: "rev", host: "laptop", from: "bastion", place: rightOf(NODES.laptop), text: `-> :${localPort}`, tone: "done" }]
              : [
                  {
                    id: "fwd",
                    host: mode === "-L" ? "db" : "web",
                    from: "bastion",
                    place: leftOf(mode === "-L" ? NODES.db : NODES.web),
                    text: `-> :${targetPort}`,
                    tone: "done",
                  },
                ],
        }),
        lines: [mode === "-L" ? 4 : mode === "-R" ? 5 : 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ssh-protocol",
  title: "SSH Tunnels, Keys & Port Forwarding",
  seoTitle: "SSH Protocol Explained: Ed25519 Auth & -L / -R / -D Tunnels",
  description:
    "Learn how SSH verifies host keys, authenticates with Ed25519 signatures, and multiplexes -L local, -R reverse, and -D SOCKS5 tunnels.",
  intro:
    "Secure Shell (SSH) replaces plaintext remote logins with an authenticated, encrypted transport over TCP port 22. Beyond interactive terminals, SSH multiplexes TCP port forwards inside the same encrypted session to reach private networks safely.",
  code: [
    "verify server host key in ~/.ssh/known_hosts",
    "derive session keys via X25519 key exchange",
    "sign challenge with private Ed25519 user key",
    "mux numbered channels inside one TCP:22 stream",
    "-L lport:host:rport -> local bind -> bastion fwd",
    "-R rport:local:lp -> bastion binds rport",
    "-D lport -> local SOCKS5 proxy via bastion",
  ],
  steps,
  input: [
    { name: "mode", label: "Forward mode (-L, -R, or -D)", value: "-L" },
    { name: "localPort", label: "Local port (1024-65535)", value: "5432" },
    { name: "targetPort", label: "Target / remote port (1-65535)", value: "5432" },
  ],
  questions: [
    {
      after: "Ed25519 public-key authentication",
      ask: "During SSH public-key authentication, what does the client send over the wire to prove identity?",
      options: [
        "Its raw private key encrypted with the user's password",
        "A cryptographic signature over a session-specific challenge",
        "A copy of the server's known_hosts file",
      ],
      answer: 1,
      why: "The private key stays on the client; the server checks the signature using the public key in authorized_keys.",
    },
    {
      after: "Remote port forwarding (-R 8080:local:3000)",
      ask: "Which SSH flag exposes a local service on port 3000 to callers connecting to the remote bastion on port 8080?",
      options: ["-L 8080:localhost:3000", "-R 8080:localhost:3000", "-D 8080"],
      answer: 1,
      why: "-R (remote forwarding) binds the listening socket on the remote SSH server and tunnels connections back to the client.",
    },
  ],
  notes: [
    {
      title: "Jump Hosts (-J) vs Local Forwarding (-L)",
      paragraphs: [
        "ProxyJump (ssh -J bastion internal-host) nests an end-to-end encrypted SSH connection inside a forwarding channel through the bastion, so the bastion cannot inspect your inner session.",
      ],
    },
    {
      title: "Choosing Between -L, -R, and -D",
      list: [
        "-L (Local): reach one specific private host:port from your laptop.",
        "-R (Remote): let a remote server reach a port running on your laptop.",
        "-D (Dynamic): run a local SOCKS5 proxy to reach many targets dynamically.",
      ],
    },
    {
      title: "TCP-over-TCP Meltdown",
      paragraphs: [
        "Because SSH runs over TCP/22, tunneling a busy TCP flow inside SSH stacks two congestion loops. On lossy WANs, retransmissions on the outer TCP socket stall every multiplexed channel inside it.",
      ],
    },
  ],
  keywords: ["SSH", "Ed25519", "port forwarding", "SSH tunnel", "SOCKS5", "ProxyJump", "TCP 22"],
  related: [
    { path: "/networking/socks-and-http-connect", why: "See how SOCKS5 headers work under the hood of ssh -D." },
    { path: "/security/public-key-encryption", why: "Review the asymmetric keys and signatures powering host and user auth." },
    { path: "/security/man-in-the-middle", why: "Understand why verifying known_hosts fingerprints prevents interception." },
  ],
};
