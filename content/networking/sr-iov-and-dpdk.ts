import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, topology, windowSlots, wordRow, type Place } from "../networking";

const NODES: Record<string, Place> = {
  nic: [-10, 3.5],
  iommu: [-2, 0.5],
  kernel: [-2, 6.5],
  pmd: [5.5, 0.5],
  app: [12, 3.5],
};

type DrawOpts = {
  nicTone?: Tone;
  iommuTone?: Tone;
  kernelTone?: Tone;
  pmdTone?: Tone;
  appTone?: Tone;
  kernelPulse?: boolean;
  flowKernel?: number;
  flowDma?: number;
  packets?: Entity[];
  slots?: { text: string; tone?: Tone; height?: number }[];
  row?: { text: string; tone?: Tone }[];
};

function draw({
  nicTone,
  iommuTone,
  kernelTone,
  pmdTone,
  appTone,
  kernelPulse = false,
  flowKernel = 0,
  flowDma = 0,
  packets = [],
  slots,
  row,
}: DrawOpts = {}): Scene {
  return topology(
    [
      { id: "nic", piece: "gate", place: NODES.nic, name: "100G NIC (PF + VFs)", tone: nicTone },
      { id: "iommu", piece: "router", place: NODES.iommu, name: "VF0 + IOMMU DMA", tone: iommuTone },
      { id: "kernel", piece: "server", place: NODES.kernel, name: "Kernel IRQ + TCP", tone: kernelTone, pulse: kernelPulse },
      { id: "pmd", piece: "router", place: NODES.pmd, name: "DPDK PMD (Poll Core)", tone: pmdTone },
      { id: "app", piece: "server", place: NODES.app, name: "User-space App", tone: appTone },
    ],
    [
      ["nic", "kernel", { tone: kernelTone ?? "base", ...(flowKernel ? { flow: flowKernel } : {}) }],
      ["kernel", "app", { tone: kernelTone ?? "base", ...(flowKernel ? { flow: flowKernel } : {}) }],
      ["nic", "iommu", { tone: iommuTone ?? "done", dashed: true, ...(flowDma ? { flow: flowDma } : {}) }],
      ["iommu", "pmd", { tone: pmdTone ?? "done", dashed: true, ...(flowDma ? { flow: flowDma } : {}) }],
      ["pmd", "app", { tone: pmdTone ?? "done", ...(flowDma ? { flow: flowDma } : {}) }],
    ],
    [
      ...(slots ? windowSlots("dma", [-4.6, 11.5], slots) : []),
      ...(row ? wordRow("dpdk-row", [-4.0, 11.5], row) : []),
      ...packets,
    ],
  );
}

