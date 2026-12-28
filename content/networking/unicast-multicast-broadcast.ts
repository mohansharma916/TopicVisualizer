import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places: Record<string, Place> = {
  srv: [-11, 4.5],
  r1: [-4, 4.5],
  sw: [3, 4.5],
  h1: [10, 0],
  h2: [10, 3],
  h3: [10, 6],
  h4: [10, 9],
};

function deliveryScene({
  h1 = "base",
  h2 = "base",
  h3 = "base",
  h4 = "base",
  link1 = "base",
  link2 = "base",
  link3 = "base",
  link4 = "base",
  trunkTone = "base",
  trunkFlow = 0,
  r1Down = false,
  props = [],
}: {
  h1?: "base" | "active" | "done" | "muted";
  h2?: "base" | "active" | "done" | "muted";
  h3?: "base" | "active" | "done" | "muted";
  h4?: "base" | "active" | "done" | "muted";
  link1?: "base" | "active" | "done" | "muted";
  link2?: "base" | "active" | "done" | "muted";
  link3?: "base" | "active" | "done" | "muted";
  link4?: "base" | "active" | "done" | "muted";
  trunkTone?: "base" | "active" | "done" | "muted";
  trunkFlow?: number;
  r1Down?: boolean;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "srv", piece: "server", place: places.srv, name: "Video server", tone: "done" },
    { id: "r1", piece: "router", place: places.r1, name: r1Down ? "Router (blocks bcast)" : "Router R1", tone: r1Down ? "active" : "base" },
    { id: "sw", piece: "balancer", place: places.sw, name: "Switch S1", tone: "base" },
    { id: "h1", piece: "phone", place: places.h1, name: "H1 (wants stream)", tone: h1 },
    { id: "h2", piece: "phone", place: places.h2, name: "H2 (idle)", tone: h2 },
    { id: "h3", piece: "phone", place: places.h3, name: "H3 (wants stream)", tone: h3 },
    { id: "h4", piece: "phone", place: places.h4, name: "H4 (idle)", tone: h4 },
  ];
  const links: LinkSpec[] = [
    ["srv", "r1", { tone: trunkTone, flow: trunkFlow }],
    ["r1", "sw", { tone: trunkTone, flow: trunkFlow }],
    ["sw", "h1", { tone: link1, flow: link1 === "done" || link1 === "active" ? 1 : 0 }],
    ["sw", "h2", { tone: link2, flow: link2 === "active" ? 1 : 0 }],
    ["sw", "h3", { tone: link3, flow: link3 === "done" || link3 === "active" ? 1 : 0 }],
    ["sw", "h4", { tone: link4, flow: link4 === "active" ? 1 : 0 }],
  ];
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "Unicast duplicates traffic per listener",
    text: "Two hosts (H1 and H3) request a 10 Mbps live video. With unicast (1-to-1), the server sends two separate streams, burning 20 Mbps on the trunk. For 1,000 viewers, that is 10 Gbps.",
    scene: deliveryScene({
      h1: "done",
      h2: "muted",
      h3: "done",
      h4: "muted",
      link1: "done",
      link2: "muted",
      link3: "done",
      link4: "muted",
      trunkTone: "active",
      trunkFlow: 2,
      props: [
        packetAt("u1", "h1", "srv", leftOf(places.h1), "10M -> H1", { tone: "done" }),
        packetAt("u2", "h3", "srv", leftOf(places.h3), "10M -> H3", { tone: "done" }),
      ],
    }),
    counters: counters({ Mode: "Unicast (1-to-1)", "Trunk load": "20 Mbps (2x)" }),
    lines: [0],
  },
  {
    title: "Broadcast hits every host on the LAN",
    text: "To send once, the server tries broadcast (ff:ff:ff:ff:ff:ff). Only 10 Mbps crosses the switch, but H2 and H4 receive every video frame and waste CPU dropping it.",
    scene: deliveryScene({
      h1: "done",
      h2: "active",
      h3: "done",
      h4: "active",
      link1: "done",
      link2: "active",
      link3: "done",
      link4: "active",
      trunkTone: "done",
      trunkFlow: 1,
      props: [
        packetAt("b1", "h1", "sw", leftOf(places.h1), "bcast", { tone: "done" }),
        packetAt("b2", "h2", "sw", leftOf(places.h2), "unwanted!", { tone: "active" }),
        packetAt("b4", "h4", "sw", leftOf(places.h4), "unwanted!", { tone: "active" }),
      ],
    }),
    counters: counters({ Mode: "Broadcast (1-to-all)", "Trunk load": "10 Mbps", "Wasted hosts": 2 }),
    lines: [1],
  },
  {
    title: "Routers stop broadcast at subnet edges",
    text: "Broadcast cannot scale across networks. Router R1 drops 255.255.255.255 at the subnet boundary so one noisy device cannot flood the entire internet.",
    callout: { kind: "idea", text: "Routers isolate broadcast domains; switches forward broadcasts to every port in a VLAN." },
    scene: deliveryScene({
      r1Down: true,
      h1: "muted",
      h2: "muted",
      h3: "muted",
      h4: "muted",
      props: [packetAt("stop", "r1", "srv", rightOf(places.r1), "drop bcast", { tone: "active", lost: true })],
    }),
    counters: counters({ Boundary: "Router R1", Forwarded: "0 packets" }),
    lines: [2],
  },
  {
    title: "Multicast sends once to a group IP",
    text: "The server transmits one 10 Mbps stream to multicast group 239.1.1.1 (from 224.0.0.0/4). Nobody receives it yet—hosts must opt in first.",
    scene: deliveryScene({
      h1: "muted",
      h2: "muted",
      h3: "muted",
      h4: "muted",
      link1: "muted",
      link2: "muted",
      link3: "muted",
      link4: "muted",
      trunkTone: "done",
      trunkFlow: 1,
      props: [packetAt("mc", "r1", "srv", leftOf(places.r1), "239.1.1.1", { tone: "done" })],
    }),
    counters: counters({ Group: "239.1.1.1", Subscribers: 0 }),
    lines: [3],
  },
  {
    title: "IGMP Join registers interested listeners",
    text: "H1 and H3 send IGMPv2/v3 Membership Reports (Join 239.1.1.1). Switch S1 snoops the joins and records ports H1 and H3 in its multicast table.",
    scene: deliveryScene({
      h1: "done",
      h2: "muted",
      h3: "done",
      h4: "muted",
      link1: "done",
      link2: "muted",
      link3: "done",
      link4: "muted",
      props: [
        packetAt("j1", "sw", "h1", leftOf(places.sw), "IGMP Join", { tone: "done" }),
        ...ruleTable("igmp", [-1, 11.5], [
          { id: "h", cells: ["Group IP", "MAC", "Ports"], tone: "muted" },
          { id: "g1", cells: ["239.1.1.1", "01:00:5e:01:01:01", "H1, H3"], tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Joined: "H1, H3", Ignored: "H2, H4" }),
    lines: [4],
  },
  {
    title: "Tree replication delivers to H1 and H3 only",
    text: "Now the server sends 10 Mbps once. Router R1 and Switch S1 replicate packets only down branches for H1 and H3; H2 and H4 stay completely quiet.",
    callout: { kind: "idea", text: "One trunk stream serves 2 or 2,000 listeners without waking non-subscribers." },
    scene: deliveryScene({
      h1: "done",
      h2: "muted",
      h3: "done",
      h4: "muted",
      link1: "done",
      link2: "muted",
      link3: "done",
      link4: "muted",
      trunkTone: "done",
      trunkFlow: 1,
      props: [
        packetAt("m1", "h1", "sw", leftOf(places.h1), "10M", { tone: "done" }),
        packetAt("m3", "h3", "sw", leftOf(places.h3), "10M", { tone: "done" }),
      ],
    }),
    counters: counters({ "Trunk load": "10 Mbps", Delivered: "H1, H3 only" }),
    lines: [5],
  },
  {
    title: "IGMP Leave prunes idle branches",
    text: "When H3 closes the stream, it sends an IGMP Leave message. R1 sends a Group-Specific Query; seeing no remaining interest on that branch, it stops forwarding to H3.",
    scene: deliveryScene({
      h1: "done",
      h2: "muted",
      h3: "muted",
      h4: "muted",
      link1: "done",
      link2: "muted",
      link3: "muted",
      link4: "muted",
      trunkTone: "done",
      trunkFlow: 1,
      props: [
        packetAt("lv", "r1", "h3", rightOf(places.r1), "IGMP Leave", { tone: "active" }),
        packetAt("m1b", "h1", "sw", leftOf(places.h1), "10M", { tone: "done" }),
      ],
    }),
    counters: counters({ Active: "H1 only", Pruned: "H3" }),
    lines: [6],
  },
  {
    title: "Without IGMP snooping, multicast floods",
    text: "If an L2 switch lacks IGMP snooping, it treats multicast MAC 01:00:5e:01:01:01 like unknown traffic and floods 10 Mbps out every port—turning multicast back into broadcast.",
    callout: { kind: "watch-out", text: "Enable IGMP snooping on switches and an IGMP querier on the VLAN so multicast stays pruned." },
    scene: deliveryScene({
      h1: "done",
      h2: "active",
      h3: "active",
      h4: "active",
      link1: "done",
      link2: "active",
      link3: "active",
      link4: "active",
      trunkTone: "done",
      trunkFlow: 1,
      props: [packetAt("fld", "h2", "sw", leftOf(places.h2), "flooded!", { tone: "active" })],
    }),
    counters: counters({ "Snooping off": "Floods all 4 ports" }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "Unicast duplicates per receiver (1-to-1). Broadcast interrupts everyone locally (1-to-all). Multicast + IGMP sends once and replicates at switches and routers only to joined listeners.",
    scene: deliveryScene({
      h1: "done",
      h2: "muted",
      h3: "done",
      h4: "muted",
      link1: "done",
      link2: "muted",
      link3: "done",
      link4: "muted",
      trunkTone: "done",
      trunkFlow: 1,
      props: [
        packetAt("ok1", "h1", "sw", leftOf(places.h1), "239.1.1.1", { tone: "done" }),
        packetAt("ok3", "h3", "sw", leftOf(places.h3), "239.1.1.1", { tone: "done" }),
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const listeners = readNumber(values.listeners, "Subscribed hosts", 1, 4);
  if (typeof listeners === "string") return { error: listeners };
  const mode = values.mode.trim().toLowerCase();
  if (mode !== "unicast" && mode !== "broadcast" && mode !== "multicast") {
    return { error: "Mode must be unicast, broadcast, or multicast." };
  }

  const hostStates = [0, 1, 2, 3].map((i) => i < listeners);
  const toneFor = (i: number): "done" | "active" | "muted" => {
    if (hostStates[i]) return "done";
    return mode === "broadcast" ? "active" : "muted";
  };
  const trunkMbps = mode === "unicast" ? listeners * 10 : 10;
  const reached = mode === "broadcast" ? 4 : listeners;

  return {
    steps: [
      {
        title: `${mode[0].toUpperCase() + mode.slice(1)} to ${count(listeners, "listener")}`,
        text:
          mode === "unicast"
            ? `Unicast sends ${count(listeners, "separate 10 Mbps stream")}, putting ${trunkMbps} Mbps on the server trunk.`
            : mode === "broadcast"
              ? `Broadcast uses 10 Mbps on the LAN, but interrupts all 4 hosts (${4 - listeners} unwanted) and stops at routers.`
              : `Multicast sends one 10 Mbps stream; IGMP delivers it to ${count(listeners, "joined host")} and leaves ${4 - listeners} quiet.`,
        scene: deliveryScene({
          h1: toneFor(0),
          h2: toneFor(1),
          h3: toneFor(2),
          h4: toneFor(3),
          link1: toneFor(0),
          link2: toneFor(1),
          link3: toneFor(2),
          link4: toneFor(3),
          trunkTone: mode === "unicast" && listeners > 1 ? "active" : "done",
          trunkFlow: mode === "unicast" ? Math.min(3, listeners) : 1,
        }),
        counters: counters({
          "Trunk Mbps": trunkMbps,
          "Hosts hit": reached,
          "Crosses router": mode === "broadcast" ? "No" : "Yes",
        }),
        lines: mode === "unicast" ? [0] : mode === "broadcast" ? [1, 2] : [4, 5],
      },
      {
        title: "Compare bandwidth and noise",
        text:
          mode === "unicast"
            ? `Bandwidth grows linearly: ${listeners} x 10 Mbps = ${trunkMbps} Mbps. Multicast would hold the trunk at 10 Mbps.`
            : mode === "broadcast"
              ? "Switching to multicast with IGMP keeps trunk load at 10 Mbps while shielding idle hosts."
              : `Only ${count(listeners, "port")} receive traffic at 10 Mbps total—zero wasted CPU on idle hosts.`,
        scene: deliveryScene({
          h1: toneFor(0),
          h2: toneFor(1),
          h3: toneFor(2),
          h4: toneFor(3),
          link1: toneFor(0),
          link2: toneFor(1),
          link3: toneFor(2),
          link4: toneFor(3),
          trunkTone: "done",
          trunkFlow: 1,
        }),
        counters: counters({ Mode: mode, "Trunk Mbps": trunkMbps, "Unwanted hosts": mode === "broadcast" ? 4 - listeners : 0 }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "unicast-multicast-broadcast",
  title: "Unicast, Broadcast, Multicast & IGMP",
  seoTitle: "Unicast, Broadcast, Multicast & IGMP Explained",
  description:
    "Compare 1-to-1 unicast, all-hosts broadcast, and IGMP join/leave multicast trees that deliver streams only to subscribed receivers.",
  intro:
    "Sending one live stream to many hosts poses a tradeoff between bandwidth and noise. Unicast duplicates traffic for every receiver, broadcast interrupts every host on a LAN and stops at routers, while IP multicast with IGMP builds a distribution tree reaching only subscribed listeners.",
  code: [
    "unicast: send N separate streams (N * rate)",
    "broadcast: send once to all hosts on subnet",
    "router: drop broadcast at subnet boundary",
    "multicast: send 1 stream to 224.0.0.0/4 group",
    "host wants stream -> send IGMP Join to router",
    "switch/router replicates only to joined branches",
    "host stops -> IGMP Leave prunes idle branch",
    "enable IGMP snooping so switches do not flood",
  ],
  steps,
  input: [
    { name: "listeners", label: "Subscribed hosts, 1 to 4", value: "2" },
    { name: "mode", label: "Mode: unicast, broadcast, or multicast", value: "multicast" },
  ],
  questions: [
    {
      after: "Routers stop broadcast at subnet edges",
      ask: "Why can you not stream video across the public internet using 255.255.255.255 broadcast?",
      options: [
        "Broadcast packets are too large for Ethernet",
        "Routers drop subnet broadcasts at the gateway instead of forwarding them",
        "TCP requires multicast MAC addresses",
      ],
      answer: 1,
      why: "Routers terminate broadcast domains at Layer 3 boundaries to prevent one LAN's traffic from flooding the internet.",
    },
    {
      after: "IGMP Leave prunes idle branches",
      ask: "What happens when a switch runs without IGMP snooping in a multicast VLAN?",
      options: [
        "It blocks all multicast packets",
        "It floods multicast frames out every port like broadcast traffic",
        "It converts multicast into unicast TCP streams",
      ],
      answer: 1,
      why: "Without IGMP snooping, an L2 switch does not learn which ports sent Joins and floods multicast to every port.",
    },
  ],
  notes: [
    {
      title: "IPv4 address ranges",
      list: [
        "Unicast: one-to-one host IP inside a subnet (e.g. 192.0.2.10).",
        "Broadcast: 255.255.255.255 (limited) or subnet-directed broadcast like 192.0.2.255 (MAC ff:ff:ff:ff:ff:ff).",
        "Multicast: 224.0.0.0/4 (224.0.0.0–239.255.255.255), mapped to 01:00:5e:xx:xx:xx MAC addresses.",
      ],
    },
    {
      title: "IGMP vs PIM",
      paragraphs: [
        "IGMP runs on the last hop between hosts and their local router/switch to signal Join and Leave. Across multiple routers in a network, Protocol Independent Multicast (PIM) builds the shared or source-specific routing tree.",
      ],
    },
    {
      title: "IPv6 replaced broadcast",
      paragraphs: [
        "IPv6 eliminates broadcast entirely. Protocols like Neighbor Discovery (NDP) use targeted solicited-node multicast groups instead of interrupting every host on the wire.",
      ],
    },
  ],
  keywords: ["unicast", "broadcast", "multicast", "IGMP", "IGMP snooping", "224.0.0.0/4", "PIM", "multicast tree"],
  related: [
    { path: "/networking/arp-address-resolution", why: "See how IPv4 ARP relies on L2 broadcast while IPv6 NDP uses multicast." },
    { path: "/networking/vlans-and-802-1q", why: "Learn how VLANs bound broadcast and multicast domains on switches." },
    { path: "/networking/ospf-areas-and-dr", why: "See real multicast in action with OSPF's 224.0.0.5 and 224.0.0.6." },
  ],
};
