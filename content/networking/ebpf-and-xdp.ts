import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, topology, windowSlots, type Place } from "../networking";

const NODES: Record<string, Place> = {
  nic: [-10, 3.5],
  xdp: [-3, 3.5],
  kernel: [4, 6],
  app: [11, 2],
};

const RX_ORIGIN: [number, number] = [-4.8, 11.5];

type SlotAction = "drop" | "pass" | "tx" | "skb" | "idle";

const slotLook: Record<SlotAction, { tone: Tone; height: number; pulse?: boolean }> = {
  drop: { tone: "active", height: 0.16, pulse: true },
  pass: { tone: "done", height: 0.44 },
  tx: { tone: "base", height: 0.56 },
  skb: { tone: "active", height: 0.62 },
  idle: { tone: "muted", height: 0.22 },
};

function drawScene(
  slots: { label: string; action: SlotAction }[],
  {
    xdpTone,
    kernelTone,
    appTone,
    kernelPulse = false,
    flowNic = 1,
    flowKernel = 0,
    flowRedirect = 0,
    packets = [],
  }: {
    xdpTone?: Tone;
    kernelTone?: Tone;
    appTone?: Tone;
    kernelPulse?: boolean;
    flowNic?: number;
    flowKernel?: number;
    flowRedirect?: number;
    packets?: Entity[];
  } = {},
): Scene {
  return topology(
    [
      { id: "nic", piece: "gate", place: NODES.nic, name: "NIC RX Ring" },
      { id: "xdp", piece: "router", place: NODES.xdp, name: "XDP Driver Hook", tone: xdpTone },
      { id: "kernel", piece: "server", place: NODES.kernel, name: "Kernel sk_buff", tone: kernelTone, pulse: kernelPulse },
      { id: "app", piece: "server", place: NODES.app, name: "User App / AF_XDP", tone: appTone },
    ],
    [
      ["nic", "xdp", { tone: xdpTone ?? "base", ...(flowNic ? { flow: flowNic } : {}) }],
      ["xdp", "kernel", { tone: kernelTone ?? "base", ...(flowKernel ? { flow: flowKernel } : {}) }],
      ["kernel", "app", { tone: kernelTone ?? "base", ...(flowKernel ? { flow: flowKernel } : {}) }],
      ["xdp", "app", { tone: "done", dashed: true, ...(flowRedirect ? { flow: flowRedirect } : {}) }],
    ],
    [
      ...windowSlots(
        "rx",
        RX_ORIGIN,
        slots.map(({ label, action }) => ({ text: label, ...slotLook[action] })),
      ),
      ...packets,
    ],
  );
}

