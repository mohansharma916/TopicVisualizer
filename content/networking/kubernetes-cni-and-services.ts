import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, wordRow, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  podA: [-10, 4],
  node1: [-3, 4],
  node2: [4, 4],
  podB: [11, 1],
  podC: [11, 7],
};

type DrawOpts = {
  podATone?: Tone;
  node1Tone?: Tone;
  node2Tone?: Tone;
  podBTone?: Tone;
  podCTone?: Tone;
  overlay?: boolean;
  flow1?: number;
  flowOverlay?: number;
  flowB?: number;
  flowC?: number;
  tableRows?: { id: string; cells: string[]; tone?: Tone }[];
  packets?: Entity[];
  extra?: Entity[];
};

function draw({
  podATone,
  node1Tone,
  node2Tone,
  podBTone,
  podCTone,
  overlay = true,
  flow1,
  flowOverlay,
  flowB,
  flowC,
  tableRows,
  packets = [],
  extra = [],
}: DrawOpts = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "podA", piece: "server", place: NODES.podA, name: "Pod A (10.244.1.5)", tone: podATone },
    { id: "node1", piece: "router", place: NODES.node1, name: "Node 1 + kube-proxy", tone: node1Tone },
    { id: "node2", piece: "router", place: NODES.node2, name: "Node 2 (10.244.2/24)", tone: node2Tone },
    { id: "podB", piece: "server", place: NODES.podB, name: "Pod B (10.244.2.8)", tone: podBTone },
    { id: "podC", piece: "server", place: NODES.podC, name: "Pod C (10.244.2.9)", tone: podCTone },
  ];
  const links: LinkSpec[] = [
    ["podA", "node1", { tone: podATone ?? "base", ...(flow1 ? { flow: flow1 } : {}) }],
    ["node1", "node2", { tone: overlay ? "done" : "base", dashed: overlay, ...(flowOverlay ? { flow: flowOverlay } : {}) }],
    ["node2", "podB", { tone: podBTone ?? "base", ...(flowB ? { flow: flowB } : {}) }],
    ["node2", "podC", { tone: podCTone ?? "base", ...(flowC ? { flow: flowC } : {}) }],
  ];
  return topology(nodes, links, [
    ...(tableRows
      ? ruleTable("svc-tbl", [-3.5, 11.5], [
          { id: "hdr", cells: ["Match / Key", "Mode", "Target"], tone: "muted" },
          ...tableRows,
        ])
      : []),
    ...packets,
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Pod IPs are ephemeral across nodes",
    text: "Pod A (`10.244.1.5`) on Node 1 calls an API running on Node 2 (`10.244.2.8`). When Pod B restarts or scales, its IP changes—clients cannot hardcode pod IPs.",
    scene: draw({
      podATone: "active",
      podBTone: "active",
      overlay: false,
      packets: [packetAt("ephem", "node1", "podA", leftOf(NODES.node1), "10.244.2.8?", { lost: true })],
    }),
    counters: counters({ "Pod A": "10.244.1.5", "Pod B": "restarting", Problem: "IPs churn" }),
  },
  {
    title: "CNI assigns every pod a unique cluster IP",
    text: "The CNI plugin wires each pod's netns to its node via `veth` and hands Node 1 `10.244.1.0/24` and Node 2 `10.244.2.0/24`. Every pod gets a flat cluster-wide IP.",
    scene: draw({
      podATone: "done",
      podBTone: "done",
      podCTone: "done",
      overlay: false,
      tableRows: [
        { id: "c1", cells: ["Node 1 CIDR", "CNI IPAM", "10.244.1.0/24"], tone: "done" },
        { id: "c2", cells: ["Node 2 CIDR", "CNI IPAM", "10.244.2.0/24"], tone: "done" },
      ],
    }),
    counters: counters({ "Node 1 CIDR": "10.244.1/24", "Node 2 CIDR": "10.244.2/24", "Pod NAT": "None" }),
    lines: [0],
  },
  {
    title: "Cross-node pod traffic rides a CNI overlay",
    text: "When Pod A sends to `10.244.2.8`, Node 1 encapsulates the packet inside VXLAN (or routes via BGP) to Node 2. Node 2 decapsulates it and delivers straight to Pod B.",
    callout: { kind: "idea", text: "Kubernetes guarantees every pod can reach every other pod by IP without SNAT." },
    scene: draw({
      podATone: "done",
      node1Tone: "done",
      node2Tone: "done",
      podBTone: "done",
      flow1: 1,
      flowOverlay: 1,
      flowB: 1,
      packets: [
        packetAt("tun1", "node2", "node1", leftOf(NODES.node2), "VXLAN 2.8", { tone: "done" }),
        packetAt("tun2", "podB", "node2", leftOf(NODES.podB), "10.244.2.8", { tone: "done" }),
      ],
    }),
    counters: counters({ Encap: "VXLAN UDP/4789", "Inner dst": "10.244.2.8", Hop: "Node1->Node2" }),
    lines: [1],
  },
  {
    title: "ClusterIP provides a stable virtual IP",
    text: "A Kubernetes Service allocates a virtual IP (`10.96.0.42:80`) backed by Pods B and C. No network card actually owns `10.96.0.42`—it lives purely in forwarding rules on every node.",
    scene: draw({
      node1Tone: "active",
      tableRows: [
        { id: "vip", cells: ["10.96.0.42:80", "ClusterIP", "Pods B, C"], tone: "active" },
      ],
      packets: [packetAt("vip-p", "node1", "podA", leftOf(NODES.node1), "dst 10.96.0.42", { tone: "active" })],
    }),
    counters: counters({ ClusterIP: "10.96.0.42:80", Backends: "2 pods", NIC: "Virtual only" }),
    lines: [2],
  },
  {
    title: "kube-proxy translates ClusterIP via DNAT",
    text: "On Node 1, `kube-proxy` iptables chains match `dst=10.96.0.42:80`, roll `50%` probability, and DNAT the destination to `10.244.2.9:8080` (Pod C) before sending across the overlay.",
    scene: draw({
      node1Tone: "done",
      node2Tone: "done",
      podCTone: "done",
      flow1: 1,
      flowOverlay: 1,
      flowC: 1,
      packets: [
        packetAt("dnat1", "node2", "node1", leftOf(NODES.node2), "DNAT->2.9", { tone: "done" }),
        packetAt("dnat2", "podC", "node2", leftOf(NODES.podC), ":8080", { tone: "done" }),
      ],
      tableRows: [
        { id: "r1", cells: ["10.96.0.42:80", "50% prob", "-> 10.244.2.8:8080"] },
        { id: "r2", cells: ["10.96.0.42:80", "50% prob", "-> 10.244.2.9:8080"], tone: "done" },
      ],
    }),
    counters: counters({ "Before DNAT": "10.96.0.42:80", "After DNAT": "10.244.2.9:8080", Weight: "50%" }),
    lines: [3, 4],
  },
  {
    title: "conntrack reverses DNAT on the reply",
    text: "Pod C replies to `10.244.1.5` with source `10.244.2.9`. Node 1's `conntrack` table remembers the flow and rewrites source back to `10.96.0.42:80` so Pod A accepts the packet.",
    callout: { kind: "watch-out", text: "Without reverse NAT via conntrack, Pod A drops replies from 10.244.2.9 because it connected to 10.96.0.42." },
    scene: draw({
      podATone: "done",
      node1Tone: "done",
      podCTone: "done",
      flow1: -1,
      flowOverlay: -1,
      flowC: -1,
      packets: [packetAt("rep", "podA", "node1", rightOf(NODES.podA), "src 10.96.0.42", { tone: "done" })],
      tableRows: [
        { id: "ct", cells: ["conntrack", "10.244.2.9", "un-DNAT -> 10.96.0.42"], tone: "done" },
      ],
    }),
    counters: counters({ "Reply src in": "10.244.2.9", "Reply src out": "10.96.0.42", Socket: "Matches!" }),
    lines: [5],
  },
  {
    title: "iptables O(N) chains vs IPVS and eBPF",
    text: "At 10,000 Services, sequential `iptables` rules scan linearly per new flow—burning CPU. IPVS uses O(1) kernel hash tables, while Cilium eBPF translates ClusterIP at `connect()` before packets are built.",
    callout: { kind: "cost", text: "Large clusters move from iptables O(N) to IPVS or eBPF O(1) to eliminate rule-sync latency." },
    scene: draw({
      node1Tone: "active",
      extra: wordRow("modes", [-4.2, 11.5], [
        { text: "iptables: O(N)", tone: "active" },
        { text: "IPVS: O(1) hash", tone: "done" },
        { text: "eBPF: socket hook", tone: "done" },
      ]),
    }),
    counters: counters({ "10k Services": "iptables slow", IPVS: "O(1) hash", eBPF: "No iptables" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "CNI provides flat pod-to-pod IPs across nodes via overlays or BGP, while Services expose a stable virtual ClusterIP translated on the fly via iptables, IPVS, or eBPF.",
    scene: draw({
      podATone: "done",
      node1Tone: "done",
      node2Tone: "done",
      podBTone: "done",
      podCTone: "done",
      flow1: 1,
      flowOverlay: 1,
      flowB: 1,
      flowC: 1,
      tableRows: [
        { id: "k1", cells: ["Pod-to-Pod", "CNI", "10.244.x.y overlay"], tone: "done" },
        { id: "k2", cells: ["Service VIP", "kube-proxy", "DNAT -> Endpoints"], tone: "done" },
      ],
    }),
    counters: counters({ "Pod network": "CNI flat IP", "Service VIP": "ClusterIP DNAT", Scale: "IPVS / eBPF" }),
  },
];

export const build: BuildSteps = (values) => {
  const backends = readNumber(values.backends, "Backend pods", 2, 10);
  if (typeof backends === "string") return { error: backends };
  const mode = values.mode.trim().toLowerCase();
  if (!["iptables", "ipvs", "ebpf"].includes(mode)) {
    return { error: "Mode must be iptables, ipvs, or ebpf." };
  }

  const pct = Math.round(100 / backends);
  const complexity = mode === "iptables" ? "O(N) rules" : mode === "ipvs" ? "O(1) hash" : "O(1) eBPF map";

  return {
    steps: [
      {
        title: `ClusterIP 10.96.0.42 across ${backends} pods`,
        text: `kube-proxy (${mode}) distributes ClusterIP traffic across ${backends} endpoints (~${pct}% each) with ${complexity} lookup cost.`,
        scene: draw({
          node1Tone: "done",
          tableRows: [
            { id: "bm", cells: ["10.96.0.42:80", mode, `${backends} pods (~${pct}%)`], tone: "done" },
            { id: "bc", cells: ["Lookup cost", mode, complexity], tone: mode === "iptables" ? "active" : "done" },
          ],
        }),
        counters: counters({ Backends: backends, "Share / pod": `${pct}%`, Lookup: complexity }),
        lines: [2, 3, 6],
      },
      {
        title: `DNAT + overlay delivery via ${mode}`,
        text: `Pod A connects to 10.96.0.42:80; ${mode} selects Pod C (10.244.2.9:8080) and sends it across the Node 1 -> Node 2 overlay.`,
        scene: draw({
          podATone: "done",
          node1Tone: "done",
          node2Tone: "done",
          podCTone: "done",
          flow1: 1,
          flowOverlay: 1,
          flowC: 1,
          packets: [packetAt("b-dnat", "podC", "node2", leftOf(NODES.podC), "10.244.2.9", { tone: "done" })],
        }),
        counters: counters({ VIP: "10.96.0.42", Selected: "10.244.2.9:8080", Mode: mode }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "kubernetes-cni-and-services",
  title: "Kubernetes CNI, Pods & ClusterIP",
  seoTitle: "Kubernetes CNI, Pod Networking & ClusterIP Explained",
  description:
    "See how Kubernetes CNI connects pods across nodes and how kube-proxy translates virtual ClusterIPs with iptables, IPVS, and eBPF.",
  intro:
    "Kubernetes gives every pod its own routable IP across nodes, even though pod IPs come and go constantly. A Container Network Interface (CNI) handles cross-node pod routing, while ClusterIP Services add a stable virtual IP via kernel DNAT or eBPF.",
  code: [
    "cni.allocate(pod, node_cidr) // veth + bridge",
    "route_pod(dst_ip) -> encap_vxlan(dst_node)",
    "service_vip = 10.96.0.42:80 // virtual IP",
    "on outbound_to(service_vip):",
    "  pod = pick_endpoint(endpoints) // DNAT",
    "  conntrack.save_reverse_mapping(pod, vip)",
    "// Scale: iptables O(N) -> IPVS/eBPF O(1)",
  ],
  steps,
  input: [
    { name: "backends", label: "Service backend pods (2-10)", value: "3" },
    { name: "mode", label: "Proxy mode (iptables, ipvs, ebpf)", value: "iptables" },
  ],
  questions: [
    {
      after: "ClusterIP provides a stable virtual IP",
      ask: "Which network interface in a Kubernetes cluster actually holds the ClusterIP address 10.96.0.42?",
      options: [
        "Only the API server's eth0 interface",
        "No real NIC owns it—it exists as kernel forwarding/NAT rules on every node",
        "Pod B's loopback interface inside its namespace",
      ],
      answer: 1,
      why: "A ClusterIP is a purely virtual address intercepted by iptables, IPVS, or eBPF on each node and translated to real backend pod IPs.",
    },
    {
      after: "conntrack reverses DNAT on the reply",
      ask: "Why must Node 1 rewrite the source IP on Pod C's reply back to 10.96.0.42?",
      options: [
        "Pod A opened its TCP socket to 10.96.0.42 and would reject packets from 10.244.2.9",
        "VXLAN tunnels cannot carry 10.244.x.y addresses",
        "Kubernetes forbids pods from seeing any 10.244 IP",
      ],
      answer: 0,
      why: "TCP matches packets by 4-tuple; if Pod A sent SYN to 10.96.0.42, the kernel expects SYN-ACK from 10.96.0.42, so conntrack must un-DNAT the reply.",
    },
  ],
  notes: [
    {
      title: "The Kubernetes networking model",
      list: [
        "Every pod gets its own IP address (no port collisions inside a pod).",
        "Pods on any node can reach all pods on all other nodes without NAT.",
        "Agents on a node can communicate with all pods on that node.",
      ],
    },
    {
      title: "Overlay vs native VPC/BGP routing",
      paragraphs: [
        "VXLAN/Geneve overlays work on any underlying network at the cost of a ~50-byte header and encap CPU. BGP (Calico) or cloud VPC ENI plugins (AWS VPC CNI) route pod IPs natively without tunneling.",
      ],
    },
    {
      title: "Why eBPF replaces kube-proxy",
      paragraphs: [
        "Cilium attaches eBPF programs to socket connect() and TC hooks, looking up ClusterIP backends in O(1) hash maps and avoiding huge sequential iptables chains during rolling deploys.",
      ],
    },
  ],
  keywords: ["kubernetes networking", "cni", "clusterip", "kube-proxy", "iptables", "ipvs", "ebpf", "vxlan"],
  related: [
    { path: "/networking/linux-network-namespaces", why: "The netns, veth, and bridge building blocks inside every Kubernetes node." },
    { path: "/networking/vxlan-overlay-networks", why: "How VXLAN encapsulates L2/L3 pod traffic across nodes." },
    { path: "/networking/service-mesh-and-sidecars", why: "Adding L7 retries, mTLS, and canary splits on top of CNI and ClusterIP." },
  ],
};
