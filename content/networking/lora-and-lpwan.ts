import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  sensor: [-10, 3.5],
  gw1: [-2.5, 1],
  gw2: [-2.5, 6],
  ns: [4.5, 3.5],
  app: [11, 3.5],
};

function loraScene({
  sensorTone,
  gw1Down = false,
  gw2Down = false,
  gw1Tone,
  gw2Tone,
  nsTone,
  appTone,
  rfFlow = 1,
  props = [],
}: {
  sensorTone?: Tone;
  gw1Down?: boolean;
  gw2Down?: boolean;
  gw1Tone?: Tone;
  gw2Tone?: Tone;
  nsTone?: Tone;
  appTone?: Tone;
  rfFlow?: number;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "sensor", piece: "phone", place: NODES.sensor, name: "Soil Sensor (868 MHz)", tone: sensorTone },
    { id: "gw1", piece: "router", place: NODES.gw1, name: gw1Down ? "Gateway N (Down)" : "Gateway North", tone: gw1Down ? "muted" : gw1Tone, down: gw1Down },
    { id: "gw2", piece: "router", place: NODES.gw2, name: gw2Down ? "Gateway S (Down)" : "Gateway South", tone: gw2Down ? "muted" : gw2Tone, down: gw2Down },
    { id: "ns", piece: "server", place: NODES.ns, name: "Network Server", tone: nsTone },
    { id: "app", piece: "database", place: NODES.app, name: "App Server", tone: appTone },
  ];
  const links: LinkSpec[] = [
    ["sensor", "gw1", { dashed: true, tone: gw1Down ? "muted" : gw1Tone ?? "done", flow: gw1Down ? 0 : rfFlow }],
    ["sensor", "gw2", { dashed: true, tone: gw2Down ? "muted" : gw2Tone ?? "done", flow: gw2Down ? 0 : rfFlow }],
    ["gw1", "ns", { tone: gw1Down ? "muted" : gw1Tone ?? "base", flow: gw1Down ? 0 : 1 }],
    ["gw2", "ns", { tone: gw2Down ? "muted" : gw2Tone ?? "base", flow: gw2Down ? 0 : 1 }],
    ["ns", "app", { tone: appTone ?? "base", flow: appTone ? 1 : 0 }],
  ];
  return topology(nodes, links, props);
}

const sfTable = (hl?: Partial<Record<"sf7" | "sf10" | "sf12", Tone>>) =>
  ruleTable("sf-table", [-5.0, 11.5], [
    { id: "hdr", cells: ["Spreading Factor", "Bitrate", "20B Airtime", "Link Margin", "Range"], tone: "muted" },
    { id: "sf7", cells: ["SF7 (fast)", "5.47 kbps", "61 ms", "-7.5 dB SNR", "~2 km"], tone: hl?.sf7 },
    { id: "sf10", cells: ["SF10 (mid)", "980 bps", "371 ms", "-15 dB SNR", "~7 km"], tone: hl?.sf10 },
    { id: "sf12", cells: ["SF12 (far)", "250 bps", "1,483 ms", "-20 dB SNR", "~14 km"], tone: hl?.sf12 },
  ]);

