import type { BuildSteps, Field, Layer, Lesson, Packet } from "@/lib/lesson";
import { counters } from "../kit";
import { phone, router, story, type Host, type Network } from "../network";
import { bytes, checksum } from "../packets";

const HOST_MAC = "3a:5f:0c:21:7e:9b";
const PEER_MAC = "6c:19:8f:40:11:02";
const ROUTER_MAC = "00:1a:2b:3c:4d:5e";
const ROUTER_LL = "fe80::1";
const HOST_LL = "fe80::385f:cff:fe21:7e9b";
const PEER_LL = "fe80::6e19:8fff:fe40:1102";

const peer: Host = { id: "peer", name: "neighbor host", piece: "server", place: [7.5, 5] };
const network: Network = {
  hosts: [
    { ...phone, name: "your host", place: [-8, 5] },
    { ...router, name: "IPv6 router", place: [0, 5], passes: false },
    peer,
  ],
  lines: [["phone", "router"], ["router", "peer"]],
};

function ipv6Hex(addr: string): string {
  const [left, right] = addr.split("::");
  const lParts = left ? left.split(":") : [];
  const rParts = right !== undefined ? right.split(":").filter(Boolean) : [];
  const zeros = right !== undefined ? Array(8 - lParts.length - rParts.length).fill("0000") : [];
  return [...lParts, ...zeros, ...rParts].map((p) => p.padStart(4, "0")).join("");
}

function macHex(mac: string) {
  return mac.replaceAll(":", "");
}

function ipv6IcmpPacket(src: string, dst: string, type: number, typeLabel: string, bodyFields: Field[]): Layer[] {
  const bodyHex = bodyFields.map((f) => f.hex).join("");
  const icmpLen = 4 + bodyHex.length / 2;
  const srcHex = ipv6Hex(src);
  const dstHex = ipv6Hex(dst);
  const pseudo = srcHex + dstHex + bytes(icmpLen, 4) + "0000003a";
  const zeroSumHeader = bytes(type, 1) + "00" + "0000" + bodyHex;
  const sum = bytes(checksum(pseudo + zeroSumHeader), 2);

  const ipv6: Layer = {
    name: "IPv6",
    fields: [
      { name: "Version / Class / Flow", hex: "60000000", value: "IPv6 (6), normal", note: "4-bit version 6, traffic class, and flow label." },
      { name: "Payload length", hex: bytes(icmpLen, 2), value: `${icmpLen} bytes`, note: "Length of the ICMPv6 payload." },
      { name: "Next header", hex: "3a", value: "58 (ICMPv6)", note: "Identifies ICMPv6 after the 40-byte IPv6 header." },
      { name: "Hop limit", hex: "ff", value: "255", note: "NDP mandates 255 so off-link packets are rejected." },
      { name: "From address", hex: srcHex, value: src, note: "128-bit IPv6 source address." },
      { name: "To address", hex: dstHex, value: dst, note: "128-bit IPv6 destination or multicast group." },
    ],
  };

  const icmpv6: Layer = {
    name: "ICMPv6",
    fields: [
      { name: "Type", hex: bytes(type, 1), value: `${type}, ${typeLabel}`, note: "133=RS, 134=RA, 135=NS, 136=NA." },
      { name: "Code", hex: "00", value: "0" },
      { name: "Checksum", hex: sum, value: `0x${sum}`, note: "Covers IPv6 pseudo-header plus ICMPv6 message." },
      ...bodyFields,
    ],
  };
  return [ipv6, icmpv6];
}

