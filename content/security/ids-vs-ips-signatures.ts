import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";

type SensorMode = "ids" | "ips";
type TrafficType = "exploit" | "benign" | "false-positive";

const NODES: Record<string, Place> = {
  client: [-11, 1.5],
  attacker: [-11, 6.5],
  router: [-3.5, 4],
  ips: [3.5, 4],
  ids: [3.5, -0.5],
  app: [11, 4],
  siem: [11, -0.5],
};

const ALL_LINKS: LinkSpec[] = [
  ["client", "router"],
  ["attacker", "router"],
  ["router", "app"],
  ["router", "ids", { dashed: true, tone: "done" }],
  ["ids", "siem", { dashed: true, tone: "done" }],
  ["router", "ips"],
  ["ips", "app"],
  ["ips", "siem", { dashed: true, tone: "done" }],
];

type RowSpec = { id: string; cells: string[]; tone?: Tone; tones?: (Tone | undefined)[] };
type SlotSpec = { text: string; tone?: Tone; height?: number; pulse?: boolean };

type DrawOpts = {
  mode: "ids" | "ips" | "both";
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  down?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutAttacker?: boolean;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean; right?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; right?: boolean };
  rows?: RowSpec[];
  slots?: SlotSpec[];
  extra?: Entity[];
};

