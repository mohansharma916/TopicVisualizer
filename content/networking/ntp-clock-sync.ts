import type { BuildSteps, Field, Layer, Lesson, Packet } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { PHONE, router, story, type Host, type Network } from "../network";
import { bytes, textToHex, udpPacket } from "../packets";

const STRATUM2_IP = "203.0.113.123";
const STRATUM1_IP = "198.51.100.1";

const stratum2: Host = { id: "stratum2", name: "Stratum 2 NTP", piece: "server", place: [4.5, 5] };
const stratum1: Host = { id: "stratum1", name: "Stratum 1 GPS", piece: "database", place: [11, 1] };

const network: Network = {
  hosts: [
    { id: "phone", name: "client host", piece: "phone", place: [-9.5, 5] },
    { ...router, place: [-2.5, 5] },
    stratum2,
    stratum1,
  ],
  lines: [
    ["phone", "router"],
    ["router", "stratum2"],
    ["stratum2", "stratum1"],
  ],
};

/** Encodes a millisecond timestamp into a 64-bit NTP timestamp hex string (32b sec + 32b frac). */
function ntpStampHex(ms: number): string {
  const baseSec = 3944400000 + Math.floor(ms / 1000);
  const frac = Math.round((((ms % 1000) + 1000) % 1000) * 4294967.296) >>> 0;
  return bytes(baseSec >>> 0, 4) + bytes(frac, 4);
}

function ntpLayer(opts: {
  mode: 3 | 4;
  stratum: number;
  refId: string;
  refHex?: string;
  t1Ms: number;
  t2Ms: number;
  t3Ms: number;
  t1Label: string;
  t2Label: string;
  t3Label: string;
}): Layer {
  const flags = 0x20 + opts.mode; // LI=0, VN=4, Mode=3 (client) or 4 (server)
  const fields: Field[] = [
    {
      name: "Flags (LI / VN / Mode)",
      hex: bytes(flags, 1),
      value: `VN=4, Mode=${opts.mode} (${opts.mode === 3 ? "Client" : "Server"})`,
      note: "Mode 3 requests time; Mode 4 carries the server's timestamps back.",
    },
    {
      name: "Stratum",
      hex: bytes(opts.stratum, 1),
      value: opts.stratum === 0 ? "0 (unspecified)" : `${opts.stratum}`,
      note: "Distance from the reference atomic or GPS clock (1 is primary).",
    },
    { name: "Poll and precision", hex: "06ec", value: "poll 64s, prec -20" },
    { name: "Root delay and dispersion", hex: "0000010000000200", value: "delay 4ms, disp 8ms" },
    {
      name: "Reference ID",
      hex: opts.refHex ?? textToHex(opts.refId.padEnd(4, "\0").slice(0, 4)),
      value: opts.refId,
      note: "Identifies the upstream clock source (e.g. GPS or Stratum 1 IP).",
    },
    { name: "Reference timestamp", hex: ntpStampHex(opts.t3Ms - 5000), value: "last synced -5s" },
    {
      name: "Originate timestamp (T1)",
      hex: ntpStampHex(opts.t1Ms),
      value: opts.t1Label,
      note: "Client departure timestamp echoed back so the client matches the reply.",
    },
    {
      name: "Receive timestamp (T2)",
      hex: ntpStampHex(opts.t2Ms),
      value: opts.t2Label,
      note: "Server clock when the request arrived.",
    },
    {
      name: "Transmit timestamp (T3)",
      hex: ntpStampHex(opts.t3Ms),
      value: opts.t3Label,
      note: "Clock value when this packet left its sender.",
    },
  ];
  return { name: "NTPv4", fields };
}

