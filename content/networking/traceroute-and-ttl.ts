import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec } from "../networking";

const nodes: NodeSpec[] = [
  { id: "src", piece: "phone", place: [-11, 4], name: "You (10.0.0.5)" },
  { id: "r1", piece: "router", place: [-5.5, 4], name: "R1 (192.0.2.1)" },
  { id: "r2", piece: "router", place: [0, 4], name: "R2 (198.51.100.1)" },
  { id: "r3", piece: "router", place: [5.5, 4], name: "R3 (203.0.113.1)" },
  { id: "dst", piece: "server", place: [11, 4], name: "Target (93.184.216.34)" },
];

const links: LinkSpec[] = [
  ["src", "r1"],
  ["r1", "r2"],
  ["r2", "r3"],
  ["r3", "dst"],
];

type HopRow = { hop: string; ip: string; rtt: string; status: string; tone?: Tone };

function traceScene(
  rows: HopRow[],
  {
    activeNodes = [],
    downNodes = [],
    pulseNodes = [],
    props = [],
  }: { activeNodes?: string[]; downNodes?: string[]; pulseNodes?: string[]; props?: Entity[] } = {},
): Scene {
  const styledNodes = nodes.map((n) => ({
    ...n,
    tone: activeNodes.includes(n.id) ? ("done" as const) : downNodes.includes(n.id) ? ("active" as const) : undefined,
    down: downNodes.includes(n.id),
    pulse: pulseNodes.includes(n.id),
  }));
  const tableRows = [
    { id: "hdr", cells: ["Hop", "Responder IP", "RTT", "ICMP Result"], tone: "muted" as const },
    ...rows.map((r, i) => ({ id: `h${i}`, cells: [r.hop, r.ip, r.rtt, r.status], tone: r.tone })),
  ];
  return topology(styledNodes, links, [...ruleTable("tr", [-1, 11.5], tableRows), ...props]);
}

const emptyTable: HopRow[] = [
  { hop: "1", ip: "?", rtt: "-", status: "waiting" },
  { hop: "2", ip: "?", rtt: "-", status: "waiting" },
  { hop: "3", ip: "?", rtt: "-", status: "waiting" },
  { hop: "4", ip: "?", rtt: "-", status: "waiting" },
];

