import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { headerStack, leftOf, packetAt, rightOf, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  cpu0: [-9.5, 0.5],
  gpu0: [-9.5, 5],
  nic0: [-4, 3],
  leaf: [1.5, 3],
  nic1: [7, 3],
  gpu1: [12, 5],
};

function drawRoce({
  cpuTone,
  gpu0Tone,
  nic0Tone,
  leafTone,
  leafPulse = false,
  leafDown = false,
  nic1Tone,
  nic1Down = false,
  gpu1Tone,
  gpu0Down = false,
  bypassCpu = true,
  flowFabric = 1,
  props = [],
}: {
  cpuTone?: Tone;
  gpu0Tone?: Tone;
  nic0Tone?: Tone;
  leafTone?: Tone;
  leafPulse?: boolean;
  leafDown?: boolean;
  nic1Tone?: Tone;
  nic1Down?: boolean;
  gpu1Tone?: Tone;
  gpu0Down?: boolean;
  bypassCpu?: boolean;
  flowFabric?: number;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "cpu0", piece: "server", place: NODES.cpu0, name: bypassCpu ? "Host CPU (bypassed)" : "Host CPU + RAM", tone: bypassCpu ? "muted" : cpuTone, down: bypassCpu },
    { id: "gpu0", piece: "database", place: NODES.gpu0, name: gpu0Down ? "GPU-0 (idle)" : "GPU-0 HBM", tone: gpu0Tone, down: gpu0Down },
    { id: "nic0", piece: "gate", place: NODES.nic0, name: "RNIC-0 (QP)", tone: nic0Tone },
    { id: "leaf", piece: "router", place: NODES.leaf, name: leafDown ? "Leaf (Down)" : "RoCEv2 Leaf", tone: leafTone, pulse: leafPulse, down: leafDown },
    { id: "nic1", piece: "gate", place: NODES.nic1, name: nic1Down ? "RNIC-1 (Down)" : "RNIC-1 (QP)", tone: nic1Tone, down: nic1Down },
    { id: "gpu1", piece: "database", place: NODES.gpu1, name: "GPU-1 HBM", tone: gpu1Tone },
  ];
  const links: LinkSpec[] = [
    ["gpu0", "cpu0", { tone: bypassCpu ? "muted" : cpuTone ?? "base", flow: bypassCpu || gpu0Down ? 0 : 1 }],
    ["cpu0", "nic0", { tone: bypassCpu ? "muted" : cpuTone ?? "base", flow: bypassCpu || gpu0Down ? 0 : 1 }],
    ["gpu0", "nic0", { tone: bypassCpu ? (gpu0Down ? "muted" : "done") : "muted", dashed: bypassCpu, flow: bypassCpu && !gpu0Down ? flowFabric : 0 }],
    ["nic0", "leaf", { tone: leafDown ? "muted" : leafTone ?? "done", flow: leafDown || gpu0Down ? 0 : flowFabric }],
    ["leaf", "nic1", { tone: leafDown || nic1Down ? "muted" : nic1Tone ?? "done", flow: leafDown || nic1Down || gpu0Down ? 0 : flowFabric }],
    ["nic1", "gpu1", { tone: nic1Down ? "muted" : "done", dashed: true, flow: nic1Down || leafDown || gpu0Down ? 0 : flowFabric }],
  ];
  return topology(nodes, links, props);
}

const roceHeader = headerStack("roce-hdr", [-6.2, 11.5], [
  { label: "Eth", tone: "base" },
  { label: "IPv4", tone: "base" },
  { label: "UDP 4791", tone: "done" },
  { label: "IB BTH", tone: "done" },
  { label: "Tensor", tone: "active" },
  { label: "ICRC", tone: "muted" },
]);

