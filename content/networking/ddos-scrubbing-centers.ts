import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places: Record<string, Place> = {
  users: [-11, 1.5],
  botnet: [-11, 6.2],
  edge: [-3, 3.8],
  scrubber: [4.5, 1.2],
  origin: [11, 3.8],
};

function ddosScene({
  botPulse = false,
  scrubberTone = "base",
  scrubberDown = false,
  edgeTone = "base",
  originTone = "done",
  diverted = false,
  greActive = false,
  dirtyFlow = 1,
  props = [],
}: {
  botPulse?: boolean;
  scrubberTone?: Tone;
  scrubberDown?: boolean;
  edgeTone?: Tone;
  originTone?: Tone;
  diverted?: boolean;
  greActive?: boolean;
  dirtyFlow?: number;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "users", piece: "phone", place: places.users, name: "Clean Users (2G)", tone: "done" },
    { id: "botnet", piece: "phone", place: places.botnet, name: "Botnet (200G)", tone: "active", ...(botPulse ? { pulse: true } : {}) },
    { id: "edge", piece: "router", place: places.edge, name: "Transit Edge", tone: edgeTone },
    {
      id: "scrubber",
      piece: "gate",
      place: places.scrubber,
      name: scrubberDown ? "Scrubber (Down)" : "Scrubbing Center",
      tone: scrubberDown ? "muted" : scrubberTone,
      ...(scrubberDown ? { down: true } : {}),
    },
    { id: "origin", piece: "server", place: places.origin, name: "Origin 198.51.100.10", tone: originTone },
  ];
  const links: LinkSpec[] = [
    ["users", "edge", { tone: "done", flow: 1 }],
    ["botnet", "edge", { tone: "active", flow: dirtyFlow }],
    ["edge", "scrubber", { tone: !scrubberDown && diverted ? "active" : "muted", flow: !scrubberDown && diverted ? 1.5 : 0 }],
    ["edge", "origin", { tone: diverted && !scrubberDown ? "muted" : "active", flow: diverted && !scrubberDown ? 0 : 1.5 }],
    ["scrubber", "origin", { dashed: true, tone: greActive && !scrubberDown ? "done" : "muted", flow: greActive && !scrubberDown ? 1 : 0 }],
  ];
  return topology(nodes, links, props);
}

function telemetryTable(rows: { id: string; cells: string[]; tone?: Tone }[]) {
  return ruleTable("ddos", [-2.5, 11.5], [
    { id: "hdr", cells: ["Mechanism", "Trigger / Scope", "Action", "Outcome"], tone: "muted" },
    ...rows,
  ]);
}

