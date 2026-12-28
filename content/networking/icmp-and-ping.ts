import type { BuildSteps, Field, Layer, Lesson, Packet } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { PHONE, phone, router, SERVER, server, story, type Network } from "../network";
import { bytes, checksum, hexOf, sizeOf, textToHex } from "../packets";

const ROUTER_PUB = "203.0.113.1";
const network: Network = {
  hosts: [
    phone,
    { ...router, passes: false },
    server,
  ],
  lines: [["phone", "router"], ["router", "server"]],
};

const ipHex = (ip: string) => ip.split(".").map((n) => bytes(Number(n), 1)).join("");

function seal(layer: Layer, hex: string): Layer {
  const sum = bytes(checksum(hex) || 0xffff, 2);
  return { ...layer, fields: layer.fields.map((f) => (f.name === "Checksum" ? { ...f, hex: sum, value: `0x${sum}` } : f)) };
}

function icmpPacket(
  from: string,
  to: string,
  type: number,
  code: number,
  typeLabel: string,
  restFields: Field[],
  id = 100,
  ttl = 64,
): Layer[] {
  const icmpFields: Field[] = [
    { name: "Type", hex: bytes(type, 1), value: `${type}, ${typeLabel}`, note: "8=Echo Request, 0=Echo Reply, 3=Destination Unreachable." },
    { name: "Code", hex: bytes(code, 1), value: String(code), note: "Sub-reason inside the ICMP type." },
    { name: "Checksum", hex: "0000", value: "", note: "Covers the entire ICMP header and payload." },
    ...restFields,
  ];
  const icmp = seal({ name: "ICMP", fields: icmpFields }, hexOf([{ name: "ICMP", fields: icmpFields }]));
  const icmpLen = sizeOf(hexOf([icmp]));

  const ipFields: Field[] = [
    { name: "Version and header length", hex: "45", value: "4, and 20 bytes" },
    { name: "Type of service", hex: "00", value: "Normal" },
    { name: "Total length", hex: bytes(20 + icmpLen, 2), value: `${20 + icmpLen} bytes` },
    { name: "Identification", hex: bytes(id, 2), value: String(id) },
    { name: "Flags and offset", hex: "4000", value: "Do not cut up" },
    { name: "Time to live", hex: bytes(ttl, 1), value: String(ttl) },
    { name: "Protocol", hex: "01", value: "1, ICMP", note: "Protocol 1 means ICMP sits directly inside IPv4 (no TCP/UDP)." },
    { name: "Checksum", hex: "0000", value: "" },
    { name: "From address", hex: ipHex(from), value: from },
    { name: "To address", hex: ipHex(to), value: to },
  ];
  const ipv4 = seal({ name: "IPv4", fields: ipFields }, hexOf([{ name: "IPv4", fields: ipFields }]));
  return [ipv4, icmp];
}

function echoFields(ident: number, seq: number, payload: string): Field[] {
  return [
    { name: "Identifier", hex: bytes(ident, 2), value: String(ident), note: "Matches replies to the running ping process." },
    { name: "Sequence number", hex: bytes(seq, 2), value: String(seq), note: "Increments on every probe to detect loss and order." },
    { name: "Echo data", hex: textToHex(payload), value: payload, note: "Echoed back unchanged so RTT and corruption can be checked." },
  ];
}

function unreachFields(mtu: number, snippetHex: string, summary: string): Field[] {
  return [
    {
      name: mtu ? "Next-hop MTU" : "Unused",
      hex: mtu ? `0000${bytes(mtu, 2)}` : "00000000",
      value: mtu ? `${mtu} bytes` : "0",
      note: mtu ? "Router tells sender the largest packet that fits the next link." : "Reserved 4 zero bytes.",
    },
    {
      name: "Original IP + 8 bytes",
      hex: snippetHex,
      value: summary,
      note: "Quotes the failing packet's header and ports so the sender knows which socket failed.",
    },
  ];
}

type Scenario = "reply" | "port-closed" | "host-unreach" | "mtu-too-big";