const steps: Step[] = [
  {
    title: "Ping cannot show which hop is broken",
    text: "Your traffic crosses three routers to reach 93.184.216.34. Ping only tells you if the target answered, never which intermediate router dropped packets or added 120 ms of delay.",
    scene: traceScene(emptyTable, { activeNodes: ["src"] }),
    counters: counters({ Hops: "unknown", Target: "93.184.216.34" }),
  },
  {
    title: "TTL stops packets from looping forever",
    text: "Every IPv4 header holds an 8-bit Time To Live (TTL) counter. Each router decrements TTL by 1 before forwarding. When TTL hits 0, the router drops the packet and returns ICMP Type 11 (Time Exceeded).",
    callout: { kind: "idea", text: "Traceroute weaponizes TTL expiration to force each hop along the path to reveal itself." },
    scene: traceScene(emptyTable, {
      props: [packetAt("p0", "r1", "src", leftOf([-5.5, 4]), "TTL=1 -> 0", { tone: "active" })],
    }),
    lines: [0, 1, 2],
    counters: counters({ "Probe 1": "TTL=1", "At R1": "TTL becomes 0" }),
  },
  {
    title: "Probe TTL=1 discovers Hop 1 (R1)",
    text: "You send a UDP probe (port 33434) with TTL=1. R1 decrements TTL to 0, drops the probe, and sends back ICMP Type 11 Time Exceeded from 192.0.2.1. Hop 1 is mapped at 4 ms.",
    scene: traceScene(
      [
        { hop: "1", ip: "192.0.2.1", rtt: "4 ms", status: "Type 11 Time Exceeded", tone: "done" },
        ...emptyTable.slice(1),
      ],
      {
        activeNodes: ["r1"],
        props: [
          packetAt("drop1", "r1", "src", [-6.9, 5.0], "TTL=0", { lost: true }),
          packetAt("t11-1", "src", "r1", [-9.2, 3.0], "T11 from R1", { tone: "done" }),
        ],
      },
    ),
    lines: [1, 2, 3],
    counters: counters({ "Hop 1": "192.0.2.1", RTT: "4 ms" }),
  },
  {
    title: "Probe TTL=2 passes R1 and expires at R2",
    text: "Next, traceroute sends TTL=2. R1 decrements it to 1 and forwards it. R2 decrements it to 0, drops it, and replies with ICMP Type 11 from 198.51.100.1 in 19 ms.",
    scene: traceScene(
      [
        { hop: "1", ip: "192.0.2.1", rtt: "4 ms", status: "Type 11 Time Exceeded" },
        { hop: "2", ip: "198.51.100.1", rtt: "19 ms", status: "Type 11 Time Exceeded", tone: "done" },
        ...emptyTable.slice(2),
      ],
      {
        activeNodes: ["r2"],
        props: [
          packetAt("drop2", "r2", "r1", [-1.4, 5.0], "TTL=0", { lost: true }),
          packetAt("t11-2", "src", "r2", [-9.2, 3.0], "T11 from R2", { tone: "done" }),
        ],
      },
    ),
    lines: [1, 2, 3],
    counters: counters({ "Hop 2": "198.51.100.1", RTT: "19 ms" }),
  },
  {
    title: "Probe TTL=3 maps R3, then TTL=4 reaches target",
    text: "After R3 replies at TTL=3, the TTL=4 probe arrives at the target server with TTL=1 left. The target does not drop it—instead it sends ICMP Type 3 Code 3 (Port Unreachable), signaling traceroute to stop.",
    callout: { kind: "idea", text: "UDP traceroute probes high port 33434+ so the destination replies with Port Unreachable." },
    scene: traceScene(
      [
        { hop: "1", ip: "192.0.2.1", rtt: "4 ms", status: "Type 11 Time Exceeded" },
        { hop: "2", ip: "198.51.100.1", rtt: "19 ms", status: "Type 11 Time Exceeded" },
        { hop: "3", ip: "203.0.113.1", rtt: "31 ms", status: "Type 11 Time Exceeded" },
        { hop: "4", ip: "93.184.216.34", rtt: "38 ms", status: "Type 3 Port Unreach", tone: "done" },
      ],
      {
        activeNodes: ["dst"],
        props: [
          packetAt("p4", "dst", "r3", [9.2, 5.0], "TTL=1 -> dst", { tone: "done" }),
          packetAt("t3", "src", "dst", [-9.2, 3.0], "T3 Port Unreach", { tone: "done" }),
        ],
      },
    ),
    lines: [4, 5],
    counters: counters({ "Hop 4": "93.184.216.34", Status: "Reached!" }),
  },
  {
    title: "Why a hop prints * * * yet traffic works",
    text: "If R2 silently drops TTL=0 packets without sending Type 11 (or rate-limits ICMP), Hop 2 prints * * *. Yet TTL=3 and TTL=4 still pass through R2 normally—stars alone do not mean packet loss.",
    callout: { kind: "watch-out", text: "Only worry about * * * or high RTT if every subsequent hop all the way to the target shows the loss or spike." },
    scene: traceScene(
      [
        { hop: "1", ip: "192.0.2.1", rtt: "4 ms", status: "Type 11 Time Exceeded" },
        { hop: "2", ip: "* * *", rtt: "-", status: "No ICMP reply", tone: "active" },
        { hop: "3", ip: "203.0.113.1", rtt: "31 ms", status: "Type 11 Time Exceeded", tone: "done" },
        { hop: "4", ip: "93.184.216.34", rtt: "38 ms", status: "Type 3 Port Unreach", tone: "done" },
      ],
      {
        pulseNodes: ["r2"],
        activeNodes: ["r3", "dst"],
        props: [packetAt("star", "r2", "r1", leftOf([0, 4]), "silent drop", { lost: true })],
      },
    ),
    lines: [6],
    counters: counters({ "Hop 2": "* * *", "Hop 4": "38 ms (ok)" }),
  },
  {
    title: "The whole idea",
    text: "Traceroute sends probes with TTL=1, 2, 3, ... so each router along the route drops one probe at TTL=0 and identifies itself via ICMP Time Exceeded, until the target answers with Port Unreachable (or Echo Reply).",
    scene: traceScene(
      [
        { hop: "1", ip: "192.0.2.1", rtt: "4 ms", status: "Type 11 Time Exceeded", tone: "done" },
        { hop: "2", ip: "198.51.100.1", rtt: "19 ms", status: "Type 11 Time Exceeded", tone: "done" },
        { hop: "3", ip: "203.0.113.1", rtt: "31 ms", status: "Type 11 Time Exceeded", tone: "done" },
        { hop: "4", ip: "93.184.216.34", rtt: "38 ms", status: "Type 3 Port Unreach", tone: "done" },
      ],
      { activeNodes: ["src", "r1", "r2", "r3", "dst"] },
    ),
    counters: counters({ "Path mapped": "4 hops" }),
  },
];