const steps: Step[] = [
  {
    title: "A 200 Gbps flood saturates the origin",
    text: "Legitimate users send 2 Gbps to 198.51.100.10, while a botnet unleashes 200 Gbps of UDP floods. The origin's 10G uplink fills immediately and real requests time out.",
    scene: ddosScene({
      botPulse: true,
      edgeTone: "active",
      originTone: "active",
      props: [
        packetAt("flood", "origin", "edge", leftOf(places.origin), "202 Gbps flood!", { tone: "active" }),
      ],
    }),
    counters: counters({ "Clean traffic": "2 Gbps", "Attack flood": "200 Gbps", "Origin link": "10G (Full)" }),
  },
  {
    title: "Spot the attack via NetFlow telemetry",
    text: "Edge routers sample 1-in-1000 packets and export NetFlow/sFlow records to a collector. Within seconds, telemetry flags an anomaly targeting 198.51.100.10/32 on UDP port 53.",
    scene: ddosScene({
      botPulse: true,
      edgeTone: "active",
      props: telemetryTable([
        { id: "nf", cells: ["NetFlow", "198.51.100.10 UDP/53", "Alert > 50G", "Attack spotted"], tone: "active" },
      ]),
    }),
    counters: counters({ Sampling: "1:1000 NetFlow", "Top target": "198.51.100.10", Vector: "UDP/53 amp" }),
    lines: [0, 1],
  },
  {
    title: "BGP diverts the victim prefix to scrubber",
    text: "The controller injects a BGP route announcing 198.51.100.0/24 from the scrubbing center. Global transit routers steer both the 200G flood and 2G clean traffic into the scrubber.",
    callout: { kind: "idea", text: "On the public internet, /24 is the longest IPv4 prefix peers accept; /32 diversion only works inside your own ISP." },
    scene: ddosScene({
      botPulse: true,
      diverted: true,
      scrubberTone: "active",
      originTone: "base",
      props: [
        packetAt("div", "scrubber", "edge", leftOf(places.scrubber), "202G diverted", { tone: "active" }),
      ],
    }),
    counters: counters({ "BGP Route": "via Scrubber", "Origin load": "0 Gbps" }),
    lines: [3],
  },
  {
    title: "Scrubber strips dirty from clean packets",
    text: "Multi-terabit scrubbing ASICs run SYN cookies, UDP payload signatures, and per-IP rate limits. The 200 Gbps botnet flood is dropped while 2 Gbps of clean requests survive.",
    scene: ddosScene({
      diverted: true,
      scrubberTone: "done",
      originTone: "base",
      props: [
        packetAt("clean", "scrubber", "edge", leftOf(places.scrubber), "Drop 200G / Keep 2G", { tone: "done" }),
        ...telemetryTable([
          { id: "sc", cells: ["Scrubber", "DPI + SYN cookie", "Drop 200G", "2G clean left"], tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Dropped at scrubber": "200 Gbps", Passed: "2 Gbps" }),
    lines: [4],
  },
  {
    title: "Clean traffic returns over a GRE tunnel",
    text: "How does clean traffic reach the origin without looping back via the diverted BGP route? The scrubber wraps clean packets in a GRE tunnel addressed to the origin's un-diverted underlay IP.",
    scene: ddosScene({
      diverted: true,
      greActive: true,
      scrubberTone: "done",
      originTone: "done",
      props: [
        packetAt("gre-p", "origin", "scrubber", leftOf(places.origin), "GRE: 2G clean", { tone: "done" }),
      ],
    }),
    counters: counters({ Delivery: "GRE tunnel", "Origin load": "2 Gbps (Safe)" }),
    lines: [5],
  },
  {
    title: "BGP Flowspec drops simple floods at edge",
    text: "For obvious L3/L4 floods like NTP port 123 amplification, BGP Flowspec (RFC 8955) pushes match-action rules directly to edge routers—dropping attack traffic before it even reaches the scrubber.",
    scene: ddosScene({
      botPulse: true,
      edgeTone: "done",
      originTone: "done",
      props: [
        packetAt("fs-drop", "edge", "botnet", leftOf(places.edge), "Flowspec DROP", { lost: true }),
        packetAt("fs-ok", "origin", "edge", leftOf(places.origin), "2G clean", { tone: "done" }),
        ...telemetryTable([
          { id: "fs", cells: ["Flowspec", "dst .10, udp/123", "rate 0 (drop)", "Stopped at edge"], tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Rule: "dst .10 udp/123 -> drop", "Scrubber needed": "No" }),
    lines: [2],
  },
  {
    title: "Watch out for asymmetric routing & uRPF",
    text: "Origin replies often leave directly over the origin's ISP rather than through GRE—asymmetric routing. Strict uRPF at the ISP or stateful firewalls will drop replies unless configured for asymmetry.",
    callout: { kind: "watch-out", text: "Always verify loose vs strict uRPF and keep GRE MSS around 1436 bytes to prevent fragmentation." },
    scene: ddosScene({
      diverted: true,
      greActive: true,
      scrubberTone: "done",
      originTone: "done",
      props: [
        packetAt("in-gre", "origin", "scrubber", leftOf(places.origin), "Inbound: GRE", { tone: "done" }),
        packetAt("out-dir", "edge", "origin", rightOf(places.edge), "Reply: direct", { tone: "base" }),
      ],
    }),
    counters: counters({ Inbound: "GRE tunnel", Outbound: "Direct ISP (Asymmetric)" }),
  },
  {
    title: "RTBH blackholing is the emergency brake",
    text: "If a 1 Tbps flood overwhelms scrubbing capacity, the operator tags 198.51.100.10/32 with BGP community 65535:666 (RTBH). Upstreams route it to Null0—taking the IP offline to save the rest of the network.",
    callout: { kind: "cost", text: "RTBH protects neighboring customers from collateral outage, at the cost of 100% downtime for the targeted IP." },
    scene: ddosScene({
      botPulse: true,
      edgeTone: "active",
      originTone: "muted",
      props: [
        packetAt("rtbh", "edge", "botnet", leftOf(places.edge), "Null0 (65535:666)", { lost: true }),
        ...telemetryTable([
          { id: "bh", cells: ["RTBH", "198.51.100.10/32", "comm 65535:666", "Null0 blackhole"], tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Community: "65535:666", "Target IP": "Offline (Null0)" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "NetFlow spots DDoS floods, BGP diverts the victim prefix to a scrubbing center (or Flowspec blocks L3/L4 floods at the edge), and GRE returns clean traffic. Use Live to toggle the scrubber.",
    scene: ddosScene({
      diverted: true,
      greActive: true,
      scrubberTone: "done",
      originTone: "done",
      props: [
        packetAt("fin", "origin", "scrubber", leftOf(places.origin), "2G clean", { tone: "done" }),
      ],
    }),
  },
];

export const build: BuildSteps = ({ attackGbps, mode }) => {
  const gbps = readNumber(attackGbps, "Attack volume (Gbps)", 20, 1200);
  if (typeof gbps === "string") return { error: gbps };
  const cleanMode = mode.trim().toLowerCase();
  if (cleanMode !== "scrub" && cleanMode !== "flowspec" && cleanMode !== "rtbh") {
    return { error: "Mode must be scrub, flowspec, or rtbh." };
  }

  if (cleanMode === "flowspec") {
    return {
      steps: [
        {
          title: `${gbps} Gbps UDP flood hits edge`,
          text: `NetFlow sees ${gbps} Gbps of malformed UDP amplification hitting 198.51.100.10 alongside 2 Gbps of valid user traffic.`,
          scene: ddosScene({ botPulse: true, edgeTone: "active" }),
          counters: counters({ Attack: `${gbps} Gbps`, Clean: "2 Gbps" }),
          lines: [0, 1],
        },
        {
          title: "Flowspec filters at the border edge",
          text: `BGP Flowspec installs a match-action rule at edge routers, dropping all ${gbps} Gbps in hardware without needing GRE diversion.`,
          scene: ddosScene({
            edgeTone: "done",
            originTone: "done",
            props: [
              packetAt("fs1", "edge", "botnet", leftOf(places.edge), `Drop ${gbps}G`, { lost: true }),
              packetAt("fs2", "origin", "edge", leftOf(places.origin), "2G clean", { tone: "done" }),
            ],
          }),
          counters: counters({ Action: "Flowspec Drop", "Origin load": "2 Gbps" }),
          lines: [2],
        },
      ],
    };
  }

  if (cleanMode === "rtbh") {
    return {
      steps: [
        {
          title: `${gbps} Gbps threatens transit links`,
          text: `A massive ${gbps} Gbps flood exceeds scrubbing capacity. Neighboring services on the same 100G edge start dropping packets.`,
          scene: ddosScene({ botPulse: true, edgeTone: "active", originTone: "active" }),
          counters: counters({ Attack: `${gbps} Gbps`, Risk: "Collateral outage" }),
          lines: [0, 1],
        },
        {
          title: "RTBH (65535:666) blackholes /32",
          text: `Upstream peers honor BGP community 65535:666 and drop all ${gbps + 2} Gbps to Null0. Neighbors recover while the target /32 goes dark.`,
          scene: ddosScene({
            edgeTone: "done",
            originTone: "muted",
            props: [packetAt("bh1", "edge", "botnet", leftOf(places.edge), "Null0 Drop", { lost: true })],
          }),
          counters: counters({ Action: "RTBH Null0", "Origin load": "0 Gbps (Dark)" }),
          lines: [6],
        },
      ],
    };
  }

  return {
    steps: [
      {
        title: `BGP diverts ${gbps} Gbps to scrubber`,
        text: `NetFlow detects ${gbps} Gbps hitting 198.51.100.10. BGP announces the /24 from the scrubbing center so all traffic reroutes there.`,
        scene: ddosScene({
          botPulse: true,
          diverted: true,
          scrubberTone: "active",
          originTone: "base",
          props: [packetAt("d1", "scrubber", "edge", leftOf(places.scrubber), `${gbps + 2}G -> Scrubber`, { tone: "active" })],
        }),
        counters: counters({ Diverted: `${gbps + 2} Gbps`, Path: "BGP -> Scrubber" }),
        lines: [0, 1, 3],
      },
      {
        title: "Clean 2 Gbps returns via GRE",
        text: `The scrubber drops ${gbps} Gbps of botnet traffic and encapsulates the remaining 2 Gbps of clean requests over GRE back to the origin.`,
        scene: ddosScene({
          diverted: true,
          greActive: true,
          scrubberTone: "done",
          originTone: "done",
          props: [packetAt("g1", "origin", "scrubber", leftOf(places.origin), "GRE: 2G clean", { tone: "done" })],
        }),
        counters: counters({ Scrubbed: `${gbps} Gbps`, Delivered: "2 Gbps via GRE" }),
        lines: [4, 5],
      },
    ],
  };
};

type ScrubState = { scrubbedGbps: number; leakedGbps: number };

export const live: Live<ScrubState> = {
  machines: [{ id: "scrubber", name: "Scrubbing Center" }],
  every: 1.5,
  start: { scrubbedGbps: 200, leakedGbps: 0 },
  next: (state, [scrubberUp]) =>
    scrubberUp
      ? { scrubbedGbps: state.scrubbedGbps + 200, leakedGbps: state.leakedGbps }
      : { scrubbedGbps: state.scrubbedGbps, leakedGbps: state.leakedGbps + 200 },
  show: (state, [scrubberUp]) => {
    if (!scrubberUp) {
      return {
        title: "Scrubber down: flood hits origin directly",
        text: "With the scrubbing center offline, BGP withdraws the diversion route. All 202 Gbps smash directly into the origin's 10G port.",
        scene: ddosScene({
          botPulse: true,
          scrubberDown: true,
          edgeTone: "active",
          originTone: "active",
          props: [packetAt("hit", "origin", "edge", leftOf(places.origin), "202G overload!", { tone: "active" })],
        }),
        counters: counters({ Scrubber: "Offline", "Origin load": "202 Gbps", "Total leaked": `${state.leakedGbps} Gb` }),
        lines: [6],
      };
    }
    return {
      title: "BGP diversion + GRE keeps origin clean",
      text: "The scrubbing center absorbs 200 Gbps of DDoS traffic and tunnels 2 Gbps of clean requests over GRE to the origin.",
      scene: ddosScene({
        diverted: true,
        greActive: true,
        scrubberTone: "done",
        originTone: "done",
        props: [packetAt("ok", "origin", "scrubber", leftOf(places.origin), "2G clean (GRE)", { tone: "done" })],
      }),
      counters: counters({ Scrubber: "Active", "Origin load": "2 Gbps", "Total scrubbed": `${state.scrubbedGbps} Gb` }),
      lines: [3, 4, 5],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ddos-scrubbing-centers",
  title: "DDoS BGP Flowspec & Scrubbing",
  seoTitle: "DDoS Mitigation: BGP Diversion, Flowspec & GRE Scrubbing",
  description:
    "Watch how BGP /32 diversion and Flowspec steer volumetric DDoS floods to a scrubbing center, filter attack traffic, and return clean packets via GRE.",
  intro:
    "When a volumetric DDoS flood exceeds your edge bandwidth, local firewalls cannot save an already saturated uplink. Operators use BGP diversion and Flowspec to pull attack traffic into high-capacity scrubbing centers (or drop it at the transit border) and return clean packets over GRE.",
  code: [
    "monitor NetFlow/sFlow telemetry at edge",
    "if pps > threshold for victim_prefix:",
    "  if L3/L4 signature fits: push Flowspec",
    "  else: BGP announce prefix from scrubber",
    "  drop attack flows in scrubbing pipeline",
    "  encapsulate clean traffic in GRE -> origin",
    "  if capacity exceeded: trigger RTBH (:666)",
  ],
  steps,
  live: true,
  input: [
    { name: "attackGbps", label: "Attack flood (20 to 1200 Gbps)", value: "200" },
    { name: "mode", label: "Mitigation: scrub, flowspec, or rtbh", value: "scrub" },
  ],
  questions: [
    {
      after: "Clean traffic returns over a GRE tunnel",
      ask: "Why does the scrubbing center send clean packets back inside a GRE tunnel instead of plain IP routing?",
      options: [
        "Plain IP routing toward the victim prefix would loop straight back into the scrubber",
        "GRE encrypts traffic with TLS 1.3 automatically",
        "Routers cannot forward TCP without GRE",
      ],
      answer: 0,
      why: "Because BGP still steers the victim's public prefix to the scrubber, GRE hides the victim IP inside an outer header addressed to the origin's un-diverted underlay IP.",
    },
    {
      after: "BGP Flowspec drops simple floods at edge",
      ask: "When is BGP Flowspec preferred over full BGP diversion to a scrubbing center?",
      options: [
        "When a simple L3/L4 signature (like UDP/123) can be dropped in edge router TCAM",
        "When you need deep TLS application inspection",
        "When the origin server is physically unplugged",
      ],
      answer: 0,
      why: "Flowspec drops obvious volumetric L3/L4 patterns directly at border routers without rerouting traffic through a scrubber.",
    },
    {
      after: "RTBH blackholing is the emergency brake",
      ask: "What happens when an ISP activates Remotely Triggered Black Hole (RTBH) on 198.51.100.10/32?",
      options: [
        "Only attack packets are dropped while clean users stay online",
        "Both attack and legitimate traffic to that /32 are dropped at upstream routers",
        "Packets are automatically compressed by 50%",
      ],
      answer: 1,
      why: "RTBH routes the targeted /32 to Null0 upstream, sacrificing reachability for that single IP to save the wider network.",
    },
  ],
  notes: [
    {
      title: "Why /24 is the global BGP diversion unit",
      paragraphs: [
        "Most DFZ (Default-Free Zone) networks filter announcements longer than /24 in IPv4 (and /48 in IPv6). Even if only one IP (.10) is attacked, global BGP scrubbing must divert its covering /24—unless your transit provider supports internal /32 RTBH or Flowspec.",
      ],
    },
    {
      title: "On-demand vs always-on scrubbing",
      list: [
        "On-demand: BGP announcement activates only when NetFlow detects an attack; adds 10–60s BGP convergence delay.",
        "Always-on: traffic routes permanently through the scrubber for zero-second mitigation, at higher baseline latency and cost.",
      ],
    },
    {
      title: "BGP Flowspec safety rules",
      paragraphs: [
        "RFC 8955 requires a validation check: a router only accepts a Flowspec rule for a prefix if the announcing peer is also the best-path BGP origin for that prefix. Otherwise any peer could blackhole another customer's ports.",
      ],
    },
  ],
  keywords: ["DDoS mitigation", "scrubbing center", "BGP Flowspec", "GRE tunnel", "RTBH", "NetFlow", "anycast scrubbing"],
  related: [
    { path: "/networking/tunnels-and-gre", why: "See how GRE outer headers carry inner packets across routed paths." },
    { path: "/networking/bgp-autonomous-systems", why: "Review how BGP announcements steer global internet traffic." },
    { path: "/networking/anycast-routing", why: "Learn how Anycast spreads scrubbing PoPs across multiple regions." },
  ],
};
