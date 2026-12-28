import type { BuildSteps, Exchange, Layer, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { bytes } from "../packets";

const NODES: Record<string, Place> = {
  victim: [-10.5, 1.5],
  attacker: [-10.5, 6.5],
  sw: [-1, 4],
  gw: [8.5, 4],
};

const LINKS: LinkSpec[] = [
  ["victim", "sw"],
  ["attacker", "sw"],
  ["sw", "gw"],
];

const VICTIM_IP = "10.0.1.15";
const VICTIM_MAC = "aa:11:22:33:44:15";
const GW_IP = "10.0.1.1";
const GW_MAC = "00:ca:fe:00:00:01";
const EVIL_IP = "10.0.1.66";
const EVIL_MAC = "de:ad:be:ef:00:66";

const macHex = (mac: string) => mac.replaceAll(":", "");
const ipHex = (ip: string) => ip.split(".").map((n) => bytes(Number(n), 1)).join("");

function arpLayer(op: 1 | 2, sha: string, spa: string, tha: string, tpa: string): Layer {
  return {
    name: "ARP",
    fields: [
      { name: "Hardware & Protocol", hex: "000108000604", value: "Ethernet (1), IPv4 (0x0800)" },
      { name: "Opcode", hex: bytes(op, 2), value: op === 1 ? "1 (Request: who-has)" : "2 (Reply: is-at)" },
      { name: "Sender MAC", hex: macHex(sha), value: sha, note: "Claimed hardware address of sender." },
      { name: "Sender IP", hex: ipHex(spa), value: spa, note: "Claimed IPv4 address of sender." },
      { name: "Target MAC", hex: macHex(tha), value: tha },
      { name: "Target IP", hex: ipHex(tpa), value: tpa },
    ],
  };
}

function arpFrame(
  from: keyof typeof NODES,
  to: keyof typeof NODES,
  at: number,
  short: string,
  info: string,
  ethSrc: string,
  ethDst: string,
  op: 1 | 2,
  sha: string,
  spa: string,
  tha: string,
  tpa: string,
  lost = false,
): Packet {
  const eth: Layer = {
    name: "Ethernet",
    fields: [
      { name: "Destination MAC", hex: macHex(ethDst), value: ethDst },
      { name: "Source MAC", hex: macHex(ethSrc), value: ethSrc },
      { name: "EtherType", hex: "0806", value: "0x0806 (ARP)" },
    ],
  };
  return {
    from,
    to,
    at,
    short,
    info,
    layers: [eth, arpLayer(op, sha, spa, tha, tpa)],
    ...(lost ? { lost: true } : {}),
  };
}

function ipFrame(
  from: keyof typeof NODES,
  to: keyof typeof NODES,
  at: number,
  short: string,
  info: string,
  ethSrc: string,
  ethDst: string,
  srcIp: string,
  dstIp: string,
): Packet {
  const eth: Layer = {
    name: "Ethernet",
    fields: [
      { name: "Destination MAC", hex: macHex(ethDst), value: ethDst },
      { name: "Source MAC", hex: macHex(ethSrc), value: ethSrc },
      { name: "EtherType", hex: "0800", value: "0x0800 (IPv4)" },
    ],
  };
  const payload: Layer = {
    name: "IPv4 / TLS",
    fields: [
      { name: "Source IP", hex: ipHex(srcIp), value: srcIp },
      { name: "Destination IP", hex: ipHex(dstIp), value: dstIp },
      { name: "Payload", hex: "1703030010", value: "Encrypted TLS traffic" },
    ],
  };
  return { from, to, at, short, info, layers: [eth, payload] };
}

const exchange: Exchange = {
  hosts: [
    { id: "victim", name: "Victim (10.0.1.15)" },
    { id: "attacker", name: "Rogue (10.0.1.66)" },
    { id: "sw", name: "Access Switch" },
    { id: "gw", name: "Gateway (10.0.1.1)" },
  ],
  packets: [
    arpFrame("victim", "gw", 0, "ARP Req?", "Who has 10.0.1.1? Tell 10.0.1.15", VICTIM_MAC, "ff:ff:ff:ff:ff:ff", 1, VICTIM_MAC, VICTIM_IP, "00:00:00:00:00:00", GW_IP),
    arpFrame("gw", "victim", 15, "ARP Reply", "10.0.1.1 is at 00:ca:fe:00:00:01", GW_MAC, VICTIM_MAC, 2, GW_MAC, GW_IP, VICTIM_MAC, VICTIM_IP),
    arpFrame("attacker", "victim", 40, "Fake ARP!", "10.0.1.1 is at de:ad:be:ef:00:66", EVIL_MAC, VICTIM_MAC, 2, EVIL_MAC, GW_IP, VICTIM_MAC, VICTIM_IP),
    ipFrame("victim", "attacker", 65, "TLS -> Evil", "Frame dst MAC=de:ad:be:ef:00:66", VICTIM_MAC, EVIL_MAC, VICTIM_IP, "198.51.100.20"),
    ipFrame("attacker", "gw", 80, "Relay TLS", "Forwarded to real GW 00:ca:fe:..:01", EVIL_MAC, GW_MAC, VICTIM_IP, "198.51.100.20"),
    arpFrame("attacker", "sw", 110, "DAI Drop!", "10.0.1.1 claim blocked on Gi0/4", EVIL_MAC, VICTIM_MAC, 2, EVIL_MAC, GW_IP, VICTIM_MAC, VICTIM_IP, true),
  ],
};

type TableRow = { id: string; cells: string[]; tone?: Tone };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutAttacker?: boolean;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone };
  rows?: TableRow[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], withoutAttacker = false, pkt, pkt2, rows, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "victim", piece: "phone", place: NODES.victim, name: "Victim (10.0.1.15)", tone: toneOf("victim"), pulse: pulse.includes("victim") },
    ...(withoutAttacker
      ? []
      : [{ id: "attacker", piece: "phone" as const, place: NODES.attacker, name: "Rogue (10.0.1.66)", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") }]),
    { id: "sw", piece: "gate", place: NODES.sw, name: "Access Switch", tone: toneOf("sw"), pulse: pulse.includes("sw") },
    { id: "gw", piece: "router", place: NODES.gw, name: "Gateway (10.0.1.1)", tone: toneOf("gw"), pulse: pulse.includes("gw") },
  ];
  const links = withoutAttacker ? LINKS.filter(([a, b]) => a !== "attacker" && b !== "attacker") : LINKS;

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, size: 0.72 })] : []),
    ...(rows ? ruleTable("arp", [-5.4, 11.5], rows) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "ARP resolves local IP to MAC",
    text: "To reach the default gateway at 10.0.1.1 on Ethernet, the victim needs its 48-bit MAC address. It broadcasts an ARP Request across the LAN asking who owns 10.0.1.1.",
    scene: draw({
      withoutAttacker: true,
      green: ["victim"],
      pkt: { id: "a1", host: "sw", from: "victim", text: "Who has .1?" },
      rows: [
        { id: "h", cells: ["Victim ARP Cache", "MAC Address", "Status"], tone: "base" },
        { id: "r1", cells: ["10.0.1.1", "Pending...", "Broadcast Req"], tone: "base" },
      ],
    }),
    counters: counters({ Broadcast: "ff:ff:ff:ff:ff:ff", Target: "10.0.1.1" }),
    sent: 1,
    field: "Opcode",
    lines: [0],
  },
  {
    title: "Genuine ARP reply fills cache",
    text: "The gateway answers with a unicast ARP Reply mapping 10.0.1.1 to 00:ca:fe:00:00:01. The victim caches that binding for minutes so every outbound IP packet reaches the router.",
    scene: draw({
      withoutAttacker: true,
      green: ["victim", "gw"],
      pkt: { id: "a2", host: "victim", from: "gw", text: ".1 is 00:ca:fe", tone: "done" },
      rows: [
        { id: "h", cells: ["Victim ARP Cache", "MAC Address", "Status"], tone: "base" },
        { id: "r1", cells: ["10.0.1.1", "00:ca:fe:00:00:01", "Valid"], tone: "done" },
      ],
    }),
    counters: counters({ Cached: "10.0.1.1 -> GW", TTL: "~240 sec" }),
    sent: 2,
    field: "Sender MAC",
    lines: [1],
  },
  {
    title: "ARP trusts unsolicited replies",
    text: "ARP was designed before local security existed: it has zero signatures and no state tracking. Hosts accept unsolicited ARP replies—and overwrite existing cache entries—even when they never asked.",
    callout: { kind: "watch-out", text: "Any device on the same VLAN can overwrite another host's ARP table with one spoofed frame." },
    scene: draw({
      pulse: ["attacker"],
      rows: [
        { id: "h", cells: ["ARP Property", "Behavior", "Risk"], tone: "base" },
        { id: "p1", cells: ["Stateless", "Accepts unasked replies", "Overwrite cache"], tone: "active" },
        { id: "p2", cells: ["Unauthenticated", "No MAC/IP signature", "Anyone claims .1"], tone: "active" },
      ],
    }),
    counters: counters({ Auth: "None", State: "Stateless" }),
    lines: [2],
  },
  {
    title: "Attacker poisons victim and gateway",
    text: "The rogue host sends forged ARP replies every second: telling Victim that 10.0.1.1 lives at de:ad:be:ef:00:66, and telling Gateway that 10.0.1.15 also lives at de:ad:be:ef:00:66.",
    scene: draw({
      red: ["victim", "gw"],
      pulse: ["attacker"],
      pkt: { id: "a3", host: "victim", from: "attacker", text: ".1 = de:ad:66!", tone: "active" },
      pkt2: { id: "a4", host: "gw", from: "attacker", text: ".15 = de:ad:66!", tone: "active" },
      rows: [
        { id: "h", cells: ["Host Cache", "IP Entry", "Poisoned MAC"], tone: "base" },
        { id: "c1", cells: ["Victim", "10.0.1.1", "de:ad:be:ef:00:66"], tone: "active" },
        { id: "c2", cells: ["Gateway", "10.0.1.15", "de:ad:be:ef:00:66"], tone: "active" },
      ],
    }),
    counters: counters({ "Victim GW": "de:ad:..:66", "GW Victim": "de:ad:..:66" }),
    sent: 3,
    field: "Sender IP",
    lines: [2],
  },
  {
    title: "Silent Layer-2 man-in-the-middle",
    text: "Victim sends internet frames to the attacker's MAC. With IP forwarding enabled, the rogue host silently inspects or downgrades traffic and forwards it to the real gateway—breaking zero connectivity.",
    scene: draw({
      red: ["victim"],
      pulse: ["attacker"],
      pkt: { id: "a5", host: "attacker", from: "victim", text: "TLS -> Evil", tone: "active" },
      pkt2: { id: "a6", host: "gw", from: "attacker", text: "Relay -> GW", tone: "active" },
      rows: [
        { id: "h", cells: ["Hop", "Source MAC", "Dest MAC"], tone: "base" },
        { id: "h1", cells: ["Victim -> Evil", "aa:11:..:15", "de:ad:..:66"], tone: "active" },
        { id: "h2", cells: ["Evil -> GW", "de:ad:..:66", "00:ca:fe:01"], tone: "active" },
      ],
    }),
    counters: counters({ Position: "On-path L2 MITM", Detected: "No" }),
    sent: 5,
    field: "Destination MAC",
  },
  {
    title: "DHCP snooping builds trust table",
    text: "To stop spoofing, the switch enables DHCP Snooping: only trusted uplink ports may send DHCP server offers, and every DHCP ACK on access ports records an authoritative (MAC, IP, Port, VLAN) binding.",
    callout: { kind: "idea", text: "DAI relies on a ground-truth table of who actually owns each IP on each switch port." },
    scene: draw({
      green: ["sw", "gw"],
      pkt: { id: "a7", host: "sw", from: "gw", text: "DHCP ACK", tone: "done" },
      rows: [
        { id: "h", cells: ["Port", "Bound MAC", "Bound IP"], tone: "base" },
        { id: "b1", cells: ["Gi0/1 (Victim)", "aa:11:..:15", "10.0.1.15"], tone: "done" },
        { id: "b2", cells: ["Gi0/4 (Rogue)", "de:ad:..:66", "10.0.1.66"], tone: "base" },
        { id: "b3", cells: ["Gi0/24 (Trunk)", "Trusted", "Any (GW)"], tone: "done" },
      ],
    }),
    counters: counters({ Table: "DHCP Snooping", Trust: "Gi0/24 only" }),
    lines: [3, 4],
  },
  {
    title: "DAI drops forged ARP on untrusted ports",
    text: "Dynamic ARP Inspection intercepts every ARP packet arriving on untrusted ports. When Gi0/4 claims Sender IP 10.0.1.1 with MAC de:ad:..:66, it mismatches the binding table—DAI drops and logs it.",
    scene: draw({
      green: ["victim", "sw", "gw"],
      pulse: ["sw"],
      pkt: { id: "a8", host: "sw", from: "attacker", text: "DAI Drop!", lost: true },
      rows: [
        { id: "h", cells: ["Check on Gi0/4", "Claimed", "Binding Table"], tone: "base" },
        { id: "d1", cells: ["Sender MAC", "de:ad:..:66", "de:ad:..:66"], tone: "base" },
        { id: "d2", cells: ["Sender IP", "10.0.1.1", "10.0.1.66 (FAIL!)"], tone: "active" },
        { id: "d3", cells: ["Action", "DROP + Rate-limit", "Cache Safe"], tone: "done" },
      ],
    }),
    counters: counters({ Verdict: "DROP (mismatch)", Cache: "Protected" }),
    sent: 6,
    lines: [5, 6, 7],
  },
  {
    title: "The whole idea",
    text: "ARP trusts unauthenticated LAN replies, letting an attacker impersonate the gateway for silent MITM. Pair DHCP Snooping with Dynamic ARP Inspection—plus ARP rate limits and static bindings for servers—to stop L2 spoofing.",
    callout: { kind: "cost", text: "Static-IP servers lack DHCP leases, so add explicit ARP ACLs for them before enabling DAI." },
    scene: draw({
      green: ["victim", "sw", "gw"],
      pkt: { id: "a9", host: "sw", from: "attacker", text: "Blocked", lost: true },
    }),
  },
];