const steps: Step[] = [
  {
    title: "TCP/IP copies stall 400G AI clusters",
    text: "Normal sockets copy GPU gradients into Host RAM, allocate kernel sk_buffs, and walk TCP/IP on the CPU. At 400 Gbps, CPU memory copies burn cores and add ~30 us per AllReduce step.",
    scene: drawRoce({
      cpuTone: "active",
      gpu0Tone: "active",
      bypassCpu: false,
      props: [
        packetAt("s1-cpu", "cpu0", "gpu0", rightOf(NODES.cpu0), "bounce!", { tone: "active" }),
        packetAt("s1-nic", "nic0", "cpu0", leftOf(NODES.nic0), "30 us", { tone: "active" }),
      ],
    }),
    counters: counters({ Copies: "3 hops (CPU)", Latency: "~30 us", "CPU load": "100% saturated" }),
  },
  {
    title: "RDMA registers memory & Queue Pairs",
    text: "Before training starts, each GPU registers a Memory Region (MR) with a remote key (rkey) and binds hardware Send/Receive Queue Pairs (QP) straight onto the RNIC—bypassing the OS kernel.",
    callout: { kind: "idea", text: "The OS sets up permissions once; after that, the app rings RNIC doorbells directly from user space." },
    scene: drawRoce({
      gpu0Tone: "done",
      nic0Tone: "done",
      nic1Tone: "done",
      gpu1Tone: "done",
      props: windowSlots("mr-slots", [-4.2, 11.5], [
        { text: "MR:0x80", tone: "done", height: 0.45 },
        { text: "rkey:4A", tone: "done", height: 0.45 },
        { text: "SQ #12", tone: "base", height: 0.45 },
        { text: "RQ #12", tone: "base", height: 0.45 },
        { text: "CQ #12", tone: "done", height: 0.45 },
      ]),
    }),
    lines: [0, 1],
    counters: counters({ Kernel: "Bypassed", "QP pairs": "Hardware DMA", Security: "32-bit rkey" }),
  },
  {
    title: "GPUDirect RDMA reads GPU HBM directly",
    text: "With GPUDirect RDMA over PCIe, RNIC-0 DMAs a 1 MB gradient slice straight out of GPU-0 HBM memory without copying a single byte through Host CPU or system DRAM.",
    scene: drawRoce({
      gpu0Tone: "done",
      nic0Tone: "done",
      props: [packetAt("s3-dma", "nic0", "gpu0", leftOf(NODES.nic0), "DMA 1MB", { tone: "done" })],
    }),
    lines: [2],
    counters: counters({ "Host RAM": "0 bytes copied", Path: "GPU -> PCIe -> RNIC" }),
  },
  {
    title: "RoCEv2 wraps IB BTH inside UDP port 4791",
    text: "RoCEv2 encapsulates the InfiniBand Base Transport Header (BTH) and RETH virtual address inside Ethernet, IP, and UDP port 4791. Standard L3 Spine-Leaf switches can now ECMP-route RDMA across racks.",
    scene: drawRoce({
      nic0Tone: "done",
      leafTone: "done",
      props: [
        packetAt("s4-roce", "leaf", "nic0", leftOf(NODES.leaf), "UDP:4791", { tone: "done" }),
        ...roceHeader,
      ],
    }),
    lines: [3],
    counters: counters({ "UDP Port": "4791", Routing: "L3 IP / ECMP", Checksum: "32-bit ICRC" }),
  },
  {
    title: "RDMA WRITE bypasses the remote CPU",
    text: "RNIC-1 reads the destination GPU virtual address and rkey from the packet header, validates access in hardware, and DMAs the tensor straight into GPU-1 HBM with zero CPU interrupts.",
    scene: drawRoce({
      nic1Tone: "done",
      gpu1Tone: "done",
      props: [packetAt("s5-wr", "gpu1", "nic1", leftOf(NODES.gpu1), "WRITE -> HBM", { tone: "done" })],
    }),
    lines: [4],
    counters: counters({ "Remote CPU": "0% used", "Wire-to-GPU": "~1.8 us" }),
  },
  {
    title: "ECN marks packets before buffers fill",
    text: "RoCEv2 relies on hardware go-back-N recovery: even 0.1% packet loss craters GPU throughput. When the Leaf egress queue crosses threshold K_min, it sets IP ECN CE bits so RNIC-1 sends a CNP throttle frame.",
    callout: { kind: "idea", text: "DCQCN reacts to ECN marks in microseconds, slowing senders smoothly before drops occur." },
    scene: drawRoce({
      leafTone: "active",
      leafPulse: true,
      nic1Tone: "done",
      props: [
        packetAt("s6-ecn", "nic1", "leaf", leftOf(NODES.nic1), "ECN CE!", { tone: "active" }),
        packetAt("s6-cnp", "nic0", "nic1", rightOf(NODES.nic0), "CNP slow", { tone: "base" }),
        ...windowSlots("ecn-q", [-4.2, 11.5], [
          { text: "P1", tone: "done", height: 0.45 },
          { text: "P2", tone: "done", height: 0.45 },
          { text: "P3 CE", tone: "active", height: 0.58, pulse: true },
          { text: "P4 CE", tone: "active", height: 0.58 },
          { text: "free", tone: "muted", height: 0.18 },
        ]),
      ],
    }),
    lines: [5, 6],
    counters: counters({ "Queue depth": "4 / 6", ECN: "CE marked", Feedback: "CNP -> RNIC-0" }),
  },
  {
    title: "PFC pause frames stop buffer overflow",
    text: "If an All-to-All incast burst outpaces ECN, the Leaf sends a Layer-2 Priority Flow Control (PFC) PAUSE frame on priority 3 to halt RNIC-0 temporarily rather than dropping a single frame.",
    callout: { kind: "watch-out", text: "Misconfigured PFC causes pause storms and deadlocks across Spine-Leaf switches; always tune ECN first." },
    scene: drawRoce({
      leafTone: "active",
      leafPulse: true,
      nic0Tone: "active",
      flowFabric: 0,
      props: [
        packetAt("s7-pfc", "nic0", "leaf", rightOf(NODES.nic0), "PFC PAUSE", { tone: "active" }),
        ...windowSlots("pfc-q", [-4.2, 11.5], [
          { text: "P1", tone: "active", height: 0.7 },
          { text: "P2", tone: "active", height: 0.7 },
          { text: "P3", tone: "active", height: 0.7 },
          { text: "P4", tone: "active", height: 0.7 },
          { text: "P5!", tone: "active", height: 0.75, pulse: true },
        ]),
      ],
    }),
    lines: [7],
    counters: counters({ "PFC CoS": "Priority 3", Drops: "0 (lossless)", Risk: "Head-of-line pause" }),
  },
  {
    title: "The whole idea",
    text: "RoCEv2 turns Ethernet into a zero-copy GPU interconnect: Queue Pairs bypass kernels, GPUDirect DMAs straight from HBM, UDP/4791 enables L3 routing, and ECN + PFC prevent packet loss.",
    scene: drawRoce({
      gpu0Tone: "done",
      nic0Tone: "done",
      leafTone: "done",
      nic1Tone: "done",
      gpu1Tone: "done",
      props: [packetAt("s8-ok", "gpu1", "gpu0", leftOf(NODES.gpu1), "1.8 us RDMA", { tone: "done" })],
    }),
    counters: counters({ "Kernel copy": "0 bytes", Loss: "0%", "GPU latency": "~1.8 us" }),
  },
];

