import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, wordRow, type LinkSpec, type NodeSpec, type Place } from "../networking";

const PLACES: Record<string, Place> = {
  sensor: [-8.5, 3],
  broker: [0, 3],
  dash: [8.5, 0.5],
  logger: [8.5, 5.5],
};

function mqttScene({
  sensorTone,
  sensorDown,
  brokerTone,
  brokerPulse,
  dashTone,
  loggerTone,
  linkSensor = { tone: "base", flow: 1 },
  linkDash = { tone: "base", flow: 1 },
  linkLogger = { tone: "base", flow: 1 },
  props = [],
}: {
  sensorTone?: Tone;
  sensorDown?: boolean;
  brokerTone?: Tone;
  brokerPulse?: boolean;
  dashTone?: Tone;
  loggerTone?: Tone;
  linkSensor?: { tone?: Tone; flow?: number; dashed?: boolean };
  linkDash?: { tone?: Tone; flow?: number; dashed?: boolean };
  linkLogger?: { tone?: Tone; flow?: number; dashed?: boolean };
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "sensor", piece: "phone", place: PLACES.sensor, name: sensorDown ? "soil-1 (OFFLINE)" : "Soil Sensor", tone: sensorTone, down: sensorDown },
    { id: "broker", piece: "router", place: PLACES.broker, name: "MQTT Broker :1883", tone: brokerTone, pulse: brokerPulse },
    { id: "dash", piece: "server", place: PLACES.dash, name: "Dashboard", tone: dashTone },
    { id: "logger", piece: "database", place: PLACES.logger, name: "TSDB Logger", tone: loggerTone },
  ];
  const links: LinkSpec[] = [
    ["sensor", "broker", linkSensor],
    ["broker", "dash", linkDash],
    ["broker", "logger", linkLogger],
  ];
  return topology(nodes, links, props);
}