export const build: BuildSteps = (values) => {
  const claimedIp = values.claimedIp.trim();
  const portMode = values.portMode.trim().toLowerCase();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(claimedIp) || claimedIp.split(".").some((n) => Number(n) > 255)) {
    return { error: "Enter a valid IPv4 address like 10.0.1.1 or 10.0.1.66." };
  }
  if (portMode !== "untrusted" && portMode !== "trusted") {
    return { error: "Port mode must be untrusted or trusted." };
  }

  const matchesBinding = claimedIp === EVIL_IP;
  const allowed = portMode === "trusted" || matchesBinding;

  return {
    steps: [
      {
        title: `Rogue sends ARP for ${claimedIp}`,
        text: `Port Gi0/4 (${portMode}) receives an ARP Reply claiming ${claimedIp} is at ${EVIL_MAC}.`,
        scene: draw({
          pulse: ["attacker"],
          pkt: { id: "b1", host: "sw", from: "attacker", text: `${claimedIp}=evil`, tone: "active" },
        }),
        counters: counters({ "Claimed IP": claimedIp, Port: `Gi0/4 (${portMode})` }),
        lines: [2, 5],
      },
      {
        title: portMode === "trusted" ? "Trusted port skips DAI inspection" : matchesBinding ? "Binding matches: ARP permitted" : "DAI drops spoofed ARP frame",
        text: portMode === "trusted"
          ? `Because Gi0/4 is marked trusted, the switch forwards the claim for ${claimedIp} unchecked—exposing the VLAN if a host sits there.`
          : matchesBinding
            ? `${claimedIp} matches Gi0/4's DHCP Snooping binding (${EVIL_MAC}), so DAI forwards the legitimate ARP reply.`
            : `Gi0/4 is bound to ${EVIL_IP}, not ${claimedIp}. DAI drops the frame and keeps the gateway ARP entry intact.`,
        scene: draw({
          green: allowed && matchesBinding ? ["victim", "sw", "gw"] : portMode === "untrusted" ? ["victim", "sw", "gw"] : [],
          red: portMode === "trusted" && !matchesBinding ? ["victim", "sw"] : [],
          pkt: {
            id: "b2",
            host: allowed ? "victim" : "sw",
            from: allowed ? "sw" : "attacker",
            text: allowed ? (matchesBinding ? "Valid ARP" : "Poisoned!") : "DAI Drop!",
            lost: !allowed,
            tone: allowed ? (matchesBinding ? "done" : "active") : undefined,
          },
          rows: [
            { id: "h", cells: ["Gi0/4 Mode", "Claimed IP", "Outcome"], tone: "base" },
            { id: "r1", cells: [portMode, claimedIp, allowed ? (matchesBinding ? "Allow" : "MITM Risk!") : "Drop"], tone: allowed ? (matchesBinding ? "done" : "active") : "done" },
          ],
        }),
        counters: counters({ Decision: allowed ? "Forward" : "Drop", Safe: allowed && !matchesBinding ? "No" : "Yes" }),
        lines: portMode === "trusted" ? [2] : [5, 6, 7],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "arp-spoofing-and-dai",
  title: "ARP Cache Poisoning & DAI",
  seoTitle: "ARP Cache Poisoning & Dynamic ARP Inspection (DAI)",
  description:
    "Watch an attacker poison an ARP cache to intercept LAN traffic, and see how DHCP snooping and Dynamic ARP Inspection drop forged frames.",
  intro:
    "Address Resolution Protocol (ARP) maps IPv4 addresses to Ethernet MAC addresses without authentication, allowing any host on a VLAN to impersonate the default gateway. Switches defeat ARP spoofing using DHCP Snooping and Dynamic ARP Inspection (DAI).",
  code: [
    "broadcast ARP Req: who-has 10.0.1.1?",
    "host caches ARP Reply (IP -> MAC) blindly",
    "attacker sends unasked ARP: 10.0.1.1 -> evil",
    "switch logs DHCP ACK -> (MAC, IP, port, vlan)",
    "on untrusted port, intercept every ARP frame:",
    "  if (srcMAC, srcIP, port) not in binding_db:",
    "    drop_frame() + syslog_alert()",
    "  else: forward_arp()",
  ],
  steps: steps.map(({ sent: _s, field: _f, ...rest }) => rest),
  input: [
    { name: "claimedIp", label: "Claimed IP in ARP reply", value: "10.0.1.1" },
    { name: "portMode", label: "Switch port: untrusted or trusted", value: "untrusted" },
  ],
  questions: [
    {
      after: "ARP trusts unsolicited replies",
      ask: "Why can an attacker poison a victim's ARP cache even if the victim never sent an ARP Request?",
      options: [
        "ARP is stateless and accepts unsolicited replies",
        "Switches broadcast every unicast TLS packet",
        "IPv4 headers require a password from the gateway",
      ],
      answer: 0,
      why: "Standard ARP does not verify whether a request was pending or authenticate the sender, so gratuitous replies overwrite existing cache entries.",
    },
    {
      after: "DHCP snooping builds trust table",
      ask: "What happens if an administrator marks all access switch ports as DAI-trusted?",
      options: [
        "Hosts cannot obtain DHCP leases anymore",
        "DAI skips validation on those ports, leaving ARP spoofing open",
        "The gateway MAC address changes every second",
      ],
      answer: 1,
      why: "DAI only validates ARP packets arriving on untrusted ports; only uplink/router ports should ever be marked trusted.",
    },
  ],
  notes: [
    {
      title: "Why TLS still protects confidentiality—mostly",
      paragraphs: [
        "ARP spoofing gives an attacker a Layer-2 man-in-the-middle path. Modern HTTPS/TLS prevents them from reading encrypted payloads without triggering browser certificate warnings.",
        "However, attackers still gain traffic analysis, plaintext protocol sniffing (DNS, HTTP, SMBv1, internal RPCs), SSL-stripping attempts, and easy denial-of-service by dropping frames.",
      ],
    },
    {
      title: "Cisco IOS switch configuration snippet",
      code: [
        {
          language: "IOS",
          source: `ip dhcp snooping\nip dhcp snooping vlan 10\nip arp inspection vlan 10\n!\ninterface Gi0/24\n  description Uplink to Default Gateway\n  ip dhcp snooping trust\n  ip arp inspection trust\n!\ninterface Gi0/4\n  ip arp inspection limit rate 15`,
        },
      ],
    },
    {
      title: "Handling static IPs and ARP floods",
      list: [
        "Devices with static IPs never appear in the DHCP Snooping binding table; create explicit ARP ACLs (`arp access-list`) so DAI permits them.",
        "Enable per-port ARP rate limiting (`ip arp inspection limit rate`) so a rogue host cannot exhaust switch CPU by flooding invalid ARP frames.",
        "Also validate IP source headers with IP Source Guard (`ip verify source`) so attackers cannot spoof raw IP packets after ARP fails.",
      ],
    },
  ],
  keywords: [
    "ARP spoofing",
    "ARP cache poisoning",
    "Dynamic ARP Inspection",
    "DHCP snooping",
    "Layer 2 MITM",
    "gratuitous ARP",
  ],
  related: [
    { path: "/security/man-in-the-middle", why: "See how attackers intercept traffic at higher layers once positioned on-path." },
    { path: "/security/vlan-hopping-and-nac", why: "Lock down switch access ports with 802.1X and VLAN segmentation." },
    { path: "/networking/dhcp", why: "Review the DORA lease exchange that populates the DHCP Snooping binding table." },
  ],
};
