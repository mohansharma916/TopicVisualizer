import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, message, rightOf, topology, windowSlots, type Place } from "../networking";

const places = {
  nodeA: [-8, 3] satisfies Place,
  ap: [0, 3] satisfies Place,
  nodeB: [8, 3] satisfies Place,
};

type SlotSpec = { text: string; tone?: Tone; height?: number; pulse?: boolean };

function drawAir({
  slots,
  aTone,
  bTone,
  apTone,
  apPulse,
  msg,
}: {
  slots: SlotSpec[];
  aTone?: Tone;
  bTone?: Tone;
  apTone?: Tone;
  apPulse?: boolean;
  msg?: Entity[];
}): Scene {
  return topology(
    [
      { id: "nodeA", piece: "phone", place: places.nodeA, name: "laptop A", tone: aTone },
      { id: "ap", piece: "router", place: places.ap, name: "Wi-Fi AP", tone: apTone, pulse: apPulse },
      { id: "nodeB", piece: "phone", place: places.nodeB, name: "laptop B", tone: bTone },
    ],
    [
      ["nodeA", "ap", { tone: aTone === "active" ? "active" : aTone === "done" ? "done" : "base" }],
      ["ap", "nodeB", { tone: bTone === "active" ? "active" : bTone === "done" ? "done" : "base" }],
    ],
    [
      ...(msg ?? []),
      ...windowSlots("air", [-5.5, 11.5], slots),
    ],
  );
}