function run(offsetMs: number, fwdMs: number, revMs: number, isOwn = false) {
  const { step, steps, exchange } = story(network);
  const procMs = 4;
  const t1 = 1000;
  const t2 = t1 + offsetMs + fwdMs;
  const t3 = t2 + procMs;
  const t4 = t1 + fwdMs + procMs + revMs;

  const rtt = t4 - t1 - (t3 - t2);
  const measuredOffset = Math.round(((t2 - t1 + (t3 - t4)) / 2) * 10) / 10;
  const skewErr = Math.round((measuredOffset - offsetMs) * 10) / 10;
  const fmtSigned = (n: number) => `${n >= 0 ? "+" : ""}${n} ms`;

  const stratumSync: Packet = {
    from: "stratum1",
    to: "stratum2",
    at: 0,
    short: "GPS",
    info: "Stratum 1 GPS syncs Stratum 2 server",
    layers: udpPacket(
      { from: STRATUM1_IP, to: STRATUM2_IP, fromPort: 123, toPort: 123, id: 101, ttl: 58 },
      [
        ntpLayer({
          mode: 4,
          stratum: 1,
          refId: "GPS",
          t1Ms: 500,
          t2Ms: 504,
          t3Ms: 506,
          t1Label: "500 ms",
          t2Label: "504 ms",
          t3Label: "506 ms",
        }),
      ],
    ),
  };

  const clientReq: Packet = {
    from: "phone",
    to: "stratum2",
    at: 10,
    short: "T1",
    info: `NTP Mode 3 request (T1=${t1} ms)`,
    layers: udpPacket(
      { from: PHONE, to: STRATUM2_IP, fromPort: 49152, toPort: 123, id: 102 },
      [
        ntpLayer({
          mode: 3,
          stratum: 0,
          refId: "INIT",
          t1Ms: 0,
          t2Ms: 0,
          t3Ms: t1,
          t1Label: "0 (unset)",
          t2Label: "0 (unset)",
          t3Label: `T1 = ${t1} ms`,
        }),
      ],
    ),
  };

  const serverRep: Packet = {
    from: "stratum2",
    to: "phone",
    at: 10 + fwdMs + procMs + revMs,
    short: "T2T3",
    info: `NTP Mode 4 reply (T2=${t2}, T3=${t3})`,
    layers: udpPacket(
      { from: STRATUM2_IP, to: PHONE, fromPort: 123, toPort: 49152, id: 103, ttl: 56 },
      [
        ntpLayer({
          mode: 4,
          stratum: 2,
          refId: STRATUM1_IP,
          refHex: "c6336401",
          t1Ms: t1,
          t2Ms: t2,
          t3Ms: t3,
          t1Label: `T1 = ${t1} ms`,
          t2Label: `T2 = ${t2} ms`,
          t3Label: `T3 = ${t3} ms`,
        }),
      ],
    ),
  };

  if (!isOwn) {
    step({
      title: "Quartz drift and unknown wire delay",
      text: "A server's quartz crystal drifts 10–50 ppm, accumulating milliseconds of skew every hour. Simply asking 'what time is it?' fails because one-way network latency makes every reply arrive late.",
      active: "phone",
      counters: counters({ "True skew": fmtSigned(offsetMs), "One-way delay": `${fwdMs} ms` }),
    });
    step(
      {
        title: "Stratum hierarchy from atomic clocks",
        text: "NTP organizes clocks in tiers. Stratum 0 (GPS or atomic clocks) feeds Stratum 1 servers; Stratum 2 servers sync from Stratum 1 over the network so millions of clients do not overload primary clocks.",
        callout: { kind: "idea", text: "Stratum 1–15 are valid time sources; Stratum 16 means unsynchronized." },
        active: "stratum1",
        field: "Stratum",
        lines: [0],
        counters: counters({ "Source tier": "Stratum 1", RefID: "GPS" }),
      },
      stratumSync,
    );
  } else {
    step(
      {
        title: `Stratum 1 anchors Stratum 2`,
        text: `Stratum 2 syncs to Stratum 1 GPS. Your client has an uncalibrated clock offset of ${fmtSigned(offsetMs)} with ${fwdMs} ms forward and ${revMs} ms return delay.`,
        active: "stratum1",
        field: "Stratum",
        lines: [0],
        counters: counters({ "True offset": fmtSigned(offsetMs), "Fwd / Rev": `${fwdMs} / ${revMs} ms` }),
      },
      stratumSync,
    );
  }

  step(
    {
      title: "Client stamps T1 in NTP Mode 3",
      text: `At local clock T1 = ${t1} ms, the client sends a 48-byte NTP Mode 3 packet to UDP port 123, placing T1 in its Transmit Timestamp field.`,
      active: "phone",
      field: "Transmit timestamp (T3)",
      lines: [1],
      counters: counters({ T1: `${t1} ms`, Port: "UDP 123" }),
    },
    clientReq,
  );

  step(
    {
      title: "Server logs T2, processes, stamps T3",
      text: `The request takes ${fwdMs} ms to arrive. Stratum 2 stamps Receive T2 = ${t2} ms, waits ${procMs} ms, echoes T1 into Originate, stamps Transmit T3 = ${t3} ms, and sends Mode 4 back.`,
      active: "stratum2",
      field: "Receive timestamp (T2)",
      lines: [2, 3],
      counters: counters({ T2: `${t2} ms`, T3: `${t3} ms`, "Server proc": `${procMs} ms` }),
    },
    serverRep,
  );

  step({
    title: "Four timestamps cancel wire delay",
    text: `Reply arrives at T4 = ${t4} ms. Delay = (T4 - T1) - (T3 - T2) = ${rtt} ms. Offset = ((T2 - T1) + (T3 - T4)) / 2 = ${fmtSigned(measuredOffset)}.`,
    callout: { kind: "idea", text: "Adding (T2 - T1) and (T3 - T4) cancels symmetric one-way propagation delay." },
    active: "phone",
    field: "Originate timestamp (T1)",
    lines: [4, 5],
    counters: counters({ T4: `${t4} ms`, Delay: `${rtt} ms`, Offset: fmtSigned(measuredOffset) }),
  });

  if (!isOwn) {
    step({
      title: "Slew gradually instead of jumping",
      text: "Stepping time backward breaks TLS tokens, cron jobs, and database logs. Below 128 ms, NTP slews the clock smoothly via adjtimex (up to 500 ppm) instead of jumping.",
      callout: { kind: "watch-out", text: "Large sudden jumps (> 128 ms) trigger a step at boot or panic exit if > 1000 s." },
      quiet: true,
      active: "phone",
      lines: [6],
      counters: counters({ "Slew limit": "500 ppm", "Step threshold": "128 ms" }),
    });
    step({
      title: "Asymmetric routes leak timing error",
      text: "NTP assumes forward and return paths take equal time. If outbound takes 30 ms and return takes 10 ms, half the 20 ms difference (10 ms) leaks straight into the calculated clock offset.",
      callout: { kind: "cost", text: "Asymmetric WAN routes are the main reason internet NTP stays accurate to ~10 ms, not microseconds." },
      quiet: true,
      lines: [7],
      counters: counters({ "Asymmetry err": "(fwd - rev) / 2" }),
    });
    step({
      title: "The whole idea",
      text: "NTP tiers clocks by Stratum and exchanges four timestamps (T1–T4) over UDP/123. Subtracting server dwell gives RTT, averaging leg differences cancels symmetric delay, and slewing keeps time monotonic.",
      quiet: true,
      active: "phone",
      counters: counters({ Offset: fmtSigned(measuredOffset), Delay: `${rtt} ms` }),
    });
  } else {
    step({
      title: "Asymmetry check on your numbers",
      text:
        fwdMs === revMs
          ? `Paths are symmetric (${fwdMs} ms each way), so NTP recovers the exact ${fmtSigned(offsetMs)} offset with 0 ms error.`
          : `Paths are asymmetric (${fwdMs} ms vs ${revMs} ms), so NTP misestimates by ${fmtSigned(skewErr)} (half of ${fwdMs - revMs} ms).`,
      quiet: true,
      active: "phone",
      lines: [6, 7],
      counters: counters({ Measured: fmtSigned(measuredOffset), Error: fmtSigned(skewErr) }),
    });
  }

  return { steps, exchange };
}