const steps: Step[] = [
  {
    title: "sk_buff allocation caps packet rates",
    text: "Normal Linux sockets allocate a ~256-byte `sk_buff` struct, parse headers, and walk Netfilter for every packet. Under a 14.88 Mpps SYN flood, CPUs drown before `iptables` can drop them.",
    scene: drawScene(
      [
        { label: "SYN!", action: "skb" },
        { label: "SYN!", action: "skb" },
        { label: "SYN!", action: "skb" },
        { label: "SYN!", action: "skb" },
        { label: "HTTP", action: "skb" },
        { label: "SYN!", action: "skb" },
        { label: "SYN!", action: "skb" },
        { label: "SYN!", action: "skb" },
      ],
      {
        kernelTone: "active",
        kernelPulse: true,
        flowNic: 2,
        flowKernel: 2,
        packets: [packetAt("flood", "kernel", "xdp", leftOf(NODES.kernel), "14.88 Mpps", { tone: "active" })],
      },
    ),
    counters: counters({ "Flood rate": "14.88 Mpps", "sk_buff": "256 B alloc", CPU: "100% stalled" }),
  },
  {
    title: "XDP hooks into the NIC RX driver",
    text: "eXpress Data Path (XDP) runs an eBPF program the instant a packet lands in the NIC's DMA RX ring buffer—before `sk_buff` allocation, conntrack, or sockets exist.",
    callout: { kind: "idea", text: "At 100 Gbps line rate, XDP gives you a ~67 ns fast path right on raw ring frames." },
    scene: drawScene(
      [
        { label: "R0", action: "pass" },
        { label: "R1", action: "pass" },
        { label: "R2", action: "pass" },
        { label: "R3", action: "pass" },
        { label: "R4", action: "idle" },
        { label: "R5", action: "idle" },
        { label: "R6", action: "idle" },
        { label: "R7", action: "idle" },
      ],
      {
        xdpTone: "done",
        flowNic: 1,
        packets: [packetAt("ring", "xdp", "nic", leftOf(NODES.xdp), "raw frame", { tone: "done" })],
      },
    ),
    counters: counters({ Hook: "NIC driver RX", "sk_buff alloc": "0 bytes", Latency: "~30 ns" }),
    lines: [0, 1],
  },
  {
    title: "The eBPF verifier proves safety at load",
    text: "Before loading bytecode into the kernel, the eBPF verifier statically checks every branch, bounds-checked pointer (`data + off <= data_end`), and bounded loop so the driver can never crash.",
    scene: drawScene(
      [
        { label: "data", action: "pass" },
        { label: "eth", action: "pass" },
        { label: "ip", action: "pass" },
        { label: "tcp", action: "pass" },
        { label: "end", action: "tx" },
        { label: "map", action: "tx" },
        { label: "safe", action: "pass" },
        { label: "JIT", action: "pass" },
      ],
      { xdpTone: "done", flowNic: 0 },
    ),
    counters: counters({ Verifier: "Static DAG check", Bounds: "Proven safe", Compile: "Native JIT" }),
    lines: [1, 2],
  },
  {
    title: "XDP_DROP discards floods at wire speed",
    text: "Matching a DDoS source IP in an eBPF hash map returns `XDP_DROP`. The driver immediately recycles that RX ring descriptor—dropping 24+ Mpps per CPU core with zero `sk_buff` allocations.",
    callout: { kind: "idea", text: "XDP drops malicious packets ~10x faster than iptables PREROUTING on the exact same hardware." },
    scene: drawScene(
      [
        { label: "DROP", action: "drop" },
        { label: "DROP", action: "drop" },
        { label: "HTTP", action: "pass" },
        { label: "DROP", action: "drop" },
        { label: "DROP", action: "drop" },
        { label: "HTTP", action: "pass" },
        { label: "DROP", action: "drop" },
        { label: "DROP", action: "drop" },
      ],
      {
        xdpTone: "done",
        kernelTone: "done",
        flowNic: 2,
        flowKernel: 0.5,
        packets: [
          packetAt("drp", "xdp", "nic", leftOf(NODES.xdp), "XDP_DROP", { lost: true }),
          packetAt("ok", "kernel", "xdp", leftOf(NODES.kernel), "HTTP ok", { tone: "done" }),
        ],
      },
    ),
    counters: counters({ Dropped: "24 Mpps/core", "sk_buff": "Clean only", CPU: "~18%" }),
    lines: [3, 4],
  },
  {
    title: "XDP_PASS sends clean traffic up the stack",
    text: "Legitimate packets return `XDP_PASS`. The NIC driver allocates an `sk_buff` only for those clean flows and delivers them up through Linux TCP/IP to the application socket.",
    scene: drawScene(
      [
        { label: "PASS", action: "pass" },
        { label: "PASS", action: "pass" },
        { label: "PASS", action: "pass" },
        { label: "PASS", action: "pass" },
        { label: "idle", action: "idle" },
        { label: "idle", action: "idle" },
        { label: "idle", action: "idle" },
        { label: "idle", action: "idle" },
      ],
      {
        xdpTone: "done",
        kernelTone: "done",
        appTone: "done",
        flowNic: 1,
        flowKernel: 1,
        packets: [packetAt("up", "app", "kernel", leftOf(NODES.app), "XDP_PASS", { tone: "done" })],
      },
    ),
    counters: counters({ Action: "XDP_PASS", Socket: "Normal TCP/IP", Apps: "Unmodified" }),
    lines: [5],
  },
  {
    title: "XDP_TX & XDP_REDIRECT steer L4 traffic",
    text: "A load balancer rewrites MAC/IP headers in place and returns `XDP_TX` (hairpin out the same NIC) or `XDP_REDIRECT` (straight to another NIC or an `AF_XDP` zero-copy user socket).",
    scene: drawScene(
      [
        { label: "REDIR", action: "tx" },
        { label: "REDIR", action: "tx" },
        { label: "TX", action: "tx" },
        { label: "TX", action: "tx" },
        { label: "REDIR", action: "tx" },
        { label: "REDIR", action: "tx" },
        { label: "idle", action: "idle" },
        { label: "idle", action: "idle" },
      ],
      {
        xdpTone: "done",
        appTone: "done",
        flowNic: 1.5,
        flowRedirect: 1.5,
        packets: [packetAt("redir", "app", "xdp", leftOf(NODES.app), "AF_XDP 0-copy", { tone: "done" })],
      },
    ),
    counters: counters({ Kernel: "Bypassed", Action: "XDP_REDIRECT", Copy: "Zero-copy" }),
    lines: [6],
  },
  {
    title: "Driver limits and stateless trade-offs",
    text: "Native XDP needs NIC driver support (fallback Generic XDP runs after `sk_buff` and loses speed). XDP handles one frame at a time with no built-in TCP reassembly unless tracked in eBPF maps.",
    callout: { kind: "watch-out", text: "Always verify native driver mode vs generic SKB mode—generic XDP adds sk_buff overhead back." },
    scene: drawScene(
      [
        { label: "SKB!", action: "skb" },
        { label: "SKB!", action: "skb" },
        { label: "NAT", action: "pass" },
        { label: "NAT", action: "pass" },
        { label: "lim", action: "idle" },
        { label: "lim", action: "idle" },
        { label: "lim", action: "idle" },
        { label: "lim", action: "idle" },
      ],
      { kernelTone: "active", flowNic: 1, flowKernel: 1 },
    ),
    counters: counters({ "Native XDP": "24+ Mpps", "Generic mode": "~3 Mpps (skb)", State: "eBPF maps" }),
  },
  {
    title: "The whole idea",
    text: "eBPF + XDP runs verified sandboxed bytecode on raw NIC RX ring descriptors before `sk_buff` allocation—dropping floods, forwarding L4, or redirecting zero-copy frames at wire speed.",
    scene: drawScene(
      [
        { label: "DROP", action: "drop" },
        { label: "PASS", action: "pass" },
        { label: "REDIR", action: "tx" },
        { label: "PASS", action: "pass" },
        { label: "DROP", action: "drop" },
        { label: "TX", action: "tx" },
        { label: "PASS", action: "pass" },
        { label: "REDIR", action: "tx" },
      ],
      { xdpTone: "done", kernelTone: "done", appTone: "done", flowNic: 1, flowKernel: 0.6, flowRedirect: 1 },
    ),
    counters: counters({ Verifier: "Safe kernel JIT", "Fast path": "Before sk_buff", Actions: "DROP/PASS/TX" }),
  },
];

