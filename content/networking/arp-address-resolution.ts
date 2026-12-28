import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, wordRow, type LinkSpec, type NodeSpec } from "../networking";

const nodes: NodeSpec[] = [
  { id: "pcA", piece: "phone", place: [-9, 3], name: "PC A (10.0.0.10)" },
  { id: "sw", piece: "gate", place: [-2, 3], name: "switch" },
  { id: "pcB", piece: "server", place: [5, -1], name: "PC B (10.0.0.20)" },
  { id: "pcC", piece: "server", place: [6, 3], name: "PC C (10.0.0.30)" },
  { id: "gw", piece: "router", place: [5, 7], name: "gateway (10.0.0.1)" },
];

const links: LinkSpec[] = [
  ["pcA", "sw"],
  ["sw", "pcB"],
  ["sw", "pcC"],
  ["sw", "gw"],
];

const arpFrame = (op: "Req (1)" | "Rep (2)", smac: string, sip: string, tmac: string, tip: string, highlight: "req" | "rep") =>
  wordRow("arpmsg", [-5.5, 11.5], [
    { text: op, tone: highlight === "req" ? "active" : "done" },
    { text: `Src ${smac}`, tone: "done" },
    { text: sip },
    { text: `Dst ${tmac}`, tone: highlight === "req" ? "active" : "done" },
    { text: tip, tone: "active" },
  ]);

const cacheTable = (rows: { ip: string; mac: string; state: string; tone?: "done" | "active" }[]) =>
  ruleTable("arpcache", [-4.5, 13.1], [
    { id: "hdr", cells: ["IP Address", "MAC Address", "State"] },
    ...rows.map((r, i) => ({ id: `r${i}`, cells: [r.ip, r.mac, r.state], tone: r.tone })),
  ]);

