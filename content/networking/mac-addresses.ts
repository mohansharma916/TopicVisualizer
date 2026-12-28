import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import { counters } from "../kit";
import { leftOf, packetAt, ruleTable, topology, wordRow, type LinkSpec, type NodeSpec } from "../networking";

const nodes: NodeSpec[] = [
  { id: "laptop", piece: "phone", place: [-9, 2], name: "laptop (00:1A:2B:3C:4D:5E)" },
  { id: "sw", piece: "balancer", place: [-1, 2], name: "switch" },
  { id: "printer", piece: "server", place: [6, -1.5], name: "printer (00:11:22:33:44:55)" },
  { id: "nas", piece: "database", place: [6, 5.5], name: "NAS (08:00:27:AA:BB:CC)" },
];

const links: LinkSpec[] = [
  ["laptop", "sw"],
  ["sw", "printer"],
  ["sw", "nas"],
];

const sampleBytes = ["00", "1A", "2B", "3C", "4D", "5E"];

const byteRow = (bytes: string[], highlight?: "oui" | "nic" | "first" | "bcast") =>
  wordRow(
    "mac",
    [-4.5, 11.5],
    bytes.map((b, i) => ({
      text: b,
      tone:
        highlight === "bcast"
          ? "active"
          : highlight === "first" && i === 0
            ? "active"
            : highlight === "oui" && i < 3
              ? "done"
              : highlight === "nic" && i >= 3
                ? "active"
                : i < 3
                  ? "done"
                  : undefined,
    })),
  );

const steps: Step[] = [
  {
    title: "IP addresses change, NICs need fixed IDs",
    text: "Move your laptop from home Wi-Fi to an office desk and its IP changes from 192.168.1.20 to 10.0.4.88. On a local wire, switches need a stable hardware ID.",
    scene: topology(
      nodes.map((n) => (n.id === "laptop" ? { ...n, tone: "active" } : n)),
      links,
      ruleTable("ipmove", [-4.5, 11.5], [
        { id: "home", cells: ["Home LAN", "192.168.1.20", "00:1A:2B:3C:4D:5E"] },
        { id: "office", cells: ["Office LAN", "10.0.4.88", "00:1A:2B:3C:4D:5E"], tones: ["active", "active", "done"] },
      ]),
    ),
    counters: counters({ "MAC length": "48 bits (6 B)" }),
  },
  {
    title: "Six bytes split into OUI and NIC",
    text: "A 48-bit MAC address is written as 6 hex bytes. The first 3 bytes (00:1A:2B) are the vendor OUI assigned by IEEE; the last 3 (3C:4D:5E) are the device serial.",
    callout: { kind: "idea", text: "You can identify the chip maker of almost any device just from its first three MAC bytes." },
    scene: { entities: byteRow(sampleBytes, "oui") },
    counters: counters({ "OUI (bytes 0–2)": "00:1A:2B", "NIC (bytes 3–5)": "3C:4D:5E" }),
    lines: [0, 1],
  },
  {
    title: "Two control bits hide in byte 0",
    text: "The lowest two bits of the first byte have special meaning: bit 0 (I/G) marks Unicast vs Group, and bit 1 (U/L) marks Burned-in vs Locally Administered.",
    scene: {
      entities: [
        ...byteRow(sampleBytes, "first"),
        ...ruleTable("bits", [-4.5, 13.2], [
          { id: "ig", cells: ["Bit 0 (I/G)", "0 = Unicast", "1 = Multicast / Broadcast"], tone: "done" },
          { id: "ul", cells: ["Bit 1 (U/L)", "0 = IEEE OUI", "1 = Local / Random"], tone: "active" },
        ]),
      ],
    },
    counters: counters({ "Byte 0 (0x00)": "I/G=0, U/L=0" }),
    lines: [2],
  },
  {
    title: "Unicast targets one hardware port",
    text: "When bit 0 is 0, the address is unicast. Laptop sends a print job to 00:11:22:33:44:55; the switch delivers it strictly to the printer and leaves the NAS silent.",
    scene: topology(
      nodes.map((n) => (n.id === "printer" ? { ...n, tone: "done" } : n)),
      links,
      [
        packetAt("uni", "printer", "laptop", leftOf([6, -1.5]), "unicast", { tone: "done" }),
        ...ruleTable("uni-tbl", [-4.5, 11.5], [
          { id: "hdr", cells: ["Destination", "Type", "Ports Hit"] },
          { id: "row", cells: ["00:11:22:33:44:55", "Unicast", "Port 2 only"], tone: "done" },
        ]),
      ],
    ),
    counters: counters({ "I/G bit": 0, Recipients: 1 }),
    lines: [3],
  },
  {
    title: "FF:FF:FF:FF:FF:FF broadcasts to everyone",
    text: "Setting all 48 bits to 1 gives FF:FF:FF:FF:FF:FF. Its I/G bit is 1, telling the switch to copy the frame out every other port—used by ARP and DHCP.",
    scene: topology(
      nodes.map((n) => (n.id === "printer" || n.id === "nas" ? { ...n, tone: "active" } : n)),
      links,
      [
        packetAt("b1", "printer", "laptop", leftOf([6, -1.5]), "FF:FF", { tone: "active" }),
        packetAt("b2", "nas", "laptop", leftOf([6, 5.5]), "FF:FF", { tone: "active" }),
        ...byteRow(["FF", "FF", "FF", "FF", "FF", "FF"], "bcast"),
      ],
    ),
    counters: counters({ "I/G bit": 1, Recipients: "All ports" }),
    lines: [4],
  },
  {
    title: "Random MACs protect Wi-Fi privacy",
    text: "Modern phones flip the U/L bit to 1 (second hex digit 2, 6, A, or E—like 3A:5F:0C:21:7E:9B) and generate a fresh MAC per Wi-Fi network so trackers cannot follow you.",
    callout: { kind: "idea", text: "Any MAC whose first byte ends in 2, 6, A, or E is locally administered, not a factory OUI." },
    scene: {
      entities: [
        ...byteRow(["3A", "5F", "0C", "21", "7E", "9B"], "first"),
        ...ruleTable("rand", [-4.5, 13.2], [
          { id: "r1", cells: ["0x3A = 0011 1010", "U/L = 1 (Random)", "I/G = 0 (Unicast)"], tone: "active" },
        ]),
      ],
    },
    counters: counters({ "0x3A bits": "U/L=1, I/G=0" }),
    lines: [2, 5],
  },
  {
    title: "MAC spoofing & local-only scope",
    text: "MAC addresses never cross routers—they are stripped at Layer 3. And because software can overwrite a NIC's MAC in one command, MAC filtering cannot secure a network.",
    callout: { kind: "watch-out", text: "Never rely on MAC allowlists alone for security; attackers spoof allowed MACs trivially." },
    scene: topology(
      nodes.map((n) => (n.id === "nas" ? { ...n, tone: "active", pulse: true } : n)),
      links,
      ruleTable("spoof", [-4.5, 11.5], [
        { id: "legit", cells: ["Real laptop", "00:1A:2B:3C:4D:5E", "Allowed"], tone: "done" },
        { id: "spoof", cells: ["Spoofed NIC", "00:1A:2B:3C:4D:5E", "Cloned!"], tone: "active" },
      ]),
    ),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "A MAC is a 6-byte local hardware ID: 3 bytes OUI plus 3 bytes NIC. Byte 0's lowest bits separate unicast, group/broadcast (FF:FF:FF:FF:FF:FF), and randomized local addresses.",
    scene: { entities: byteRow(sampleBytes, "oui") },
  },
];