function draw({
  mode,
  green = [],
  red = [],
  down = [],
  pulse = [],
  withoutAttacker = false,
  pkt,
  pkt2,
  rows,
  slots,
  extra = [],
}: DrawOpts): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const hide = new Set<keyof typeof NODES>();
  if (withoutAttacker) hide.add("attacker");
  if (mode === "ids") hide.add("ips");
  if (mode === "ips") hide.add("ids");

  const nodes: NodeSpec[] = [
    { id: "client", piece: "phone", place: NODES.client, name: "Normal User", tone: toneOf("client"), pulse: pulse.includes("client") },
    ...(!hide.has("attacker")
      ? [{ id: "attacker", piece: "phone" as const, place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") }]
      : []),
    { id: "router", piece: "router", place: NODES.router, name: "Edge TAP / Router", tone: toneOf("router"), pulse: pulse.includes("router") },
    ...(!hide.has("ips")
      ? [{ id: "ips", piece: "gate" as const, place: NODES.ips, name: "Inline IPS", tone: toneOf("ips"), down: down.includes("ips"), pulse: pulse.includes("ips") }]
      : []),
    ...(!hide.has("ids")
      ? [{ id: "ids", piece: "gate" as const, place: NODES.ids, name: "Passive IDS", tone: toneOf("ids"), pulse: pulse.includes("ids") }]
      : []),
    { id: "app", piece: "server", place: NODES.app, name: "Web App", tone: toneOf("app"), down: down.includes("app"), pulse: pulse.includes("app") },
    { id: "siem", piece: "database", place: NODES.siem, name: "SOC / SIEM", tone: toneOf("siem"), pulse: pulse.includes("siem") },
  ];

  const links = ALL_LINKS.filter(([a, b]) => {
    if (hide.has(a as keyof typeof NODES) || hide.has(b as keyof typeof NODES)) return false;
    if (mode === "ips" && a === "router" && b === "app") return false;
    return true;
  });

  return topology(nodes, links, [
    ...(pkt
      ? [
          packetAt(
            pkt.id,
            pkt.host,
            pkt.from,
            pkt.right ? rightOf(NODES[pkt.host]) : leftOf(NODES[pkt.host]),
            pkt.text,
            { tone: pkt.tone, lost: pkt.lost, size: 0.72 },
          ),
        ]
      : []),
    ...(pkt2
      ? [
          packetAt(
            pkt2.id,
            pkt2.host,
            pkt2.from,
            pkt2.right ? rightOf(NODES[pkt2.host]) : leftOf(NODES[pkt2.host]),
            pkt2.text,
            { tone: pkt2.tone, size: 0.72 },
          ),
        ]
      : []),
    ...(rows ? ruleTable("sig", [-5.4, 11.5], rows) : []),
    ...(slots ? windowSlots("buf", [-5.4, 11.5], slots) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Passive IDS watches a mirrored TAP",
    text: "An Intrusion Detection System (IDS) sits out-of-band on a passive network TAP or switch SPAN port. Production packets travel straight from router to server with zero added latency while a copy streams to the IDS.",
    scene: draw({
      mode: "ids",
      green: ["client", "router", "ids", "app"],
      pkt: { id: "tap1", host: "app", from: "router", text: "GET /", tone: "done" },
      pkt2: { id: "tap2", host: "ids", from: "router", text: "TAP copy", tone: "done" },
    }),
    counters: counters({ Placement: "Out-of-band TAP", Latency: "0 ms added" }),
    lines: [0, 1],
  },
  {
    title: "IDS alerts fast, but cannot block",
    text: "An attacker sends an exploit payload. The IDS matches the attack signature and fires an urgent alert to the SOC SIEM—yet because it only inspects a copy, the live exploit still strikes the Web App.",
    callout: { kind: "watch-out", text: "Passive IDS gives visibility and forensic alerts, not real-time prevention against fast exploits." },
    scene: draw({
      mode: "ids",
      red: ["app"],
      pulse: ["app", "siem"],
      pkt: { id: "exp1", host: "app", from: "router", text: "Exploit!", tone: "active" },
      pkt2: { id: "alt1", host: "siem", from: "ids", text: "ALERT SID:204", tone: "active" },
    }),
    counters: counters({ "SIEM": "Alert Fired", "Web App": "Hit by Exploit" }),
    lines: [2, 3],
  },
  {
    title: "Inline IPS sits directly in the path",
    text: "An Intrusion Prevention System (IPS) is wired inline between router and server. Every packet flows through the sensor, allowing it to match signatures and drop malicious streams before they ever reach the Web App.",
    scene: draw({
      mode: "ips",
      green: ["ips", "app", "siem"],
      pkt: { id: "blk1", host: "ips", from: "router", text: "Exploit!", lost: true },
      pkt2: { id: "log1", host: "siem", from: "ips", text: "DROPPED!", tone: "done" },
    }),
    counters: counters({ Placement: "Inline Bump", Action: "DROP + Alert", "Web App": "Protected" }),
    lines: [4, 5],
  },
  {
    title: "Signature vs anomaly detection",
    text: "Signature rules (like Snort/Suricata SIDs) match known exploit byte sequences with low false alarms, but miss novel zero-days. Anomaly models flag traffic spikes or odd protocols, catching unknowns at the cost of noisy false alerts.",
    scene: draw({
      mode: "ips",
      green: ["ips"],
      rows: [
        { id: "h", cells: ["Engine", "Catches", "Weakness"], tone: "base" },
        { id: "r1", cells: ["Signature", "Known CVEs", "Misses zero-days"], tones: ["base", "done", "active"] },
        { id: "r2", cells: ["Anomaly", "Novel shifts", "High false positives"], tones: ["base", "done", "active"] },
      ],
    }),
    counters: counters({ "Signature FP": "Low", "Zero-day Recall": "Anomaly wins" }),
  },
  {
    title: "False positives cause self-inflicted outages",
    text: "Enabling aggressive IPS drop rules without tuning turns false positives into outages. One broad signature matching legitimate JSON or checkout strings silently blocks paying users while attackers go unnoticed elsewhere.",
    callout: { kind: "watch-out", text: "An untuned inline IPS can take down production faster than the attacks it tries to stop." },
    scene: draw({
      mode: "ips",
      withoutAttacker: true,
      red: ["ips"],
      pulse: ["client", "ips"],
      pkt: { id: "fp1", host: "ips", from: "client", text: "Checkout JSON", lost: true },
      rows: [
        { id: "h", cells: ["Rule", "Traffic", "Outcome"], tone: "base" },
        { id: "f1", cells: ["Broad regex", "Normal checkout", "FALSE DROP!"], tone: "active" },
      ],
    }),
    counters: counters({ "False Positive": "Users Blocked", Impact: "Self-DoS" }),
    lines: [6],
  },
  {
    title: "Latency, jitter, and TLS blind spots",
    text: "Inline IPS must buffer and reassemble TCP packets to catch split payloads, adding inspection latency. Furthermore, if traffic uses TLS 1.3 without authorized decryption, the IPS sees only encrypted ciphertext and is blind to L7 exploits.",
    scene: draw({
      mode: "ips",
      pulse: ["ips"],
      pkt: { id: "seg", host: "ips", from: "router", text: "TLS 1.3 Cipher", tone: "muted" },
      slots: [
        { text: "Seg 1", tone: "done", height: 0.45 },
        { text: "Seg 2", tone: "done", height: 0.65 },
        { text: "TLS ?", tone: "active", height: 0.8, pulse: true },
        { text: "Buffer", tone: "muted", height: 0.35 },
      ],
    }),
    counters: counters({ "Stream": "Buffered", "TLS Blind": "Inspects L3/L4 only" }),
  },
  {
    title: "Fail-open vs fail-closed on failure",
    text: "What happens if an inline IPS crashes or hits 100% CPU? Fail-open hardware relays bridge the wire so traffic keeps flowing uninspected. Fail-closed drops all packets to guard high-security zones at the cost of downtime.",
    callout: { kind: "cost", text: "Availability-first paths choose fail-open; regulated vaults choose fail-closed with redundant HA pairs." },
    scene: draw({
      mode: "ips",
      down: ["ips"],
      pkt: { id: "fail", host: "app", from: "ips", text: "Bypass or Drop?", tone: "active" },
      rows: [
        { id: "h", cells: ["Failure Policy", "Traffic", "Risk"], tone: "base" },
        { id: "o1", cells: ["Fail-Open", "Passes uninspected", "Security gap"], tones: ["base", "done", "active"] },
        { id: "o2", cells: ["Fail-Closed", "All dropped", "Hard outage"], tones: ["base", "active", "active"] },
      ],
    }),
    counters: counters({ "IPS State": "Overloaded", "Choice": "Open vs Closed" }),
    lines: [7, 8],
  },
  {
    title: "Safe rollout: IDS audit before IPS drop",
    text: "Mature teams never flip new rules straight to block. Deploy signatures in passive alert-only mode first, measure false-positive hits against live traffic, add scoped suppressions, and promote only proven rules to inline drop.",
    scene: draw({
      mode: "both",
      green: ["ids", "ips", "siem", "app"],
      pkt: { id: "aud", host: "siem", from: "ids", text: "Tune -> Promote", tone: "done" },
      rows: [
        { id: "h", cells: ["Stage", "Mode", "Goal"], tone: "base" },
        { id: "s1", cells: ["1. Audit", "IDS Alert-Only", "Measure FP rate"], tone: "done" },
        { id: "s2", cells: ["2. Enforce", "IPS Drop", "Zero false drops"], tone: "done" },
      ],
    }),
    counters: counters({ Workflow: "Alert -> Tune -> Block" }),
    lines: [9],
  },
  {
    title: "The whole idea",
    text: "Passive IDS monitors mirrored TAP traffic with zero outage risk, while inline IPS blocks active exploits mid-stream. Validate rules in alert-only mode, account for TLS visibility, and configure fail-open or fail-closed intentionally.",
    scene: draw({
      mode: "ips",
      green: ["client", "router", "ips", "app", "siem"],
      pkt: { id: "ok", host: "app", from: "ips", text: "Clean Traffic", tone: "done" },
      pkt2: { id: "blk", host: "siem", from: "ips", text: "Exploit Blocked", tone: "done" },
    }),
  },
];

export const build: BuildSteps = (values) => {
  const mode = values.mode.trim().toLowerCase() as SensorMode;
  const traffic = values.traffic.trim().toLowerCase() as TrafficType;
  if (mode !== "ids" && mode !== "ips") return { error: "Mode must be ids or ips." };
  if (traffic !== "exploit" && traffic !== "benign" && traffic !== "false-positive") {
    return { error: "Traffic must be exploit, benign, or false-positive." };
  }

  const isMalicious = traffic === "exploit";
  const matchedRule = traffic === "exploit" || traffic === "false-positive";
  const dropped = mode === "ips" && matchedRule;

  return {
    steps: [
      {
        title: `1. ${traffic} stream arrives at ${mode.toUpperCase()}`,
        text:
          mode === "ids"
            ? `The ${traffic} packet passes straight toward Web App while the router mirrors a copy out-of-band to the passive IDS.`
            : `The ${traffic} packet enters the inline IPS, which buffers and reassembles the stream before forwarding to Web App.`,
        scene: draw({
          mode,
          green: mode === "ids" ? ["router", "ids"] : ["router", "ips"],
          withoutAttacker: !isMalicious,
          pkt: {
            id: "s1",
            host: mode === "ids" ? "ids" : "ips",
            from: isMalicious ? "attacker" : "client",
            text: traffic,
            tone: isMalicious ? "active" : "done",
          },
        }),
        counters: counters({ Mode: mode.toUpperCase(), Traffic: traffic }),
        lines: mode === "ids" ? [0, 1] : [4],
      },
      {
        title: matchedRule ? `2. Signature matches (${mode.toUpperCase()})` : "2. No signature match",
        text: matchedRule
          ? mode === "ips"
            ? `The IPS signature fires (${traffic === "false-positive" ? "false alarm!" : "true positive"}) and drops the packet inline before forwarding.`
            : `The passive IDS matches the signature and sends an alert to SIEM, but cannot drop the live stream.`
          : "Clean traffic matches zero signatures. No alert is generated and the stream continues normally.",
        scene: draw({
          mode,
          red: matchedRule && (traffic === "false-positive" || mode === "ids") ? ["ips", "ids", "siem"] : [],
          green: !matchedRule || (mode === "ips" && isMalicious) ? ["ips", "ids", "siem"] : [],
          withoutAttacker: !isMalicious,
          pkt: dropped
            ? { id: "s2", host: "ips", from: "router", text: "DROPPED!", lost: true }
            : { id: "s2", host: mode === "ids" ? "siem" : "app", from: mode === "ids" ? "ids" : "ips", text: matchedRule ? "ALERT!" : "Clean", tone: matchedRule ? "active" : "done" },
          rows: [
            { id: "h", cells: ["Sensor", "Match", "Action"], tone: "base" },
            {
              id: "r1",
              cells: [mode.toUpperCase(), matchedRule ? "Matched" : "None", dropped ? "DROP + Alert" : matchedRule ? "Alert Only" : "Allow"],
              tones: ["base", matchedRule ? "active" : "done", dropped && traffic === "false-positive" ? "active" : "done"],
            },
          ],
        }),
        counters: counters({ Matched: matchedRule ? "Yes" : "No", Action: dropped ? "Drop" : matchedRule ? "Alert" : "Pass" }),
        lines: mode === "ids" ? [2, 3] : [5, 6],
      },
      {
        title:
          traffic === "exploit" && mode === "ids"
            ? "3. Exploit hits Web App despite alert"
            : traffic === "false-positive" && mode === "ips"
              ? "3. False outage: normal user blocked!"
              : "3. Web App receives safe outcome",
        text:
          traffic === "exploit" && mode === "ids"
            ? "The SIEM logs the exploit, but because the IDS is out-of-band, the attack already reached Web App."
            : traffic === "false-positive" && mode === "ips"
              ? "The inline IPS blocked a legitimate user due to an untuned rule—showing why rules must run in audit mode before blocking."
              : dropped
                ? "Web App stays untouched because the inline IPS dropped the exploit before delivery."
                : "Legitimate traffic reaches Web App safely with minimal interruption.",
        scene: draw({
          mode,
          withoutAttacker: !isMalicious,
          red: (traffic === "exploit" && mode === "ids") || (traffic === "false-positive" && mode === "ips") ? ["app"] : [],
          green: !((traffic === "exploit" && mode === "ids") || (traffic === "false-positive" && mode === "ips")) ? ["app", "siem"] : [],
          pkt:
            dropped && traffic === "false-positive"
              ? { id: "s3", host: "ips", from: "client", text: "User Blocked!", lost: true }
              : !dropped
                ? { id: "s3", host: "app", from: mode === "ids" ? "router" : "ips", text: traffic, tone: isMalicious ? "active" : "done" }
                : undefined,
        }),
        counters: counters({ Outcome: traffic === "exploit" && mode === "ids" ? "Breached" : dropped && traffic === "false-positive" ? "Outage" : "Safe" }),
        lines: [9],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "ids-vs-ips-signatures",
  title: "IDS vs IPS & Detection Tradeoffs",
  seoTitle: "IDS vs IPS: Passive TAP vs Inline Blocking Tradeoffs",
  description:
    "Compare out-of-band IDS TAP alerting with inline IPS stream blocking, signature vs anomaly tuning, and fail-open vs fail-closed outage risks.",
  intro:
    "Intrusion Detection Systems (IDS) and Intrusion Prevention Systems (IPS) both inspect network traffic for attacks, but sit in very different places. Choosing between passive TAP visibility and inline blocking trades zero outage risk for real-time enforcement.",
  code: [
    "ids (passive TAP):",
    "  forward live packet straight to app",
    "  copy packet -> match signatures/anomalies",
    "  if match: alert SIEM (attack already passed)",
    "ips (inline bump-in-the-wire):",
    "  buffer stream -> match signatures/anomalies",
    "  if match: DROP packet (risk: false outage!)",
    "on sensor crash: fail_open -> bypass inspection",
    "                 fail_closed -> drop all traffic",
    "safe rollout: run IDS audit -> tune -> IPS drop",
  ],
  steps,
  input: [
    { name: "mode", label: "Mode: ids or ips", value: "ips" },
    { name: "traffic", label: "Traffic: exploit, benign, or false-positive", value: "exploit" },
  ],
  questions: [
    {
      after: "IDS alerts fast, but cannot block",
      ask: "Why can a passive IDS not drop a single-packet exploit before it reaches the server?",
      options: [
        "It inspects a mirrored TAP copy out-of-band while the live packet goes straight to the server",
        "It runs only on port 443 and ignores all other TCP ports",
        "It buffers every packet for 24 hours before raising an alert",
      ],
      answer: 0,
      why: "A passive IDS receives a cloned copy from a TAP or SPAN port; the original packet is already on its way to the destination.",
    },
    {
      after: "False positives cause self-inflicted outages",
      ask: "What is the biggest operational risk of enabling untuned signatures in an inline IPS?",
      options: [
        "False positives silently drop legitimate user traffic and cause a production outage",
        "Inline IPS automatically disables all server firewalls",
        "Inline IPS converts TCP connections into UDP broadcasts",
      ],
      answer: 0,
      why: "Because an inline IPS sits in the live forwarding path, an overly broad signature drops real customer requests.",
    },
    {
      after: "Fail-open vs fail-closed on failure",
      ask: "If an availability-critical inline IPS loses power in fail-open mode, what happens?",
      options: [
        "Hardware bypass relays forward traffic uninspected so uptime continues",
        "Every packet to the server is permanently dropped",
        "The IPS automatically promotes itself to a DNS server",
      ],
      answer: 0,
      why: "Fail-open preserves network availability during sensor failure at the cost of temporarily suspending inspection.",
    },
  ],
  notes: [
    {
      title: "Suricata alert vs drop rule anatomy",
      paragraphs: [
        "In Suricata or Snort, switching a single rule keyword from alert to drop is what turns an IDS signature into an inline IPS block rule.",
      ],
      code: [
        {
          language: "Suricata",
          source: `# Audit first (IDS)\nalert http any any -> $HOME_NET any (msg:"Log4j JNDI"; content:"\${jndi:"; sid:2034648; rev:1;)\n\n# Promote after tuning (IPS)\ndrop http any any -> $HOME_NET any (msg:"Log4j JNDI"; content:"\${jndi:"; sid:2034648; rev:1;)`,
        },
      ],
    },
    {
      title: "IDS vs IPS deployment checklist",
      list: [
        "Start every new signature in alert-only mode for 1–2 weeks to verify false-positive rates on real traffic.",
        "Monitor CPU, ring-buffer packet drops, and TCP stream reassembly limits so attackers cannot blind the sensor by flooding it.",
        "Remember TLS 1.3: without TLS termination at a reverse proxy or authorized inspection key, network IPS cannot read HTTP payloads.",
      ],
    },
    {
      title: "When to prefer passive NDR/IDS over inline IPS",
      paragraphs: [
        "High-throughput internal data planes and latency-sensitive core switches often avoid inline IPS bumps because even a 1 ms pause or false drop hurts SLAs. Instead, they combine passive network detection (Zeek/Suricata) with host EDR and application-layer WAFs.",
      ],
    },
  ],
  keywords: [
    "ids vs ips",
    "intrusion detection",
    "intrusion prevention",
    "network tap",
    "suricata",
    "snort",
    "false positive",
    "fail open",
  ],
  related: [
    { path: "/security/firewalls", why: "Understand L3/L4 stateful rules that run before deep packet inspection." },
    { path: "/security/waf-and-bypass-evasion", why: "See how Layer-7 web firewalls inspect decrypted HTTP payloads." },
    { path: "/security/zero-trust-architecture", why: "Correlate IDS/IPS alerts with endpoint and auth logs in a SIEM." },
  ],
};