const steps: Step[] = [
  {
    title: "IP is not enough on an Ethernet wire",
    text: "PC A (10.0.0.10, MAC AA:11) wants to ping 10.0.0.20. Ethernet NICs cannot read IP addresses—they require a 6-byte Destination MAC, and PC A's ARP cache is empty.",
    scene: topology(
      nodes.map((n) => (n.id === "pcA" ? { ...n, tone: "active" } : n)),
      links,
      cacheTable([{ ip: "10.0.0.20", mac: "??:??", state: "Incomplete", tone: "active" }]),
    ),
    counters: counters({ "ARP cache": "Empty", Target: "10.0.0.20" }),
  },
  {
    title: "Broadcast ARP Request: Who has 10.0.0.20?",
    text: "PC A wraps an ARP Request (Op=1, EtherType 0x0806) inside Ethernet broadcast FF:FF:FF:FF:FF:FF: “Who has 10.0.0.20? Tell 10.0.0.10.” Switch floods it to every host.",
    scene: topology(
      nodes.map((n) => (n.id === "pcA" ? { ...n, tone: "done" } : { ...n, tone: "active" })),
      links,
      [
        packetAt("req1", "pcB", "pcA", leftOf([5, -1]), "Who?", { tone: "active" }),
        packetAt("req2", "pcC", "pcA", leftOf([6, 3]), "Who?", { tone: "active" }),
        packetAt("req3", "gw", "pcA", leftOf([5, 7]), "Who?", { tone: "active" }),
        ...arpFrame("Req (1)", "AA:11", "10.0.0.10", "00:00", "10.0.0.20", "req"),
      ],
    ),
    counters: counters({ EtherType: "0x0806", "L2 Dst": "FF:FF:FF:FF:FF:FF" }),
    lines: [0, 1],
  },
  {
    title: "Non-targets ignore; PC B learns PC A",
    text: "PC C and the gateway check Target IP, see it is not theirs, and discard the frame. PC B matches 10.0.0.20 and immediately caches 10.0.0.10 -> AA:11 from the request.",
    callout: { kind: "idea", text: "PC B does not need to send its own ARP request back—it already learned PC A's MAC!" },
    scene: topology(
      nodes.map((n) => (n.id === "pcB" ? { ...n, tone: "done" } : n)),
      links,
      [
        packetAt("dropC", "pcC", "sw", leftOf([6, 3]), "drop", { lost: true }),
        ...cacheTable([{ ip: "10.0.0.10", mac: "AA:11 (on PC B)", state: "Learned", tone: "done" }]),
      ],
    ),
    counters: counters({ "PC C / GW": "Drop", "PC B": "Match!" }),
    lines: [2, 3],
  },
  {
    title: "Unicast ARP Reply: 10.0.0.20 is at BB:22",
    text: "PC B sends an ARP Reply (Op=2) straight back to AA:11 as a unicast Ethernet frame. Because the switch learned AA:11 earlier, PC C and the gateway hear nothing.",
    scene: topology(
      nodes.map((n) => (n.id === "pcA" || n.id === "pcB" ? { ...n, tone: "done" } : n)),
      links,
      [
        packetAt("rep", "pcA", "pcB", rightOf([-9, 3]), "Is-at", { tone: "done" }),
        ...arpFrame("Rep (2)", "BB:22", "10.0.0.20", "AA:11", "10.0.0.10", "rep"),
      ],
    ),
    counters: counters({ "ARP Op": "2 (Reply)", "L2 Dst": "AA:11 (unicast)" }),
    lines: [4],
  },
  {
    title: "ARP cache stores mapping and sends data",
    text: "PC A saves 10.0.0.20 -> BB:22 in its ARP cache with a short TTL (e.g., 60–300 s) and finally transmits the waiting IP packet directly to BB:22.",
    scene: topology(
      nodes.map((n) => (n.id === "pcA" || n.id === "pcB" ? { ...n, tone: "done" } : n)),
      links,
      [
        packetAt("data", "pcB", "pcA", leftOf([5, -1]), "IP pkt", { tone: "done" }),
        ...cacheTable([{ ip: "10.0.0.20", mac: "BB:22", state: "Reachable (120s)", tone: "done" }]),
      ],
    ),
    counters: counters({ "ARP cache": "Hit", Latency: "1 RTT saved next" }),
    lines: [5],
  },
  {
    title: "Off-subnet IPs ARP for the default gateway",
    text: "Now PC A wants 203.0.113.7 on the internet. Its subnet mask shows 203.0.113.7 is remote, so PC A ARPs for gateway 10.0.0.1 (GG:01) and puts Dst MAC = GG:01.",
    callout: { kind: "idea", text: "You never ARP across the internet—the L2 frame goes to your local gateway's MAC while IP keeps 203.0.113.7." },
    scene: topology(
      nodes.map((n) => (n.id === "pcA" || n.id === "gw" ? { ...n, tone: "done" } : n)),
      links,
      [
        packetAt("gwarp", "gw", "pcA", leftOf([5, 7]), "Who .1?", { tone: "active" }),
        ...cacheTable([
          { ip: "10.0.0.20", mac: "BB:22", state: "Reachable" },
          { ip: "10.0.0.1", mac: "GG:01", state: "Gateway", tone: "done" },
        ]),
      ],
    ),
    counters: counters({ "IP Dst": "203.0.113.7", "ARP Target": "10.0.0.1" }),
    lines: [6],
  },
  {
    title: "No authentication enables ARP spoofing",
    text: "ARP trusts any reply, even unsolicited ones. Attacker PC C can send fake “10.0.0.1 is-at CC:33” replies, poisoning PC A's cache to intercept traffic (Man-in-the-Middle).",
    callout: { kind: "watch-out", text: "Switches defend against this with Dynamic ARP Inspection (DAI), checking replies against DHCP snooping bindings." },
    scene: topology(
      nodes.map((n) => (n.id === "pcC" ? { ...n, tone: "active", pulse: true } : n)),
      links,
      [
        packetAt("spoof", "pcA", "pcC", rightOf([-9, 3]), "fake .1", { tone: "active" }),
        ...cacheTable([
          { ip: "10.0.0.1", mac: "CC:33 (POISONED!)", state: "Spoofed", tone: "active" },
        ]),
      ],
    ),
    counters: counters({ Security: "Unauthenticated", Defense: "DAI" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "ARP bridges Layer 3 IP to Layer 2 MAC on a local subnet: hosts broadcast Who-has, the owner replies unicast Is-at, and both sides cache the result with a TTL.",
    scene: topology(
      nodes.map((n) => ({ ...n, tone: "done" })),
      links,
      cacheTable([
        { ip: "10.0.0.20", mac: "BB:22", state: "Reachable", tone: "done" },
        { ip: "10.0.0.1", mac: "GG:01", state: "Reachable", tone: "done" },
      ]),
    ),
  },
];

const localMacs: Record<string, { id: string; mac: string; place: [number, number] }> = {
  "10.0.0.20": { id: "pcB", mac: "BB:22", place: [5, -1] },
  "10.0.0.30": { id: "pcC", mac: "CC:33", place: [6, 3] },
  "10.0.0.1": { id: "gw", mac: "GG:01", place: [5, 7] },
};

export const build: BuildSteps = ({ targetIp, cached }) => {
  const ip = targetIp.trim();
  const octets = ip.split(".");
  if (octets.length !== 4 || octets.some((o) => !/^\d+$/.test(o) || Number(o) < 0 || Number(o) > 255)) {
    return { error: "Enter a valid IPv4 address like 10.0.0.20 or 203.0.113.7." };
  }
  if (ip === "10.0.0.10") return { error: "10.0.0.10 is PC A itself; choose another destination IP." };
  const hit = cached.trim().toLowerCase();
  if (hit !== "yes" && hit !== "no") return { error: "Enter yes or no for whether the MAC is cached." };

  const isLocal = ip.startsWith("10.0.0.");
  const nextHopIp = isLocal ? (localMacs[ip] ? ip : "10.0.0.20") : "10.0.0.1";
  const hop = localMacs[nextHopIp];
  const isCached = hit === "yes";

  if (isCached) {
    return {
      steps: [
        {
          title: `Subnet check for ${ip}`,
          text: isLocal
            ? `${ip} is inside 10.0.0.0/24, so PC A checks its ARP cache directly for ${nextHopIp}.`
            : `${ip} is off-subnet, so PC A checks its ARP cache for default gateway 10.0.0.1.`,
          scene: topology(
            nodes.map((n) => (n.id === "pcA" ? { ...n, tone: "done" } : n)),
            links,
            cacheTable([{ ip: nextHopIp, mac: hop.mac, state: "Cached", tone: "done" }]),
          ),
          counters: counters({ "Next hop": nextHopIp, "ARP cache": "Hit" }),
          lines: isLocal ? [0] : [6],
        },
        {
          title: `Immediate unicast to ${hop.mac}`,
          text: `Cache hit! Zero ARP broadcast needed. PC A sets Dst MAC = ${hop.mac} and sends the IP packet for ${ip} straight away.`,
          scene: topology(
            nodes.map((n) => (n.id === "pcA" || n.id === hop.id ? { ...n, tone: "done" } : n)),
            links,
            [
              packetAt("b-hit", hop.id, "pcA", leftOf(hop.place), hop.mac, { tone: "done" }),
              ...cacheTable([{ ip: nextHopIp, mac: hop.mac, state: "Reachable", tone: "done" }]),
            ],
          ),
          counters: counters({ "ARP packets": 0, "Dst MAC": hop.mac }),
          lines: [5],
        },
      ],
    };
  }

  return {
    steps: [
      {
        title: `Cache miss: broadcast Who has ${nextHopIp}?`,
        text: isLocal
          ? `${ip} is local and missing from cache. PC A broadcasts Who-has ${nextHopIp} to FF:FF:FF:FF:FF:FF.`
          : `${ip} is remote, so PC A needs gateway 10.0.0.1's MAC and broadcasts Who-has 10.0.0.1.`,
        scene: topology(
          nodes.map((n) => (n.id === "pcA" ? { ...n, tone: "done" } : { ...n, tone: "active" })),
          links,
          [
            packetAt("b-q1", "pcB", "pcA", leftOf([5, -1]), "Who?", { tone: "active" }),
            packetAt("b-q2", "pcC", "pcA", leftOf([6, 3]), "Who?", { tone: "active" }),
            packetAt("b-q3", "gw", "pcA", leftOf([5, 7]), "Who?", { tone: "active" }),
            ...arpFrame("Req (1)", "AA:11", "10.0.0.10", "00:00", nextHopIp, "req"),
          ],
        ),
        counters: counters({ "ARP Target": nextHopIp, "L2 Dst": "FF:FF:FF:FF:FF:FF" }),
        lines: isLocal ? [0, 1] : [6, 1],
      },
      {
        title: `Unicast Is-at reply from ${hop.mac}`,
        text: `${nextHopIp} responds with a unicast ARP Reply: “${nextHopIp} is at ${hop.mac}.” Other hosts drop the original request.`,
        scene: topology(
          nodes.map((n) => (n.id === "pcA" || n.id === hop.id ? { ...n, tone: "done" } : n)),
          links,
          [
            packetAt("b-rep", "pcA", hop.id, rightOf([-9, 3]), "Is-at", { tone: "done" }),
            ...arpFrame("Rep (2)", hop.mac, nextHopIp, "AA:11", "10.0.0.10", "rep"),
          ],
        ),
        counters: counters({ "ARP Op": "2 (Reply)", Resolved: hop.mac }),
        lines: [3, 4],
      },
      {
        title: `Cache ${nextHopIp} -> ${hop.mac} and send`,
        text: `PC A stores ${nextHopIp} -> ${hop.mac} in its ARP cache and transmits the IP packet (Dst IP = ${ip}, Dst MAC = ${hop.mac}).`,
        scene: topology(
          nodes.map((n) => (n.id === "pcA" || n.id === hop.id ? { ...n, tone: "done" } : n)),
          links,
          [
            packetAt("b-go", hop.id, "pcA", leftOf(hop.place), "IP pkt", { tone: "done" }),
            ...cacheTable([{ ip: nextHopIp, mac: hop.mac, state: "Reachable", tone: "done" }]),
          ],
        ),
        counters: counters({ "ARP cache": "Updated", "Dst MAC": hop.mac }),
        lines: [5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "arp-address-resolution",
  title: "ARP: IP to MAC Resolution",
  seoTitle: "ARP Explained: Who-Has Broadcast, Is-At Reply & Cache",
  description:
    "Trace an ARP Who-has broadcast and unicast Is-at reply on a LAN, watch the ARP cache fill, and see proxy ARP and ARP spoofing risks.",
  intro:
    "IP packets carry logical addresses, but Ethernet hardware only delivers frames to 48-bit MAC addresses. ARP bridges the gap on a local subnet by broadcasting a Who-has request, receiving a unicast Is-at reply, and caching the IP-to-MAC pair.",
  code: [
    "if target_ip in ARP_cache: send unicast",
    "else: broadcast Eth(FF:FF) ARP Who-has(target)",
    "non-targets: discard ARP request",
    "target: cache sender MAC; build ARP Is-at",
    "target: send unicast ARP Reply to sender MAC",
    "sender: cache (target_ip -> MAC, ttl) & send",
    "if dst_ip off-subnet: ARP for gateway_ip instead",
    "warning: unverified replies can poison cache",
  ],
  steps,
  input: [
    { name: "targetIp", label: "Target IP (10.0.0.20 or 203.0.113.7)", value: "10.0.0.20" },
    { name: "cached", label: "In ARP cache? (yes / no)", value: "no" },
  ],
  questions: [
    {
      after: "Broadcast ARP Request: Who has 10.0.0.20?",
      ask: "How are the ARP Request and ARP Reply frames addressed at Layer 2?",
      options: [
        "Both Request and Reply are broadcasts",
        "Request is broadcast (FF:FF:FF:FF:FF:FF), Reply is unicast",
        "Request is unicast, Reply is broadcast",
      ],
      answer: 1,
      why: "The requester does not know the target MAC yet so it broadcasts; the responder already learned the requester's MAC and replies unicast.",
    },
    {
      after: "Off-subnet IPs ARP for the default gateway",
      ask: "Your laptop (10.0.0.10/24) sends a packet to 203.0.113.7. Whose MAC address does it look up via ARP?",
      options: [
        "203.0.113.7's remote server MAC",
        "The local default gateway (10.0.0.1)",
        "The DNS resolver's MAC",
      ],
      answer: 1,
      why: "ARP never crosses routers; for off-subnet destinations, the host ARPs for its local gateway's MAC.",
    },
  ],
  notes: [
    {
      title: "ARP packet fields (28 bytes on IPv4/Ethernet)",
      list: [
        "Hardware/Protocol Type & Sizes: Ethernet (1, 6 B) and IPv4 (0x0800, 4 B).",
        "Opcode: 1 = ARP Request (Who-has), 2 = ARP Reply (Is-at).",
        "Sender MAC & Sender IP: always populated by the sender.",
        "Target MAC & Target IP: Target MAC is 00:00:00:00:00:00 in a request and filled in the reply.",
      ],
    },
    {
      title: "Gratuitous ARP & duplicate IP detection",
      paragraphs: [
        "When a device connects and receives an IP, it often sends a Gratuitous ARP asking for its own IP. If anyone answers, another host already holds that IP; if nobody answers, switches and neighbors silently update their caches.",
      ],
    },
    {
      title: "ARP in IPv6: Neighbor Discovery (NDP)",
      paragraphs: [
        "IPv6 removes ARP entirely and replaces it with ICMPv6 Neighbor Solicitation and Neighbor Advertisement messages sent to solicited-node multicast addresses instead of broadcast.",
      ],
    },
  ],
  keywords: ["arp", "address resolution protocol", "who has", "arp cache", "arp spoofing", "default gateway", "ethertype 0806"],
  related: [
    { path: "/networking/mac-addresses", why: "Inspect the 6-byte hardware addresses resolved by ARP." },
    { path: "/networking/mac-learning-and-cam-tables", why: "See how switches learn MACs from ARP requests and replies." },
    { path: "/security/man-in-the-middle", why: "Explore how ARP cache poisoning intercepts traffic on shared networks." },
  ],
};