export const build: BuildSteps = (values) => {
  const msgKb = readNumber(values.msgKb, "Tensor chunk size in KB", 64, 4096);
  const mode = values.mode.trim().toLowerCase();
  if (typeof msgKb === "string") return { error: msgKb };
  if (mode !== "tcp" && mode !== "rocev2") return { error: "Transport mode must be tcp or rocev2." };

  const isRdma = mode === "rocev2";
  const wireUs = Math.round((msgKb * 8) / 400); // 400 Gbps wire serialization in us
  const copyUs = isRdma ? 2 : Math.round(28 + msgKb * 0.025);
  const totalUs = wireUs + copyUs;

  return {
    steps: [
      {
        title: `${msgKb} KB tensor over ${isRdma ? "RoCEv2" : "kernel TCP"}`,
        text: isRdma
          ? `RNIC-0 DMAs ${msgKb} KB directly from GPU-0 HBM and frames it in UDP port 4791 (~${wireUs} us serialization at 400G).`
          : `Host CPU copies ${msgKb} KB from GPU-0 into system DRAM and allocates kernel sk_buffs before NIC transmission.`,
        scene: drawRoce({
          bypassCpu: isRdma,
          cpuTone: isRdma ? undefined : "active",
          gpu0Tone: isRdma ? "done" : "active",
          nic0Tone: isRdma ? "done" : "active",
          props: [
            packetAt(
              "b-tx",
              isRdma ? "nic0" : "cpu0",
              "gpu0",
              isRdma ? leftOf(NODES.nic0) : rightOf(NODES.cpu0),
              `${msgKb} KB`,
              { tone: isRdma ? "done" : "active" },
            ),
          ],
        }),
        counters: counters({ Chunk: `${msgKb} KB`, "Host DRAM copies": isRdma ? "0" : "2+", "Wire time": `${wireUs} us` }),
        lines: isRdma ? [2, 3] : [0],
      },
      {
        title: `Total GPU-to-GPU latency: ${totalUs} us`,
        text: isRdma
          ? `RNIC-1 writes directly into GPU-1 HBM via rkey DMA, completing the ${msgKb} KB transfer in ${totalUs} us with 0% CPU overhead.`
          : `After remote kernel socket copies and CPU interrupts, GPU-1 receives the ${msgKb} KB tensor after ~${totalUs} us.`,
        scene: drawRoce({
          bypassCpu: isRdma,
          cpuTone: isRdma ? undefined : "active",
          gpu0Tone: isRdma ? "done" : "active",
          leafTone: isRdma ? "done" : "active",
          nic1Tone: isRdma ? "done" : "active",
          gpu1Tone: isRdma ? "done" : "active",
          props: [
            packetAt("b-rx", "gpu1", "nic1", leftOf(NODES.gpu1), `${totalUs} us`, { tone: isRdma ? "done" : "active" }),
          ],
        }),
        counters: counters({ Mode: isRdma ? "RoCEv2 RDMA" : "Kernel TCP", "Total latency": `${totalUs} us`, CPU: isRdma ? "0%" : "High" }),
        lines: isRdma ? [4] : [0],
      },
    ],
  };
};