const steps: Step[] = [
  {
    title: "HTTP polling drains constrained IoT sensors",
    text: "Battery-powered field sensors cannot afford 400-byte HTTP headers or opening fresh TCP connections for every 4-byte temperature reading. IoT devices need push/pull pub-sub with minimal framing.",
    scene: mqttScene({
      sensorTone: "active",
      props: [packetAt("http-bloat", "broker", "sensor", leftOf(PLACES.broker), "HTTP 400B?", { tone: "active" })],
    }),
    counters: counters({ "HTTP overhead": "~400+ bytes", "MQTT min hdr": "2 bytes" }),
  },
  {
    title: "The 2-byte MQTT fixed header",
    text: "Every MQTT packet begins with just 2 bytes: Byte 1 packs a 4-bit Packet Type (e.g. 3 = PUBLISH) and 4-bit Flags (DUP, QoS 0/1/2, RETAIN); Byte 2 encodes Remaining Length as a variable-length integer.",
    callout: { kind: "idea", text: "A 2-byte header lets a sensor publish '23.4' in under 25 total bytes over TCP." },
    scene: mqttScene({
      sensorTone: "done",
      props: wordRow("hdr", [-4.2, 11.5], [
        { text: "Type (4b)", tone: "done" },
        { text: "DUP (1b)" },
        { text: "QoS (2b)", tone: "active" },
        { text: "RET (1b)" },
        { text: "RemLen (1-4B)", tone: "done" },
      ]),
    }),
    lines: [0],
    counters: counters({ "Fixed header": "2 bytes", "Max payload": "256 MB" }),
  },
  {
    title: "CONNECT registers KeepAlive and Last Will",
    text: "Soil-1 opens TCP :1883 and sends CONNECT with KeepAlive=30s and a Last Will & Testament (LWT): topic farm/soil-1/status, message 'offline'. The broker stores the will until needed.",
    scene: mqttScene({
      sensorTone: "done",
      brokerTone: "done",
      linkSensor: { tone: "done", flow: 1 },
      props: [
        packetAt("conn", "broker", "sensor", leftOf(PLACES.broker), "CONNECT+LWT", { tone: "done" }),
        ...ruleTable("subs", [0, 11.5], [
          { id: "h", cells: ["Session", "KeepAlive", "Last Will Topic"], tone: "muted" },
          { id: "r1", cells: ["soil-1", "30 s", "farm/soil-1/status -> offline"], tone: "done" },
        ]),
      ],
    }),
    lines: [1, 2],
    counters: counters({ KeepAlive: "30 s", "LWT armed": "Yes" }),
  },
  {
    title: "Topic wildcards + and # route messages",
    text: "Dashboard subscribes to farm/+/temp (+ matches exactly one hierarchy level), while TSDB Logger subscribes to farm/# (# matches all remaining levels). Publishers decouple completely from subscribers.",
    scene: mqttScene({
      brokerTone: "done",
      dashTone: "done",
      loggerTone: "done",
      linkDash: { tone: "done", flow: 1.5 },
      linkLogger: { tone: "done", flow: 1.5 },
      props: [
        packetAt("pub", "broker", "sensor", leftOf(PLACES.broker), "farm/z1/temp", { tone: "done" }),
        ...ruleTable("wild", [0, 11.5], [
          { id: "h", cells: ["Subscriber", "Filter", "Matches farm/z1/temp?"], tone: "muted" },
          { id: "r1", cells: ["Dashboard", "farm/+/temp", "Yes (+ = 1 level)"], tone: "done" },
          { id: "r2", cells: ["TSDB Logger", "farm/#", "Yes (# = multi-level)"], tone: "done" },
        ]),
      ],
    }),
    lines: [3, 4],
    counters: counters({ "+": "Single level", "#": "Multi-level tail" }),
  },
  {
    title: "QoS 0, QoS 1, and QoS 2 reliability tiers",
    text: "QoS 0 fires once with zero ACKs. QoS 1 retries PUBLISH until PUBACK arrives (at least once, may duplicate). QoS 2 runs a 4-packet PUBLISH -> PUBREC -> PUBREL -> PUBCOMP handshake for exactly-once delivery.",
    callout: { kind: "cost", text: "QoS 2 guarantees zero duplicates at the cost of 4 packets (2 full round trips) per message." },
    scene: mqttScene({
      sensorTone: "done",
      brokerTone: "done",
      linkSensor: { tone: "done", flow: 2 },
      props: [
        packetAt("qos-pub", "broker", "sensor", leftOf(PLACES.broker), "QoS1 PUB", { tone: "done" }),
        packetAt("qos-ack", "sensor", "broker", rightOf(PLACES.sensor), "PUBACK", { tone: "active" }),
      ],
    }),
    lines: [5, 6],
    counters: counters({ "QoS 0": "1 pkt", "QoS 1": "2 pkts", "QoS 2": "4 pkts" }),
  },
  {
    title: "Retained flag gives new subscribers instant state",
    text: "When soil-1 publishes with RETAIN=1, the broker caches that single latest value per topic. A newly booted Dashboard subscribing to farm/+/temp immediately receives the last reading instead of waiting minutes.",
    scene: mqttScene({
      brokerTone: "done",
      dashTone: "done",
      linkDash: { tone: "done", flow: 1.5 },
      props: [packetAt("ret", "dash", "broker", leftOf(PLACES.dash), "RETAIN: 23C", { tone: "done" })],
    }),
    lines: [7],
    counters: counters({ Retained: "1 msg / topic", Coldstart: "0 ms wait" }),
  },
  {
    title: "Silent failure triggers KeepAlive LWT",
    text: "Soil-1's battery dies without sending DISCONNECT. After 1.5 x KeepAlive (45 s) with no PINGREQ, the broker declares soil-1 dead and broadcasts its stored LWT 'offline' to subscribers.",
    callout: { kind: "watch-out", text: "Clean DISCONNECT cancels the Last Will; only ungraceful timeouts trigger LWT." },
    scene: mqttScene({
      sensorDown: true,
      brokerTone: "active",
      brokerPulse: true,
      dashTone: "active",
      loggerTone: "active",
      linkSensor: { tone: "active", dashed: true },
      linkDash: { tone: "active", flow: 1.5 },
      linkLogger: { tone: "active", flow: 1.5 },
      props: [
        packetAt("lwt1", "dash", "broker", leftOf(PLACES.dash), "LWT: offline", { tone: "active" }),
        packetAt("lwt2", "logger", "broker", leftOf(PLACES.logger), "LWT: offline", { tone: "active" }),
      ],
    }),
    lines: [8],
    counters: counters({ Timeout: "1.5 x 30s = 45s", Broadcast: "LWT offline" }),
  },
  {
    title: "The whole idea",
    text: "MQTT pairs a 2-byte fixed header with a central broker that fans out wildcard topics (+/#), enforces tunable QoS 0/1/2 delivery, caches retained state, and detects dead devices via KeepAlive Last Wills.",
    scene: mqttScene({
      sensorTone: "done",
      brokerTone: "done",
      dashTone: "done",
      loggerTone: "done",
      linkSensor: { tone: "done", flow: 1 },
      linkDash: { tone: "done", flow: 1 },
      linkLogger: { tone: "done", flow: 1 },
    }),
    lines: [0, 3, 5, 8],
    counters: counters({ Header: "2 bytes", Discovery: "+ / # wildcards" }),
  },
];