function run(scenario: Scenario, seqStart: number, isOwn = false) {
  const { step, steps, exchange } = story(network);
  const ident = 4120;
  const origSnippet = `450000280064400040110000${ipHex(PHONE)}${ipHex(SERVER)}9c40232800140000`;

  const req1: Packet = {
    from: "phone",
    to: "server",
    at: 0,
    short: `Echo #${seqStart}`,
    info: `ICMP Type 8 Echo Request seq=${seqStart}`,
    layers: icmpPacket(PHONE, SERVER, 8, 0, "Echo Request", echoFields(ident, seqStart, "pingdata"), 101),
  };

  const rep1: Packet = {
    from: "server",
    to: "phone",
    at: 18,
    short: `Reply #${seqStart}`,
    info: `ICMP Type 0 Echo Reply seq=${seqStart} (18 ms)`,
    layers: icmpPacket(SERVER, PHONE, 0, 0, "Echo Reply", echoFields(ident, seqStart, "pingdata"), 201, 55),
  };

  const req2: Packet = {
    from: "phone",
    to: "server",
    at: 1000,
    short: `Echo #${seqStart + 1}`,
    info: `ICMP Type 8 Echo Request seq=${seqStart + 1}`,
    layers: icmpPacket(PHONE, SERVER, 8, 0, "Echo Request", echoFields(ident, seqStart + 1, "pingdata"), 102),
  };

  const rep2: Packet = {
    from: "server",
    to: "phone",
    at: 1017,
    short: `Reply #${seqStart + 1}`,
    info: `ICMP Type 0 Echo Reply seq=${seqStart + 1} (17 ms)`,
    layers: icmpPacket(SERVER, PHONE, 0, 0, "Echo Reply", echoFields(ident, seqStart + 1, "pingdata"), 202, 55),
  };

  const portClosed: Packet = {
    from: "server",
    to: "phone",
    at: 2020,
    short: "T3 Code 3",
    info: "ICMP Type 3 Code 3: Destination Port Unreachable (UDP 9000)",
    layers: icmpPacket(SERVER, PHONE, 3, 3, "Dest Unreachable (Port)", unreachFields(0, origSnippet, "UDP 40000 -> 9000"), 203, 55),
  };

  const hostUnreach: Packet = {
    from: "router",
    to: "phone",
    at: 2020,
    short: "T3 Code 1",
    info: "ICMP Type 3 Code 1: Host Unreachable from router",
    layers: icmpPacket(ROUTER_PUB, PHONE, 3, 1, "Dest Unreachable (Host)", unreachFields(0, origSnippet, `To ${SERVER}`), 301, 64),
  };

  const fragNeeded: Packet = {
    from: "router",
    to: "phone",
    at: 2020,
    short: "T3 Code 4",
    info: "ICMP Type 3 Code 4: Fragmentation Needed, next MTU 1400",
    layers: icmpPacket(ROUTER_PUB, PHONE, 3, 4, "Frag Needed (DF=1)", unreachFields(1400, origSnippet, "1500B DF=1"), 302, 64),
  };

  step({
    title: isOwn ? `Test ICMP (${scenario})` : "IP sends blind without ICMP",
    text: isOwn
      ? `Running scenario "${scenario}" starting at sequence ${seqStart}. Watch the ICMP Type and Code fields in each packet.`
      : "IPv4 forwards packets best-effort with no delivery receipts. When a host goes dark or a link rejects a packet, ICMP (Protocol 1) carries control echoes and error reports back to the sender.",
    active: "phone",
    counters: counters({ Protocol: "1 (ICMP)", Ports: "none (L3)" }),
  });

  if (!isOwn || scenario === "reply") {
    step(
      {
        title: "Type 8 Echo Request starts a ping",
        text: `Your phone sends an ICMP Type 8, Code 0 packet carrying Identifier ${ident}, Sequence ${seqStart}, and a payload. Because ICMP sits straight inside IPv4, there is no TCP or UDP port.`,
        field: "Type",
        lines: [0, 1],
        counters: counters({ "ICMP Type": "8 (Echo Req)", Seq: seqStart }),
      },
      req1,
    );

    step(
      {
        title: "Type 0 Echo Reply measures round-trip time",
        text: `The web server swaps source and destination IPs, flips Type from 8 to 0 (Echo Reply), echoes the exact ID, sequence, and payload, and returns it in 18 ms.`,
        callout: { kind: "idea", text: "Ping calculates RTT by comparing the current clock against the timestamp inside the echoed payload." },
        field: "Sequence number",
        lines: [2, 3],
        counters: counters({ "ICMP Type": "0 (Echo Reply)", RTT: "18 ms" }),
      },
      rep1,
    );

    step(
      {
        title: "Sequence numbers track loss across probes",
        text: `One second later, ping sends seq=${seqStart + 1} and receives reply #${seqStart + 1} in 17 ms. Gaps in returned sequence numbers expose packet loss on the path.`,
        field: "Identifier",
        lines: [1, 3],
        counters: counters({ Sent: 2, Received: 2, Loss: "0%" }),
      },
      req2,
      rep2,
    );
  }

  if (!isOwn || scenario === "port-closed") {
    step(
      {
        title: "Type 3 Code 3: Port Unreachable",
        text: "Now a UDP packet arrives at the server on closed port 9000. The server cannot deliver it, so it replies with ICMP Type 3 Code 3 quoting the original IP header and 8 bytes of UDP.",
        callout: { kind: "idea", text: "Quoting the original packet + ports lets the sender's OS deliver ECONNREFUSED to the right socket." },
        field: "Original IP + 8 bytes",
        lines: [4, 5],
        counters: counters({ Type: 3, Code: "3 (Port Unreach)" }),
      },
      portClosed,
    );
  }

  if (!isOwn || scenario === "host-unreach") {
    step(
      {
        title: "Type 3 Code 1: Host Unreachable from router",
        text: "When a router has no ARP entry or route to reach the target machine, the router itself sends ICMP Type 3 Code 1 (Host Unreachable) back to your phone instead of letting you hang silently.",
        field: "Code",
        lines: [4, 6],
        counters: counters({ Type: 3, Code: "1 (Host Unreach)" }),
      },
      hostUnreach,
    );
  }

  if (!isOwn || scenario === "mtu-too-big") {
    step(
      {
        title: "Type 3 Code 4: Fragmentation Needed",
        text: "A 1,500-byte packet with Don't Fragment (DF=1) hits a 1,400-byte tunnel link. The router drops it and replies with ICMP Type 3 Code 4 carrying Next-Hop MTU = 1400.",
        callout: { kind: "watch-out", text: "Firewalls that blindly drop ALL ICMP break Type 3 Code 4, causing black-hole stalls." },
        field: "Next-hop MTU",
        lines: [4, 7],
        counters: counters({ Type: 3, Code: "4 (Frag Needed)", MTU: 1400 }),
      },
      fragNeeded,
    );
  }

  if (!isOwn) {
    step({
      title: "ICMP filtering hides problems, not traffic",
      text: "Many servers drop Type 8 Echo Requests to reduce noise, so a silent ping does not prove a website is down. Meanwhile, blocking Type 3 errors hurts TCP connections.",
      callout: { kind: "cost", text: "Allow essential ICMP Type 3 (and Type 11) even when you rate-limit Echo Requests." },
      quiet: true,
      active: "router",
      counters: counters({ "Drop Type 8": "ping times out", "Drop Type 3": "PMTUD breaks" }),
    });
    step({
      title: "The whole idea",
      text: "ICMP rides directly inside IPv4 (Protocol 1) using Type and Code numbers: Type 8/0 echoes measure reachability and latency, while Type 3 reports network, host, port, and MTU failures back to the sender.",
      quiet: true,
      active: "phone",
      counters: counters({ "Echo Req/Rep": "Type 8 / 0", "Dest Unreach": "Type 3" }),
    });
  }

  return { steps: steps.map(({ sent: _s, field: _f, ...rest }) => rest) };
}

