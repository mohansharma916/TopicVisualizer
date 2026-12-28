import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack } from "../security";

const NODES: Record<string, Place> = {
  attacker: [-10.5, 1.5],
  victim: [-10.5, 6.5],
  sw1: [-2.5, 4],
  sw2: [4.5, 4],
  finance: [11.5, 6.5],
  nac: [4.5, -0.5],
};

const LINKS: LinkSpec[] = [
  ["attacker", "sw1"],
  ["victim", "sw1"],
  ["sw1", "sw2"],
  ["sw2", "finance"],
  ["sw1", "nac", { dashed: true, tone: "done" }],
];

type LayerSpec = { label: string; tone?: Tone; height?: number };
type RowSpec = { id: string; cells: string[]; tone?: Tone; tones?: (Tone | undefined)[] };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutNac?: boolean;
  attackerName?: string;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean; right?: boolean };
  stack?: LayerSpec[];
  rows?: RowSpec[];
  rings?: { label: string; tone?: Tone; pulse?: boolean }[];
  extra?: Entity[];
};

function draw({
  green = [],
  red = [],
  pulse = [],
  withoutNac = true,
  attackerName = "Rogue Host (V1)",
  pkt,
  stack,
  rows,
  rings,
  extra = [],
}: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "attacker", piece: "phone", place: NODES.attacker, name: attackerName, tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "victim", piece: "phone", place: NODES.victim, name: "User PC (V10)", tone: toneOf("victim"), pulse: pulse.includes("victim") },
    { id: "sw1", piece: "router", place: NODES.sw1, name: "Access Switch", tone: toneOf("sw1"), pulse: pulse.includes("sw1") },
    { id: "sw2", piece: "router", place: NODES.sw2, name: "Core Switch", tone: toneOf("sw2"), pulse: pulse.includes("sw2") },
    { id: "finance", piece: "database", place: NODES.finance, name: "Finance DB (V20)", tone: toneOf("finance"), pulse: pulse.includes("finance") },
    ...(withoutNac
      ? []
      : [{ id: "nac", piece: "gate" as const, place: NODES.nac, name: "RADIUS / NAC", tone: toneOf("nac"), pulse: pulse.includes("nac") }]),
  ];

  const links = withoutNac ? LINKS.filter(([a, b]) => a !== "nac" && b !== "nac") : LINKS;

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
    ...(stack ? headerStack("frm", [-6.2, 11.5], stack) : []),
    ...(rows ? ruleTable("cfg", [-5.4, 11.5], rows) : []),
    ...(rings ? ringStack("nacgate", [-5.4, 11.5], rings) : []),
    ...extra,
  ]);
}

export function simulateDoubleTag(outerTag: number, nativeVlan: number, _targetVlan: number) {
  const outerStripped = outerTag === nativeVlan;
  return { outerStripped, reachedTarget: outerStripped };
}