const steps: Step[] = [
  {
    title: "Interrupts and syscalls choke 100G NICs",
    text: "At 100 Gbps with 64-byte frames (148.8 Mpps), a packet arrives every 6.7 nanoseconds. Hardware IRQs, context switches, locks, and `sk_buff` copies cost ~1,000 ns—over 100x too slow.",
    scene: draw({
      nicTone: "active",
      kernelTone: "active",
      kernelPulse: true,
      flowKernel: 2,
      packets: [packetAt("irq", "kernel", "nic", leftOf(NODES.kernel), "6.7 ns/pkt!", { tone: "active" })],
      row: [
        { text: "100G budget: 6.7ns", tone: "active" },
        { text: "Kernel IRQ + copy: ~1000ns", tone: "active" },
      ],
    }),
    counters: counters({ "100G 64B rate": "148.8 Mpps", "Time / pkt": "6.7 ns", "Kernel path": "Saturated" }),
  },
  {
    title: "SR-IOV slices one NIC into Virtual Functions",
    text: "Single Root I/O Virtualization (SR-IOV) splits one Physical Function (PF) in PCIe hardware into up to 64+ Virtual Functions (VFs)—each with dedicated hardware RX/TX queues and MAC filters.",
    callout: { kind: "idea", text: "VFs give VMs and containers near-bare-metal NIC queues without an intervening software vSwitch." },
    scene: draw({
      nicTone: "done",
      iommuTone: "done",
      flowDma: 1,
      row: [
        { text: "PF (admin)", tone: "base" },
        { text: "VF0 -> App A", tone: "done" },
        { text: "VF1 -> VM B", tone: "done" },
        { text: "Hardware queues", tone: "done" },
      ],
    }),
    counters: counters({ "PCIe PF": 1, "Virtual Functions": "Up to 64+", vSwitch: "Bypassed" }),
    lines: [0],
  },
  {
    title: "IOMMU maps VF0 straight to user memory",
    text: "Binding VF0 to `vfio-pci` uses the hardware IOMMU to map 2 MB/1 GB hugepage ring buffers directly to the VF. The NIC writes packets over PCIe DMA straight into app-visible memory.",
    scene: draw({
      nicTone: "done",
      iommuTone: "done",
      flowDma: 1.2,
      packets: [packetAt("dma-p", "iommu", "nic", leftOf(NODES.iommu), "DMA -> Hugepage", { tone: "done" })],
      row: [
        { text: "vfio-pci + IOMMU", tone: "done" },
        { text: "2MB Hugepages", tone: "done" },
        { text: "Zero kernel copy", tone: "done" },
      ],
    }),
    counters: counters({ Driver: "vfio-pci", Memory: "2MB Hugepages", Copies: 0 }),
    lines: [1, 2],
  },
  {
    title: "DPDK binds VF0 with a Poll Mode Driver",
    text: "DPDK unbinds the Linux kernel driver and runs a user-space Poll Mode Driver (PMD). The kernel network stack, `iptables`, and `sk_buff` never see a single byte of VF0 traffic.",
    scene: draw({
      nicTone: "done",
      iommuTone: "done",
      pmdTone: "done",
      kernelTone: "muted",
      flowDma: 1.4,
      packets: [packetAt("pmd-p", "pmd", "iommu", leftOf(NODES.pmd), "PMD RX Ring", { tone: "done" })],
      row: [
        { text: "Kernel TCP: bypassed", tone: "muted" },
        { text: "DPDK PMD: owns VF0", tone: "done" },
      ],
    }),
    counters: counters({ "Kernel driver": "Unbound", PMD: "User space", "sk_buff": "0 allocated" }),
    lines: [2, 3],
  },
  {
    title: "Spinning poll loops eliminate interrupts",
    text: "Instead of sleeping and waking on hardware IRQs, a pinned CPU core polls the RX descriptor ring in an infinite `while(1)` loop—delivering sub-microsecond latency at 100% core usage.",
    callout: { kind: "cost", text: "A DPDK poll core stays at 100% CPU in top/htop even when zero packets arrive." },
    scene: draw({
      iommuTone: "done",
      pmdTone: "active",
      appTone: "done",
      flowDma: 2,
      slots: [
        { text: "M0", tone: "done", height: 0.45 },
        { text: "M1", tone: "done", height: 0.45 },
        { text: "M2", tone: "done", height: 0.45 },
        { text: "M3", tone: "done", height: 0.45 },
        { text: "M4", tone: "active", height: 0.56 },
        { text: "M5", tone: "active", height: 0.56 },
        { text: "free", tone: "muted", height: 0.2 },
        { text: "free", tone: "muted", height: 0.2 },
      ],
      packets: [packetAt("poll", "app", "pmd", leftOf(NODES.app), "poll() 0 IRQ", { tone: "done" })],
    }),
    counters: counters({ IRQs: "0 (disabled)", "Core load": "100% pinned", Latency: "< 1 us" }),
    lines: [4],
  },
  {
    title: "Zero-copy rte_mbuf bursts & SIMD vectors",
    text: "`rte_eth_rx_burst()` pulls up to 32 `rte_mbuf` pointers in one call, keeping CPU instruction and L1 caches warm while processing headers with AVX/NEON vector instructions.",
    scene: draw({
      nicTone: "done",
      iommuTone: "done",
      pmdTone: "done",
      appTone: "done",
      flowDma: 2,
      slots: Array.from({ length: 8 }, (_, i) => ({ text: `B${i}`, tone: "done" as Tone, height: 0.52 })),
      packets: [packetAt("burst", "app", "pmd", leftOf(NODES.app), "32x mbuf", { tone: "done" })],
    }),
    counters: counters({ "Batch size": "32 mbufs", Syscalls: 0, Throughput: "100G+ line rate" }),
    lines: [4, 5],
  },
  {
    title: "The trade-off: lost Linux tools & TCP stack",
    text: "Bypassing the kernel forfeits `tcpdump`, `iptables`, `ss`, and Linux TCP/IP. You must embed a user-space stack (like VPP or F-Stack), dedicate pinned CPU cores, and plan hugepage RAM.",
    callout: { kind: "watch-out", text: "Standard Linux observability (tcpdump, netstat) goes blind on a DPDK-bound VF." },
    scene: draw({
      kernelTone: "active",
      kernelPulse: true,
      pmdTone: "done",
      row: [
        { text: "tcpdump: blind", tone: "active" },
        { text: "iptables: bypassed", tone: "active" },
        { text: "Core: 100% busy", tone: "active" },
        { text: "Speed: 100G+", tone: "done" },
      ],
    }),
    counters: counters({ "tcpdump / ss": "Unavailable", "TCP stack": "Must BYO", "Idle power": "High" }),
  },
  {
    title: "The whole idea",
    text: "SR-IOV partitions one NIC into isolated PCIe Virtual Functions, while DPDK uses IOMMU DMA and pinned user-space poll loops to process 100G+ packet bursts without interrupts or kernel copies.",
    scene: draw({
      nicTone: "done",
      iommuTone: "done",
      pmdTone: "done",
      appTone: "done",
      kernelTone: "muted",
      flowDma: 1.5,
      row: [
        { text: "SR-IOV: HW VFs", tone: "done" },
        { text: "IOMMU: zero-copy DMA", tone: "done" },
        { text: "DPDK: 0-IRQ poll", tone: "done" },
      ],
    }),
    counters: counters({ Hardware: "SR-IOV VFs", Memory: "DMA hugepages", Loop: "User PMD poll" }),
  },
];