export const build: BuildSteps = (values) => {
  const offset = readNumber(values.offset, "True clock offset (ms)", -500, 500);
  if (typeof offset === "string") return { error: offset };
  const fwd = readNumber(values.fwdDelay, "Forward delay (ms)", 5, 200);
  if (typeof fwd === "string") return { error: fwd };
  const rev = readNumber(values.revDelay, "Return delay (ms)", 5, 200);
  if (typeof rev === "string") return { error: rev };
  return run(offset, fwd, rev, true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "ntp-clock-sync",
  title: "NTP Stratum & Round-Trip Sync",
  seoTitle: "How NTP Clock Sync Works: Stratum & T1–T4 Timestamps",
  description:
    "Inspect 48-byte NTPv4 UDP/123 packets and see how T1, T2, T3, and T4 timestamps cancel network delay and measure clock offset.",
  intro:
    "Distributed systems, TLS certificates, and log correlation fail when host clocks drift apart. The Network Time Protocol (NTP) uses a hierarchical Stratum tree and four timestamps per round-trip to cancel wire delay and steer clocks smoothly.",
  code: [
    "sync_upstream(stratum - 1)",
    "client: stamp T1; send UDP:123 Mode=3",
    "server: stamp T2 on rx; stamp T3 on tx",
    "server: echo T1 in Originate; send Mode=4",
    "client: stamp T4 on rx",
    "delay = (T4 - T1) - (T3 - T2)",
    "offset = ((T2 - T1) + (T3 - T4)) / 2",
    "slew(offset) if |offset| < 128ms else step",
  ],
  ...run(120, 20, 20, false),
  input: [
    { name: "offset", label: "True clock offset (ms, -500 to 500)", value: "120" },
    { name: "fwdDelay", label: "Forward delay (ms, 5-200)", value: "20" },
    { name: "revDelay", label: "Return delay (ms, 5-200)", value: "20" },
  ],
  questions: [
    {
      after: "Four timestamps cancel wire delay",
      ask: "Given T1=1000, T2=1140, T3=1144, T4=1044 ms, what is the network round-trip delay?",
      options: ["40 ms", "44 ms", "120 ms"],
      answer: 0,
      why: "Delay = (T4 - T1) - (T3 - T2) = (1044 - 1000) - (1144 - 1140) = 44 - 4 = 40 ms.",
    },
    {
      after: "Slew gradually instead of jumping",
      ask: "Why does NTP prefer slewing a clock over stepping it backward when the offset is small?",
      options: [
        "Stepping backward can break databases, TLS checks, and monotonic timers",
        "UDP port 123 rejects negative offsets",
        "Slewing skips the need for T2 and T3 timestamps",
      ],
      answer: 0,
      why: "Gradually speeding or slowing the clock tick keeps timestamps monotonic without jumping past scheduled events.",
    },
  ],
  notes: [
    {
      title: "The Two NTP Formulas",
      list: [
        "Round-trip delay: d = (T4 - T1) - (T3 - T2), subtracting server dwell time.",
        "Clock offset: theta = ((T2 - T1) + (T3 - T4)) / 2, canceling symmetric latency.",
      ],
    },
    {
      title: "Stratum Levels (0 to 16)",
      paragraphs: [
        "Stratum 0 is a physical GPS receiver or atomic clock. Stratum 1 servers attach directly to Stratum 0, Stratum 2 servers sync over the network from Stratum 1, and Stratum 16 marks an unsynchronized clock.",
      ],
    },
    {
      title: "PTP (IEEE 1588) vs NTP",
      paragraphs: [
        "When financial trading or 5G radios need sub-microsecond accuracy, Precision Time Protocol (PTP) adds hardware NIC timestamps at every switch to eliminate queuing jitter and asymmetry.",
      ],
    },
  ],
  keywords: ["NTP", "clock sync", "stratum", "T1 T2 T3 T4", "clock offset", "round-trip delay", "UDP 123"],
  related: [
    { path: "/networking/udp", why: "Understand why NTP uses lightweight stateless UDP port 123 packets." },
    { path: "/networking/icmp-and-ping", why: "Compare one-way timestamping in NTP with ICMP echo RTT measurements." },
    { path: "/networking/tls", why: "See why accurate clocks are vital for checking TLS certificate expiration." },
  ],
};
