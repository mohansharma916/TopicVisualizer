import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  user: [-10.5, 1.5],
  bot: [-10.5, 6.5],
  scrub: [-2, 4],
  cookies: [4.5, 4],
  server: [10.5, 4],
};

const LINKS: LinkSpec[] = [
  ["user", "scrub"],
  ["bot", "scrub"],
  ["scrub", "cookies"],
  ["cookies", "server"],
];

type SlotSpec = { text: string; tone?: Tone; height?: number; pulse?: boolean };

const makeSlots = (filled: number, label: string, tone: Tone, fullPulse = false): SlotSpec[] =>
  Array.from({ length: 8 }, (_, i) =>
    i < filled
      ? { text: `${label}${i + 1}`, tone, height: 0.56, ...(fullPulse && filled === 8 ? { pulse: true } : {}) }
      : { text: "free", tone: "muted", height: 0.22 },
  );

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  down?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutBot?: boolean;
  slots: SlotSpec[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  extra?: Entity[];
};

function draw({ green = [], red = [], down = [], pulse = [], withoutBot = false, slots, pkt, pkt2, extra = [] }: DrawOpts): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "user", piece: "phone", place: NODES.user, name: "Real Client", tone: toneOf("user"), down: down.includes("user"), pulse: pulse.includes("user") },
    ...(withoutBot
      ? []
      : [{ id: "bot", piece: "phone" as const, place: NODES.bot, name: "SYN Botnet", tone: toneOf("bot", true), down: down.includes("bot"), pulse: pulse.includes("bot") }]),
    { id: "scrub", piece: "gate", place: NODES.scrub, name: "SYN Rate Limit", tone: toneOf("scrub"), down: down.includes("scrub"), pulse: pulse.includes("scrub") },
    { id: "cookies", piece: "balancer", place: NODES.cookies, name: "SYN Cookies", tone: toneOf("cookies"), down: down.includes("cookies"), pulse: pulse.includes("cookies") },
    { id: "server", piece: "server", place: NODES.server, name: "Web Server", tone: toneOf("server"), down: down.includes("server"), pulse: pulse.includes("server") },
  ];
  const links = withoutBot ? LINKS.filter(([a, b]) => a !== "bot" && b !== "bot") : LINKS;

  return topology(nodes, links, [
    ...windowSlots("synq", [-5.0, 11.5], slots),
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Normal TCP handshake allocates TCB state",
    text: "When a client sends SYN, the server allocates a half-open Transmission Control Block (TCB) in its SYN backlog queue and replies SYN-ACK. Once the client returns ACK, the connection moves to Established.",
    scene: draw({
      withoutBot: true,
      green: ["user", "server"],
      pkt: { id: "s1", host: "server", from: "user", text: "SYN -> TCB", tone: "done" },
      slots: makeSlots(1, "TCB", "done"),
    }),
    counters: counters({ "SYN queue": "1 / 8 slots", State: "SYN_RECV" }),
    lines: [0, 1],
  },
  {
    title: "Spoofed SYNs never send the final ACK",
    text: "In a SYN flood, attackers send thousands of tiny SYN packets with forged source IPs. The server allocates a TCB for each, sends SYN-ACK to unreachable addresses, and waits up to 60 seconds per slot.",
    scene: draw({
      red: ["server"],
      pulse: ["bot"],
      pkt: { id: "s2", host: "server", from: "bot", text: "Spoof SYN x6", tone: "active" },
      slots: makeSlots(6, "SYN", "active"),
    }),
    counters: counters({ "SYN queue": "6 / 8 slots", "Final ACKs": "0" }),
    lines: [2],
  },
  {
    title: "Backlog fills and legitimate users drop",
    text: "Once all 8 backlog slots fill with half-open phantom sockets, the server's accept queue stalls. Real customers sending SYN are silently dropped—denying service with tiny attacker bandwidth.",
    callout: { kind: "watch-out", text: "A 10 Mbps SYN flood can exhaust gigabytes of kernel socket state without sending a single payload byte." },
    scene: draw({
      red: ["server"],
      pulse: ["bot", "server"],
      pkt: { id: "s3", host: "server", from: "user", text: "User Dropped!", lost: true },
      slots: makeSlots(8, "FULL", "active", true),
    }),
    counters: counters({ "SYN queue": "8 / 8 FULL", "Real users": "Dropped" }),
    lines: [2],
  },
  {
    title: "SYN cookies encode state into the ISN",
    text: "Instead of storing a TCB in RAM, SYN cookies pack connection metadata into the 32-bit Initial Sequence Number (ISN) of the SYN-ACK: 5 bits time counter, 3 bits MSS index, and 24 bits keyed HMAC.",
    callout: { kind: "idea", text: "Make the client hold the handshake state inside its TCP sequence counter!" },
    scene: draw({
      green: ["cookies", "server"],
      pkt: { id: "s4", host: "user", from: "cookies", text: "ISN=Cookie", tone: "done" },
      slots: [
        { text: "t (5b)", tone: "done", height: 0.44 },
        { text: "MSS(3b)", tone: "done", height: 0.44 },
        { text: "H0..3", tone: "done", height: 0.56 },
        { text: "H4..7", tone: "done", height: 0.56 },
        { text: "H8..11", tone: "done", height: 0.56 },
        { text: "H12..15", tone: "done", height: 0.56 },
        { text: "H16..19", tone: "done", height: 0.56 },
        { text: "H20..23", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "ISN size": "32 bits", "Hash bits": "24-bit HMAC" }),
    lines: [3, 4],
  },
  {
    title: "Server forgets the connection completely",
    text: "After replying with the cookie ISN, the server discards all half-open state. Flooded SYN packets from spoofed IPs allocate zero RAM and never return an ACK—leaving the backlog at 0 / 8.",
    scene: draw({
      green: ["cookies", "server"],
      pulse: ["bot"],
      pkt: { id: "s5", host: "cookies", from: "bot", text: "0 RAM used!", tone: "done" },
      slots: makeSlots(0, "", "muted"),
    }),
    counters: counters({ "SYN queue": "0 / 8 (Stateless)", "RAM spent": "0 bytes" }),
    lines: [4, 5],
  },
  {
    title: "Final ACK returns the cookie for verification",
    text: "A genuine client increments the ISN by 1 and sends ACK. The server computes cookie = ACK - 1, checks the 24-bit HMAC for `(src, dst, ports, t)` within recent minutes, and creates the full socket.",
    scene: draw({
      green: ["user", "cookies", "server"],
      pkt: { id: "s6", host: "server", from: "user", text: "ACK=ISN+1 OK", tone: "done" },
      slots: [
        { text: "REAL", tone: "done", height: 0.56 },
        ...makeSlots(7, "", "muted").slice(1),
      ],
    }),
    counters: counters({ Verification: "O(1) HMAC", Spoofer: "Cannot guess ISN" }),
    lines: [6, 7],
  },
  {
    title: "Tradeoffs: lost TCP options and timestamps",
    text: "A 32-bit ISN cannot store Window Scaling or SACK options unless encoded in TCP Timestamps. So Linux (`tcp_syncookies = 1`) only switches to SYN cookies when the normal SYN backlog fills up.",
    callout: { kind: "cost", text: "Pair SYN cookies with edge rate limiting or SYNPROXY so high-rate floods do not saturate CPU hashing." },
    scene: draw({
      green: ["user", "scrub", "cookies", "server"],
      pkt: { id: "s7", host: "scrub", from: "bot", text: "Rate capped", lost: true },
      slots: makeSlots(2, "OK", "done"),
    }),
    counters: counters({ Sysctl: "tcp_syncookies=1", Mode: "Auto on overflow" }),
    lines: [3, 6],
  },
  {
    title: "The whole idea",
    text: "SYN floods exhaust server memory with half-open connections from spoofed IPs. Stateless SYN cookies turn the TCP ISN into a verifiable cryptographic token, letting real clients complete handshakes while spoofed floods allocate zero backlog.",
    scene: draw({
      green: ["user", "scrub", "cookies", "server"],
      pkt: { id: "s8", host: "server", from: "user", text: "Connected", tone: "done" },
      slots: makeSlots(1, "OK", "done"),
    }),
  },
];

export const build: BuildSteps = (values) => {
  const syns = readNumber(values.syns, "Spoofed SYNs per wave", 1, 16);
  if (typeof syns === "string") return { error: syns };
  const cookies = values.cookies.trim().toLowerCase();
  if (cookies !== "on" && cookies !== "off") {
    return { error: "SYN Cookies must be on or off." };
  }

  const usedSlots = cookies === "on" ? 0 : Math.min(8, syns);
  const dropped = cookies === "off" && syns >= 8;

  return {
    steps: [
      {
        title: `Botnet fires ${syns} spoofed SYNs`,
        text: `The botnet sends ${syns} spoofed SYN packets toward the web server while a legitimate customer tries to connect.`,
        scene: draw({
          pulse: ["bot"],
          red: cookies === "off" ? ["server"] : [],
          green: cookies === "on" ? ["cookies"] : [],
          pkt: { id: "bs1", host: "cookies", from: "bot", text: `${syns} SYNs`, tone: "active" },
          slots: makeSlots(usedSlots, cookies === "on" ? "" : "SYN", "active"),
        }),
        counters: counters({ "Spoofed SYNs": syns, "SYN Cookies": cookies }),
        lines: [2],
      },
      {
        title: cookies === "on" ? "SYN cookies keep backlog at 0/8" : dropped ? "Backlog exhausted: customer dropped!" : "Backlog survives below 8 slots",
        text: cookies === "on"
          ? `With SYN cookies enabled, all ${syns} spoofed SYNs consume 0 backlog slots. The customer verifies ISN+1 and connects cleanly.`
          : dropped
            ? `Without SYN cookies, ${syns} spoofed SYNs fill all 8 backlog slots—dropping the legitimate customer's SYN.`
            : `${syns} spoofed SYNs fill ${usedSlots} of 8 backlog slots, leaving room for now—though a larger wave will overflow it.`,
        scene: draw({
          green: cookies === "on" ? ["user", "cookies", "server"] : dropped ? [] : ["user", "server"],
          red: dropped ? ["server"] : [],
          down: cookies === "on" ? [] : ["cookies"],
          pkt: {
            id: "bs2",
            host: "server",
            from: "user",
            text: dropped ? "User Dropped!" : "ACK Verified",
            lost: dropped,
            tone: dropped ? undefined : "done",
          },
          slots: makeSlots(dropped ? 8 : cookies === "on" ? 1 : usedSlots + 1, dropped ? "FULL" : cookies === "on" ? "OK" : "SYN", dropped ? "active" : cookies === "on" ? "done" : "active", dropped),
        }),
        counters: counters({ "Queue used": `${dropped ? 8 : usedSlots} / 8`, Customer: dropped ? "Dropped" : "Connected" }),
        lines: cookies === "on" ? [3, 4, 5, 6] : [1, 2],
      },
    ],
  };
};

type SynState = { backlog: number; dropped: number; accepted: number; tick: number };

export const live: Live<SynState> = {
  machines: [
    { id: "cookies", name: "SYN Cookies" },
    { id: "scrub", name: "SYN Rate Limit" },
  ],
  every: 1.5,
  start: { backlog: 0, dropped: 0, accepted: 0, tick: 0 },
  next: (state, [cookiesUp, scrubUp]) => {
    const flood = scrubUp ? 2 : 5;
    if (cookiesUp) {
      return {
        backlog: 0,
        dropped: state.dropped,
        accepted: state.accepted + 3,
        tick: state.tick + 1,
      };
    }
    const nextBacklog = Math.min(8, state.backlog + flood);
    const isFull = nextBacklog >= 8;
    return {
      backlog: nextBacklog,
      dropped: state.dropped + (isFull ? 3 : 0),
      accepted: state.accepted + (isFull ? 0 : 2),
      tick: state.tick + 1,
    };
  },
  show: (state, [cookiesUp, scrubUp]) => {
    const isFull = !cookiesUp && state.backlog >= 8;
    const title = cookiesUp
      ? "SYN cookies keep handshake stateless"
      : isFull
        ? "Backlog full: real clients dropped"
        : "Half-open SYN backlog filling up";
    const text = cookiesUp
      ? "Stateless SYN cookies verify real clients via HMAC ISNs while spoofed SYN floods consume zero backlog memory."
      : isFull
        ? "All 8 half-open backlog slots are saturated by spoofed SYNs, causing the web server to drop real client connections."
        : "Without SYN cookies, spoofed SYNs occupy half-open TCB slots on the server until the backlog reaches 8/8.";

    return {
      title,
      text,
      scene: draw({
        down: [...(cookiesUp ? [] : (["cookies"] as const)), ...(scrubUp ? [] : (["scrub"] as const))],
        green: [
          ...(cookiesUp ? (["cookies", "server", "user"] as const) : []),
          ...(scrubUp ? (["scrub"] as const) : []),
        ],
        red: isFull ? ["server"] : [],
        pulse: isFull ? ["bot", "server"] : ["bot"],
        slots: cookiesUp
          ? [
              { text: "OK1", tone: "done", height: 0.54 },
              { text: "OK2", tone: "done", height: 0.54 },
              ...Array.from({ length: 6 }, (): SlotSpec => ({ text: "0RAM", tone: "muted", height: 0.22 })),
            ]
          : makeSlots(state.backlog, isFull ? "FULL" : "SYN", "active", isFull),
        pkt: {
          id: `live-${state.tick % 2}`,
          host: cookiesUp ? "server" : isFull ? "server" : "cookies",
          from: cookiesUp ? "user" : "bot",
          text: cookiesUp ? "ACK OK" : isFull ? "Dropped!" : "Spoof SYN",
          lost: isFull,
          tone: cookiesUp ? "done" : "active",
        },
      }),
      counters: counters({
        Backlog: `${state.backlog} / 8`,
        Accepted: state.accepted,
        Dropped: state.dropped,
      }),
    };
  },
};

export const lesson: Lesson = {
  subject: "security",
  slug: "syn-flood-and-syn-cookies",
  title: "SYN Floods & Stateless SYN Cookies",
  seoTitle: "TCP SYN Floods & Stateless SYN Cookies Explained",
  description:
    "See how spoofed SYN packets exhaust a server's half-open backlog, and how cryptographic SYN cookies encode handshake state with zero memory.",
  intro:
    "A TCP SYN flood sends spoofed connection requests that never complete the three-way handshake, filling the server's half-open backlog until real users are dropped. SYN cookies solve this by encoding handshake parameters inside a cryptographic Initial Sequence Number (ISN) so the server stores zero state.",
  code: [
    "normal: SYN -> alloc TCB(backlog) -> SYN-ACK",
    "normal: wait for client ACK -> ESTABLISHED",
    "flood: spoofed SYNs fill backlog (100%)",
    "syn_cookie = t_5b | mss_3b | HMAC(tuple, t)",
    "reply SYN-ACK with seq = syn_cookie",
    "allocate ZERO memory for half-open socket",
    "on ACK: verify (ack - 1) matches HMAC(tuple)",
    "if valid: create ESTABLISHED socket",
  ],
  steps,
  input: [
    { name: "syns", label: "Spoofed SYNs per wave (1 to 16)", value: "12" },
    { name: "cookies", label: "SYN Cookies: on or off", value: "on" },
  ],
  live: true,
  questions: [
    {
      after: "Backlog fills and legitimate users drop",
      ask: "Why don't spoofed SYN flood packets ever complete the TCP 3-way handshake?",
      options: [
        "The server's SYN-ACK goes to the forged IP, which never receives or ACKs it",
        "TCP drops packets that have a sequence number above 1000",
        "Attackers must know the server's TLS private key first",
      ],
      answer: 0,
      why: "Because the source IP is spoofed, the server sends its SYN-ACK to an unrelated host (or blackhole), leaving the half-open slot stuck in SYN_RECV.",
    },
    {
      after: "Server forgets the connection completely",
      ask: "How does a server with SYN cookies verify the final ACK without storing the ISN in RAM?",
      options: [
        "It queries a remote Redis database for every packet",
        "It recomputes the keyed hash over the 4-tuple and timestamp and checks ack - 1",
        "It trusts any ACK packet with flag bit 16 set",
      ],
      answer: 1,
      why: "The ISN is deterministic from the 4-tuple, server secret key, and coarse time counter, so recomputing it verifies authenticity in O(1) without memory.",
    },
  ],
  notes: [
    {
      title: "Inside the 32-bit Linux SYN cookie",
      paragraphs: [
        "Top 5 bits: `t mod 32`, a counter incrementing every 64 seconds so cookies expire within ~2 minutes.",
        "Next 3 bits: encoded index into an 8-entry Maximum Segment Size (MSS) table.",
        "Bottom 24 bits: SipHash / keyed digest of `(src_ip, src_port, dst_ip, dst_port, t)`.",
      ],
    },
    {
      title: "Enabling and inspecting Linux SYN cookies",
      code: [
        {
          language: "Shell",
          source: `# Enable automatic SYN cookies when backlog fills\nsysctl -w net.ipv4.tcp_syncookies=1\nsysctl -w net.ipv4.tcp_max_syn_backlog=4096\n\n# Check SYN_RECV sockets and cookie counters\nss -tan state syn-recv | wc -l\nnstat -az TcpExtSyncookiesSent TcpExtSyncookiesRecv`,
        },
      ],
    },
    {
      title: "Why layered edge protection still matters",
      list: [
        "Enable TCP Timestamps (`net.ipv4.tcp_timestamps=1`) so Window Scaling and SACK can be packed into the timestamp option when SYN cookies activate.",
        "Place a stateless SYNPROXY or eBPF/XDP filter in front of busy servers so 100 Gbps floods don't burn origin CPU hashing cookies.",
      ],
    },
  ],
  keywords: [
    "SYN flood",
    "SYN cookies",
    "half-open connection",
    "SYN backlog",
    "TCP handshake DoS",
    "tcp_syncookies",
  ],
  related: [
    { path: "/networking/tcp", why: "Review the full TCP 3-way handshake and sequence numbers." },
    { path: "/security/rate-limiting", why: "Throttle bursty traffic before it consumes server CPU or sockets." },
    { path: "/security/ddos-amplification", why: "Contrast stateful SYN floods with volumetric UDP reflection floods." },
  ],
};