export const build: BuildSteps = (values) => {
  const qos = readNumber(values.qos, "QoS level (0, 1, or 2)", 0, 2);
  if (typeof qos === "string") return { error: qos };
  const keepAlive = readNumber(values.keepAlive, "KeepAlive (10-120s)", 10, 120);
  if (typeof keepAlive === "string") return { error: keepAlive };

  const pktsForQos = qos === 0 ? 1 : qos === 1 ? 2 : 4;
  const handshake = qos === 0 ? "PUBLISH only" : qos === 1 ? "PUBLISH + PUBACK" : "PUB + REC + REL + COMP";
  const lwtWait = Math.round(keepAlive * 1.5);

  return {
    steps: [
      {
        title: `Publish at QoS ${qos} (${pktsForQos} packet${pktsForQos > 1 ? "s" : ""})`,
        text: `Soil-1 publishes farm/z1/temp with QoS=${qos} (${handshake}) and KeepAlive=${keepAlive}s. Broker routes matching +/# subscriptions to Dashboard and Logger.`,
        scene: mqttScene({
          sensorTone: "done",
          brokerTone: "done",
          dashTone: "done",
          loggerTone: "done",
          linkSensor: { tone: "done", flow: 1.5 },
          linkDash: { tone: "done", flow: 1.5 },
          linkLogger: { tone: "done", flow: 1.5 },
          props: [
            packetAt("p-qos", "broker", "sensor", leftOf(PLACES.broker), `QoS ${qos} (${pktsForQos}p)`, { tone: "done" }),
          ],
        }),
        lines: [3, 5, 6],
        counters: counters({ QoS: qos, "Control pkts": pktsForQos, KeepAlive: `${keepAlive} s` }),
      },
      {
        title: `LWT fires after ${lwtWait} s silence`,
        text: `If Soil-1 drops silently, the broker waits 1.5 x ${keepAlive}s = ${lwtWait}s without a PINGREQ before publishing its Last Will 'offline' to all subscribers.`,
        scene: mqttScene({
          sensorDown: true,
          brokerTone: "active",
          brokerPulse: true,
          dashTone: "active",
          linkSensor: { tone: "active", dashed: true },
          linkDash: { tone: "active", flow: 1.5 },
          props: [packetAt("p-lwt", "dash", "broker", leftOf(PLACES.dash), `LWT @${lwtWait}s`, { tone: "active" })],
        }),
        lines: [2, 8],
        counters: counters({ "1.5 x KeepAlive": `${lwtWait} s`, LWT: "offline" }),
      },
    ],
  };
};