export const build: BuildSteps = (values) => {
  const scenario = values.scenario.trim().toLowerCase() as Scenario;
  if (!["reply", "port-closed", "host-unreach", "mtu-too-big"].includes(scenario)) {
    return { error: "Scenario must be reply, port-closed, host-unreach, or mtu-too-big." };
  }
  const seq = readNumber(values.seq, "Starting sequence", 1, 65000);
  if (typeof seq === "string") return { error: seq };
  return run(scenario, seq, true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "icmp-and-ping",
  title: "ICMP Echo & Unreachable Errors",
  seoTitle: "ICMP Explained: Ping Type 8/0 & Type 3 Unreachable",
  description:
    "Inspect byte-by-byte ICMP Echo Request (Type 8), Echo Reply (Type 0), and Destination Unreachable (Type 3) error messages.",
  intro:
    "IP packets carry no built-in receipts or error signals. The Internet Control Message Protocol (ICMP) fills that gap by sending reachability probes (ping Type 8 and Type 0) and router or host failure notices (Type 3 Destination Unreachable).",
  code: [
    "ping: send IPv4(proto=1) ICMP Type=8, Code=0",
    "  attach ID, seq, and timestamp payload",
    "target: swap src/dst, set Type=0, echo data",
    "sender: RTT = now - payload timestamp",
    "on delivery failure -> send ICMP Type=3:",
    "  Code=3 if UDP port closed",
    "  Code=1 if router cannot reach host",
    "  Code=4 + MTU if DF=1 packet too big",
  ],
  ...run("reply", 1, false),
  input: [
    { name: "scenario", label: "Scenario (reply / port-closed / host-unreach / mtu-too-big)", value: "port-closed" },
    { name: "seq", label: "Starting sequence number", value: "10" },
  ],
  questions: [
    {
      after: "Type 0 Echo Reply measures round-trip time",
      ask: "Which ICMP Type and Code does a server send back when it answers a ping?",
      options: ["Type 8, Code 0", "Type 0, Code 0", "Type 3, Code 3"],
      answer: 1,
      why: "Echo Request is Type 8 Code 0; Echo Reply is Type 0 Code 0.",
    },
    {
      after: "Type 3 Code 3: Port Unreachable",
      ask: "Why does an ICMP Type 3 error include the original IP header plus 8 bytes of payload?",
      options: [
        "So the sender can match the error to the exact failing socket/ports",
        "To let the router retransmit the dropped packet automatically",
        "Because ICMP requires at least 64 bytes of random padding",
      ],
      answer: 0,
      why: "ICMP itself has no ports, so quoting the first 8 bytes of the original TCP/UDP header reveals the failing port pair.",
    },
  ],
  notes: [
    {
      title: "Common ICMPv4 Types",
      list: [
        "Type 0 — Echo Reply (ping answer)",
        "Type 3 — Destination Unreachable (Codes 0–15: net, host, protocol, port, frag needed)",
        "Type 8 — Echo Request (ping probe)",
        "Type 11 — Time Exceeded (used by traceroute when TTL hits 0)",
      ],
    },
    {
      title: "ICMP Is Layer 3, Not Layer 4",
      paragraphs: [
        "ICMP runs directly inside IPv4 (Protocol 1) and IPv6 (Next Header 58), so ICMP packets have no source or destination port numbers. Ping uses an Identifier field instead to match replies to processes.",
      ],
    },
    {
      title: "Ping Timing vs Application Latency",
      paragraphs: [
        "Routers sometimes deprioritize control-plane ICMP replies even while forwarding normal data at full speed. High ping to an intermediate router only matters if every hop beyond it keeps that delay.",
      ],
    },
  ],
  keywords: ["ICMP", "ping", "Echo Request", "Echo Reply", "Destination Unreachable", "Type 3", "Type 8"],
  related: [
    { path: "/networking/traceroute-and-ttl", why: "See how traceroute pairs TTL expiration with ICMP Type 11 Time Exceeded." },
    { path: "/networking/path-mtu-discovery", why: "Learn how TCP relies on ICMP Type 3 Code 4 to avoid IP fragmentation." },
    { path: "/networking/udp", why: "Understand why closed UDP ports trigger ICMP Type 3 Code 3 errors." },
  ],
};