const HOP_IPS = ["192.0.2.1", "198.51.100.1", "203.0.113.1"];
const HOP_IDS = ["r1", "r2", "r3"];

export const build: BuildSteps = (values) => {
  const hops = readNumber(values.hops, "Intermediate routers", 1, 3);
  if (typeof hops === "string") return { error: hops };
  const silent = readNumber(values.silent, "Silent router (0 for none)", 0, hops);
  if (typeof silent === "string") return { error: silent };

  const activeList = nodes.filter((_, i) => i === 0 || i <= hops || i === 4);
  const rows: HopRow[] = [];
  const built: Step[] = [];

  for (let ttl = 1; ttl <= hops + 1; ttl++) {
    const isFinal = ttl === hops + 1;
    const isSilent = !isFinal && ttl === silent;
    const nodeId = isFinal ? "dst" : HOP_IDS[ttl - 1];
    const ip = isFinal ? "93.184.216.34" : HOP_IPS[ttl - 1];
    const rtt = `${ttl * 11 + 2} ms`;

    rows.push({
      hop: String(ttl),
      ip: isSilent ? "* * *" : ip,
      rtt: isSilent ? "-" : rtt,
      status: isFinal ? "Type 3 Port Unreach" : isSilent ? "No ICMP reply" : "Type 11 Time Exceeded",
      tone: isSilent ? "active" : "done",
    });

    const nodeIdx = activeList.findIndex((n) => n.id === nodeId);
    const prevId = activeList[nodeIdx - 1].id;
    const targetPlace = activeList[nodeIdx].place;

    built.push({
      title: isFinal
        ? `TTL=${ttl} reaches target -> done`
        : isSilent
          ? `TTL=${ttl} expires silently at R${ttl}`
          : `TTL=${ttl} expires at R${ttl} (${ip})`,
      text: isFinal
        ? `Probe TTL=${ttl} crosses ${hops} router${hops > 1 ? "s" : ""} and reaches 93.184.216.34, which replies with ICMP Type 3 Port Unreachable in ${rtt}.`
        : isSilent
          ? `R${ttl} drops TTL=0 without returning ICMP Type 11, so hop ${ttl} prints * * * while higher TTL probes still pass.`
          : `Probe TTL=${ttl} reaches R${ttl} with TTL=1, decrements to 0, and triggers ICMP Type 11 Time Exceeded from ${ip}.`,
      scene: traceScene(
        rows.map((r, i) => ({ ...r, tone: i === rows.length - 1 ? r.tone : undefined })),
        {
          activeNodes: isSilent ? [] : [nodeId],
          pulseNodes: isSilent ? [nodeId] : [],
          props: [
            packetAt(
              `probe-${ttl}`,
              nodeId,
              prevId,
              [targetPlace[0] - 1.4, targetPlace[1] + 1.0],
              isFinal ? "TTL=1 -> dst" : "TTL=0",
              {
                tone: isFinal ? "done" : "active",
                lost: !isFinal,
              },
            ),
            ...(!isSilent
              ? [
                  packetAt(`rep-${ttl}`, "src", nodeId, [-9.2, 3.0], isFinal ? "T3 Unreach" : `T11 R${ttl}`, {
                    tone: "done",
                  }),
                ]
              : []),
          ],
        },
      ),
      lines: isFinal ? [4, 5] : isSilent ? [6] : [1, 2, 3],
      counters: counters({ TTL: ttl, Hop: isFinal ? "Target" : `R${ttl}`, Result: isSilent ? "* * *" : rtt }),
    });
  }

  return { steps: built };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "traceroute-and-ttl",
  title: "Traceroute & TTL Hop Expiration",
  seoTitle: "How Traceroute Works: TTL=1, 2, 3 & ICMP Time Exceeded",
  description:
    "Watch traceroute map each intermediate router by incrementing IP TTL from 1 upward and collecting ICMP Type 11 Time Exceeded replies.",
  intro:
    "Traceroute reveals every router along an internet path by turning a loop-prevention counter into a probe. Sending packets with TTL=1, 2, 3, and up forces each successive router to drop one packet and announce itself with ICMP Time Exceeded.",
  code: [
    "for ttl = 1, 2, 3, ...:",
    "  send probe packet with IP.TTL = ttl",
    "  at hop k: router decrements TTL",
    "  if TTL == 0: drop; send ICMP Type 11",
    "  if target reached: target sends Type 3",
    "    stop tracing (destination reached)",
    "  if no reply in timeout: print * * *",
  ],
  steps,
  input: [
    { name: "hops", label: "Intermediate routers (1-3)", value: "3" },
    { name: "silent", label: "Silent router hop (0 for none)", value: "2" },
  ],
  questions: [
    {
      after: "Probe TTL=2 passes R1 and expires at R2",
      ask: "Which ICMP message does an intermediate router send back when it decrements TTL to 0?",
      options: [
        "ICMP Type 0 (Echo Reply)",
        "ICMP Type 11 (Time Exceeded)",
        "ICMP Type 3 Code 3 (Port Unreachable)",
      ],
      answer: 1,
      why: "Intermediate routers return ICMP Type 11 Code 0 (Time Exceeded) whenever TTL hits 0 in transit.",
    },
    {
      after: "Why a hop prints * * * yet traffic works",
      ask: "Hop 2 shows * * *, while Hop 3 and Hop 4 show 31 ms and 38 ms with 0% loss. What happened at Hop 2?",
      options: [
        "Router 2 dropped all customer traffic",
        "Router 2 forwarded TTL>1 packets normally but suppressed its own ICMP Type 11 replies",
        "The destination blocked UDP port 33434",
      ],
      answer: 1,
      why: "Control-plane rate limiting or ACLs at Router 2 suppress ICMP Type 11 while data-plane forwarding keeps working.",
    },
  ],
  notes: [
    {
      title: "UDP vs ICMP vs TCP Traceroute",
      list: [
        "Classic Unix traceroute sends UDP probes to high ports (33434+) and waits for Type 3 Port Unreachable.",
        "Windows tracert sends ICMP Echo Requests (Type 8) and stops on Echo Reply (Type 0).",
        "TCP traceroute (tcptraceroute / mtr -T) sends TCP SYN to port 80/443 to pass strict firewalls.",
      ],
    },
    {
      title: "ECMP and Asymmetric Routing",
      paragraphs: [
        "Routers load-balance flows across Equal-Cost Multipath (ECMP) links, so three probes at the same TTL can hit different routers. Furthermore, the return path of ICMP replies may differ completely from the forward path.",
      ],
    },
    {
      title: "IPv6 Calls It Hop Limit",
      paragraphs: [
        "IPv6 renames Time To Live to Hop Limit in the 40-byte header, and routers reply with ICMPv6 Type 3 (Time Exceeded) when Hop Limit hits 0.",
      ],
    },
  ],
  keywords: ["traceroute", "TTL", "Time Exceeded", "ICMP Type 11", "Hop Limit", "Port Unreachable", "ECMP"],
  related: [
    { path: "/networking/icmp-and-ping", why: "Inspect ICMP Echo and Destination Unreachable headers used by ping and traceroute." },
    { path: "/networking/longest-prefix-match", why: "See how each router along the path chooses the next hop at every TTL step." },
    { path: "/networking/ecmp-multipath", why: "Understand why traceroute sometimes shows multiple IPs at the same hop." },
  ],
};