type RoceState = { tick: number; queue: number; pfc: boolean; ecnCount: number };

export const live: Live<RoceState> = {
  machines: [
    { id: "gpu0", name: "GPU-0 Sender" },
    { id: "leaf", name: "RoCEv2 Leaf" },
    { id: "nic1", name: "RNIC-1 RX" },
  ],
  every: 1,
  start: { tick: 0, queue: 2, pfc: false, ecnCount: 0 },
  next(state, [gpuUp, leafUp, nic1Up]) {
    const tick = state.tick + 1;
    if (!leafUp) return { tick, queue: 0, pfc: false, ecnCount: state.ecnCount };
    const arrival = gpuUp && !state.pfc ? 2 : 0;
    const drain = nic1Up ? 1 : 0;
    const nextQueue = Math.max(0, Math.min(5, state.queue + arrival - drain));
    const pfc = nextQueue >= 5 || (!nic1Up && nextQueue >= 4);
    const ecnCount = nextQueue >= 3 ? state.ecnCount + 1 : state.ecnCount;
    return { tick, queue: nextQueue, pfc, ecnCount };
  },
  show(state, [gpuUp, leafUp, nic1Up]) {
    if (!leafUp) {
      return {
        title: "Leaf switch offline: RDMA stalled",
        text: "The RoCEv2 Leaf switch is down, halting AllReduce traffic between GPU-0 and GPU-1.",
        scene: drawRoce({
          leafDown: true,
          gpu0Down: !gpuUp,
          nic1Down: !nic1Up,
          props: windowSlots("live-q", [-4.2, 11.5], [{ text: "down", tone: "muted", height: 0.18 }]),
        }),
        counters: counters({ Queue: "0 / 5", PFC: "Off", "ECN marks": state.ecnCount }),
        lines: [5],
      };
    }

    const slots = Array.from({ length: 5 }, (_, i) => {
      if (i < state.queue) {
        const isEcn = i >= 2;
        return {
          text: state.pfc && i === state.queue - 1 ? "PFC!" : isEcn ? "CE" : `Q${i + 1}`,
          tone: (isEcn ? "active" : "done") as Tone,
          height: isEcn ? 0.65 : 0.44,
          pulse: state.pfc && i === state.queue - 1,
        };
      }
      return { text: "free", tone: "muted" as Tone, height: 0.16 };
    });

    if (state.pfc) {
      return {
        title: "PFC PAUSE active: zero drops!",
        text: "RNIC-1 slowed down or incast filled the Leaf queue. Leaf asserts PFC PAUSE on priority 3 so zero RDMA frames drop.",
        scene: drawRoce({
          gpu0Down: !gpuUp,
          nic1Down: !nic1Up,
          leafTone: "active",
          leafPulse: true,
          flowFabric: 0,
          props: windowSlots("live-q", [-4.2, 11.5], slots),
        }),
        counters: counters({ Queue: `${state.queue} / 5`, PFC: "PAUSE ON", "ECN marks": state.ecnCount }),
        lines: [7],
      };
    }

    return {
      title: state.queue >= 3 ? "ECN marking warns sender to throttle" : "Zero-copy RDMA streaming smoothly",
      text: !gpuUp
        ? "GPU-0 sender is idle, allowing the Leaf buffer to drain completely."
        : state.queue >= 3
          ? "Leaf buffer crossed K_min: setting ECN CE bits so RNIC-1 sends CNP to throttle GPU-0 before PFC triggers."
          : "GPUDirect RDMA streams UDP/4791 frames straight to GPU-1 HBM with zero CPU copies.",
      scene: drawRoce({
        gpu0Down: !gpuUp,
        nic1Down: !nic1Up,
        gpu0Tone: gpuUp ? "done" : "muted",
        leafTone: state.queue >= 3 ? "active" : "done",
        leafPulse: state.queue >= 3,
        nic1Tone: nic1Up ? "done" : "muted",
        gpu1Tone: nic1Up && gpuUp ? "done" : undefined,
        props: windowSlots("live-q", [-4.2, 11.5], slots),
      }),
      counters: counters({ Queue: `${state.queue} / 5`, ECN: state.queue >= 3 ? "Marking CE" : "Clear", "ECN marks": state.ecnCount }),
      lines: state.queue >= 3 ? [5, 6] : [3, 4],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "rdma-and-roce",
  title: "RDMA & RoCEv2 Zero-Copy GPU Fabrics",
  seoTitle: "RDMA & RoCEv2 Explained: Zero-Copy AI GPU Fabrics",
  description:
    "See how RoCEv2 RDMA lets NICs DMA gradients straight to remote memory over lossless PFC and ECN Ethernet without touching the CPU.",
  intro:
    "Training frontier AI models moves gigabytes of gradients between thousands of GPUs every millisecond, where kernel TCP/IP copies bottleneck on CPU and memory bandwidth. RoCEv2 (RDMA over Converged Ethernet) lets network cards DMA tensors straight from remote GPU HBM over UDP port 4791 using ECN and PFC for zero-drop delivery.",
  code: [
    "reg_mr(gpu_hbm, rkey) // pin memory region",
    "bind_qp(send_q, recv_q, comp_q) // kernel bypass",
    "dma_read = pcie_gpudirect(gpu0_hbm, len)",
    "send_udp(dst_port=4791, bth, reth, payload)",
    "rnic1_dma_write(reth.vaddr, rkey, gpu1_hbm)",
    "if leaf.q >= K_min: mark_ip_ecn(CE)",
    "if rx.ce_bit: send_cnp(tx) // DCQCN throttle",
    "if leaf.q >= pause_thresh: send_pfc(prio=3)",
  ],
  steps,
  live: true,
  input: [
    { name: "msgKb", label: "Tensor chunk size in KB (64 to 4096)", value: "1024" },
    { name: "mode", label: "Transport mode (tcp or rocev2)", value: "rocev2" },
  ],
  questions: [
    {
      after: "RDMA WRITE bypasses the remote CPU",
      ask: "What enables RNIC-1 to write incoming tensor bytes into GPU-1 memory without waking the remote OS or CPU?",
      options: [
        "The packet carries the pre-registered destination virtual address and rkey so RNIC-1 DMAs directly",
        "The remote CPU pre-polls UDP port 4791 in a spinlock loop",
        "The Leaf switch translates virtual addresses on the wire",
      ],
      answer: 0,
      why: "During connection setup, GPU-1 registers its Memory Region and shares the virtual address + rkey; RNIC-1 validates the rkey in silicon and DMAs straight to HBM.",
    },
    {
      after: "PFC pause frames stop buffer overflow",
      ask: "Why do RoCEv2 AI clusters pair ECN/DCQCN with PFC instead of relying on standard TCP-style packet drops?",
      options: [
        "Hardware RDMA uses go-back-N retransmission, so even tiny packet loss collapses fabric throughput",
        "Ethernet switches cannot compute checksums on UDP port 4791",
        "PFC encrypts every RDMA packet on priority 3",
      ],
      answer: 0,
      why: "Even 0.1% loss triggers costly go-back-N stalls; ECN signals senders to slow down early, while PFC acts as an emergency zero-drop backstop.",
    },
  ],
  notes: [
    {
      title: "RoCEv1 vs RoCEv2",
      list: [
        "RoCEv1 placed InfiniBand headers directly over Ethernet (EtherType 0x8915), restricting clusters to a single Layer-2 broadcast domain.",
        "RoCEv2 adds IP + UDP port 4791 headers so Spine-Leaf fabrics can ECMP-balance RDMA flows across Layer-3 routed paths.",
      ],
    },
    {
      title: "Why ECN must fire before PFC",
      paragraphs: [
        "PFC is a blunt Layer-2 hop-by-hop pause signal that can spread backward across switches (congestion spreading) and stall innocent flows. Properly tuned ECN marks packets earlier so DCQCN slows the culprit sender before PFC ever triggers.",
      ],
    },
    {
      title: "ECMP hash polarization in AI clusters",
      paragraphs: [
        "AI training sends huge, long-lived RDMA elephant flows between pairs of GPUs. Because UDP source ports vary per Queue Pair, modern fabrics either split transfers across multiple QPs or use adaptive/packet-spraying switches (like Ultra Ethernet) to avoid colliding two 400G flows on one Spine link.",
      ],
    },
  ],
  keywords: ["RDMA", "RoCEv2", "GPUDirect", "PFC", "ECN", "DCQCN", "UDP 4791", "zero-copy"],
  related: [
    { path: "/networking/spine-and-leaf-fabric", why: "See the L3 Spine-Leaf Clos fabric that carries RoCEv2 UDP/4791 traffic." },
    { path: "/networking/sr-iov-and-dpdk", why: "Compare RNIC kernel-bypass DMA with DPDK poll-mode packet processing." },
    { path: "/networking/bufferbloat-and-fq-codel", why: "Contrast data-center ECN/PFC thresholds with WAN queue management." },
  ],
};
