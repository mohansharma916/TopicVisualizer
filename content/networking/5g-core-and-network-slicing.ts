import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  car: [-10, 1],
  phone: [-10, 5],
  iot: [-10, 9],
  gnb: [-3.5, 5],
  amf: [2.5, 0],
  upf: [2.5, 5],
  mec: [10, 1],
  cdn: [10, 5],
  cloud: [10, 9],
};

type DrawOpts = {
  sliced?: boolean;
  edgeUpf?: boolean;
  carTone?: Tone;
  phoneTone?: Tone;
  iotTone?: Tone;
  gnbTone?: Tone;
  upfTone?: Tone;
  pulse?: ("gnb" | "upf" | "phone")[];
  packets?: Entity[];
  extra?: Entity[];
};

function draw({
  sliced = true,
  edgeUpf = true,
  carTone = "done",
  phoneTone = "done",
  iotTone = "done",
  gnbTone,
  upfTone,
  pulse = [],
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "car", piece: "phone", place: PLACES.car, name: "Robo-Car (URLLC)", tone: carTone },
    { id: "phone", piece: "phone", place: PLACES.phone, name: "4K Stream (eMBB)", tone: phoneTone, pulse: pulse.includes("phone") },
    { id: "iot", piece: "phone", place: PLACES.iot, name: "Smart Meter (mMTC)", tone: iotTone },
    { id: "gnb", piece: "router", place: PLACES.gnb, name: "gNodeB 5G RAN", tone: gnbTone, pulse: pulse.includes("gnb") },
    { id: "amf", piece: "balancer", place: PLACES.amf, name: "AMF/SMF Control", tone: sliced ? "done" : "muted" },
    {
      id: "upf",
      piece: "gate",
      place: PLACES.upf,
      name: edgeUpf ? "Edge UPF (Data)" : "Central UPF (Far)",
      tone: upfTone ?? (edgeUpf ? "done" : "active"),
      pulse: pulse.includes("upf"),
    },
    { id: "mec", piece: "server", place: PLACES.mec, name: "URLLC MEC (1ms)", tone: carTone },
    { id: "cdn", piece: "server", place: PLACES.cdn, name: "eMBB Media CDN", tone: phoneTone },
    { id: "cloud", piece: "database", place: PLACES.cloud, name: "mMTC IoT Cloud", tone: iotTone },
  ];

  const links: LinkSpec[] = [
    ["car", "gnb", { tone: carTone, flow: 1 }],
    ["phone", "gnb", { tone: phoneTone, flow: phoneTone === "active" ? 1.8 : 1 }],
    ["iot", "gnb", { tone: iotTone, flow: 0.4 }],
    ["gnb", "amf", { dashed: true, tone: sliced ? "done" : "muted" }],
    ["amf", "upf", { dashed: true, tone: sliced ? "done" : "muted" }],
    ["gnb", "upf", { tone: sliced ? "done" : "active", flow: 1.3 }],
    ["upf", "mec", { tone: carTone, flow: 1 }],
    ["upf", "cdn", { tone: phoneTone, flow: phoneTone === "active" ? 1.8 : 1 }],
    ["upf", "cloud", { tone: iotTone, flow: 0.4 }],
  ];

  return topology(nodes, links, [...packets, ...extra]);
}

const sliceTable = (embbStatus = "10 Gbps", urllcStatus = "< 2 ms OK", embbTone: Tone = "done", urllcTone: Tone = "done") =>
  ruleTable("slices", [-4.5, 11.5], [
    { id: "hdr", cells: ["Slice (S-NSSAI)", "SST", "Target SLA", "Live State"], tone: "muted" },
    { id: "s1", cells: ["URLLC (Car)", "SST=2", "< 5 ms, 99.999%", urllcStatus], tone: urllcTone },
    { id: "s2", cells: ["eMBB (4K)", "SST=1", "High Gbps", embbStatus], tone: embbTone },
    { id: "s3", cells: ["mMTC (IoT)", "SST=3", "1M devs/km2", "Low rate OK"], tone: "done" },
  ]);