const steps: Step[] = [
  {
    title: "Wi-Fi and 5G drain remote batteries in days",
    text: "High-speed 2.4 GHz Wi-Fi reaches ~100 m and pulls tens of milliamps, killing an AA cell in days. Smart water meters and soil probes need 10 km range and 10-year batteries for 20-byte uplinks.",
    scene: loraScene({
      sensorTone: "active",
      rfFlow: 0,
      props: [packetAt("s1-fail", "sensor", "gw1", rightOf(NODES.sensor), "Wi-Fi 100m!", { lost: true })],
    }),
    counters: counters({ Payload: "20 bytes", "Target range": "10+ km", "Battery goal": "10 years" }),
  },
  {
    title: "Chirp Spread Spectrum survives below noise",
    text: "LoRa modulates bits as sweeping frequency chirps across 125 kHz in license-free sub-GHz bands (868 MHz EU / 915 MHz US). Gateways decode chirps even 20 dB below background RF noise.",
    callout: { kind: "idea", text: "Sub-GHz waves bend around hills and penetrate basements far better than 2.4 GHz signals." },
    scene: loraScene({
      sensorTone: "done",
      gw1Tone: "done",
      props: [packetAt("s2-css", "gw1", "sensor", leftOf(NODES.gw1), "chirp -20dB", { tone: "done" })],
    }),
    lines: [0, 1],
    counters: counters({ Band: "868 / 915 MHz", Channel: "125 kHz", Sensitivity: "-137 dBm" }),
  },
  {
    title: "Spreading Factors trade airtime for range",
    text: "LoRa offers Spreading Factors SF7 through SF12. Each +1 step doubles symbol airtime (from 61 ms at SF7 to 1,483 ms at SF12) while boosting receiver sensitivity by ~2.5 dB.",
    scene: loraScene({
      sensorTone: "done",
      gw1Tone: "done",
      props: sfTable({ sf7: "done", sf10: "base", sf12: "active" }),
    }),
    lines: [2],
    counters: counters({ SF7: "61 ms (2 km)", SF12: "1.48 s (14 km)" }),
  },
  {
    title: "Every nearby gateway forwards the uplink",
    text: "LoRa sensors never pair to a single tower. Both Gateway North and Gateway South demodulate the broadcast chirp and forward it over IP to the Network Server, which deduplicates copies and keeps the best SNR.",
    scene: loraScene({
      sensorTone: "done",
      gw1Tone: "done",
      gw2Tone: "done",
      nsTone: "done",
      props: [
        packetAt("s4-g1", "ns", "gw1", leftOf(NODES.ns), "SNR +6 dB", { tone: "done" }),
        packetAt("s4-g2", "gw2", "sensor", leftOf(NODES.gw2), "SNR -9 dB", { tone: "base" }),
      ],
    }),
    lines: [3, 4],
    counters: counters({ Handoff: "Zero needed", Dedup: "Network Server" }),
  },
  {
    title: "Class A opens two brief RX windows after TX",
    text: "To sleep 99.9% of the day, Class A nodes keep their radio off except for two short receive slots: RX1 at 1 s and RX2 at 2 s after each uplink. Downlinks ride only those windows.",
    scene: loraScene({
      sensorTone: "done",
      nsTone: "done",
      props: [
        packetAt("s5-rx", "sensor", "gw1", rightOf(NODES.sensor), "RX1 downlink", { tone: "done" }),
        ...windowSlots("rx-win", [-4.5, 11.5], [
          { text: "TX (61ms)", tone: "done", height: 0.56 },
          { text: "Wait 1s", tone: "muted", height: 0.18 },
          { text: "RX1", tone: "active", height: 0.48, pulse: true },
          { text: "Wait 1s", tone: "muted", height: 0.18 },
          { text: "RX2", tone: "base", height: 0.42 },
          { text: "Deep Sleep", tone: "done", height: 0.28 },
        ]),
      ],
    }),
    lines: [5],
    counters: counters({ "Class A": "Lowest power", RX1: "+1.0 s", RX2: "+2.0 s" }),
  },
  {
    title: "Split AES-128 keys isolate network & app",
    text: "LoRaWAN uses two separate AES-128 session keys: `NwkSKey` authenticates MAC headers at the Network Server, while `AppSKey` encrypts sensor bytes end-to-end so gateway owners cannot read them.",
    scene: loraScene({
      sensorTone: "done",
      nsTone: "done",
      appTone: "done",
      props: [
        packetAt("s6-nwk", "ns", "gw1", leftOf(NODES.ns), "MIC OK (Nwk)", { tone: "base" }),
        packetAt("s6-app", "app", "ns", leftOf(NODES.app), "Decrypt (App)", { tone: "done" }),
      ],
    }),
    lines: [6],
    counters: counters({ NwkSKey: "MIC + MAC", AppSKey: "End-to-end payload" }),
  },
  {
    title: "Duty cycles and ALOHA collisions cap load",
    text: "EU 868 MHz rules cap sensors to a 1% duty cycle (36 s/hour). At SF12 (1.5 s per frame), a node can only transmit ~24 times/hour, and uncoordinated ALOHA chirps collide in dense cities.",
    callout: { kind: "cost", text: "Adaptive Data Rate (ADR) instructs nearby nodes to step down from SF12 to SF7 to save airtime and battery." },
    scene: loraScene({
      sensorTone: "active",
      gw1Tone: "active",
      props: [
        packetAt("s7-col", "gw1", "sensor", leftOf(NODES.gw1), "1% duty cap", { tone: "active" }),
        ...sfTable({ sf12: "active" }),
      ],
    }),
    lines: [7],
    counters: counters({ "EU 868 cap": "1% (36 s/hr)", "SF12 budget": "~24 msgs/hr" }),
  },
  {
    title: "The whole idea",
    text: "LoRaWAN pairs Chirp Spread Spectrum with multi-gateway broadcast reception, brief Class A RX windows, and split AES-128 keys to deliver 10+ km range on a coin cell for years.",
    scene: loraScene({
      sensorTone: "done",
      gw1Tone: "done",
      gw2Tone: "done",
      nsTone: "done",
      appTone: "done",
      props: [packetAt("s8-ok", "app", "ns", leftOf(NODES.app), "23.4 C!", { tone: "done" })],
    }),
    counters: counters({ Range: "2–14 km", Battery: "Up to 10 yrs", Crypto: "2x AES-128" }),
  },
];