const steps: Step[] = [
  {
    title: "Air is a shared half-duplex medium",
    text: "Laptops A and B share one Wi-Fi radio channel around the AP. Unlike switched Ethernet cables, a radio cannot hear collisions while transmitting because its own signal swamps its receiver.",
    scene: drawAir({
      slots: [
        { text: "Ch 6", tone: "done", height: 0.65 },
        { text: "20 MHz", tone: "base", height: 0.65 },
        { text: "shared", tone: "active", height: 0.65 },
      ],
    }),
    counters: counters({ Medium: "Half-duplex RF", "Listen while tx": "Impossible" }),
  },
  {
    title: "2.4 GHz has only 3 clean channels",
    text: "Each 2.4 GHz channel is 20 MHz wide, spanning five 5 MHz steps. Only channels 1, 6, and 11 do not overlap. Placing an AP on channel 3 interferes with both 1 and 6.",
    callout: { kind: "watch-out", text: "Adjacent-channel overlap causes corrupted frames, not polite CSMA sharing." },
    scene: drawAir({
      aTone: "done",
      apTone: "done",
      bTone: "active",
      slots: [
        { text: "Ch 1", tone: "done", height: 0.78 },
        { text: "Ch 3", tone: "active", height: 0.42, pulse: true },
        { text: "Ch 6", tone: "done", height: 0.78 },
        { text: "Ch 9", tone: "muted", height: 0.42 },
        { text: "Ch 11", tone: "done", height: 0.78 },
      ],
    }),
    counters: counters({ "Clean 2.4G": "1, 6, 11", "Width each": "20 MHz" }),
    lines: [0],
  },
  {
    title: "5 GHz and 6 GHz widen the highway",
    text: "Moving up to 5 GHz opens 20+ non-overlapping 20 MHz channels, bondable to 80 MHz. Wi-Fi 6E and 7 add 1,200 MHz of 6 GHz spectrum for multi-gigabit links.",
    scene: drawAir({
      apTone: "done",
      slots: [
        { text: "2.4G: 3", tone: "muted", height: 0.42 },
        { text: "5G: 25", tone: "done", height: 0.72 },
        { text: "6G: 59", tone: "done", height: 0.85 },
      ],
    }),
    counters: counters({ "5 GHz 20MHz": "~25 ch", "6 GHz 20MHz": "59 ch" }),
    lines: [0],
  },
  {
    title: "CSMA/CA: listen, then wait backoff",
    text: "Before sending, laptop A senses idle air for one DIFS interval (34 us), then counts down a random backoff in 9 us slots so two waiting clients do not start together.",
    scene: drawAir({
      aTone: "done",
      slots: [
        { text: "DIFS", tone: "base", height: 0.5 },
        { text: "BO:2", tone: "done", height: 0.65 },
        { text: "BO:1", tone: "done", height: 0.65 },
        { text: "BO:0", tone: "active", height: 0.82 },
        { text: "DATA", tone: "done", height: 0.82 },
      ],
      msg: [message("frm-a", "ap", [-2.2, 3.2], { text: "DATA", from: "nodeA", tone: "done" })],
    }),
    counters: counters({ DIFS: "34 us", "Slot time": "9 us" }),
    lines: [1, 2],
  },
  {
    title: "The hidden node collision",
    text: "Laptops A and B both reach the AP, but a concrete wall hides B from A. Both sense idle air, transmit at once, and smash their frames together at the AP.",
    callout: { kind: "watch-out", text: "Carrier sense only checks the sender's local air, not the receiver's air." },
    scene: drawAir({
      aTone: "active",
      apTone: "active",
      apPulse: true,
      bTone: "active",
      slots: [
        { text: "A: DATA", tone: "active", height: 0.82, pulse: true },
        { text: "CRASH!", tone: "active", height: 0.85, pulse: true },
        { text: "B: DATA", tone: "active", height: 0.82, pulse: true },
      ],
      msg: [
        message("crash-a", "ap", leftOf(places.ap), { text: "A tx", from: "nodeA", tone: "active" }),
        message("crash-b", "ap", rightOf(places.ap), { text: "B tx", from: "nodeB", tone: "active" }),
      ],
    }),
    counters: counters({ "Hidden nodes": "A & B", Result: "Collision + retry" }),
    lines: [2],
  },
  {
    title: "RTS/CTS reserves air around the AP",
    text: "Laptop A sends a tiny 20-byte Request to Send (RTS). The AP replies with Clear to Send (CTS), which crosses the wall to laptop B and sets its quiet NAV timer.",
    callout: { kind: "idea", text: "Everyone near the AP hears CTS, silencing hidden nodes before DATA starts." },
    scene: drawAir({
      aTone: "done",
      apTone: "done",
      bTone: "base",
      slots: [
        { text: "DIFS", tone: "base", height: 0.5 },
        { text: "RTS", tone: "done", height: 0.72 },
        { text: "SIFS", tone: "base", height: 0.45 },
        { text: "CTS", tone: "done", height: 0.82 },
        { text: "NAV:B", tone: "muted", height: 0.65 },
      ],
      msg: [
        message("rts", "ap", [-1.8, 3.1], { text: "RTS", from: "nodeA", tone: "done" }),
        message("cts-b", "nodeB", rightOf(places.nodeB), { text: "CTS+NAV", from: "ap", tone: "base" }),
      ],
    }),
    counters: counters({ RTS: "20 bytes", "NAV on B": "Silent" }),
    lines: [3, 4],
  },
  {
    title: "Quiet window lets DATA and ACK win",
    text: "While B honors its NAV countdown, A transmits the full DATA frame cleanly. After a short SIFS (16 us), the AP returns an immediate ACK so A knows it succeeded.",
    callout: { kind: "cost", text: "RTS/CTS adds airtime overhead, so APs only enable it above a size threshold." },
    scene: drawAir({
      aTone: "done",
      apTone: "done",
      slots: [
        { text: "RTS", tone: "base", height: 0.55 },
        { text: "CTS", tone: "base", height: 0.6 },
        { text: "DATA", tone: "done", height: 0.85 },
        { text: "SIFS", tone: "base", height: 0.45 },
        { text: "ACK", tone: "done", height: 0.8 },
      ],
      msg: [message("ack", "nodeA", [-10.2, 3.2], { text: "ACK", from: "ap", tone: "done" })],
    }),
    counters: counters({ SIFS: "16 us", Outcome: "Zero collision" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Wi-Fi avoids collisions instead of detecting them: stations wait DIFS plus random backoff, use RTS/CTS to silence hidden nodes around the AP, and space APs across non-overlapping channels.",
    scene: drawAir({
      aTone: "done",
      apTone: "done",
      bTone: "done",
      slots: [
        { text: "Ch 1/6/11", tone: "done", height: 0.72 },
        { text: "CSMA/CA", tone: "done", height: 0.75 },
        { text: "RTS/CTS", tone: "done", height: 0.8 },
        { text: "DATA+ACK", tone: "done", height: 0.85 },
      ],
    }),
    counters: counters({ Protocol: "802.11", Goal: "Clean airtime" }),
  },
];

export const build: BuildSteps = ({ channel, rts }) => {
  const ch = readNumber(channel, "2.4 GHz channel", 1, 11);
  if (typeof ch === "string") return { error: ch };
  const mode = rts.trim().toLowerCase();
  if (mode !== "on" && mode !== "off") return { error: "Type on or off for RTS/CTS mode." };

  const clean = ch === 1 || ch === 6 || ch === 11;
  const rtsOn = mode === "on";
  const overlaps = [1, 6, 11].filter((c) => c !== ch && Math.abs(c - ch) < 5);

  const built: Step[] = [
    {
      title: `Channel ${ch}: ${clean ? "non-overlapping" : "overlaps neighbors"}`,
      text: clean
        ? `Channel ${ch} sits cleanly away from ${[1, 6, 11].filter((c) => c !== ch).join(" and ")}. Only stations on channel ${ch} share CSMA/CA politely.`
        : `Channel ${ch} bleeds into clean channel${overlaps.length > 1 ? "s" : ""} ${overlaps.join(" & ")}. Adjacent-channel interference corrupts frames without backoff.`,
      scene: drawAir({
        apTone: clean ? "done" : "active",
        apPulse: !clean,
        slots: [1, 6, 11].map((c) => ({
          text: `Ch ${c}`,
          tone: c === ch ? "done" : overlaps.includes(c) ? "active" : "base",
          height: c === ch ? 0.85 : 0.6,
        })),
      }),
      counters: counters({ Channel: ch, Clean: clean ? "Yes" : `Hits ${overlaps.join(",")}` }),
      lines: [0],
    },
    {
      title: rtsOn ? "RTS/CTS reserves the hidden node" : "No RTS/CTS: hidden nodes collide",
      text: rtsOn
        ? "Laptop A sends RTS and the AP replies with CTS. Even hidden laptop B hears CTS and freezes its NAV timer."
        : "Without RTS/CTS, laptop B cannot hear A behind the wall. Both transmit when ready and collide at the AP.",
      scene: drawAir({
        aTone: rtsOn ? "done" : "active",
        apTone: rtsOn ? "done" : "active",
        apPulse: !rtsOn,
        bTone: rtsOn ? "base" : "active",
        slots: rtsOn
          ? [
              { text: "DIFS", tone: "base", height: 0.5 },
              { text: "RTS", tone: "done", height: 0.72 },
              { text: "CTS", tone: "done", height: 0.82 },
              { text: "NAV:B", tone: "muted", height: 0.6 },
            ]
          : [
              { text: "DIFS", tone: "base", height: 0.5 },
              { text: "A:DATA", tone: "active", height: 0.82, pulse: true },
              { text: "B:DATA", tone: "active", height: 0.82, pulse: true },
            ],
      }),
      counters: counters({ "RTS/CTS": rtsOn ? "Enabled" : "Off", "Hidden node": rtsOn ? "Silenced" : "Collides" }),
      lines: rtsOn ? [3, 4] : [2],
    },
    {
      title: rtsOn && clean ? "Clean delivery and immediate ACK" : "Retries cut airtime throughput",
      text:
        rtsOn && clean
          ? `On clean channel ${ch} with RTS/CTS, A finishes DATA and receives an ACK after SIFS without retransmissions.`
          : `Because of ${!clean ? "channel overlap" : ""}${!clean && !rtsOn ? " and " : ""}${!rtsOn ? "hidden-node collisions" : ""}, stations double their contention window and retransmit.`,
      scene: drawAir({
        aTone: rtsOn && clean ? "done" : "active",
        apTone: rtsOn && clean ? "done" : "active",
        bTone: rtsOn && clean ? "done" : "active",
        slots:
          rtsOn && clean
            ? [
                { text: "DATA", tone: "done", height: 0.85 },
                { text: "SIFS", tone: "base", height: 0.48 },
                { text: "ACK", tone: "done", height: 0.82 },
              ]
            : [
                { text: "RETRY", tone: "active", height: 0.82, pulse: true },
                { text: "2x CW", tone: "active", height: 0.72 },
                { text: "DELAY", tone: "muted", height: 0.45 },
              ],
      }),
      counters: counters({ Channel: ch, Outcome: rtsOn && clean ? "ACK ok" : "Retry backoff" }),
      lines: rtsOn && clean ? [5, 6] : [1, 2],
    },
  ];
  return { steps: built };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "wi-fi-802-11",
  title: "Wi-Fi (802.11), CSMA/CA & Channels",
  seoTitle: "Wi-Fi 802.11: CSMA/CA, RTS/CTS & Non-Overlapping Channels",
  description:
    "See how 802.11 Wi-Fi avoids collisions with CSMA/CA backoff, fixes hidden nodes with RTS/CTS, and spaces APs across 2.4, 5, and 6 GHz channels.",
  intro:
    "Wi-Fi radios share open air and cannot detect collisions while transmitting. Instead, 802.11 uses CSMA/CA random backoff, optional RTS/CTS reservations for hidden nodes, and non-overlapping channels across 2.4, 5, and 6 GHz.",
  code: [
    "pick non-overlapping channel (e.g. 1, 6, 11)",
    "sense air idle for DIFS, then random backoff",
    "if hidden nodes collide -> enable RTS/CTS",
    "send RTS -> AP broadcasts CTS with NAV timer",
    "neighbors freeze for NAV duration",
    "send DATA frame cleanly",
    "wait SIFS -> AP replies with ACK",
  ],
  steps,
  input: [
    { name: "channel", label: "2.4 GHz channel (1 to 11)", value: "6" },
    { name: "rts", label: "RTS/CTS mode (on or off)", value: "on" },
  ],
  questions: [
    {
      after: "2.4 GHz has only 3 clean channels",
      ask: "Your neighbor's AP is on channel 1 and yours is on channel 6. Which channel should a third nearby AP use to avoid overlapping?",
      options: ["Channel 3", "Channel 11", "Channel 8"],
      answer: 1,
      why: "In 2.4 GHz, only channels 1, 6, and 11 are 25 MHz apart and free of overlap.",
    },
    {
      after: "The hidden node collision",
      ask: "Why does RTS/CTS solve the hidden node problem when laptop A cannot hear laptop B?",
      options: [
        "The AP sends CTS, which reaches both A and B and sets B's NAV timer",
        "RTS raises transmit power so A punches through walls",
        "CTS switches both laptops to full-duplex wires",
      ],
      answer: 0,
      why: "Both hidden nodes can hear the AP, so the AP's CTS broadcasts the quiet reservation to everyone in range.",
    },
  ],
  notes: [
    {
      title: "Why CSMA/CA instead of Ethernet's CSMA/CD",
      paragraphs: [
        "Wired Ethernet hubs used Collision Detection (CSMA/CD) by measuring voltage spikes while transmitting. A Wi-Fi radio's own transmission is billions of times stronger than an incoming signal at its antenna, so it must avoid collisions before sending (CSMA/CA).",
      ],
    },
    {
      title: "Channel widths across 2.4, 5, and 6 GHz",
      list: [
        "2.4 GHz: stick to 20 MHz on channels 1, 6, and 11; 40 MHz bonding leaves zero spare clean channels.",
        "5 GHz: 20 MHz or 40/80 MHz channels; DFS channels (52–144) must vacate if weather radar is detected.",
        "6 GHz (Wi-Fi 6E/7): 59 new 20 MHz channels or seven 160 MHz channels with no legacy 802.11b/g slowdowns.",
      ],
    },
    {
      title: "When to enable RTS/CTS",
      paragraphs: [
        "Because RTS + SIFS + CTS + SIFS eats airtime on every packet, APs set an RTS Threshold (for example 2347 bytes, or 500 bytes in dense stadiums) so small ACKs skip RTS/CTS while large data bursts reserve the air.",
      ],
    },
  ],
  keywords: [
    "802.11",
    "Wi-Fi channels",
    "CSMA/CA",
    "RTS CTS",
    "hidden node problem",
    "non-overlapping channels",
    "NAV timer",
  ],
  related: [
    { path: "/networking/collision-and-broadcast-domains", why: "Compare Wi-Fi airtime contention with switched Ethernet collision domains." },
    { path: "/networking/ethernet-frames", why: "See wired 802.3 framing next to 802.11 wireless frames." },
    { path: "/networking/arp-address-resolution", why: "Learn how wireless and wired hosts resolve L2 MAC addresses." },
  ],
};