export const build: BuildSteps = (values) => {
  const floodPct = readNumber(values.floodPct, "Flood traffic %", 0, 100);
  if (typeof floodPct === "string") return { error: floodPct };
  const totalMpps = readNumber(values.mpps, "Offered Mpps", 1, 40);
  if (typeof totalMpps === "string") return { error: totalMpps };

  const droppedSlots = Math.round((floodPct / 100) * 8);
  const droppedMpps = Math.round((totalMpps * floodPct) / 100);
  const passedMpps = totalMpps - droppedMpps;

  const slowSlots = Array.from({ length: 8 }, (_, i) => ({
    label: i < droppedSlots ? "SYN!" : "HTTP",
    action: "skb" as SlotAction,
  }));
  const xdpSlots = Array.from({ length: 8 }, (_, i) => ({
    label: i < droppedSlots ? "DROP" : "PASS",
    action: (i < droppedSlots ? "drop" : "pass") as SlotAction,
  }));

  return {
    steps: [
      {
        title: `Without XDP: ${totalMpps} Mpps hits sk_buff`,
        text: `At ${totalMpps} Mpps (${floodPct}% attack traffic), the kernel allocates ${totalMpps} million sk_buff structs per second before iptables inspects anything.`,
        scene: drawScene(slowSlots, {
          kernelTone: "active",
          kernelPulse: true,
          flowNic: 2,
          flowKernel: 2,
          packets: [packetAt("b-slow", "kernel", "xdp", leftOf(NODES.kernel), `${totalMpps} Mpps`, { tone: "active" })],
        }),
        counters: counters({ "Total rate": `${totalMpps} Mpps`, "sk_buff/s": `${totalMpps}M`, Dropped: "Late (iptables)" }),
        lines: [0],
      },
      {
        title: `XDP drops ${droppedMpps} Mpps, passes ${passedMpps}`,
        text: `XDP drops ${droppedMpps} Mpps (${floodPct}%) in the RX ring with zero sk_buff allocations, forwarding only ${passedMpps} Mpps to the kernel.`,
        scene: drawScene(xdpSlots, {
          xdpTone: "done",
          kernelTone: "done",
          appTone: "done",
          flowNic: 1.5,
          flowKernel: passedMpps > 0 ? 0.8 : 0,
          packets: [
            ...(droppedMpps > 0 ? [packetAt("b-drp", "xdp", "nic", leftOf(NODES.xdp), `-${droppedMpps}M`, { lost: true })] : []),
            ...(passedMpps > 0 ? [packetAt("b-ok", "kernel", "xdp", leftOf(NODES.kernel), `${passedMpps}M ok`, { tone: "done" })] : []),
          ],
        }),
        counters: counters({ XDP_DROP: `${droppedMpps} Mpps`, XDP_PASS: `${passedMpps} Mpps`, Saved: `${floodPct}% CPU` }),
        lines: [1, 2, 3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ebpf-and-xdp",
  title: "eBPF & XDP NIC-Driver Fast Path",
  seoTitle: "eBPF & XDP Explained: Wire-Speed Packet Fast Path",
  description:
    "See how eBPF and XDP run verified programs on raw NIC RX ring slots before sk_buff allocation to drop floods or steer packets fast.",
  intro:
    "By the time Linux allocates an `sk_buff` and invokes `iptables`, a multi-million-packet flood has already exhausted the CPU. eBPF and XDP execute verified programs straight inside the NIC driver RX ring before any kernel packet metadata is allocated.",
  code: [
    "SEC(\"xdp\") int filter(struct xdp_md *ctx) {",
    "  if (hdr + sizeof(*ip) > ctx->data_end)",
    "    return XDP_PASS; // verifier bound check",
    "  if (bpf_map_lookup(&blocklist, &ip->saddr))",
    "    return XDP_DROP; // free RX ring slot",
    "  return XDP_PASS;   // build sk_buff for app",
    "} // or XDP_TX / XDP_REDIRECT to AF_XDP",
  ],
  steps,
  input: [
    { name: "floodPct", label: "Blocked flood share % (0-100)", value: "75" },
    { name: "mpps", label: "Incoming packet rate Mpps (1-40)", value: "20" },
  ],
  questions: [
    {
      after: "XDP hooks into the NIC RX driver",
      ask: "Why can XDP_DROP discard packets far faster than an iptables DROP rule?",
      options: [
        "XDP runs directly on raw RX ring buffers before sk_buff allocation and Netfilter hooks",
        "XDP encrypts packets in hardware before reading the IP header",
        "iptables only runs inside user-space containers",
      ],
      answer: 0,
      why: "Skipping the ~256-byte sk_buff allocation, protocol parsing, and Netfilter traversal saves hundreds of CPU cycles per dropped packet.",
    },
    {
      after: "The eBPF verifier proves safety at load",
      ask: "What prevents a buggy eBPF XDP program from reading out-of-bounds memory and crashing the Linux kernel?",
      options: [
        "XDP runs inside a Python interpreter with garbage collection",
        "The kernel eBPF verifier statically validates pointer bounds and termination before JIT loading",
        "The NIC resets automatically if a pointer is invalid",
      ],
      answer: 1,
      why: "At program load time, the eBPF verifier walks all execution paths and rejects any program lacking explicit bounds checks against ctx->data_end.",
    },
  ],
  notes: [
    {
      title: "The five XDP return codes",
      list: [
        "XDP_DROP: discard the packet immediately and recycle the RX ring descriptor.",
        "XDP_PASS: allocate sk_buff and pass the packet up to the normal kernel network stack.",
        "XDP_TX: bounce the packet back out the same NIC interface (useful for L4 DSR load balancers).",
        "XDP_REDIRECT: forward to another NIC, another CPU core, or a zero-copy AF_XDP user socket.",
        "XDP_ABORTED: indicates a runtime error and drops the packet with a tracepoint alert.",
      ],
    },
    {
      title: "XDP vs TC eBPF hooks",
      paragraphs: [
        "XDP operates only on ingress before `sk_buff` exists. Linux Traffic Control (`tc` / `cls_bpf`) runs slightly later on both ingress and egress with full `sk_buff` metadata—making `tc` ideal when you need egress filtering or socket tags.",
      ],
    },
    {
      title: "Real-world deployments",
      paragraphs: [
        "Cloudflare mitigates multi-terabit DDoS attacks with XDP (`L4Drop`), Meta's Katran load balances data-center traffic with `XDP_TX`, and Cilium accelerates Kubernetes pod routing using eBPF + XDP.",
      ],
    },
  ],
  keywords: ["ebpf", "xdp", "express data path", "sk_buff", "af_xdp", "ddos mitigation", "linux kernel", "rx ring"],
  related: [
    { path: "/networking/ddos-scrubbing-centers", why: "How edge scrubbing centers drop volumetric floods using XDP." },
    { path: "/security/firewalls", why: "Comparing traditional stateful Netfilter rules against driver-level filtering." },
    { path: "/networking/sr-iov-and-dpdk", why: "When full kernel bypass in user space goes even further than XDP." },
  ],
};