const steps: Step[] = [
  {
    title: "Switches isolate teams with VLANs",
    text: "User PC sits in VLAN 10 and Finance DB sits in VLAN 20 across two switches linked by an 802.1Q trunk. Normal switches tag frames by port and never bridge Layer-2 traffic across different VLANs.",
    scene: draw({
      green: ["victim", "sw1", "sw2"],
      pkt: { id: "v10", host: "sw2", from: "sw1", text: "VID 10", tone: "done" },
      stack: [
        { label: "Dst MAC", tone: "base" },
        { label: "Src MAC", tone: "base" },
        { label: "802.1Q V10", tone: "done", height: 0.56 },
        { label: "Payload", tone: "base" },
      ],
    }),
    counters: counters({ "Trunk": "802.1Q", "Native VLAN": 1, "Isolated": "V10 | V20" }),
    lines: [0],
  },
  {
    title: "DTP spoofing turns a port into a trunk",
    text: "Many switches ship with Dynamic Trunking Protocol (DTP) set to auto or desirable. An attacker sends forged DTP frames on an access port, flipping it into an 802.1Q trunk that exposes all allowed VLANs.",
    callout: { kind: "watch-out", text: "Default switchports often negotiate trunks automatically unless DTP is explicitly turned off." },
    scene: draw({
      red: ["sw1"],
      pulse: ["attacker", "sw1"],
      pkt: { id: "dtp", host: "sw1", from: "attacker", text: "DTP Desirable!", tone: "active" },
      rows: [
        { id: "h", cells: ["Port", "Before", "After Spoof"], tone: "base" },
        { id: "p1", cells: ["Gi0/1", "Access V1", "Trunk (1..4094)"], tones: ["base", "done", "active"] },
        { id: "p2", cells: ["DTP Mode", "dynamic auto", "802.1Q Active"], tones: ["base", "muted", "active"] },
      ],
    }),
    counters: counters({ "Port Gi0/1": "Spoofed Trunk", "Exposed": "All VLANs" }),
    lines: [1],
  },
  {
    title: "Crafting a double-tagged 802.1Q frame",
    text: "Even with DTP disabled, an attacker sitting on the trunk's native VLAN (often VLAN 1) stacks two 802.1Q tags inside one frame: an outer tag matching native VLAN 1, and an inner tag for Finance VLAN 20.",
    scene: draw({
      pulse: ["attacker"],
      pkt: { id: "dbl", host: "sw1", from: "attacker", text: "V1 | V20", tone: "active" },
      stack: [
        { label: "Dst MAC", tone: "base" },
        { label: "Src MAC", tone: "base" },
        { label: "Outer V1", tone: "active", height: 0.62 },
        { label: "Inner V20", tone: "active", height: 0.72 },
        { label: "Payload", tone: "muted" },
      ],
    }),
    counters: counters({ "Outer Tag": "VID 1 (Native)", "Inner Tag": "VID 20 (Target)" }),
    lines: [2, 3],
  },
  {
    title: "Outer native tag stripped on the trunk",
    text: "Access Switch sees outer tag VLAN 1. Because trunk ports transmit the native VLAN untagged by default, Access Switch strips only the outer VLAN 1 tag and forwards the remaining frame—exposing inner tag VLAN 20.",
    scene: draw({
      red: ["sw1"],
      pulse: ["sw1"],
      pkt: { id: "dbl", host: "sw2", from: "sw1", text: "V20 exposed!", tone: "active" },
      stack: [
        { label: "Dst MAC", tone: "base" },
        { label: "Src MAC", tone: "base" },
        { label: "Outer V1 Popped", tone: "muted", height: 0.14 },
        { label: "Inner V20", tone: "active", height: 0.72 },
        { label: "Payload", tone: "active" },
      ],
    }),
    counters: counters({ "Switch 1 Action": "Popped Outer V1", "On Trunk": "Inner V20" }),
    lines: [4, 5],
  },
  {
    title: "Forged inner tag reaches Finance DB",
    text: "Core Switch reads the exposed VLAN 20 tag, pops it, and delivers the attacker's frame directly to Finance DB in VLAN 20. Layer-3 firewalls between VLANs never see this Layer-2 bypass.",
    scene: draw({
      red: ["finance"],
      pulse: ["finance"],
      pkt: { id: "dbl", host: "finance", from: "sw2", text: "Evil Payload!", tone: "active" },
      stack: [
        { label: "Dst MAC", tone: "base" },
        { label: "Src MAC", tone: "base" },
        { label: "Inner V20 Popped", tone: "done", height: 0.14 },
        { label: "Evil Payload -> DB", tone: "active", height: 0.68 },
      ],
    }),
    counters: counters({ "Target": "Finance DB (V20)", "Firewall": "Bypassed!" }),
    lines: [6],
  },
  {
    title: "Why double tagging only flows one way",
    text: "Finance DB's reply stays inside VLAN 20 and cannot hop back to VLAN 1. Yet one-way injection still lets attackers spoof UDP commands, poison multicast services, or trigger blind state changes.",
    callout: { kind: "idea", text: "One-way L2 injection is still dangerous for stateless UDP protocols, TFTP/SNMP writes, or DoS." },
    scene: draw({
      red: ["finance"],
      pkt: { id: "rep", host: "sw2", from: "finance", text: "Reply stays V20", lost: true },
      rows: [
        { id: "h", cells: ["Direction", "Path", "Result"], tone: "base" },
        { id: "d1", cells: ["V1 -> V20", "Outer V1 popped", "Delivered"], tones: ["base", "active", "active"] },
        { id: "d2", cells: ["V20 -> V1", "Single V20 tag", "Blocked"], tones: ["base", "done", "done"] },
      ],
    }),
    counters: counters({ "Forward": "Delivered", "Return": "Dropped" }),
  },
  {
    title: "Harden trunks and move native VLAN",
    text: "Close both exploits on switches: set all user ports to access mode with nonegotiate, move the trunk native VLAN to an unused ID (like 999) pruned from trunks, or enable native VLAN tagging.",
    scene: draw({
      green: ["sw1", "sw2", "finance"],
      pkt: { id: "blk", host: "sw1", from: "attacker", text: "V1 != 999", lost: true },
      rows: [
        { id: "h", cells: ["Control", "Setting", "Blocks"], tone: "base" },
        { id: "c1", cells: ["Access Ports", "mode access + nonegotiate", "DTP Spoof"], tone: "done" },
        { id: "c2", cells: ["Native VLAN", "999 (unused) + tag-native", "Double Tag"], tone: "done" },
        { id: "c3", cells: ["Trunk List", "allowed vlan 10,20", "VLAN Leak"], tone: "done" },
      ],
    }),
    counters: counters({ "Trunk Native": "999 (Tagged)", "DTP": "Off" }),
    lines: [7, 8],
  },
  {
    title: "802.1X NAC authenticates before link-up",
    text: "Even on hardened ports, plugging into an open wall jack grants default access. IEEE 802.1X Network Access Control (NAC) blocks all frames except EAPoL until a RADIUS server verifies device credentials and assigns the VLAN.",
    callout: { kind: "cost", text: "Printers and IoT devices without 802.1X supplicants need MAB in an isolated, firewalled VLAN." },
    scene: draw({
      withoutNac: false,
      green: ["victim", "sw1", "sw2", "finance", "nac"],
      pkt: { id: "eap", host: "nac", from: "sw1", text: "EAP-TLS OK", tone: "done", right: true },
      rings: [
        { label: "1. Port Unauth (EAPoL)", tone: "active" },
        { label: "2. 802.1X RADIUS", tone: "done" },
        { label: "3. Dynamic VLAN", tone: "done", pulse: true },
      ],
    }),
    counters: counters({ "Rogue Host": "Port Quarantined", "User PC": "V10 Assigned" }),
    lines: [9],
  },
  {
    title: "The whole idea",
    text: "VLAN hopping exploits automatic trunk negotiation and untagged native VLANs. Force user ports to access mode, disable DTP, move and tag the native VLAN, and enforce 802.1X NAC before assigning any Layer-2 segment.",
    scene: draw({
      withoutNac: false,
      green: ["victim", "sw1", "sw2", "finance", "nac"],
      pkt: { id: "safe", host: "sw2", from: "sw1", text: "V10 Isolated", tone: "done" },
      stack: [
        { label: "No DTP", tone: "done" },
        { label: "Native 999 Tagged", tone: "done" },
        { label: "802.1X NAC", tone: "done" },
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const outerTag = readNumber(values.outerTag, "Outer 802.1Q tag", 1, 4094);
  if (typeof outerTag === "string") return { error: outerTag };
  const nativeVlan = readNumber(values.nativeVlan, "Trunk native VLAN", 1, 4094);
  if (typeof nativeVlan === "string") return { error: nativeVlan };
  const targetVlan = readNumber(values.targetVlan, "Inner target VLAN", 2, 4094);
  if (typeof targetVlan === "string") return { error: targetVlan };

  const { outerStripped } = simulateDoubleTag(outerTag, nativeVlan, targetVlan);

  return {
    steps: [
      {
        title: `Craft frame: Outer V${outerTag} | Inner V${targetVlan}`,
        text: `The attacker sends a double-tagged Ethernet frame onto Access Switch with outer tag VLAN ${outerTag} and forged inner tag VLAN ${targetVlan}.`,
        scene: draw({
          pulse: ["attacker"],
          pkt: { id: "sim", host: "sw1", from: "attacker", text: `V${outerTag}|V${targetVlan}`, tone: "active" },
          stack: [
            { label: "Dst MAC", tone: "base" },
            { label: "Src MAC", tone: "base" },
            { label: `Outer V${outerTag}`, tone: "active", height: 0.6 },
            { label: `Inner V${targetVlan}`, tone: "active", height: 0.7 },
          ],
        }),
        counters: counters({ "Outer": outerTag, "Trunk Native": nativeVlan, "Target": targetVlan }),
        lines: [2, 3],
      },
      {
        title: outerStripped ? `Outer V${outerTag} matches native ${nativeVlan}: popped` : `Outer V${outerTag} != native ${nativeVlan}: blocked`,
        text: outerStripped
          ? `Because outer tag ${outerTag} matches the trunk's untagged native VLAN ${nativeVlan}, Access Switch strips the outer header and exposes inner tag VLAN ${targetVlan} on the trunk.`
          : `Because native VLAN was moved to ${nativeVlan} (and ${outerTag} does not match), Access Switch does not strip the outer header as native—blocking the inner-tag hop.`,
        scene: draw({
          red: outerStripped ? ["sw1"] : [],
          green: outerStripped ? [] : ["sw1", "sw2", "finance"],
          pkt: outerStripped
            ? { id: "sim", host: "sw2", from: "sw1", text: `V${targetVlan} exposed`, tone: "active" }
            : { id: "sim", host: "sw1", from: "attacker", text: `V${outerTag} rejected`, lost: true },
          stack: outerStripped
            ? [
                { label: "Dst MAC", tone: "base" },
                { label: `V${outerTag} Stripped`, tone: "muted", height: 0.14 },
                { label: `Inner V${targetVlan}`, tone: "active", height: 0.7 },
              ]
            : [
                { label: "Dst MAC", tone: "base" },
                { label: `Outer V${outerTag} Kept`, tone: "done" },
                { label: "Attack Blocked", tone: "done" },
              ],
        }),
        counters: counters({ "Outer Stripped": outerStripped ? "Yes" : "No", "Outcome": outerStripped ? "Leak!" : "Blocked" }),
        lines: outerStripped ? [4, 5] : [7, 8],
      },
      {
        title: outerStripped ? `Frame delivered to target VLAN ${targetVlan}` : `Target VLAN ${targetVlan} stays isolated`,
        text: outerStripped
          ? `Core Switch reads the exposed VLAN ${targetVlan} tag and forwards the attacker's payload straight into VLAN ${targetVlan}. Move native VLAN off ${outerTag} and tag native frames to stop it.`
          : `Core Switch never sees an exposed inner VLAN ${targetVlan} tag from the rogue host. Hardened native VLAN config keeps VLAN ${targetVlan} segmented.`,
        scene: draw({
          red: outerStripped ? ["finance"] : [],
          green: outerStripped ? [] : ["sw1", "sw2", "finance"],
          pkt: outerStripped
            ? { id: "sim", host: "finance", from: "sw2", text: `Hit V${targetVlan}!`, tone: "active" }
            : undefined,
          rows: [
            { id: "h", cells: ["Outer Tag", "Native VLAN", "Result"], tone: "base" },
            {
              id: "r1",
              cells: [`V${outerTag}`, `V${nativeVlan}`, outerStripped ? `Hopped to V${targetVlan}` : "Blocked"],
              tones: ["base", "base", outerStripped ? "active" : "done"],
            },
          ],
        }),
        counters: counters({ "Target": `V${targetVlan}`, "Status": outerStripped ? "Compromised" : "Protected" }),
        lines: outerStripped ? [6] : [8, 9],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "vlan-hopping-and-nac",
  title: "VLAN Hopping & Double Tagging",
  seoTitle: "VLAN Hopping, Double Tagging & 802.1X NAC Defense",
  description:
    "See how native VLAN tag stripping enables double-tagging VLAN hopping, how DTP spoofing works, and how trunk pruning and 802.1X NAC stop both.",
  intro:
    "VLANs separate broadcast domains on a shared switch, but misconfigured ports let attackers jump between segments at Layer 2. By spoofing Dynamic Trunking Protocol (DTP) or stacking two 802.1Q tags when sharing the trunk's native VLAN, a rogue host can inject frames into isolated VLANs.",
  code: [
    "on access port ingress: tag with port_vlan",
    "if dtp_enabled: rogue sends DTP -> becomes trunk",
    "attacker crafts [Outer: V1 | Inner: V20 | Data]",
    "if port_vlan == trunk_native_vlan:",
    "  switch1 strips Outer V1 (native is untagged)",
    "  trunk carries [Inner: V20 | Data]",
    "  switch2 delivers Data to target VLAN 20!",
    "fix1: switchport mode access + nonegotiate",
    "fix2: native_vlan = 999 (unused) + tag-native",
    "fix3: 802.1X NAC authenticates host via RADIUS",
  ],
  steps,
  input: [
    { name: "outerTag", label: "Outer 802.1Q tag (1-4094)", value: "1" },
    { name: "nativeVlan", label: "Trunk native VLAN (1-4094)", value: "1" },
    { name: "targetVlan", label: "Inner target VLAN (2-4094)", value: "20" },
  ],
  questions: [
    {
      after: "DTP spoofing turns a port into a trunk",
      ask: "How does an attacker abuse Dynamic Trunking Protocol (DTP) on a default switch port?",
      options: [
        "They send DTP negotiation frames to convert their access port into a multi-VLAN trunk",
        "They flood the CAM table until the RADIUS server shuts down",
        "They encrypt Ethernet frames with AES-GCM so the switch forwards them everywhere",
      ],
      answer: 0,
      why: "If DTP is left in dynamic auto/desirable mode, spoofed DTP packets persuade the switch to form a trunk carrying all allowed VLANs.",
    },
    {
      after: "Forged inner tag reaches Finance DB",
      ask: "Why does Core Switch deliver the double-tagged frame into Finance VLAN 20?",
      options: [
        "Access Switch stripped the outer native VLAN tag, exposing the forged inner VLAN 20 tag on the trunk",
        "Core Switch always duplicates every frame into VLAN 20 as a backup",
        "Ethernet requires every switch to pop all VLAN tags on ingress",
      ],
      answer: 0,
      why: "Because the trunk native VLAN travels untagged, Access Switch strips the outer native tag and forwards the inner VLAN 20 tag intact.",
    },
    {
      after: "Harden trunks and move native VLAN",
      ask: "Which combination defeats both DTP spoofing and double-tagging on switch trunks?",
      options: [
        "Force user ports to access mode with nonegotiate, and move native VLAN to an unused tagged VLAN",
        "Keep native VLAN 1 on all trunks and enable DTP desirable",
        "Disable 802.1Q tags on every VLAN above 10",
      ],
      answer: 0,
      why: "Disabling DTP prevents trunk negotiation, and moving/tagging the native VLAN ensures no attacker sits on an untagged native trunk VLAN.",
    },
  ],
  notes: [
    {
      title: "Hardening Cisco IOS switch ports and trunks",
      paragraphs: [
        "Lock down every user-facing port as a static access port without DTP, and dedicate an unused VLAN ID (such as 999) as the native VLAN on trunks with native tagging enabled.",
      ],
      code: [
        {
          language: "Cisco IOS",
          source: `interface Gi0/1\n switchport mode access\n switchport access vlan 10\n switchport nonegotiate\n dot1x port-control auto\n\ninterface Gi0/24\n switchport mode trunk\n switchport trunk native vlan 999\n switchport trunk allowed vlan 10,20\n vlan dot1q tag native`,
        },
      ],
    },
    {
      title: "Why 802.1X NAC completes Layer-2 defense",
      list: [
        "Trunk hardening stops a connected host from hopping VLANs, but it does not stop an intruder from plugging into an empty jack on VLAN 10.",
        "802.1X keeps the port unauthorized (EAPoL frames only) until the endpoint presents a valid machine/user certificate to RADIUS.",
        "Dynamic VLAN assignment places corporate laptops in VLAN 10, guests in an isolated internet-only VLAN, and unknown devices in quarantine.",
      ],
    },
    {
      title: "Double tagging vs Q-in-Q",
      paragraphs: [
        "Service providers intentionally stack two 802.1Q tags (802.1ad Q-in-Q) using outer TPID 0x88a8 to tunnel customer VLANs. Double-tagging attacks abuse standard 802.1Q switches (TPID 0x8100) only when the attacker shares the trunk's untagged native VLAN.",
      ],
    },
  ],
  keywords: [
    "vlan hopping",
    "double tagging",
    "802.1q",
    "native vlan",
    "dtp spoofing",
    "802.1x",
    "network access control",
    "trunk hardening",
  ],
  related: [
    { path: "/security/arp-spoofing-and-dai", why: "Stop attackers who are already inside the same VLAN from poisoning ARP." },
    { path: "/security/firewalls", why: "Filter traffic moving between VLANs at the Layer-3 gateway." },
    { path: "/security/zero-trust-architecture", why: "Replace implicit network location trust with per-request identity and device posture." },
  ],
};