export const build: BuildSteps = (values) => {
  const sf = readNumber(values.sf, "Spreading Factor", 7, 12);
  const payloadBytes = readNumber(values.payloadBytes, "Payload bytes", 1, 51);
  if (typeof sf === "string") return { error: sf };
  if (typeof payloadBytes === "string") return { error: payloadBytes };

  // Standard LoRaWAN 125 kHz BW, CR=4/5 approximation: ~61 ms at SF7 for 20B (33B PHY)
  const airtimeMs = Math.round((30 + payloadBytes * 1.55) * 2 ** (sf - 7));
  const maxMsgsPerHour = Math.max(1, Math.floor(36_000 / airtimeMs)); // 1% of 3,600,000 ms
  const rangeKm = Math.round((1.8 + (sf - 7) * 2.4) * 10) / 10;

  return {
    steps: [
      {
        title: `SF${sf} chirp sends ${payloadBytes} B in ${airtimeMs} ms`,
        text: `At SF${sf} (125 kHz), a ${payloadBytes}-byte payload takes ${airtimeMs} ms on air and reaches roughly ${rangeKm} km through sub-GHz propagation.`,
        scene: loraScene({
          sensorTone: "done",
          gw1Tone: "done",
          gw2Tone: "done",
          props: [
            packetAt("b-rf", "gw1", "sensor", leftOf(NODES.gw1), `SF${sf} ${airtimeMs}ms`, { tone: "done" }),
            ...sfTable({ ...(sf <= 8 ? { sf7: "done" } : sf <= 10 ? { sf10: "done" } : { sf12: "active" }) }),
          ],
        }),
        counters: counters({ SF: `SF${sf}`, Airtime: `${airtimeMs} ms`, Range: `~${rangeKm} km` }),
        lines: [1, 2],
      },
      {
        title: `1% duty limit allows ${maxMsgsPerHour} msgs/hour`,
        text: `Under EU 868 MHz 1% duty cycle (36 s/hr), ${airtimeMs} ms per uplink caps this sensor to ${maxMsgsPerHour} packets/hour before hitting radio silence.`,
        scene: loraScene({
          sensorTone: "done",
          gw1Tone: "done",
          nsTone: "done",
          appTone: "done",
          props: [
            packetAt("b-app", "app", "ns", leftOf(NODES.app), `${maxMsgsPerHour}/hr max`, { tone: "done" }),
          ],
        }),
        counters: counters({ "Duty budget": "36 s/hr", "Max uplinks": `${maxMsgsPerHour}/hr` }),
        lines: [3, 4, 7],
      },
    ],
  };
};

type LoraState = { tick: number; uplinks: number; deduped: number };