function run(prefix: string, iid: string, conflict: boolean, isOwn = false) {
  const { step, steps, exchange } = story(network);
  const hostGlobal = `${prefix}:${iid}`;
  const peerGlobal = `${prefix}:6e19:8fff:fe40:1102`;
  const last24 = iid.slice(-7).replace(":", "").padStart(6, "0");
  const solNode = `ff02::1:ff${last24.slice(0, 2)}:${last24.slice(2)}`;
  const hostLl = conflict ? PEER_LL : HOST_LL;

  const dadNs: Packet = {
    from: "phone",
    to: "peer",
    also: ["router"],
    at: 10,
    short: "DAD NS",
    info: `Neighbor Solicitation: is ${hostLl} in use?`,
    layers: ipv6IcmpPacket("::", solNode, 135, "Neighbor Solicitation", [
      { name: "Reserved", hex: "00000000", value: "0" },
      { name: "Target address", hex: ipv6Hex(hostLl), value: hostLl, note: "Address being tested for uniqueness (DAD)." },
    ]),
  };

  const dadNa: Packet = {
    from: "peer",
    to: "phone",
    at: 25,
    short: "DAD NA!",
    info: `Neighbor Advertisement: ${hostLl} is already mine!`,
    layers: ipv6IcmpPacket(PEER_LL, "ff02::1", 136, "Neighbor Advertisement", [
      { name: "Flags", hex: "20000000", value: "Override=1", note: "Alerts the host that this address is taken." },
      { name: "Target address", hex: ipv6Hex(hostLl), value: hostLl },
      { name: "Target link-layer", hex: `0201${macHex(PEER_MAC)}`, value: PEER_MAC },
    ]),
  };

  const rs: Packet = {
    from: "phone",
    to: "router",
    at: 40,
    short: "RS",
    info: "Router Solicitation to ff02::2 (All-Routers)",
    layers: ipv6IcmpPacket(HOST_LL, "ff02::2", 133, "Router Solicitation", [
      { name: "Reserved", hex: "00000000", value: "0" },
      { name: "Source link-layer", hex: `0101${macHex(HOST_MAC)}`, value: HOST_MAC, note: "Host's MAC address." },
    ]),
  };

  const ra: Packet = {
    from: "router",
    to: "phone",
    also: ["peer"],
    at: 55,
    short: "RA /64",
    info: `Router Advertisement: prefix ${prefix}::/64, gw ${ROUTER_LL}`,
    layers: ipv6IcmpPacket(ROUTER_LL, "ff02::1", 134, "Router Advertisement", [
      { name: "Hop limit & flags", hex: "40000e10", value: "M=0 O=0, lifetime 3600s", note: "A=1 autonomous SLAAC enabled; no DHCPv6 needed." },
      { name: "Prefix option", hex: `030440c0000151800000384000000000${ipv6Hex(`${prefix}::`)}`, value: `${prefix}::/64 (A=1)`, note: "64-bit network prefix advertised to the link." },
      { name: "Source link-layer", hex: `0101${macHex(ROUTER_MAC)}`, value: ROUTER_MAC },
    ]),
  };

  const ndpNs: Packet = {
    from: "phone",
    to: "peer",
    at: 80,
    short: "NDP NS",
    info: `Neighbor Solicitation: who has ${peerGlobal}?`,
    layers: ipv6IcmpPacket(hostGlobal, solNode, 135, "Neighbor Solicitation", [
      { name: "Reserved", hex: "00000000", value: "0" },
      { name: "Target address", hex: ipv6Hex(peerGlobal), value: peerGlobal, note: "Sent to solicited-node multicast instead of L2 broadcast." },
      { name: "Source link-layer", hex: `0101${macHex(HOST_MAC)}`, value: HOST_MAC },
    ]),
  };

  const ndpNa: Packet = {
    from: "peer",
    to: "phone",
    at: 95,
    short: "NDP NA",
    info: `Neighbor Advertisement: ${peerGlobal} is at ${PEER_MAC}`,
    layers: ipv6IcmpPacket(peerGlobal, hostGlobal, 136, "Neighbor Advertisement", [
      { name: "Flags", hex: "60000000", value: "Solicited=1, Override=1" },
      { name: "Target address", hex: ipv6Hex(peerGlobal), value: peerGlobal },
      { name: "Target link-layer", hex: `0201${macHex(PEER_MAC)}`, value: PEER_MAC, note: "Neighbor's MAC address cached in NDP neighbor table." },
    ]),
  };

  step({
    title: isOwn ? `Boot with prefix ${prefix}::/64` : "Join an IPv6 link without DHCP",
    text: isOwn
      ? `Your host builds link-local ${hostLl} and tests ${conflict ? "a colliding" : "a unique"} address before forming ${hostGlobal}.`
      : "Your host connects to Wi-Fi with no IPv4 DHCP server. Before asking anyone for a global prefix, it generates its own fe80:: link-local address from a 64-bit Interface ID.",
    active: "phone",
    counters: counters({ "Link-Local": hostLl, Global: "none yet" }),
  });

  step(
    {
      title: "Duplicate Address Detection (DAD)",
      text: `Is ${hostLl} already taken? The host sends an ICMPv6 Neighbor Solicitation (Type 135) from :: (unspecified) to the Solicited-Node multicast ${solNode}.`,
      callout: { kind: "idea", text: "Solicited-Node multicast ff02::1:ffXX:XXXX only wakes hosts matching the last 24 bits." },
      field: "From address",
      lines: [0, 1],
      counters: counters({ "Tentative IP": hostLl, "DAD state": "probing" }),
    },
    dadNs,
  );

  if (conflict) {
    step(
      {
        title: "DAD conflict: neighbor claims the address",
        text: `The neighbor sends a Type 136 Neighbor Advertisement saying it already owns ${hostLl}. Your host aborts configuration for that address instead of breaking the link.`,
        callout: { kind: "watch-out", text: "If DAD fails, the host must generate a new Interface ID or disable IPv6 on the link." },
        field: "Flags",
        lines: [2],
        counters: counters({ "DAD state": "CONFLICT", Usable: "No" }),
      },
      dadNa,
    );
    return { steps, exchange };
  }

  if (!isOwn) {
    step({
      title: "Silence means the address is yours",
      text: "Nobody answers the DAD Neighbor Solicitation within the timer. The link-local address fe80::385f:cff:fe21:7e9b transitions from tentative to preferred.",
      active: "phone",
      lines: [1],
      counters: counters({ "DAD state": "unique!", "Link-Local": hostLl }),
    });
  }

  step(
    {
      title: "Router Solicitation asks for the prefix",
      text: "Using its verified fe80:: address, the host sends a Router Solicitation (ICMPv6 Type 133) to ff02::2 (All-Routers multicast) asking nearby routers for network info.",
      field: "Type",
      lines: [3],
      counters: counters({ Destination: "ff02::2 (routers)" }),
    },
    rs,
  );

  step(
    {
      title: "Router Advertisement delivers /64 + gateway",
      text: `The router replies with a Type 134 Router Advertisement to ff02::1 carrying prefix ${prefix}::/64, the Autonomous (A=1) SLAAC flag, and its fe80::1 gateway address.`,
      field: "Prefix option",
      lines: [4, 5],
      counters: counters({ Prefix: `${prefix}::/64`, Gateway: ROUTER_LL }),
    },
    ra,
  );

  if (!isOwn) {
    step({
      title: "SLAAC forms the global address",
      text: `The host glues ${prefix}::/64 onto its 64-bit Interface ID to form ${hostGlobal}—completely stateless, with no DHCP server tracking leases.`,
      callout: { kind: "idea", text: "Modern OSes also generate temporary privacy IIDs (RFC 8981) so websites cannot track your MAC." },
      active: "phone",
      lines: [5],
      counters: counters({ "Global IPv6": hostGlobal }),
    });
  }

  step(
    {
      title: "Neighbor Discovery replaces IPv4 ARP",
      text: `To reach neighbor ${peerGlobal}, IPv6 has no ARP broadcast. Instead it sends a Type 135 Neighbor Solicitation to the target's solicited-node multicast, and receives a unicast Type 136 MAC reply.`,
      callout: { kind: "cost", text: "Hop Limit must be 255 on all NDP packets so off-link attackers cannot spoof local neighbors." },
      field: "Target link-layer",
      lines: [6, 7],
      counters: counters({ "ARP used?": "No (ICMPv6 NDP)", "Peer MAC": PEER_MAC }),
    },
    ndpNs,
    ndpNa,
  );

  if (!isOwn) {
    step({
      title: "The whole idea",
      text: "IPv6 hosts self-configure via SLAAC and NDP: verify uniqueness with DAD (NS/NA), ask routers with RS, learn the /64 prefix from RA, and resolve MAC addresses with targeted multicast NS instead of ARP broadcast.",
      quiet: true,
      active: "phone",
      counters: counters({ "Global IPv6": hostGlobal, Gateway: ROUTER_LL }),
    });
  }

  return { steps: steps.map(({ sent: _s, field: _f, ...rest }) => rest) };
}

