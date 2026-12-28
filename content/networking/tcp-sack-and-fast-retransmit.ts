import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber, readNumbers } from "../kit";
import { leftOf, packetAt, rightOf, topology, windowSlots, type Place } from "../networking";

const SENDER: Place = [-8, 3];
const ROUTER: Place = [0, 3];
const RECEIVER: Place = [8, 3];
const SLOTS_ORIGIN: [number, number] = [-4.2, 11.5];

type SegStatus = "acked" | "missing" | "oo-buffered" | "retransmitted" | "pending";

const segLook: Record<SegStatus, { tone: Tone; height: number }> = {
  acked: { tone: "done", height: 0.42 },
  missing: { tone: "active", height: 0.22 },
  "oo-buffered": { tone: "base", height: 0.56 },
  retransmitted: { tone: "active", height: 0.6 },
  pending: { tone: "muted", height: 0.24 },
};

function drawScene(
  statuses: SegStatus[],
  packets: Entity[] = [],
  { routerPulse = false, linkTone = "base" as Tone } = {},
): Scene {
  const slots = statuses.map((status, i) => ({
    text: `S${i + 1}`,
    ...segLook[status],
    pulse: status === "missing",
  }));
  return topology(
    [
      { id: "sender", piece: "server", place: SENDER, name: "sender" },
      { id: "router", piece: "router", place: ROUTER, name: "network", pulse: routerPulse, tone: routerPulse ? "active" : undefined },
      { id: "receiver", piece: "server", place: RECEIVER, name: "receiver" },
    ],
    [
      ["sender", "router", { tone: linkTone, flow: 1 }],
      ["router", "receiver", { tone: linkTone, flow: 1 }],
    ],
    [...windowSlots("sack", SLOTS_ORIGIN, slots), ...packets],
  );
}

const ack = (id: string, text: string, tone: Tone = "base") =>
  packetAt(id, "sender", "receiver", rightOf(SENDER, 0, 1.3), text, { tone });

const seg = (id: string, text: string, tone: Tone = "active") =>
  packetAt(id, "receiver", "router", leftOf(RECEIVER, 0, 1.3), text, { tone });

const drop = (id: string, text: string) =>
  packetAt(id, "router", "sender", leftOf(ROUTER, 0, 1.3), text, { lost: true });