export const live: Live<LoraState> = {
  machines: [
    { id: "gw1", name: "Gateway North" },
    { id: "gw2", name: "Gateway South" },
  ],
  every: 1,
  start: { tick: 0, uplinks: 1, deduped: 1 },
  next(state, [gw1Up, gw2Up]) {
    const tick = state.tick + 1;
    const anyUp = gw1Up || gw2Up;
    const bothUp = gw1Up && gw2Up;
    return {
      tick,
      uplinks: anyUp ? state.uplinks + 1 : state.uplinks,
      deduped: bothUp ? state.deduped + 1 : state.deduped,
    };
  },
  show(state, [gw1Up, gw2Up]) {
    const bothDown = !gw1Up && !gw2Up;
    const bothUp = gw1Up && gw2Up;
    const activeGw = gw1Up ? "gw1" : "gw2";

    const title = bothDown
      ? "No gateway in range: uplink lost"
      : bothUp
        ? "Both gateways hear chirp; NS deduplicates"
        : `${gw1Up ? "Gateway North" : "Gateway South"} catches uplink alone`;

    const text = bothDown
      ? "Both gateways are offline, so the sensor's sub-GHz chirp goes unheard. Restore either gateway—no re-pairing required."
      : bothUp
        ? "Both gateways forward the same frame to the Network Server, which keeps the higher-SNR copy with zero handoff overhead."
        : "Because LoRa sensors never bind to one tower, the surviving gateway keeps delivering uplinks immediately.";

    return {
      title,
      text,
      scene: loraScene({
        sensorTone: bothDown ? "active" : "done",
        gw1Down: !gw1Up,
        gw2Down: !gw2Up,
        gw1Tone: gw1Up ? "done" : undefined,
        gw2Tone: gw2Up ? "done" : undefined,
        nsTone: bothDown ? undefined : "done",
        appTone: bothDown ? undefined : "done",
        rfFlow: bothDown ? 0 : 1,
        props: bothDown
          ? []
          : [packetAt("live-up", "ns", activeGw, leftOf(NODES.ns), bothUp ? "dedup 2->1" : "1 GW ok", { tone: "done" })],
      }),
      counters: counters({
        Delivered: state.uplinks,
        Deduplicated: state.deduped,
        Status: bothDown ? "No coverage" : bothUp ? "Redundant (2 GWs)" : "Single GW",
      }),
      lines: [3, 4],
    };
  },
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "lora-and-lpwan",
  title: "LoRaWAN Chirp Spread Spectrum",
  seoTitle: "LoRaWAN Explained: Chirp Spread Spectrum & Gateways",
  description:
    "Explore how LoRaWAN sensors use sub-GHz Chirp Spread Spectrum (SF7-SF12) to reach gateways 10+ km away on a coin cell for years.",
  intro:
    "Long-range IoT sensors cannot afford power-hungry cellular or short-range Wi-Fi radios. LoRaWAN uses sub-GHz Chirp Spread Spectrum (SF7–SF12) to pull tiny sensor uplinks out from below the noise floor across 10+ km, broadcasting to any nearby gateway for multi-year battery life.",
  code: [
    "// Sub-GHz PHY: 868 MHz (EU) / 915 MHz (US)",
    "chirp = encode_css(payload, sf=7..12, bw=125k)",
    "airtime = symbol_time(sf) * n_symbols",
    "rx_copies = [gw.forward(chirp) for gw in nearby]",
    "best = network_server.dedup_best_snr(rx_copies)",
    "if class_a: open_rx1(+1s); open_rx2(+2s)",
    "verify_mic(NwkSKey); decrypt(AppSKey)",
    "// EU 868 MHz cap: 1% duty cycle -> use ADR",
  ],
  steps,
  live: true,
  input: [
    { name: "sf", label: "Spreading Factor (7 to 12)", value: "7" },
    { name: "payloadBytes", label: "Payload size in bytes (1 to 51)", value: "20" },
  ],
  questions: [
    {
      after: "Every nearby gateway forwards the uplink",
      ask: "What happens when a LoRa sensor moves out of range of Gateway North while staying in range of Gateway South?",
      options: [
        "Nothing special—Gateway South already receives the broadcast chirp and forwards it to the Network Server",
        "The sensor must run a 3-way cellular handoff handshake with Gateway South",
        "The Network Server changes the sensor's AES-128 AppSKey",
      ],
      answer: 0,
      why: "LoRaWAN sensors do not associate with a single gateway; all gateways in radio range forward received frames to the Network Server for deduplication.",
    },
    {
      after: "Duty cycles and ALOHA collisions cap load",
      ask: "Why does LoRaWAN's Adaptive Data Rate (ADR) try to move nearby stationary sensors from SF12 down to SF7?",
      options: [
        "SF7 sends the same bytes ~24x faster, slashing radio battery draw and channel congestion",
        "SF7 increases range from 2 km to 14 km",
        "SF7 disables the 1% regional duty cycle law",
      ],
      answer: 0,
      why: "At SF7 a 20-byte frame takes ~61 ms instead of ~1,483 ms at SF12, saving battery energy and leaving airtime for distant nodes.",
    },
  ],
  notes: [
    {
      title: "LoRa (PHY) vs LoRaWAN (MAC)",
      list: [
        "LoRa is the physical radio modulation (Chirp Spread Spectrum) patented by Semtech.",
        "LoRaWAN is the open MAC/network protocol defining Spreading Factors, Class A/B/C receive windows, ADR, and AES-128 security.",
      ],
    },
    {
      title: "Device Classes A, B, and C",
      list: [
        "Class A: lowest power; opens RX1 (+1 s) and RX2 (+2 s) only right after sending an uplink.",
        "Class B: adds scheduled ping slots synced to gateway GPS beacons for periodic downlinks.",
        "Class C: keeps receiver open continuously (mains-powered actuators like smart streetlights).",
      ],
    },
    {
      title: "Not for video, voice, or firmware floods",
      paragraphs: [
        "Even at SF7, max LoRaWAN payload sizes range from ~51 bytes (SF12) to ~222 bytes (SF7), and sub-GHz duty cycles make large firmware updates slow. Pair LoRaWAN with concise binary telemetry rather than JSON.",
      ],
    },
  ],
  keywords: ["LoRaWAN", "LoRa", "Chirp Spread Spectrum", "LPWAN", "Spreading Factor", "Class A", "ADR", "sub-GHz IoT"],
  related: [
    { path: "/networking/mqtt-iot-messaging", why: "See how LoRaWAN Network Servers often bridge uplinks to MQTT brokers." },
    { path: "/networking/bluetooth-ble-and-mesh", why: "Compare kilometer-range LPWAN with short-range BLE 2.4 GHz sensors." },
    { path: "/networking/5g-core-and-network-slicing", why: "Contrast license-free LPWAN with licensed cellular mMTC slices." },
  ],
};