export const build: BuildSteps = (values) => {
  const gbps = readNumber(values.gbps, "NIC speed (Gbps)", 10, 400);
  if (typeof gbps === "string") return { error: gbps };
  const pktBytes = readNumber(values.pktBytes, "Packet size (bytes)", 64, 1500);
  if (typeof pktBytes === "string") return { error: pktBytes };

  // Wire framing adds 20 bytes (7B preamble + 1B SFD + 12B IFG) + 4B FCS on Ethernet
  const wireBits = (pktBytes + 24) * 8;
  const mpps = Number(((gbps * 1000) / wireBits).toFixed(1));
  const nsPerPkt = Number((1000 / mpps).toFixed(1));

  return {
    steps: [
      {
        title: `${gbps}G at ${pktBytes}B = ${mpps} Mpps (${nsPerPkt} ns)`,
        text: `With ${pktBytes}-byte frames (+24B wire overhead), a ${gbps} Gbps link delivers ${mpps} million packets/sec—just ${nsPerPkt} ns per packet, far tighter than a ~1,000 ns kernel IRQ.`,
        scene: draw({
          nicTone: "active",
          kernelTone: "active",
          kernelPulse: true,
          flowKernel: 2,
          packets: [packetAt("b-k", "kernel", "nic", leftOf(NODES.kernel), `${nsPerPkt}ns!`, { tone: "active" })],
          row: [
            { text: `${mpps} Mpps`, tone: "active" },
            { text: `Budget: ${nsPerPkt}ns`, tone: "active" },
            { text: "IRQ: ~1000ns", tone: "muted" },
          ],
        }),
        counters: counters({ "Line rate": `${gbps} Gbps`, "Frame rate": `${mpps} Mpps`, Budget: `${nsPerPkt} ns` }),
        lines: [0],
      },
      {
        title: `DPDK VF0 handles ${mpps} Mpps in bursts`,
        text: `SR-IOV + DPDK maps VF0 straight to hugepages via IOMMU. Pulling 32-packet bursts gives ${Number((nsPerPkt * 32).toFixed(0))} ns per batch with zero interrupts or copies.`,
        scene: draw({
          nicTone: "done",
          iommuTone: "done",
          pmdTone: "done",
          appTone: "done",
          kernelTone: "muted",
          flowDma: 2,
          packets: [packetAt("b-d", "app", "pmd", leftOf(NODES.app), `32x @ ${mpps}M`, { tone: "done" })],
          slots: Array.from({ length: 8 }, (_, i) => ({ text: `Q${i}`, tone: "done" as Tone, height: 0.48 })),
        }),
        counters: counters({ "Batch (32x)": `${Number((nsPerPkt * 32).toFixed(0))} ns`, IRQs: 0, Copies: 0 }),
        lines: [1, 2, 3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "sr-iov-and-dpdk",
  title: "Kernel Bypass: SR-IOV & DPDK",
  seoTitle: "SR-IOV & DPDK Kernel Bypass: DMA & Poll Mode Drivers",
  description:
    "See how SR-IOV Virtual Functions and DPDK Poll Mode Drivers bypass Linux interrupts and sk_buff copies using zero-copy IOMMU DMA.",
  intro:
    "At 100 Gbps and beyond, Linux hardware interrupts, context switches, and `sk_buff` allocations exhaust CPU cores long before the wire fills up. Combining SR-IOV hardware queues with DPDK user-space polling bypasses the kernel path entirely.",
  code: [
    "echo 8 > /sys/.../sriov_numvfs  // split NIC",
    "dpdk-devbind -b vfio-pci 0000:03:00.1",
    "map_hugepages_iommu(vf0_rx_ring)",
    "while (running) { // pinned core, 0 IRQs",
    "  n = rte_eth_rx_burst(port, q, mbufs, 32)",
    "  process_batch_simd(mbufs, n)",
    "} // kernel tcpdump & iptables bypassed",
  ],
  steps,
  input: [
    { name: "gbps", label: "NIC line rate in Gbps (10-400)", value: "100" },
    { name: "pktBytes", label: "Packet size in bytes (64-1500)", value: "64" },
  ],
  questions: [
    {
      after: "Spinning poll loops eliminate interrupts",
      ask: "Why does a DPDK application consume 100% of its assigned CPU core even when network traffic is zero?",
      options: [
        "Its Poll Mode Driver continuously checks the RX ring in a tight loop to avoid hardware IRQ latency",
        "The Linux kernel forces virtual functions to encrypt idle memory",
        "Hugepages disable CPU clock gating across the whole motherboard",
      ],
      answer: 0,
      why: "DPDK trades idle power and CPU sharing for deterministic sub-microsecond latency by polling the NIC RX ring instead of sleeping for interrupts.",
    },
    {
      after: "The trade-off: lost Linux tools & TCP stack",
      ask: "What happens when you run tcpdump on the Linux host interface for a VF bound to DPDK via vfio-pci?",
      options: [
        "tcpdump automatically captures every DPDK burst at 100 Gbps",
        "tcpdump sees no packets on that VF because the kernel driver was unbound",
        "The NIC falls back to 1 Gbps interrupt mode",
      ],
      answer: 1,
      why: "Because DPDK unbinds the kernel NIC driver and maps DMA straight into user space, packets never pass through kernel hooks where tcpdump listens.",
    },
  ],
  notes: [
    {
      title: "SR-IOV vs Virtio",
      list: [
        "Virtio: paravirtualized rings mediated by QEMU/vhost-net; flexible live migration, higher CPU cost.",
        "SR-IOV: hardware PCIe Virtual Functions mapped directly via IOMMU; near-bare-metal speed, harder live migration.",
      ],
    },
    {
      title: "Why hugepages matter for DPDK",
      paragraphs: [
        "Standard 4 KB OS pages cause frequent TLB misses when scanning large packet pools at 100+ Mpps. Backing DPDK mempools with 2 MB or 1 GB hugepages keeps address translations inside the CPU's TLB.",
      ],
    },
    {
      title: "DPDK vs XDP",
      paragraphs: [
        "XDP stays inside the Linux kernel ecosystem—letting you keep `tcpdump`, normal TCP sockets for control traffic, and dynamic eBPF maps. DPDK goes all the way to full user-space bypass for Telco UPFs, software routers (VPP), and high-frequency trading.",
      ],
    },
  ],
  keywords: ["sr-iov", "dpdk", "kernel bypass", "poll mode driver", "vfio-pci", "iommu", "hugepages", "rte_mbuf"],
  related: [
    { path: "/networking/ebpf-and-xdp", why: "In-kernel NIC driver fast path that avoids full user-space bypass." },
    { path: "/networking/rdma-and-roce", why: "Hardware NIC offload that bypasses CPU packet processing altogether." },
    { path: "/networking/zero-packet-loss-diagnostics", why: "Diagnosing NIC ring drops and buffer pressure at high packet rates." },
  ],
};