const steps: Step[] = [
  {
    title: "Waiting for RTO stalls the pipe",
    text: "Suppose segment S2 drops while S3–S5 continue arriving. Without Fast Retransmit, the sender sits idle waiting 200–1,000 ms for the retransmission timeout (RTO) to fire.",
    scene: drawScene(
      ["acked", "missing", "oo-buffered", "oo-buffered", "oo-buffered", "pending", "pending"],
      [drop("drop-s2", "S2")],
      { routerPulse: true, linkTone: "active" },
    ),
    counters: counters({ Lost: "S2", "RTO wait": "200+ ms", "Dup ACKs": 0 }),
  },
  {
    title: "Cumulative ACK freezes at the gap",
    text: "S1 arrived, so the receiver sent ACK 2 (meaning 'next I expect S2'). When S3 arrives out of order, TCP buffers S3 but must repeat ACK 2—Dup ACK #1.",
    scene: drawScene(
      ["acked", "missing", "oo-buffered", "pending", "pending", "pending", "pending"],
      [seg("s3-in", "S3", "base"), ack("dup-1", "ACK 2")],
    ),
    counters: counters({ "Cumulative ACK": "S2", "Dup ACKs": 1, Buffered: "S3" }),
    lines: [0, 1],
  },
  {
    title: "Three duplicate ACKs mean packet loss",
    text: "S4 and S5 arrive too, triggering Dup ACK #2 and Dup ACK #3 for S2. Each duplicate proves another later packet arrived safely, so S2 wasn't merely reordered—it was dropped.",
    callout: { kind: "idea", text: "Duplicate ACKs use arriving packets as a clock to detect loss in ~1 RTT." },
    scene: drawScene(
      ["acked", "missing", "oo-buffered", "oo-buffered", "oo-buffered", "pending", "pending"],
      [ack("dup-3", "3x ACK 2", "active")],
    ),
    counters: counters({ "Cumulative ACK": "S2", "Dup ACKs": 3, Buffered: "S3-S5" }),
    lines: [1, 2],
  },
  {
    title: "Fast Retransmit resends S2 immediately",
    text: "On the 3rd duplicate ACK, the sender immediately retransmits S2 without waiting for RTO and halves cwnd (Fast Recovery). When S2 arrives, the receiver leaps ahead to ACK 6!",
    scene: drawScene(
      ["acked", "acked", "acked", "acked", "acked", "pending", "pending"],
      [seg("s2-re", "S2", "done"), ack("ack-6", "ACK 6", "done")],
    ),
    counters: counters({ Retransmitted: "S2", "New ACK": "S6", "RTO avoided": "200 ms" }),
    lines: [2, 3],
  },
  {
    title: "Two holes break plain cumulative ACKs",
    text: "Now suppose BOTH S2 and S4 drop in the same window while S3, S5, and S6 arrive. Plain cumulative ACKs only say ACK 2—the sender has no idea S3, S5, and S6 already arrived!",
    callout: { kind: "watch-out", text: "Without SACK, recovering multiple losses in one window stalls for extra RTTs or resends delivered bytes." },
    scene: drawScene(
      ["acked", "missing", "oo-buffered", "missing", "oo-buffered", "oo-buffered", "pending"],
      [drop("drop-2", "S2"), drop("drop-4", "S4"), ack("plain-a2", "ACK 2?", "active")],
      { routerPulse: true, linkTone: "active" },
    ),
    counters: counters({ Holes: "S2, S4", Buffered: "S3, S5, S6", "Plain ACK": "Only S2" }),
    lines: [4],
  },
  {
    title: "TCP SACK names the exact received blocks",
    text: "With RFC 2018 Selective Acknowledgment (SACK), TCP options carry up to 3–4 contiguous received ranges: ACK 2, SACK=[3..3, 5..6]. The sender's scoreboard spots holes S2 and S4 immediately.",
    callout: { kind: "idea", text: "SACK reports what arrived (contiguous blocks); the gaps between them are the holes to resend." },
    scene: drawScene(
      ["acked", "missing", "oo-buffered", "missing", "oo-buffered", "oo-buffered", "pending"],
      [ack("sack-ack", "SACK 3,5-6", "done")],
    ),
    counters: counters({ "Cum. ACK": "S2", "SACK blocks": "[3], [5-6]", Holes: "S2, S4" }),
    lines: [4, 5],
  },
  {
    title: "Both holes heal in a single round trip",
    text: "Guided by the SACK scoreboard, the sender retransmits ONLY S2 and S4 in one RTT—never wasting bandwidth re-sending S3, S5, or S6. One cumulative ACK 7 closes the gap.",
    callout: { kind: "cost", text: "TCP options cap out at 40 bytes, allowing at most 4 SACK blocks (3 when Timestamps are enabled)." },
    scene: drawScene(
      ["acked", "acked", "acked", "acked", "acked", "acked", "pending"],
      [seg("heal-24", "S2,S4", "done"), ack("ack-7", "ACK 7", "done")],
    ),
    counters: counters({ Resent: "S2, S4 only", Saved: "S3, S5, S6", "New ACK": "S7" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Fast Retransmit treats 3 duplicate ACKs as immediate proof of loss instead of waiting for RTO. TCP SACK attaches received block ranges so multiple gaps recover cleanly in one RTT.",
    scene: drawScene(["acked", "acked", "acked", "acked", "acked", "acked", "acked"]),
    counters: counters({ Trigger: "3 Dup ACKs", SACK: "Up to 4 blocks", Result: "1 RTT heal" }),
  },
];

export function sackBlocks(received: Set<number>, total: number): [number, number][] {
  let cum = 1;
  while (received.has(cum)) cum++;
  const blocks: [number, number][] = [];
  let i = cum + 1;
  while (i <= total) {
    if (!received.has(i)) {
      i++;
      continue;
    }
    const start = i;
    while (i + 1 <= total && received.has(i + 1)) i++;
    blocks.push([start, i]);
    i++;
  }
  return blocks;
}

export const build: BuildSteps = (values) => {
  const total = readNumber(values.total, "Total segments", 5, 8);
  if (typeof total === "string") return { error: total };
  const lost = readNumbers(values.lost, 1, 2);
  if (typeof lost === "string") return { error: lost };
  if (lost.some((n) => n < 2 || n > total)) {
    return { error: `Lost segments must be between 2 and ${total} (segment 1 sets the baseline ACK).` };
  }
  const lostSet = new Set(lost);
  if (lostSet.size !== lost.length) return { error: "Enter distinct lost segment numbers." };

  const received = new Set(Array.from({ length: total }, (_, i) => i + 1).filter((n) => !lostSet.has(n)));
  let cumAck = 1;
  while (received.has(cumAck)) cumAck++;
  const blocks = sackBlocks(received, total);
  const sackText = blocks.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
  const statuses: SegStatus[] = Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    if (n < cumAck) return "acked";
    return lostSet.has(n) ? "missing" : "oo-buffered";
  });

  return {
    steps: [
      {
        title: `Lost ${[...lostSet].sort((a, b) => a - b).map((n) => `S${n}`).join(" & ")}`,
        text: `Out of ${total} segments sent, ${[...lostSet].sort((a, b) => a - b).map((n) => `S${n}`).join(" and ")} dropped. Cumulative ACK stalls at S${cumAck}.`,
        scene: drawScene(statuses, [drop("b-drop", `S${[...lostSet][0]}`)], { routerPulse: true, linkTone: "active" }),
        counters: counters({ "Cum. ACK": `S${cumAck}`, Holes: [...lostSet].sort((a, b) => a - b).map((n) => `S${n}`).join(", ") }),
        lines: [0, 1, 4],
      },
      {
        title: blocks.length ? `SACK reports [${sackText}]` : "Tail loss: no SACK blocks",
        text: blocks.length
          ? `Receiver replies ACK S${cumAck} with SACK=[${sackText}]. Sender sees the exact missing hole(s) and retransmits only ${[...lostSet].sort((a, b) => a - b).map((n) => `S${n}`).join(" & ")}.`
          : `All missing bytes are at the tail (no later segments arrived), so no SACK blocks exist—RTO or TLP must probe S${cumAck}.`,
        scene: drawScene(
          Array.from({ length: total }, () => "acked" as const),
          [ack("b-sack", blocks.length ? `SACK ${sackText}` : `ACK ${cumAck}`, "done")],
        ),
        counters: counters({ "SACK blocks": blocks.length ? sackText : "None (tail)", Resent: [...lostSet].sort((a, b) => a - b).map((n) => `S${n}`).join(", ") }),
        lines: [5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "tcp-sack-and-fast-retransmit",
  title: "Fast Retransmit & TCP SACK",
  seoTitle: "Fast Retransmit & TCP SACK: 3 Dup ACKs Explained",
  description:
    "Learn how 3 duplicate ACKs trigger TCP Fast Retransmit without waiting for RTO, and how SACK blocks pinpoint multiple holes in 1 RTT.",
  intro:
    "Waiting hundreds of milliseconds for a TCP retransmission timeout destroys throughput. Fast Retransmit uses three duplicate ACKs to resend a dropped segment immediately, while TCP SACK lists out-of-order received ranges so multiple gaps recover together.",
  code: [
    "on out_of_order_seg: buffer(seg)",
    "  send_dup_ack(next_expected, sack_blocks)",
    "on 3_dup_acks(n): resend(n) // skip RTO",
    "  ssthresh = cwnd / 2; cwnd = ssthresh + 3",
    "if sack_enabled:",
    "  scoreboard.mark_received(sack_blocks)",
    "  resend_only_unacked_holes()",
  ],
  steps,
  input: [
    { name: "total", label: "Segments sent (5 to 8)", value: "7" },
    { name: "lost", label: "Lost segment(s) (e.g. 2 4)", value: "2 4" },
  ],
  questions: [
    {
      after: "Three duplicate ACKs mean packet loss",
      ask: "Why does TCP wait for 3 duplicate ACKs instead of retransmitting on the 1st duplicate ACK?",
      options: [
        "To avoid false retransmissions caused by minor packet reordering",
        "Because TCP headers only count to 3",
        "To wait for the receiver's buffer to empty",
      ],
      answer: 0,
      why: "A single out-of-order arrival may just be slight multipath reordering; 3 duplicates strongly indicate a real drop.",
    },
    {
      after: "TCP SACK names the exact received blocks",
      ask: "With S1, S3, S5, S6 received and S2, S4 lost, what does SACK tell the sender?",
      options: [
        "Cumulative ACK 2 plus SACK blocks [3-3] and [5-6]",
        "Cumulative ACK 6 because 6 arrived",
        "Only resend everything from S2 onward",
      ],
      answer: 0,
      why: "Cumulative ACK stays at the first gap (2), while SACK blocks name contiguous received runs [3] and [5-6].",
    },
  ],
  notes: [
    {
      title: "Why SACK blocks fit in TCP options",
      paragraphs: [
        "Each SACK block uses 8 bytes (4-byte left edge + 4-byte right edge). Since TCP options top out at 40 bytes (and 2 bytes go to SACK Kind/Length), a packet fits up to 4 SACK blocks—or 3 when 12-byte TCP Timestamps are also present.",
      ],
    },
    {
      title: "RACK-TLP (Recent ACK & Tail Loss Probe)",
      paragraphs: [
        "What if the last segment in a burst drops so no later packets generate 3 duplicate ACKs? Modern Linux uses Tail Loss Probe (TLP) to send a quick probe and RACK time-based loss detection instead of waiting a full RTO.",
      ],
    },
    {
      title: "Fast Recovery keeps the pipe moving",
      list: [
        "RFC 5681 Fast Recovery avoids collapsing cwnd to 1 on 3 duplicate ACKs.",
        "Each extra duplicate ACK temporarily inflates cwnd by 1 MSS because a packet just left the network.",
        "When the missing segment's new ACK arrives, cwnd deflates back to ssthresh.",
      ],
    },
  ],
  keywords: ["fast retransmit", "tcp sack", "duplicate ack", "selective acknowledgment", "fast recovery", "rto", "packet loss", "rfc 2018"],
  related: [
    { path: "/networking/tcp", why: "Review how cumulative sequence and ACK numbers work in basic TCP." },
    { path: "/networking/tcp-sliding-window", why: "See how gaps hold up the receive window before SACK heals them." },
    { path: "/networking/head-of-line-blocking", why: "Discover why even fast TCP retransmission still stalls multiplexed streams." },
  ],
};
