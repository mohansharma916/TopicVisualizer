import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { packetAt, ruleTable, topology, type LinkSpec, type NodeSpec } from "../networking";

const NODES: NodeSpec[] = [
  { id: "pse", piece: "router", place: [-3, 4], name: "PoE Switch (PSE)" },
  { id: "ap", piece: "balancer", place: [5.5, 1], name: "Wi-Fi AP (PD)" },
  { id: "phone", piece: "phone", place: [5.5, 4.5], name: "IP Phone (PD)" },
  { id: "cam", piece: "cache", place: [5.5, 8], name: "PTZ Cam (PD)" },
];

const LINKS: LinkSpec[] = [
  ["pse", "ap"],
  ["pse", "phone"],
  ["pse", "cam"],
];

const classesTable = (highlight?: number) =>
  ruleTable("poe", [-4.2, 11.5], [
    { id: "h", cells: ["Standard", "PSE Output", "PD Max", "Pairs"] },
    { id: "af", cells: ["802.3af (PoE)", "15.4 W", "12.95 W", "2 pairs"], tone: highlight === 1 ? "done" : undefined },
    { id: "at", cells: ["802.3at (PoE+)", "30.0 W", "25.5 W", "2 pairs"], tone: highlight === 2 ? "done" : undefined },
    { id: "bt", cells: ["802.3bt (PoE++)", "60–90 W", "51–71 W", "4 pairs"], tone: highlight === 3 ? "active" : undefined },
  ]);

const steps: Step[] = [
  {
    title: "Two cables for every ceiling device",
    text: "Wi-Fi access points, ceiling security cameras, and desk IP phones live far from wall outlets. Running high-voltage AC power beside every Ethernet drop doubles installation cost.",
    scene: topology(
      NODES.map((n) => (n.id === "pse" ? n : { ...n, down: true, name: `${n.name} (No AC)` })),
      LINKS,
    ),
    counters: counters({ "Power cables": "Separate AC", Cost: "High" }),
  },
  {
    title: "Data and 48V DC share one Cat6 cable",
    text: "Power over Ethernet (IEEE 802.3af/at/bt) injects 48–57V DC phantom power onto the same twisted pairs carrying 1 Gbps Ethernet. Center-tapped transformers keep DC and AC data signals completely isolated.",
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      LINKS.map(([a, b]) => [a, b, { flow: 1.5, tone: "done", dashed: a === "pse" && b === "ap" }]),
    ),
    counters: counters({ Voltage: "48–57V DC", Data: "1 Gbps+", "Max reach": "100 m" }),
    lines: [0],
  },
  {
    title: "Step 1: Detection prevents frying laptops",
    text: "Before turning on 48V, the switch (PSE) sends a tiny harmless 2.8–10V probe looking for a 25 kΩ signature resistor. A regular laptop lacks that resistor, so the PSE keeps power off.",
    callout: { kind: "idea", text: "Signature detection makes PoE safe—plugging a non-PoE laptop into a live PoE port never damages its NIC." },
    scene: topology(
      [
        { id: "pse", piece: "router", place: [-3, 4], name: "PoE Switch (PSE)", tone: "base" },
        { id: "ap", piece: "balancer", place: [5.5, 1], name: "Wi-Fi AP (25 kΩ)", tone: "done" },
        { id: "laptop", piece: "server", place: [5.5, 7], name: "Laptop (No sig)", tone: "muted" },
      ],
      [
        ["pse", "ap", { flow: 0.8, tone: "done" }],
        ["pse", "laptop", { dashed: true, tone: "muted" }],
      ],
      [
        packetAt("sig1", "ap", "pse", [1.2, 2.4], "25kΩ OK", { tone: "done" }),
        packetAt("sig2", "laptop", "pse", [1.2, 5.5], "No 48V", { tone: "muted" }),
      ],
    ),
    counters: counters({ "Probe V": "2.8–10V", "Valid PD": "25 kΩ ± 5%" }),
    lines: [1, 2],
  },
  {
    title: "Step 2: Classification negotiates wattage",
    text: "Once 25 kΩ is found, the PSE raises voltage briefly (15.5–20.5V) and measures classification current to learn the Powered Device (PD) class: 15.4W (PoE), 30W (PoE+), or up to 90W (PoE++).",
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      LINKS.map(([a, b]) => [a, b, { flow: 1, tone: "done" }]),
      classesTable(2),
    ),
    counters: counters({ "Class 0/3": "15.4 W", "Class 4": "30.0 W", "Class 8": "90.0 W" }),
    lines: [3, 4],
  },
  {
    title: "Mode A vs Mode B twisted-pair wiring",
    text: "Over 100 Mbps Ethernet, Mode A sends DC on data pairs 1–2 / 3–6 while Mode B uses spare pairs 4–5 / 7–8. Gigabit PoE+ and 4-pair PoE++ (802.3bt) run power across all four pairs.",
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      [
        ["pse", "ap", { flow: 1.5, tone: "done" }],
        ["pse", "phone", { flow: 1, tone: "done" }],
        ["pse", "cam", { dashed: true, tone: "done", flow: 1.5 }],
      ],
      classesTable(3),
    ),
    counters: counters({ "Mode A": "Pairs 1-2, 3-6", "Mode B": "Pairs 4-5, 7-8", "802.3bt": "All 4 pairs" }),
    lines: [4],
  },
  {
    title: "Power budget policing on the PSE",
    text: "A 24-port PoE switch rarely has 24 × 30W = 720W of power supply; it might have a 370W budget. As each PD reserves wattage, the PSE denies power to any new device once the pool is full.",
    callout: { kind: "watch-out", text: "Always size PoE switches by total wattage budget, not just port count—especially with 60W PTZ cameras." },
    scene: topology(
      [
        { id: "pse", piece: "router", place: [-3, 4], name: "PSE (60W Budget)", tone: "active", pulse: true },
        { id: "ap", piece: "balancer", place: [5.5, 1], name: "AP (30W OK)", tone: "done" },
        { id: "phone", piece: "phone", place: [5.5, 4.5], name: "Phone (15W OK)", tone: "done" },
        { id: "cam", piece: "cache", place: [5.5, 8], name: "PTZ 30W (Denied!)", tone: "active", down: true },
      ],
      [
        ["pse", "ap", { flow: 1, tone: "done" }],
        ["pse", "phone", { flow: 1, tone: "done" }],
        ["pse", "cam", { dashed: true, tone: "active" }],
      ],
    ),
    counters: counters({ Budget: "60 W", Reserved: "45 W", "PTZ req": "30 W (Denied)" }),
    lines: [5],
  },
  {
    title: "Cable loss over 100 meters",
    text: "Thin 24 AWG copper wires have resistance (~12.5 Ω per pair at 100 m), turning current into heat (I²R loss). A PoE+ switch injects 30.0W, yet only 25.5W arrives at the device 100 meters away.",
    callout: { kind: "cost", text: "4.5W of PoE+ power (15%) dissipates as cable heat at 100m—use solid copper Cat6A, never CCA." },
    scene: topology(
      [
        { id: "pse", piece: "router", place: [-4, 4], name: "PSE Out: 30.0W", tone: "done" },
        { id: "ap", piece: "balancer", place: [5.5, 4], name: "PD In: 25.5W", tone: "active" },
      ],
      [["pse", "ap", { flow: 1.5, tone: "active" }]],
      [packetAt("loss", "ap", "pse", [0.8, 4], "-4.5W heat", { tone: "active" })],
    ),
    counters: counters({ "PSE output": "30.0 W", "Cable loss": "4.5 W", "PD receives": "25.5 W" }),
  },
  {
    title: "The whole idea",
    text: "A PoE switch (PSE) probes safely for a 25 kΩ signature before applying 48V DC over Ethernet twisted pairs. Classification reserves switch power budget, while copper resistance limits power delivered at 100 meters.",
    scene: topology(
      NODES.map((n) => ({ ...n, tone: "done" })),
      LINKS.map(([a, b]) => [a, b, { flow: 1.5, tone: "done" }]),
    ),
  },
];