export const build: BuildSteps = (values) => {
  const prefix = values.prefix.trim().toLowerCase();
  const iid = values.iid.trim().toLowerCase();
  const mode = values.dad.trim().toLowerCase();
  const hexGroup = /^[0-9a-f]{1,4}(:[0-9a-f]{1,4}){3}$/;
  if (!hexGroup.test(prefix)) return { error: "Prefix must be 4 hex hextets (64 bits), e.g. 2001:db8:1:0." };
  if (!hexGroup.test(iid)) return { error: "Interface ID must be 4 hex hextets (64 bits), e.g. 385f:0cff:fe21:7e9b." };
  if (mode !== "unique" && mode !== "conflict") return { error: "DAD result must be 'unique' or 'conflict'." };
  return run(prefix, iid, mode === "conflict", true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ipv6-slaac-and-ndp",
  title: "IPv6 SLAAC & Neighbor Discovery",
  seoTitle: "IPv6 SLAAC & Neighbor Discovery (RS, RA, NS, NA)",
  description:
    "Watch IPv6 hosts configure /64 addresses via SLAAC (RS/RA), run Duplicate Address Detection (DAD), and replace IPv4 ARP with NDP.",
  intro:
    "IPv6 devices do not need a DHCP server or ARP broadcasts to join a network. Using Stateless Address Autoconfiguration (SLAAC) and Neighbor Discovery Protocol (NDP) over ICMPv6, a host verifies its own address, learns the /64 prefix from routers, and maps neighbors to MAC addresses.",
  code: [
    "generate fe80:: + 64-bit interface ID",
    "send DAD Neighbor Solicitation from ::",
    "if Neighbor Advertisement received: abort!",
    "send Router Solicitation to ff02::2",
    "receive Router Advertisement (/64 prefix)",
    "global IP = prefix + interface ID (SLAAC)",
    "to find peer MAC: send NS to ff02::1:ff..",
    "receive unicast NA with target MAC",
  ],
  ...run("2001:db8:1:0", "385f:cff:fe21:7e9b", false),
  input: [
    { name: "prefix", label: "/64 Prefix (4 hextets)", value: "2001:db8:1:a" },
    { name: "iid", label: "Interface ID (4 hextets)", value: "1a2b:3cff:fe4d:5e6f" },
    { name: "dad", label: "DAD outcome: unique or conflict", value: "unique" },
  ],
  questions: [
    {
      after: "Duplicate Address Detection (DAD)",
      ask: "Why does a host use :: (the unspecified address) as the source IP during DAD?",
      options: [
        "Because it does not yet know whether the tentative address collides with another host",
        "Because :: is the router's gateway address",
        "Because ICMPv6 packets never carry a source address",
      ],
      answer: 0,
      why: "Until DAD completes with no conflict reply, the host must not claim the tentative address as its source.",
    },
    {
      after: "Router Advertisement delivers /64 + gateway",
      ask: "Which ICMPv6 message replaces IPv4 ARP requests to resolve a neighbor's MAC address?",
      options: [
        "Router Advertisement (Type 134)",
        "Neighbor Solicitation (Type 135) to Solicited-Node multicast",
        "Echo Request (Type 128) to ff02::1",
      ],
      answer: 1,
      why: "NDP uses Type 135 Neighbor Solicitation sent to ff02::1:ffXX:XXXX rather than an L2 broadcast.",
    },
  ],
  notes: [
    {
      title: "The Four Core NDP ICMPv6 Types",
      list: [
        "Type 133 — Router Solicitation (RS): host asks routers on ff02::2",
        "Type 134 — Router Advertisement (RA): router announces /64 prefix, MTU, and gateway",
        "Type 135 — Neighbor Solicitation (NS): resolves MAC or runs DAD",
        "Type 136 — Neighbor Advertisement (NA): replies with link-layer MAC or DAD conflict",
      ],
    },
    {
      title: "SLAAC vs DHCPv6 (M and O Flags)",
      paragraphs: [
        "Router Advertisements carry Managed (M) and Other (O) flags. With M=0 and A=1, hosts self-assign addresses via SLAAC; RDNSS options inside RA can even supply DNS servers without DHCPv6.",
      ],
    },
    {
      title: "Why Hop Limit Must Be 255",
      paragraphs: [
        "Every NDP packet is sent with Hop Limit = 255 and receivers drop any NDP packet with Hop Limit < 255. Since routers decrement Hop Limit by at least 1, packets from off-link attackers can never masquerade as local NDP messages.",
      ],
    },
  ],
  keywords: ["SLAAC", "NDP", "Neighbor Discovery", "Router Solicitation", "Router Advertisement", "DAD", "ICMPv6"],
  related: [
    { path: "/networking/ipv6-addressing", why: "Understand the /64 prefix and fe80:: link-local scopes that SLAAC uses." },
    { path: "/networking/arp-address-resolution", why: "Compare IPv6 multicast NDP against IPv4 broadcast ARP." },
    { path: "/networking/dhcp", why: "Compare stateful IPv4 DHCP leases against stateless SLAAC." },
  ],
};