type MqttState = { status: "online" | "grace" | "lwt" | "broker-down"; silence: number; seq: number };

export const live: Live<MqttState> = {
  machines: [
    { id: "sensor", name: "Soil Sensor (soil-1)" },
    { id: "broker", name: "MQTT Broker" },
  ],
  every: 1.5,
  start: { status: "online", silence: 0, seq: 1 },
  next: (state, up) => {
    const [sensorUp, brokerUp] = up;
    if (!brokerUp) return { status: "broker-down", silence: 0, seq: state.seq };
    if (sensorUp) return { status: "online", silence: 0, seq: (state.seq % 99) + 1 };
    const nextSilence = state.silence + 1;
    if (nextSilence >= 2) return { status: "lwt", silence: nextSilence, seq: state.seq };
    return { status: "grace", silence: nextSilence, seq: state.seq };
  },
  show: (state, up) => {
    const [sensorUp, brokerUp] = up;
    const title =
      state.status === "broker-down"
        ? "MQTT Broker offline: delivery halted"
        : state.status === "lwt"
          ? "KeepAlive expired -> LWT 'offline' sent"
          : state.status === "grace"
            ? "Sensor silent: waiting 1.5x KeepAlive"
            : `Live telemetry #${state.seq} (QoS 1)`;
    const text =
      state.status === "broker-down"
        ? "The central MQTT broker is down, so sensors cannot publish and dashboards receive no updates."
        : state.status === "lwt"
          ? "Soil-1 missed KeepAlive PINGREQ past 1.5x timeout. The broker published its Last Will 'offline' to subscribers."
          : state.status === "grace"
            ? "Soil-1 lost power without DISCONNECT. Broker is counting KeepAlive grace ticks before firing LWT."
            : "Soil-1 streams readings and PINGREQ keepalives; the broker fans out matching +/# topics. Disable Soil Sensor to test LWT.";

    return {
      title,
      text,
      scene: mqttScene({
        sensorTone: !sensorUp ? "muted" : state.status === "online" ? "done" : "base",
        sensorDown: !sensorUp,
        brokerTone: !brokerUp ? "muted" : state.status === "lwt" ? "active" : "done",
        brokerPulse: state.status === "lwt" || state.status === "grace",
        dashTone: !brokerUp ? "active" : state.status === "lwt" ? "active" : "done",
        loggerTone: !brokerUp ? "active" : state.status === "lwt" ? "active" : "done",
        linkSensor: !brokerUp || !sensorUp ? { tone: "active", dashed: true } : { tone: "done", flow: 1.5 },
        linkDash: !brokerUp ? { tone: "muted", dashed: true } : state.status === "lwt" ? { tone: "active", flow: 1.5 } : { tone: "done", flow: 1.5 },
        linkLogger: !brokerUp ? { tone: "muted", dashed: true } : state.status === "lwt" ? { tone: "active", flow: 1.5 } : { tone: "done", flow: 1.5 },
        props:
          state.status === "lwt"
            ? [packetAt("live-lwt", "dash", "broker", leftOf(PLACES.dash), "LWT: offline", { tone: "active" })]
            : state.status === "online"
              ? [packetAt("live-pub", "dash", "broker", leftOf(PLACES.dash), `23C #${state.seq}`, { tone: "done" })]
              : [],
      }),
      counters: counters({
        Sensor: sensorUp ? "Online" : "Silent",
        LWT: state.status === "lwt" ? "Fired!" : "Armed",
      }),
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "mqtt-iot-messaging",
  title: "MQTT Lightweight IoT Pub/Sub",
  seoTitle: "MQTT Explained: 2-Byte Header, +/# Wildcards, QoS & LWT",
  description:
    "See how MQTT scales to IoT sensors using a 2-byte fixed header, broker topic wildcards (+/#), QoS 0/1/2 tiers, and KeepAlive Last Will messages.",
  intro:
    "MQTT is a lightweight publish-subscribe protocol built for constrained IoT sensors on lossy networks. A central broker decouples publishers from subscribers, shrinks headers to 2 bytes, routes with + and # wildcards, and triggers Last Will alerts on silent disconnects.",
  code: [
    "header = [Type:4b | Flags:4b][RemainingLen:1..4B]",
    "client -> broker: CONNECT(clientId, keepAlive, LWT)",
    "broker saves LWT topic + payload for ungraceful drop",
    "subscriber -> broker: SUBSCRIBE('farm/+/temp', 'farm/#')",
    "broker matches published topics against + and #",
    "QoS 0: PUB | QoS 1: PUB+PUBACK (at least once)",
    "QoS 2: PUB -> PUBREC -> PUBREL -> PUBCOMP (once)",
    "RETAIN=1: broker caches latest message per topic",
    "if no PINGREQ for 1.5*keepAlive: publish LWT",
  ],
  steps,
  live: true,
  input: [
    { name: "qos", label: "QoS level (0, 1, or 2)", value: "1" },
    { name: "keepAlive", label: "KeepAlive seconds (10-120)", value: "30" },
  ],
  questions: [
    {
      after: "Topic wildcards + and # route messages",
      ask: "Which MQTT topic filter matches farm/zone1/temp and farm/zone2/temp, but NOT farm/zone1/bay3/temp?",
      options: ["farm/#", "farm/+/temp", "+/temp"],
      answer: 1,
      why: "+ matches exactly one hierarchy level between slashes, whereas # matches zero or more remaining levels.",
    },
    {
      after: "Silent failure triggers KeepAlive LWT",
      ask: "When does an MQTT broker publish a client's Last Will and Testament (LWT) message?",
      options: [
        "Every time the client sends a clean DISCONNECT packet",
        "When the client disconnects ungracefully or misses 1.5x its KeepAlive interval",
        "On every QoS 2 PUBCOMP acknowledgement",
      ],
      answer: 1,
      why: "A clean DISCONNECT suppresses the LWT; the broker fires LWT only when the TCP socket drops or KeepAlive expires silently.",
    },
  ],
  notes: [
    {
      title: "Choosing QoS 0, 1, or 2",
      list: [
        "QoS 0 (At most once): best-effort, 1 packet, ideal for high-frequency telemetry where the next reading arrives in seconds.",
        "QoS 1 (At least once): 2-packet PUBLISH/PUBACK, default for most apps—subscribers must handle occasional duplicates idempotently.",
        "QoS 2 (Exactly once): 4-packet handshake prevents duplicates for billing or commands, at 2x round-trip latency.",
      ],
    },
    {
      title: "MQTT v5 Improvements",
      paragraphs: [
        "MQTT 5.0 adds Topic Aliases (replacing long topic strings with 2-byte integers), Shared Subscriptions ($share/group/topic) for load-balancing subscribers, and Message Expiry Intervals.",
      ],
    },
    {
      title: "MQTT over WebSockets",
      paragraphs: [
        "Browsers cannot open raw TCP port 1883 sockets, so web dashboards commonly speak MQTT binary frames tunneled inside a WebSocket connection on port 443.",
      ],
    },
  ],
  keywords: ["MQTT", "IoT", "pub/sub", "QoS 0 1 2", "Last Will Testament", "LWT", "wildcards", "KeepAlive"],
  related: [
    { path: "/networking/tcp", why: "Understand the persistent TCP stream that MQTT relies on for ordered packet framing." },
    { path: "/networking/lora-and-lpwan", why: "Compare IP-based MQTT over Wi-Fi/cellular with ultra-low-power LPWAN links." },
    { path: "/system-design/api-gateway", why: "See how edge gateways bridge millions of persistent device connections into backend services." },
  ],
};