const steps: Step[] = [
  {
    title: "One shared pipe breaks opposing 5G goals",
    text: "An autonomous car needs 1 ms brake telemetry, a phone pulls 100 Mbps 4K video, and a smart meter sends 20 bytes hourly. Sharing one best-effort queue lets video bursts starve braking packets.",
    scene: draw({
      sliced: false,
      carTone: "active",
      phoneTone: "active",
      iotTone: "base",
      upfTone: "active",
      pulse: ["upf"],
      packets: [
        packetAt("q1", "upf", "gnb", leftOf(PLACES.upf), "4K + Brake?", { tone: "active" }),
      ],
    }),
    counters: counters({ Queue: "Single shared", "Brake jitter": "48 ms!" }),
  },
  {
    title: "SBA separates AMF control from UPF data",
    text: "The 5G Core uses Service-Based Architecture (HTTP/2 APIs). Control functions (AMF/SMF) authenticate devices and assign Slice IDs (S-NSSAI), while user packets flow strictly through the fast UPF data plane.",
    callout: { kind: "idea", text: "CUPS (Control/User Plane Separation) lets operators place UPFs near towers while keeping control central." },
    scene: draw({
      packets: [
        packetAt("ctrl", "amf", "gnb", leftOf(PLACES.amf), "S-NSSAI", { tone: "done" }),
        packetAt("data", "upf", "gnb", leftOf(PLACES.upf), "User Data", { tone: "done" }),
      ],
    }),
    counters: counters({ "Control plane": "AMF / SMF", "Data plane": "UPF (N3/N6)" }),
    lines: [0, 1],
  },
  {
    title: "gNodeB allocates radio PRBs per slice",
    text: "At the 5G gNodeB antenna, the scheduler divides air time and spectrum into Physical Resource Blocks (PRBs). The car gets guaranteed mini-slots so it never waits behind 4K frame buffers.",
    scene: draw({
      gnbTone: "done",
      packets: [
        packetAt("r1", "gnb", "car", leftOf(PLACES.gnb, 0), "PRB:URLLC", { tone: "done" }),
        packetAt("r2", "gnb", "phone", leftOf(PLACES.gnb, 1), "PRB:eMBB", { tone: "done" }),
      ],
    }),
    counters: counters({ RAN: "gNodeB", "URLLC TTI": "0.25 ms mini-slot" }),
    lines: [2],
  },
  {
    title: "GTP-U tunnels carry Slice ID to the UPF",
    text: "Over the N3 fiber backhaul, gNodeB wraps each packet in a GTP-U tunnel carrying a Tunnel Endpoint ID (TEID) and QoS Flow ID (QFI). The UPF inspects TEID/QFI without deep parsing.",
    scene: draw({
      packets: [
        packetAt("gtp", "upf", "gnb", leftOf(PLACES.upf), "GTP-U QFI", { tone: "done" }),
      ],
      extra: sliceTable(),
    }),
    counters: counters({ Interface: "N3 (GTP-U)", Tags: "TEID + QFI" }),
    lines: [3],
  },
  {
    title: "End-to-end slices split at the UPF",
    text: "From one physical gNodeB, UPF routes three logical networks: SST=2 URLLC exits locally to MEC (1 ms), SST=1 eMBB heads to the Media CDN, and SST=3 mMTC feeds the IoT cloud.",
    callout: { kind: "idea", text: "One physical 5G network acts as three isolated virtual networks with distinct SLAs." },
    scene: draw({
      packets: [
        packetAt("u1", "mec", "upf", leftOf(PLACES.mec), "1 ms", { tone: "done" }),
        packetAt("u2", "cdn", "upf", leftOf(PLACES.cdn), "10 Gbps", { tone: "done" }),
        packetAt("u3", "cloud", "upf", leftOf(PLACES.cloud), "20B IoT", { tone: "done" }),
      ],
      extra: sliceTable(),
    }),
    counters: counters({ Slices: "URLLC, eMBB, mMTC", Isolation: "RAN + Core" }),
    lines: [4],
  },
  {
    title: "Central UPF hairpin breaks URLLC latency",
    text: "If operators place the UPF in a distant central city 600 km away, every packet hairpins through national fiber (+32 ms RTT). Local metro-edge UPF breakout is mandatory for < 5 ms URLLC.",
    callout: { kind: "watch-out", text: "Radio speed means nothing if backhaul hairpins add 30 ms to a centralized UPF." },
    scene: draw({
      edgeUpf: false,
      carTone: "active",
      upfTone: "active",
      pulse: ["upf"],
      packets: [
        packetAt("far", "mec", "upf", leftOf(PLACES.mec), "34 ms!", { tone: "active" }),
      ],
      extra: sliceTable("10 Gbps", "34 ms (BREACH)", "done", "active"),
    }),
    counters: counters({ "UPF location": "Central (far)", "URLLC RTT": "34 ms" }),
    lines: [5],
  },
  {
    title: "Congestion isolation protects critical slices",
    text: "A stadium crowd saturates the eMBB 4K video slice to 100%, triggering packet drops on SST=1. Because PRBs and UPF queues are partitioned, the autonomous car slice stays steady at 1.4 ms.",
    callout: { kind: "cost", text: "Hard PRB reservation guarantees URLLC, though unused reserved spectrum sits idle." },
    scene: draw({
      phoneTone: "active",
      carTone: "done",
      pulse: ["phone"],
      packets: [
        packetAt("drop", "cdn", "upf", leftOf(PLACES.cdn), "eMBB full", { tone: "active", lost: true }),
        packetAt("safe", "mec", "upf", leftOf(PLACES.mec), "1.4 ms OK", { tone: "done" }),
      ],
      extra: sliceTable("Congested (100%)", "1.4 ms OK", "active", "done"),
    }),
    counters: counters({ "eMBB slice": "100% saturated", "URLLC slice": "1.4 ms (safe)" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "5G separates AMF/SMF control from programmable UPF data planes and carves RAN spectrum plus GTP-U core tunnels into isolated S-NSSAI slices so latency-critical cars, fast video, and tiny IoT share one network safely.",
    scene: draw({
      packets: [
        packetAt("f1", "mec", "upf", leftOf(PLACES.mec), "URLLC", { tone: "done" }),
        packetAt("f2", "cdn", "upf", leftOf(PLACES.cdn), "eMBB", { tone: "done" }),
        packetAt("f3", "cloud", "upf", leftOf(PLACES.cloud), "mMTC", { tone: "done" }),
      ],
      extra: sliceTable(),
    }),
    counters: counters({ "5G slices": 3, "S-NSSAI": "SST + SD" }),
  },
];

export const build: BuildSteps = (values) => {
  const embbLoad = readNumber(values.embbLoad, "eMBB 4K load (%)", 10, 100);
  if (typeof embbLoad === "string") return { error: embbLoad };
  const budget = readNumber(values.urllcMaxMs, "URLLC latency budget (ms)", 1, 50);
  if (typeof budget === "string") return { error: budget };

  const centralRtt = 32;
  const edgeRtt = 2;
  const centralOk = centralRtt <= budget;
  const edgeOk = edgeRtt <= budget;
  const embbHot = embbLoad >= 85;

  return {
    steps: [
      {
        title: `eMBB runs at ${embbLoad}% while URLLC demands <= ${budget} ms`,
        text: `4K video fills ${embbLoad}% of the eMBB slice, while the autonomous car requires <= ${budget} ms RTT. Dedicated PRBs isolate the car from video bursts.`,
        scene: draw({
          phoneTone: embbHot ? "active" : "done",
          pulse: embbHot ? ["phone"] : [],
          packets: [
            packetAt("b-car", "gnb", "car", rightOf(PLACES.car), "URLLC", { tone: "done" }),
            packetAt("b-vid", "gnb", "phone", rightOf(PLACES.phone), `${embbLoad}% load`, { tone: embbHot ? "active" : "done" }),
          ],
          extra: sliceTable(`${embbLoad}% load`, `Target <= ${budget} ms`, embbHot ? "active" : "done", "done"),
        }),
        counters: counters({ "eMBB load": `${embbLoad}%`, "URLLC target": `<= ${budget} ms` }),
        lines: [2, 6],
      },
      {
        title: edgeOk ? "Edge UPF meets budget; Central UPF misses" : "Budget tighter than edge UPF floor",
        text: centralOk
          ? `Even a central UPF (${centralRtt} ms) fits <= ${budget} ms, while edge UPF hits ${edgeRtt} ms. Slice isolation keeps eMBB load at ${embbLoad}% from impacting URLLC.`
          : edgeOk
            ? `A central UPF adds ${centralRtt} ms (breaching <= ${budget} ms), whereas metro-edge UPF breakout delivers ${edgeRtt} ms regardless of ${embbLoad}% eMBB load.`
            : `Both central (${centralRtt} ms) and standard edge UPF (${edgeRtt} ms) exceed a ${budget} ms target—on-tower MEC is required.`,
        scene: draw({
          edgeUpf: true,
          carTone: edgeOk ? "done" : "active",
          phoneTone: embbHot ? "active" : "done",
          packets: [
            packetAt("b-mec", "mec", "upf", leftOf(PLACES.mec), `${edgeRtt} ms`, { tone: edgeOk ? "done" : "active" }),
          ],
          extra: sliceTable(`${embbLoad}% load`, `${edgeRtt} ms (vs ${centralRtt} ms central)`, embbHot ? "active" : "done", edgeOk ? "done" : "active"),
        }),
        counters: counters({ "Edge UPF": `${edgeRtt} ms`, "Central UPF": `${centralRtt} ms` }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "5g-core-and-network-slicing",
  title: "5G Radio RAN, UPF & Network Slicing",
  seoTitle: "5G Core, gNodeB RAN, UPF & Network Slicing Explained",
  description:
    "Trace how 5G gNodeB radios and UPF data planes carve URLLC, eMBB, and mMTC network slices over shared spectrum.",
  intro:
    "5G replaces one-size-fits-all cellular pipes with end-to-end network slicing. By pairing radio resource scheduling at the gNodeB with programmable User Plane Functions (UPFs), one physical 5G network delivers ultra-low-latency control, multi-gigabit video, and massive IoT simultaneously.",
  code: [
    "UE registers with AMF; requests S-NSSAI",
    "SMF picks slice UPF (CUPS separation)",
    "gNodeB reserves radio PRBs per slice",
    "encapsulate N3 packets in GTP-U + QFI",
    "UPF steers SST=2->MEC, SST=1->CDN, SST=3->IoT",
    "place UPF at metro edge to hit < 5ms RTT",
    "isolate queues so eMBB surge spares URLLC",
  ],
  steps,
  input: [
    { name: "embbLoad", label: "eMBB 4K video load % (10-100)", value: "95" },
    { name: "urllcMaxMs", label: "URLLC max latency in ms (1-50)", value: "5" },
  ],
  questions: [
    {
      after: "SBA separates AMF control from UPF data",
      ask: "Why does the 5G Core separate AMF/SMF control functions from the UPF data plane?",
      options: [
        "So UPFs can sit close to cell towers for low latency while control stays centralized",
        "Because 5G phones cannot send IP packets without HTTP/2 headers",
        "To disable encryption on the N3 fiber link",
      ],
      answer: 0,
      why: "Control/User Plane Separation (CUPS) allows lightweight UPFs at metro edges while keeping subscriber policy centralized.",
    },
    {
      after: "Central UPF hairpin breaks URLLC latency",
      ask: "Why does a centralized UPF fail a 5 ms URLLC latency SLA even with a 0.25 ms 5G radio link?",
      options: [
        "gNodeB drops all URLLC frames above 1 Mbps",
        "Backhaul fiber distance to a distant core adds tens of milliseconds of propagation delay",
        "GTP-U headers require manual DNS lookups per packet",
      ],
      answer: 1,
      why: "Speed-of-light fiber propagation across hundreds of kilometers easily adds 20-40 ms RTT, requiring local edge UPF breakout.",
    },
  ],
  notes: [
    {
      title: "The three standard 5G Slice Service Types (SST)",
      list: [
        "SST 1 — eMBB (Enhanced Mobile Broadband): high throughput for 4K video, AR/VR, and fixed wireless.",
        "SST 2 — URLLC (Ultra-Reliable Low-Latency): < 5 ms RTT and 99.999% reliability for robotics, vehicles, and tele-surgery.",
        "SST 3 — mMTC (Massive Machine-Type Communications): millions of low-power IoT meters per square kilometer.",
      ],
    },
    {
      title: "S-NSSAI anatomy",
      paragraphs: [
        "Each slice is identified by S-NSSAI: an 8-bit Slice/Service Type (SST) plus an optional 24-bit Slice Differentiator (SD) so multiple tenants—say two factories or automakers—can each run private URLLC slices.",
      ],
    },
    {
      title: "True slicing vs QoS",
      paragraphs: [
        "Classic QoS only reorders packets inside a shared tunnel. End-to-end 5G network slicing spans radio PRB scheduling, transport VLAN/SRv6 paths, dedicated SMF/UPF instances, and local MEC breakout.",
      ],
    },
  ],
  keywords: ["5g core", "network slicing", "gnodeb", "upf", "urllc", "embb", "mmtc", "s-nssai"],
  related: [
    { path: "/networking/qos-and-dscp", why: "Packet-level queue prioritization compared with end-to-end slicing." },
    { path: "/networking/tunnels-and-gre", why: "How encapsulation tunnels like GTP-U isolate tenant traffic." },
    { path: "/networking/sd-wan-architecture", why: "Application-aware steering across edge WAN links." },
  ],
};