export const build: BuildSteps = ({ mac }) => {
  const cleaned = mac.trim().toUpperCase().replaceAll("-", ":");
  const parts = cleaned.split(":");
  if (parts.length !== 6 || parts.some((p) => !/^[0-9A-F]{2}$/.test(p))) {
    return { error: "Enter 6 hex bytes separated by colons, like 3A:5F:0C:21:7E:9B." };
  }
  const b0 = parseInt(parts[0], 16);
  const isBcast = parts.every((p) => p === "FF");
  const isGroup = (b0 & 1) === 1;
  const isLocal = (b0 & 2) === 2;
  const kind = isBcast ? "Broadcast" : isGroup ? "Multicast" : "Unicast";
  const scope = isLocal ? "Locally administered / Random" : "Universal (IEEE OUI)";
  const oui = parts.slice(0, 3).join(":");
  const nic = parts.slice(3).join(":");

  return {
    steps: [
      {
        title: `Parse 6 bytes of ${cleaned}`,
        text: `First 3 bytes (${oui}) form the vendor/prefix block; last 3 bytes (${nic}) identify the interface.`,
        scene: { entities: byteRow(parts, isBcast ? "bcast" : "oui") },
        counters: counters({ OUI: oui, NIC: nic }),
        lines: [0, 1],
      },
      {
        title: `Check byte 0 (0x${parts[0]}) control bits`,
        text: `Bit 0 (I/G) is ${b0 & 1}, making this ${kind}. Bit 1 (U/L) is ${(b0 >> 1) & 1}, meaning ${scope}.`,
        scene: {
          entities: [
            ...byteRow(parts, "first"),
            ...ruleTable("b-bits", [-4.5, 13.2], [
              { id: "k", cells: ["Byte 0", `0x${parts[0]}`, kind, scope], tone: isGroup ? "active" : "done" },
            ]),
          ],
        },
        counters: counters({ Kind: kind, Origin: isLocal ? "Local" : "OUI" }),
        lines: [2, 3, 4],
      },
      {
        title: isBcast ? "Switch floods to every port" : isGroup ? "Switch sends to multicast group" : "Switch forwards unicast",
        text: isBcast
          ? "All 48 bits are 1, so switches copy this frame out every port on the local LAN."
          : isGroup
            ? "I/G bit is 1, targeting subscribed group listeners on the local LAN."
            : "I/G bit is 0, so a switch sends it only to the single port matching this MAC.",
        scene: topology(
          nodes.map((n) => (isGroup && (n.id === "printer" || n.id === "nas")) || (!isGroup && n.id === "printer") ? { ...n, tone: isGroup ? "active" : "done" } : n),
          links,
          [
            packetAt("b-u", "printer", "laptop", leftOf([6, -1.5]), parts[0], { tone: isGroup ? "active" : "done" }),
            ...(isGroup ? [packetAt("b-m", "nas", "laptop", leftOf([6, 5.5]), parts[0], { tone: "active" })] : []),
          ],
        ),
        lines: [isGroup ? 4 : 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "mac-addresses",
  title: "MAC Addresses & Hardware IDs",
  seoTitle: "MAC Addresses Explained: OUI, Unicast & Broadcast",
  description:
    "Inspect the 6 bytes of a MAC address, see how OUI vendor prefixes and local bits work, and trace unicast vs FF:FF:FF:FF:FF:FF broadcast.",
  intro:
    "A MAC address is a 48-bit hardware identifier used on local Ethernet and Wi-Fi links. The first three bytes identify the manufacturer OUI, the last three identify the interface, and two bits in byte 0 distinguish unicast, broadcast/multicast, and randomized local addresses.",
  code: [
    "oui = mac[0..2]   # 3-byte vendor prefix",
    "nic = mac[3..5]   # 3-byte device serial",
    "ig = mac[0] & 1; ul = (mac[0] >> 1) & 1",
    "if ig == 0: deliver unicast to one port",
    "if mac == FF:FF:FF:FF:FF:FF: flood all ports",
    "if ul == 1: locally administered / random",
    "router strips MAC at Layer 2 boundary",
  ],
  steps,
  input: [{ name: "mac", label: "MAC address (6 hex bytes)", value: "3A:5F:0C:21:7E:9B" }],
  questions: [
    {
      after: "Two control bits hide in byte 0",
      ask: "Which part of 00:1A:2B:3C:4D:5E tells you who manufactured the network chip?",
      options: ["The last 3 bytes (3C:4D:5E)", "The first 3 bytes (00:1A:2B)", "Only byte 5 (5E)"],
      answer: 1,
      why: "The first 24 bits (3 bytes) form the Organizationally Unique Identifier (OUI) registered with the IEEE.",
    },
    {
      after: "Random MACs protect Wi-Fi privacy",
      ask: "A Wi-Fi device uses 3A:5F:0C:21:7E:9B. Because 0x3A has bit 1 set (U/L = 1), what does that indicate?",
      options: ["It is a broadcast frame", "It is locally administered or randomized", "It can cross routers unchanged"],
      answer: 1,
      why: "Bit 1 of byte 0 (the U/L bit) is 1 whenever software overrides or randomizes the burned-in factory MAC.",
    },
  ],
  notes: [
    {
      title: "Anatomy of a 48-bit MAC",
      list: [
        "Bytes 0–2 (OUI): 24-bit vendor prefix registered with IEEE (e.g. Apple, Intel, Cisco).",
        "Bytes 3–5 (NIC): 24-bit device identifier assigned by the vendor (16.7 million per OUI).",
        "Bit 0 of byte 0 (I/G): 0 = Unicast (one receiver), 1 = Multicast or Broadcast.",
        "Bit 1 of byte 0 (U/L): 0 = Universally administered (factory), 1 = Locally administered (software/random).",
      ],
    },
    {
      title: "Special MAC addresses",
      paragraphs: [
        "FF:FF:FF:FF:FF:FF is the Layer 2 broadcast address: every host on the broadcast domain receives and processes the frame.",
        "IPv4 multicast uses 01:00:5E:xx:xx:xx, and IPv6 multicast (including Neighbor Discovery) uses 33:33:xx:xx:xx:xx.",
      ],
    },
    {
      title: "Why MACs stay local",
      paragraphs: [
        "Unlike IP addresses, MAC addresses are flat identifiers with no geographic or network hierarchy. Switches cannot route across the global internet by MAC—routers strip the Layer 2 MAC header at every subnet edge.",
      ],
    },
  ],
  keywords: ["mac address", "oui", "hardware address", "broadcast mac", "ff ff ff ff ff ff", "unicast vs broadcast", "mac randomization"],
  related: [
    { path: "/networking/ethernet-frames", why: "See where Destination and Source MAC sit inside an Ethernet II frame." },
    { path: "/networking/mac-learning-and-cam-tables", why: "Watch switches learn source MAC addresses into their CAM tables." },
    { path: "/networking/arp-address-resolution", why: "Learn how hosts discover a neighbor's MAC address from its IP." },
  ],
};
