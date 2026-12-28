import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type Place } from "../networking";

const NODES: Record<string, Place> = {
  r1: [-8, 3],
  nms: [3, -0.5],
  col: [3, 6.5],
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
  active?: keyof typeof NODES;
  pulse?: keyof typeof NODES;
  snmpFlow?: number;
  flowRate?: number;
  packets?: Pkt[];
  extra?: Entity[];
};

function draw({ active, pulse, snmpFlow, flowRate, packets = [], extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined => (active === id ? "done" : undefined);
  return topology(
    [
      { id: "r1", piece: "router", place: NODES.r1, name: "core router", tone: toneOf("r1"), pulse: pulse === "r1" },
      { id: "nms", piece: "server", place: NODES.nms, name: "SNMP poller (:161)", tone: toneOf("nms") },
      { id: "col", piece: "database", place: NODES.col, name: "Flow/gNMI collector", tone: toneOf("col") },
    ],
    [
      ["r1", "nms", snmpFlow !== undefined ? { flow: snmpFlow, tone: "active" } : {}],
      ["r1", "col", flowRate !== undefined ? { flow: flowRate, tone: "done" } : {}],
    ],
    [
      ...packets.map((p) => packetAt(p.id, p.host, p.from, p.place, p.text, { tone: p.tone, lost: p.lost, size: 0.72 })),
      ...extra,
    ],
  );
}

const mibTable = () =>
  ruleTable("mib", [-4, 11.5], [
    { id: "hdr", cells: ["OID", "MIB Object", "Value"], tone: "muted" },
    { id: "in", cells: ["1.3.6.1.2.1.2.2.1.10.1", "ifInOctets.1", "94.2 Gbps"], tone: "active" },
    { id: "err", cells: ["1.3.6.1.2.1.2.2.1.14.1", "ifInErrors.1", "0 pkts"], tone: "done" },
  ]);

const flowTable = () =>
  ruleTable("flow", [-4.5, 11.5], [
    { id: "hdr", cells: ["Src IP:Port", "Dst IP:Port", "Proto", "Bytes"], tone: "muted" },
    { id: "f1", cells: ["10.4.1.9:51200", "198.51.100.8:443", "TCP", "8.4 GB"], tone: "active" },
    { id: "f2", cells: ["10.4.2.3:44120", "203.0.113.4:53", "UDP", "12 MB"], tone: "done" },
  ]);

const compareTable = () =>
  ruleTable("cmp", [-4.5, 11.5], [
    { id: "hdr", cells: ["Tool", "Model", "Answers"], tone: "muted" },
    { id: "s", cells: ["SNMP", "Pull OID / Trap", "How busy / port up?"], tone: "active" },
    { id: "n", cells: ["NetFlow", "Push 5-tuple flow", "Who talked to whom?"], tone: "done" },
    { id: "g", cells: ["gNMI", "Stream YANG/gRPC", "Real-time deltas"], tone: "done" },
  ]);

const steps: Step[] = [
  {
    title: "Counters tell how much, flows tell who",
    text: "A 100G core uplink suddenly hits 95% utilization. Interface counters confirm the link is saturated, but counters alone cannot tell which tenant IP or TCP application caused the flood.",
    scene: draw({
      active: "r1",
      pulse: "r1",
      snmpFlow: 1,
      packets: [{ id: "spike", host: "nms", from: "r1", place: leftOf(NODES.nms), text: "95% util!", tone: "active" }],
    }),
    counters: counters({ Link: "95 Gbps", Culprit: "Unknown" }),
  },
  {
    title: "SNMP MIB trees and OID polling",
    text: "SNMP arranges metrics in a global MIB tree. The poller sends UDP/161 GET or GETBULK requests for Object Identifiers like 1.3.6.1.2.1.2.2.1.10 (ifInOctets) every 60–300 seconds.",
    scene: draw({
      active: "nms",
      packets: [
        { id: "get", host: "r1", from: "nms", place: rightOf(NODES.r1), text: "GETBULK", tone: "done" },
        { id: "rep", host: "nms", from: "r1", place: leftOf(NODES.nms), text: "ifInOctets", tone: "done" },
      ],
      extra: mibTable(),
    }),
    counters: counters({ Port: "UDP 161", Poll: "Every 300s" }),
    lines: [0, 1],
  },
  {
    title: "SNMPv3 security and async Traps",
    text: "SNMPv2c sent plaintext community strings like 'public' in every packet. SNMPv3 adds SHA auth and AES encryption, while Traps push instant UDP/162 alerts when a link goes down.",
    callout: { kind: "watch-out", text: "UDP traps are unacknowledged; SNMPv3 INFORM adds an application-level ACK." },
    scene: draw({
      active: "r1",
      pulse: "r1",
      packets: [{ id: "trap", host: "nms", from: "r1", place: leftOf(NODES.nms), text: "TRAP linkDn", tone: "active" }],
    }),
    counters: counters({ Auth: "SNMPv3 authPriv", Trap: "UDP 162" }),
    lines: [2],
  },
  {
    title: "Polling intervals hide short microbursts",
    text: "If you poll every 300 seconds, a 12-second 100G microburst averages into a harmless 4% bump. Worse, walking thousands of BGP and queue OIDs spikes router control-plane CPU.",
    callout: { kind: "cost", text: "Polling scales poorly: N collectors scraping M routers creates O(N*M) CPU spikes." },
    scene: draw({
      active: "nms",
      pulse: "r1",
      snmpFlow: 0.4,
      extra: mibTable(),
    }),
    counters: counters({ "12s burst": "100 Gbps", "5m avg": "4 Gbps" }),
    lines: [3],
  },
  {
    title: "NetFlow exports 5-tuple flow records",
    text: "Instead of polling counters, NetFlow/IPFIX groups packets sharing (srcIP, dstIP, srcPort, dstPort, proto) in a router flow cache and exports compact summary records over UDP/2055 (or 4739).",
    callout: { kind: "idea", text: "Flow export cuts telemetry volume 1000x compared to full PCAP packet capture." },
    scene: draw({
      active: "col",
      flowRate: 1.4,
      packets: [{ id: "nf", host: "col", from: "r1", place: leftOf(NODES.col), text: "IPFIX :4739", tone: "done" }],
      extra: flowTable(),
    }),
    counters: counters({ Key: "5-tuple", Collector: "UDP 2055/4739" }),
    lines: [4, 5],
  },
  {
    title: "gRPC streaming telemetry pushes YANG deltas",
    text: "Modern switches replace SNMP polling with gNMI over HTTP/2 + gRPC. The collector subscribes once, and the router streams structured YANG counters every 1 second or immediately on state change.",
    scene: draw({
      active: "col",
      flowRate: 2,
      packets: [{ id: "grpc", host: "col", from: "r1", place: leftOf(NODES.col), text: "gNMI 1s", tone: "done" }],
    }),
    counters: counters({ Transport: "gRPC/TCP", Model: "OpenConfig YANG" }),
    lines: [6],
  },
  {
    title: "Choosing the right telemetry tool",
    text: "Operators pair all three cleanly: NetFlow/IPFIX (often sampled 1-in-1000 at 100G+) identifies top talkers and DDoS sources, while gNMI or SNMPv3 tracks interface health and optical power.",
    scene: draw({
      active: "col",
      flowRate: 1,
      extra: compareTable(),
    }),
    counters: counters({ Flows: "Top talkers", Telemetry: "Interface state" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "SNMP polls MIB OIDs and fires traps for link health, NetFlow/IPFIX exports 5-tuple conversation summaries to reveal who used the bandwidth, and gRPC streaming pushes sub-second YANG state without polling lag.",
    scene: draw({
      active: "col",
      snmpFlow: 0.5,
      flowRate: 1.5,
      extra: compareTable(),
    }),
    counters: counters({ SNMP: "OID Pull/Trap", NetFlow: "5-tuple", gNMI: "Push Stream" }),
  },
];

export const build: BuildSteps = (values) => {
  const pollSec = readNumber(values.pollSec, "SNMP poll interval (sec)", 10, 900);
  if (typeof pollSec === "string") return { error: pollSec };
  const burstSec = readNumber(values.burstSec, "Microburst duration (sec)", 1, 60);
  if (typeof burstSec === "string") return { error: burstSec };
  const sampleRate = readNumber(values.sampleRate, "NetFlow sample rate (1 in N)", 1, 10000);
  if (typeof sampleRate === "string") return { error: sampleRate };

  const peakGbps = 100;
  const avgGbps = Math.round(((peakGbps * Math.min(burstSec, pollSec)) / pollSec) * 10) / 10;
  const rawPps = 10_000_000;
  const sampledPps = Math.max(1, Math.round(rawPps / sampleRate));

  return {
    steps: [
      {
        title: `SNMP polls every ${pollSec}s during ${burstSec}s burst`,
        text: `A ${burstSec}-second ${peakGbps} Gbps microburst occurs. Averaged across a ${pollSec}s SNMP polling window, the NMS graph only reports ${avgGbps} Gbps.`,
        scene: draw({
          active: "nms",
          pulse: "r1",
          packets: [{ id: "s1", host: "nms", from: "r1", place: leftOf(NODES.nms), text: `${avgGbps}G avg`, tone: "active" }],
          extra: mibTable(),
        }),
        lines: [0, 1, 3],
        counters: counters({ Peak: `${peakGbps} Gbps`, "SNMP avg": `${avgGbps} Gbps` }),
      },
      {
        title: `NetFlow samples 1 in ${sampleRate} packets`,
        text: `Out of 10M packets/sec, 1-in-${sampleRate} sampling inspects ${sampledPps.toLocaleString()} packets/sec to build 5-tuple flow records without overwhelming router CPU.`,
        scene: draw({
          active: "col",
          flowRate: 1.5,
          packets: [{ id: "nf1", host: "col", from: "r1", place: leftOf(NODES.col), text: `1:${sampleRate} flow`, tone: "done" }],
          extra: flowTable(),
        }),
        lines: [4, 5],
        counters: counters({ Sample: `1 in ${sampleRate}`, Inspected: `${sampledPps} pps` }),
      },
      {
        title: "gNMI streaming catches the spike in 1s",
        text: `With gRPC/gNMI streaming 1-second YANG deltas, the collector observes the full ${peakGbps} Gbps spike immediately alongside NetFlow top-talker IPs.`,
        scene: draw({
          active: "col",
          flowRate: 2,
          extra: compareTable(),
        }),
        lines: [6, 7],
        counters: counters({ gNMI: "1s push", "Saw peak": `${peakGbps} Gbps` }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "snmp-and-netflow",
  title: "SNMP Polling vs NetFlow Telemetry",
  seoTitle: "SNMP MIB Polling vs NetFlow & gRPC Telemetry Explained",
  description:
    "Compare SNMP OID polling and Traps with NetFlow/IPFIX 5-tuple flow records and model-driven gRPC streaming telemetry.",
  intro:
    "Knowing a link is saturated is different from knowing which flows saturated it. Network operators combine SNMP MIB polling and Traps, NetFlow/IPFIX flow records, and gRPC streaming telemetry to monitor device health and traffic.",
  code: [
    "SNMP NMS -> router (:161): GETBULK(OID)",
    "router: read MIB counter (ifInOctets)",
    "router -> NMS (:162): async TRAP on linkDown",
    "long poll window averages away microbursts",
    "NetFlow: hash 5-tuple into flow cache",
    "on timeout/FIN -> export IPFIX record (:4739)",
    "gNMI/gRPC: push YANG deltas every 1s",
    "combine counters (health) + flows (who)",
  ],
  steps,
  input: [
    { name: "pollSec", label: "SNMP poll interval (10-900 sec)", value: "300" },
    { name: "burstSec", label: "Microburst duration (1-60 sec)", value: "12" },
    { name: "sampleRate", label: "NetFlow sampling (1 in N pkts)", value: "100" },
  ],
  questions: [
    {
      after: "Polling intervals hide short microbursts",
      ask: "Why can a 5-minute SNMP counter poll miss a severe 10-second congestion burst?",
      options: [
        "Byte counters divide by 300 seconds, smoothing a brief 100% spike into a low average",
        "SNMP drops packets larger than 1500 bytes",
        "SNMP only monitors Layer 2 MAC tables",
      ],
      answer: 0,
      why: "Polling reads cumulative byte counters every 300s, so brief bursts are averaged over the entire interval.",
    },
    {
      after: "NetFlow exports 5-tuple flow records",
      ask: "What does NetFlow / IPFIX export to the collector for each conversation?",
      options: [
        "Every full packet payload like tcpdump",
        "A summary record with 5-tuple keys, packet/byte counts, and timestamps",
        "Only interface up/down status changes",
      ],
      answer: 1,
      why: "Flow records summarize metadata (IPs, ports, protocol, bytes, duration) instead of storing packet payloads.",
    },
  ],
  notes: [
    {
      title: "Active vs Inactive Flow Timeouts",
      paragraphs: [
        "NetFlow exports a record early when TCP FIN/RST arrives, after an inactive timeout (e.g., 15s of silence), or every active timeout (e.g., 60s) so long transfers appear promptly in dashboards.",
      ],
    },
    {
      title: "SNMPv2c vs SNMPv3",
      list: [
        "SNMPv1/v2c: cleartext community strings over UDP—unsafe on untrusted networks.",
        "SNMPv3 authPriv: authenticates with HMAC-SHA and encrypts payloads with AES.",
      ],
    },
    {
      title: "Why Sampling Is Standard at 100G+",
      paragraphs: [
        "Tracking every single packet in software at 100 Gbps overwhelms router memory. Sampling 1 in 1,000 or 1 in 10,000 packets still captures heavy-hitter flows accurately with negligible overhead.",
      ],
    },
  ],
  keywords: ["SNMP", "MIB", "OID", "NetFlow", "IPFIX", "gNMI", "streaming telemetry"],
  related: [
    { path: "/networking/netconf-and-yang", why: "Learn the YANG data models used by both NETCONF config and gNMI telemetry." },
    { path: "/networking/packet-capture-and-wireshark", why: "Compare summarized NetFlow records against full packet captures." },
    { path: "/networking/ports-and-sockets", why: "See how the 5-tuple defines individual TCP and UDP flows." },
  ],
};