export const build: BuildSteps = (values) => {
  const budget = readNumber(values.budget, "Switch PoE budget", 15, 740);
  if (typeof budget === "string") return { error: budget };
  const devices = readNumber(values.devices, "Camera count", 1, 6);
  if (typeof devices === "string") return { error: devices };

  const each = 15;
  const powered = Math.min(devices, Math.floor(budget / each));
  const used = powered * each;
  const allFit = powered === devices;

  const camNodes: NodeSpec[] = [
    { id: "pse", piece: "router", place: [-4, 4], name: `PSE (${used}/${budget}W)`, tone: allFit ? "done" : "active" },
    ...Array.from({ length: devices }, (_, i): NodeSpec => {
      const ok = i < powered;
      const yPos = 0.5 + i * 2.1;
      return {
        id: `cam${i}`,
        piece: "cache",
        place: [5.5, yPos],
        name: ok ? `Cam ${i + 1} (${each}W)` : `Cam ${i + 1} (Denied)`,
        tone: ok ? "done" : "active",
        down: !ok,
      };
    }),
  ];

  const camLinks: LinkSpec[] = Array.from({ length: devices }, (_, i) => [
    "pse",
    `cam${i}`,
    i < powered ? { flow: 1, tone: "done" } : { dashed: true, tone: "active" },
  ]);

  return {
    steps: [
      {
        title: `Detect 25 kΩ signatures on ${devices} port(s)`,
        text: `The PSE switch sends a low-voltage probe to all ${devices} connected cameras, verifying each 25 kΩ PD signature and Class 3 (${each}W) request.`,
        scene: topology(
          camNodes.map((n) => (n.id === "pse" ? { ...n, tone: "base" } : { ...n, tone: "base", down: false })),
          camLinks.map(([a, b]) => [a, b, { flow: 0.6, tone: "base" }]),
        ),
        counters: counters({ Budget: `${budget} W`, Requested: `${devices * each} W` }),
        lines: [1, 2, 3],
      },
      {
        title: allFit ? `All ${devices} cameras powered (${used}W)` : `Budget limit: ${powered} of ${devices} powered`,
        text: allFit
          ? `${used}W fits cleanly inside the ${budget}W switch budget, so all ${devices} cameras receive 48V DC plus Ethernet data.`
          : `After powering ${powered} camera(s) (${used}W), only ${budget - used}W remains. The PSE denies 48V power to the remaining ${devices - powered} camera(s).`,
        scene: topology(camNodes, camLinks),
        counters: counters({ Powered: `${powered} / ${devices}`, Used: `${used} W`, Remaining: `${budget - used} W` }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "poe-power-over-ethernet",
  title: "Power over Ethernet (PoE)",
  seoTitle: "Power over Ethernet (PoE): Detection, Classes & 48V",
  description:
    "Watch how a PoE switch safely detects a 25 kΩ PD signature, classifies wattage up to 90W, and sends 48V DC alongside data over Cat6.",
  intro:
    "Power over Ethernet (IEEE 802.3af/at/bt) carries both network data and 48–57V DC electrical power over one twisted-pair cable. Before applying high voltage, the switch performs a low-voltage signature check so non-PoE laptops stay safe.",
  code: [
    "on link_connect(port):",
    "  if probe_resistance(port) != 25_kOhm:",
    "    return DATA_ONLY  # protect non-PoE NIC",
    "  watts = read_pd_class(port)  # 15..90W",
    "  if budget_left >= watts:",
    "    budget_left -= watts; enable_48v(port)",
  ],
  steps,
  input: [
    { name: "budget", label: "Switch PoE budget (W)", value: "65" },
    { name: "devices", label: "Cameras (15W each, 1–6)", value: "4" },
  ],
  questions: [
    {
      after: "Step 1: Detection prevents frying laptops",
      ask: "Why doesn't a PoE switch fry a non-PoE laptop plugged into a PoE-enabled port?",
      options: [
        "Laptops use optical isolation on all 8 pins",
        "The switch probes with low voltage first and withholds 48V unless it sees a 25 kΩ signature",
        "Ethernet data blocks DC current automatically",
      ],
      answer: 1,
      why: "IEEE 802.3 PoE mandates a harmless 2.8–10V resistance check first; without the 25 kΩ PD resistor, 48V DC is never applied.",
    },
    {
      after: "Cable loss over 100 meters",
      ask: "An 802.3at (PoE+) switch outputs 30.0W, yet the standard only guarantees 25.5W at the Powered Device. Where does the 4.5W go?",
      options: [
        "Consumed by the switch's MAC table",
        "Dissipated as heat across copper wire resistance over 100 meters",
        "Reserved for ARP and LLDP packets",
      ],
      answer: 1,
      why: "Copper pairs have resistance (~12.5 Ω per pair at 100 m), causing an I²R voltage and power drop along the cable.",
    },
  ],
  notes: [
    {
      title: "Passive PoE vs Active IEEE 802.3 PoE",
      paragraphs: [
        "Cheap 'Passive PoE' injectors push 24V or 48V DC blindly without checking for a 25 kΩ signature—plugging one into a laptop can burn out its Ethernet chip. Always prefer standard Active IEEE 802.3af/at/bt switches.",
      ],
    },
    {
      title: "PoE Negotiation via LLDP-MED",
      list: [
        "Hardware classification assigns coarse power buckets (e.g. 15.4W or 30W).",
        "Once booted, a PD can use LLDP-MED frames to ask the switch for exact 0.1W increments (e.g. 11.4W), freeing unused budget for other ports.",
      ],
    },
    {
      title: "Why solid copper Cat6 matters for PoE++",
      paragraphs: [
        "Copper-Clad Aluminum (CCA) cables have higher DC resistance, overheat inside cable bundles at 60–90W (802.3bt), and fail PoE startup under load. Always deploy solid bare copper Cat6 or Cat6A.",
      ],
    },
  ],
  keywords: ["poe", "power over ethernet", "802.3af", "802.3at", "802.3bt", "pse", "pd", "48v dc"],
  related: [
    { path: "/networking/fiber-copper-and-mtu", why: "Why twisted-pair copper has a 100-meter limit and why fiber cannot carry PoE." },
    { path: "/networking/vlans-and-802-1q", why: "How PoE IP phones separate voice and PC traffic onto different VLANs." },
    { path: "/electronics/ohms-law", why: "How cable resistance causes the voltage and I²R power drop across 100 meters." },
  ],
};
