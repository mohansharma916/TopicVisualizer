import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec } from "../networking";

const nodes: NodeSpec[] = [
  { id: "pcA", piece: "phone", place: [-9, 2], name: "PC A (P1: AA:11)" },
  { id: "sw", piece: "gate", place: [0, 2], name: "L2 switch" },
  { id: "pcB", piece: "server", place: [7, -1.5], name: "PC B (P2: BB:22)" },
  { id: "pcC", piece: "server", place: [7, 5.5], name: "PC C (P3: CC:33)" },
];

const links: LinkSpec[] = [
  ["pcA", "sw"],
  ["sw", "pcB"],
  ["sw", "pcC"],
];

type CamRow = { mac: string; port: string; ttl: string; tone?: Tone };

const camTable = (rows: CamRow[]) =>
  ruleTable("cam", [-4.5, 11.5], [
    { id: "hdr", cells: ["MAC Address", "Port", "Age / TTL"] },
    ...rows.map((r, i) => ({ id: `r${i}`, cells: [r.mac, r.port, r.ttl], tone: r.tone })),
  ]);

const steps: Step[] = [
  {
    title: "A fresh switch starts with an empty CAM",
    text: "PC A (AA:11) on Port 1 wants to talk to PC B (BB:22). The switch has just powered on, so its Content Addressable Memory (CAM) table is completely empty.",
    scene: topology(
      nodes.map((n) => (n.id === "pcA" ? { ...n, tone: "active" } : n)),
      links,
      [
        packetAt("f0", "sw", "pcA", leftOf([0, 2]), "->BB:22", { tone: "active" }),
        ...camTable([{ mac: "(empty)", port: "-", ttl: "-" }]),
      ],
    ),
    counters: counters({ "CAM entries": 0 }),
  },
  {
    title: "Learn from the Source MAC first",
    text: "As the frame arrives on Port 1, the switch reads Src = AA:11 and records AA:11 -> Port 1 in its CAM table. Switches NEVER learn from the Destination MAC.",
    callout: { kind: "idea", text: "Learning is always passive and source-based: every incoming frame refreshes where its sender lives." },
    scene: topology(
      nodes.map((n) => (n.id === "sw" ? { ...n, tone: "done" } : n)),
      links,
      camTable([{ mac: "AA:11", port: "Port 1", ttl: "300 s", tone: "done" }]),
    ),
    counters: counters({ "CAM entries": 1, Learned: "AA:11 -> P1" }),
    lines: [0, 1],
  },
  {
    title: "Unknown unicast gets flooded out all ports",
    text: "Next, the switch looks up Dst = BB:22 and misses. Because BB:22 is unknown, it floods copies out every port except Port 1—hitting both PC B and PC C.",
    scene: topology(
      nodes.map((n) => (n.id === "pcB" || n.id === "pcC" ? { ...n, tone: "active" } : n)),
      links,
      [
        packetAt("fl1", "pcB", "sw", leftOf([7, -1.5]), "BB:22?", { tone: "active" }),
        packetAt("fl2", "pcC", "sw", leftOf([7, 5.5]), "BB:22?", { tone: "active" }),
        ...camTable([{ mac: "AA:11", port: "Port 1", ttl: "299 s" }]),
      ],
    ),
    counters: counters({ Lookup: "Miss (flood)", "Ports sent": "P2, P3" }),
    lines: [2, 3],
  },
  {
    title: "PC B's reply teaches Port 2",
    text: "PC C drops the frame; PC B replies to AA:11 on Port 2. The switch learns Src = BB:22 -> Port 2, looks up AA:11, finds Port 1, and sends it straight to PC A.",
    scene: topology(
      nodes.map((n) => (n.id === "pcA" || n.id === "pcB" ? { ...n, tone: "done" } : n)),
      links,
      [
        packetAt("rep", "pcA", "sw", rightOf([-9, 2]), "->AA:11", { tone: "done" }),
        ...camTable([
          { mac: "AA:11", port: "Port 1", ttl: "298 s" },
          { mac: "BB:22", port: "Port 2", ttl: "300 s", tone: "done" },
        ]),
      ],
    ),
    counters: counters({ "CAM entries": 2, Lookup: "Hit (P1)" }),
    lines: [0, 1, 4],
  },
  {
    title: "Known unicast forwards to one port only",
    text: "Now PC A sends again to BB:22. The CAM lookup hits Port 2 in hardware nanoseconds, so the switch forwards only to PC B while PC C's link stays completely quiet.",
    scene: topology(
      nodes.map((n) => (n.id === "pcB" ? { ...n, tone: "done" } : n)),
      links,
      [
        packetAt("fwd", "pcB", "sw", leftOf([7, -1.5]), "->BB:22", { tone: "done" }),
        ...camTable([
          { mac: "AA:11", port: "Port 1", ttl: "300 s" },
          { mac: "BB:22", port: "Port 2", ttl: "299 s", tone: "done" },
        ]),
      ],
    ),
    counters: counters({ Lookup: "Hit (P2)", "PC C traffic": "0 frames" }),
    lines: [4],
  },
  {
    title: "MAC moves and 300-second aging timers",
    text: "Move PC B from Port 2 to Port 3 and its next frame overwrites BB:22 -> Port 3 immediately. If a host goes silent for 300 s, its entry ages out to free CAM space.",
    scene: topology(
      nodes.map((n) => (n.id === "pcC" ? { ...n, tone: "active" } : n)),
      links,
      [
        packetAt("mv", "sw", "pcC", rightOf([0, 2]), "Src=BB:22", { tone: "active" }),
        ...camTable([
          { mac: "AA:11", port: "Port 1", ttl: "210 s" },
          { mac: "BB:22", port: "Port 3 (moved)", ttl: "300 s", tone: "active" },
        ]),
      ],
    ),
    counters: counters({ "Age timer": "300 s", Action: "Overwrite" }),
    lines: [1, 5],
  },
  {
    title: "CAM overflow turns a switch into a hub",
    text: "Hardware CAM memory is finite (often 8K–32K entries). If an attacker floods thousands of fake source MACs, legitimate entries get evicted and the switch floods unicast frames everywhere!",
    callout: { kind: "watch-out", text: "Enable port-security max-MAC limits so one port cannot exhaust the switch's CAM table." },
    scene: topology(
      nodes.map((n) => (n.id === "sw" ? { ...n, tone: "active", pulse: true } : { ...n, tone: "active" })),
      links,
      camTable([
        { mac: "DE:AD:01..", port: "Port 1", ttl: "299 s", tone: "active" },
        { mac: "DE:AD:02..", port: "Port 1", ttl: "299 s", tone: "active" },
        { mac: "BB:22", port: "EVICTED", ttl: "0 s", tone: "active" },
      ]),
    ),
    counters: counters({ "CAM used": "100% full", Mode: "Flooding!" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Switches build their CAM table by recording every incoming frame's Source MAC and port. Unknown destinations flood; known destinations forward strictly to one port until aged out.",
    scene: topology(
      nodes.map((n) => ({ ...n, tone: "done" })),
      links,
      camTable([
        { mac: "AA:11", port: "Port 1", ttl: "300 s", tone: "done" },
        { mac: "BB:22", port: "Port 2", ttl: "300 s", tone: "done" },
        { mac: "CC:33", port: "Port 3", ttl: "300 s", tone: "done" },
      ]),
    ),
  },
];

const portInfo: Record<number, { id: string; mac: string; place: [number, number] }> = {
  1: { id: "pcA", mac: "AA:11", place: [-9, 2] },
  2: { id: "pcB", mac: "BB:22", place: [7, -1.5] },
  3: { id: "pcC", mac: "CC:33", place: [7, 5.5] },
};

export const build: BuildSteps = ({ srcPort, dstPort, known }) => {
  const src = readNumber(srcPort, "Sender port", 1, 3);
  if (typeof src === "string") return { error: src };
  const dst = readNumber(dstPort, "Receiver port", 1, 3);
  if (typeof dst === "string") return { error: dst };
  if (src === dst) return { error: "Sender and receiver ports must be different." };
  const isKnown = known.trim().toLowerCase();
  if (isKnown !== "yes" && isKnown !== "no") return { error: "Enter yes or no for whether receiver is in CAM." };

  const inCam = isKnown === "yes";
  const sender = portInfo[src];
  const receiver = portInfo[dst];
  const otherPort = [1, 2, 3].find((p) => p !== src && p !== dst)!;
  const other = portInfo[otherPort];

  const beforeRows: CamRow[] = inCam
    ? [{ mac: receiver.mac, port: `Port ${dst}`, ttl: "240 s" }]
    : [{ mac: "(empty)", port: "-", ttl: "-" }];

  const afterRows: CamRow[] = [
    { mac: sender.mac, port: `Port ${src}`, ttl: "300 s", tone: "done" },
    ...(inCam ? [{ mac: receiver.mac, port: `Port ${dst}`, ttl: "240 s", tone: "done" as const }] : []),
  ];

  return {
    steps: [
      {
        title: `Port ${src} sends frame toward ${receiver.mac}`,
        text: `Host on Port ${src} (${sender.mac}) transmits a frame for ${receiver.mac}. Switch reads Src = ${sender.mac} and learns Port ${src}.`,
        scene: topology(
          nodes.map((n) => (n.id === "sw" || n.id === sender.id ? { ...n, tone: "done" } : n)),
          links,
          [
            packetAt("b-in", "sw", sender.id, leftOf([0, 2]), `${sender.mac}->`, { tone: "done" }),
            ...camTable(afterRows),
          ],
        ),
        counters: counters({ Learned: `${sender.mac} -> P${src}` }),
        lines: [0, 1],
      },
      {
        title: inCam ? `CAM lookup hits Port ${dst}` : `CAM miss for ${receiver.mac}`,
        text: inCam
          ? `Switch finds ${receiver.mac} -> Port ${dst} in CAM. It forwards only to Port ${dst}; Port ${otherPort} sees nothing.`
          : `${receiver.mac} is absent from CAM, so the switch floods the frame out every port except Port ${src} (Ports ${dst} and ${otherPort}).`,
        scene: topology(
          nodes.map((n) =>
            n.id === receiver.id || (!inCam && n.id === other.id)
              ? { ...n, tone: inCam ? "done" : "active" }
              : n,
          ),
          links,
          [
            packetAt("b-dst", receiver.id, "sw", receiver.id === "pcA" ? rightOf(receiver.place) : leftOf(receiver.place), receiver.mac, {
              tone: inCam ? "done" : "active",
            }),
            ...(!inCam
              ? [
                  packetAt("b-oth", other.id, "sw", other.id === "pcA" ? rightOf(other.place) : leftOf(other.place), receiver.mac, {
                    tone: "active",
                  }),
                ]
              : []),
            ...camTable(afterRows.length ? afterRows : beforeRows),
          ],
        ),
        counters: counters({ Lookup: inCam ? `Hit (P${dst})` : "Miss (flood)", "Ports sent": inCam ? `P${dst}` : `P${dst}, P${otherPort}` }),
        lines: inCam ? [4] : [2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "mac-learning-and-cam-tables",
  title: "Switch MAC Learning & CAM Tables",
  seoTitle: "How Switches Learn MAC Addresses and Build CAM Tables",
  description:
    "Watch an Ethernet switch populate its CAM table from source MACs, flood unknown unicasts, forward known frames, and handle MAC moves.",
  intro:
    "An Ethernet switch forwards frames at wire speed using a hardware CAM table that maps MAC addresses to physical ports. It learns each host's port passively from incoming Source MACs, floods unknown destinations, and forwards known unicasts out a single port.",
  code: [
    "on frame at port P: read Src MAC, Dst MAC",
    "CAM[Src MAC] = (port P, ttl = 300s)",
    "if Dst MAC == FF:.. or Dst not in CAM:",
    "  flood out all ports except P",
    "else: forward strictly out CAM[Dst MAC]",
    "every second: expire entries with ttl == 0",
    "if CAM full: new senders trigger flooding",
  ],
  steps,
  input: [
    { name: "srcPort", label: "Sender port (1–3)", value: "1" },
    { name: "dstPort", label: "Receiver port (1–3)", value: "3" },
    { name: "known", label: "Receiver in CAM? (yes / no)", value: "no" },
  ],
  questions: [
    {
      after: "Learn from the Source MAC first",
      ask: "How does a switch discover which port a host is plugged into?",
      options: [
        "By inspecting the Source MAC of incoming frames from that host",
        "By inspecting the Destination MAC of frames sent toward it",
        "By polling every port with ping packets",
      ],
      answer: 0,
      why: "A switch can only be sure where the sender sits; it always maps Source MAC to the port the frame arrived on.",
    },
    {
      after: "Unknown unicast gets flooded out all ports",
      ask: "What does a switch do with a unicast frame whose Destination MAC is NOT in its CAM table?",
      options: [
        "Drops it silently",
        "Floods it out every port except the incoming port",
        "Sends it to the default gateway router",
      ],
      answer: 1,
      why: "Unknown unicasts are flooded to all other ports in the same broadcast domain/VLAN so the target can hear and reply.",
    },
  ],
  notes: [
    {
      title: "Why it is called a CAM table",
      paragraphs: [
        "Regular RAM takes an address and returns data. Content Addressable Memory (CAM) works in reverse: you pass in a 48-bit MAC address and hardware checks every slot in parallel in a single clock cycle, returning the matching port.",
      ],
    },
    {
      title: "Three switch forwarding actions",
      list: [
        "Forward: Destination MAC is known -> send strictly out that one port.",
        "Flood: Destination MAC is broadcast, multicast, or unknown unicast -> send out all other ports.",
        "Filter: Destination MAC lives on the same port the frame arrived on -> drop it (already local to that segment).",
      ],
    },
    {
      title: "Aging & security",
      paragraphs: [
        "Default CAM aging is typically 300 seconds (5 minutes) so disconnected laptops do not linger forever. Port security limits the maximum MACs learned on a single access port to block MAC flooding attacks.",
      ],
    },
  ],
  keywords: ["cam table", "mac learning", "switch forwarding", "unknown unicast flooding", "mac aging", "mac flooding"],
  related: [
    { path: "/networking/mac-addresses", why: "Review the 48-bit OUI + NIC MAC structure stored inside the CAM table." },
    { path: "/networking/collision-and-broadcast-domains", why: "See how CAM forwarding isolates unicasts while still flooding broadcasts." },
    { path: "/networking/arp-address-resolution", why: "Watch ARP broadcasts populate both host ARP caches and switch CAM tables." },
  ],
};
