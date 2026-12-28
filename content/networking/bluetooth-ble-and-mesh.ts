import type { BuildSteps, Layer, Lesson, Packet } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { story, type Network } from "../network";
import { bytes, textToHex } from "../packets";

const ADV_ADDR = "d4:1a:9c:42:08:f1";
const ACCESS_ADDR = "50657689";

const network: Network = {
  hosts: [
    { id: "phone", name: "phone (central)", piece: "phone", place: [-8.5, 5] },
    { id: "router", name: "mesh relay", piece: "router", place: [-1.5, 5] },
    { id: "sensor", name: "watch (peripheral)", piece: "cache", place: [6, 5] },
  ],
  lines: [
    ["phone", "router"],
    ["router", "sensor"],
  ],
};

function bleFreq(channel: number) {
  if (channel === 37) return 2402;
  if (channel === 38) return 2426;
  if (channel === 39) return 2480;
  return channel <= 10 ? 2404 + channel * 2 : 2406 + channel * 2;
}

function blePhyLayer(channel: number, accessAddr: string, pduType: string, lengthBytes: number): Layer {
  return {
    name: "BLE Link Layer",
    fields: [
      {
        name: "Advertising Channels",
        hex: bytes(channel, 1),
        value: `Ch ${channel} (${bleFreq(channel)} MHz)`,
        note: "Channels 37, 38, and 39 sit between Wi-Fi channels 1, 6, and 11.",
      },
      {
        name: "Access Address",
        hex: accessAddr,
        value: `0x${accessAddr}`,
        note: "0x8E89BED6 marks public advertising; a random 32-bit ID marks a private link.",
      },
      {
        name: "PDU Header",
        hex: bytes(lengthBytes, 2),
        value: `${pduType}, ${lengthBytes} bytes`,
        note: "Legacy BLE advertising holds up to 31 payload bytes.",
      },
    ],
  };
}

function bleAdvPayload(name: string, uuidHex: string): Layer {
  return {
    name: "GAP Advertising",
    fields: [
      { name: "Adv Address", hex: ADV_ADDR.replaceAll(":", ""), value: ADV_ADDR },
      { name: "AD Flags", hex: "020106", value: "LE General Discoverable" },
      { name: "Complete Name", hex: textToHex(name), value: name },
      {
        name: "Service UUID",
        hex: uuidHex,
        value: `0x${uuidHex} (Heart Rate)`,
        note: "16-bit Bluetooth SIG UUID advertises supported GATT services.",
      },
    ],
  };
}

function bleConnLayer(intervalMs: number, latency: number, timeoutMs: number): Layer {
  const units = Math.round(intervalMs / 1.25);
  return {
    name: "CONNECT_IND",
    fields: [
      { name: "Access Address", hex: ACCESS_ADDR, value: `0x${ACCESS_ADDR}` },
      {
        name: "Connection Interval",
        hex: bytes(units, 2),
        value: `${intervalMs} ms (${units} x 1.25 ms)`,
        note: "Both radios wake once per interval, then sleep until the next slot.",
      },
      {
        name: "Peripheral Latency",
        hex: bytes(latency, 2),
        value: `${latency} skipped intervals`,
        note: "Peripheral may stay asleep up to N intervals if it has no new data.",
      },
      {
        name: "Supervision Timeout",
        hex: bytes(Math.round(timeoutMs / 10), 2),
        value: `${timeoutMs} ms`,
      },
    ],
  };
}

function attGattLayer(opcodeHex: string, opName: string, handleHex: string, uuidHex: string, valueHex: string, valueText: string): Layer {
  return {
    name: "ATT / GATT",
    fields: [
      {
        name: "ATT Opcode",
        hex: opcodeHex,
        value: `${opName} (0x${opcodeHex})`,
        note: "ATT defines lightweight client-server operations over L2CAP channel 0x0004.",
      },
      {
        name: "Attribute Handle",
        hex: handleHex,
        value: `0x${handleHex}`,
        note: "16-bit table index pointing to a Service, Characteristic, or CCCD.",
      },
      { name: "UUID", hex: uuidHex, value: `0x${uuidHex}` },
      { name: "Attribute Value", hex: valueHex, value: valueText },
    ],
  };
}

function bleMeshLayer(ttl: number, seq: number, src: string, dst: string, payload: string): Layer {
  return {
    name: "BLE Mesh Network",
    fields: [
      {
        name: "Mesh TTL",
        hex: bytes(ttl, 1),
        value: `${ttl} hops left`,
        note: "Managed flooding decrements TTL per relay and drops seen sequence numbers.",
      },
      { name: "SEQ", hex: bytes(seq, 3), value: `0x${bytes(seq, 3)}` },
      { name: "SRC -> DST", hex: src + dst, value: `0x${src} -> 0x${dst}` },
      { name: "Access Payload", hex: textToHex(payload), value: payload },
    ],
  };
}

function run(intervalMs: number, meshTtl: number, isOwn = false) {
  const { step, steps, exchange } = story(network);
  const dutyPct = ((1.2 / intervalMs) * 100).toFixed(1);
  const batteryDays = Math.min(730, Math.round(intervalMs * 11.5));

  const pkt = (
    from: "phone" | "router" | "sensor",
    to: "phone" | "router" | "sensor",
    at: number,
    short: string,
    info: string,
    layers: Layer[],
    also?: ("phone" | "router" | "sensor")[],
  ): Packet => ({
    from,
    to,
    ...(also ? { also } : {}),
    at,
    short,
    info,
    layers,
  });

  if (!isOwn) {
    step({
      title: "Classic Bluetooth drains coin-cell sensors",
      text: "Classic Bluetooth keeps continuous radio links around 30 mA, emptying a 220 mAh coin cell in hours. BLE transmits brief 1 Mbps bursts and sleeps 99% of the time in microamps.",
      active: "sensor",
      counters: counters({ "Coin cell": "220 mAh", "Classic draw": "~30 mA", "BLE sleep": "~2 uA" }),
    });
  }

  step(
    {
      title: "Advertise on channels 37, 38, and 39",
      text: "The watch broadcasts ADV_IND beacons on channels 37, 38, and 39, placed cleanly between Wi-Fi channels 1, 6, and 11. A 31-byte payload shares its name and Heart Rate UUID 0x180D.",
      field: "Advertising Channels",
      lines: [0, 1],
      counters: counters({ Channels: "37, 38, 39", "Max ADV": "31 bytes", Interval: "200 ms" }),
    },
    pkt(
      "sensor",
      "phone",
      0,
      "ADV",
      "ADV_IND: HRM-1 (UUID 0x180D)",
      [blePhyLayer(37, "8e89bed6", "ADV_IND", 24), bleAdvPayload("HRM-1", "180d")],
      ["router"],
    ),
  );

  step(
    {
      title: isOwn ? `Connect with ${intervalMs} ms interval` : "CONNECT_IND negotiates sleep intervals",
      text: `The phone sends CONNECT_IND with Connection Interval = ${intervalMs} ms, Access Address 0x${ACCESS_ADDR}, and Peripheral Latency = 4. Both radios now wake only ~${dutyPct}% of the time (~${batteryDays} days battery).`,
      callout: { kind: "idea", text: "Shorter intervals (15 ms) cut latency; longer intervals (200 ms+) multiply battery life." },
      field: "Connection Interval",
      lines: [2, 3],
      counters: counters({ Interval: `${intervalMs} ms`, "Duty cycle": `${dutyPct}%`, "Est. battery": `${batteryDays} d` }),
    },
    pkt("phone", "sensor", 12, "CONN", `CONNECT_IND: ${intervalMs} ms interval`, [
      blePhyLayer(37, "8e89bed6", "CONNECT_IND", 34),
      bleConnLayer(intervalMs, 4, 2000),
    ]),
  );

  if (!isOwn) {
    step(
      {
        title: "GATT groups data into Services and Handles",
        text: "After connecting, GATT acts like a tiny key-value table indexed by 16-bit Handles. The phone queries Services, discovering Heart Rate (0x180D) and Characteristic 0x2A37 at Handle 0x0012.",
        field: "ATT Opcode",
        lines: [4],
        counters: counters({ Service: "0x180D", Char: "0x2A37 @ 0x0012", CCCD: "0x0013" }),
      },
      pkt("phone", "sensor", 12 + intervalMs, "DISC", "ATT Read By Group Type (0x10)", [
        blePhyLayer(12, ACCESS_ADDR, "LL Data", 11),
        attGattLayer("10", "Read By Group Type Req", "0001", "2800", "0001ffff", "Primary Services"),
      ]),
      pkt("sensor", "phone", 12 + intervalMs * 2, "GATT", "Service 0x180D, Char 0x2A37 @ 0x0012", [
        blePhyLayer(19, ACCESS_ADDR, "LL Data", 16),
        attGattLayer("11", "Read By Group Type Rsp", "0012", "2803", "180d", "Heart Rate Service"),
      ]),
    );

    step(
      {
        title: "Write CCCD to enable push Notify",
        text: "Instead of polling every second, the phone writes 0x0001 to the CCCD descriptor at Handle 0x0013. The watch now pushes Handle Value Notifications (0x1B) only when heart rate changes.",
        callout: { kind: "idea", text: "Notify skips application ACKs for speed; Indicate adds an ATT Confirmation when reliability matters." },
        field: "Attribute Handle",
        lines: [5],
        counters: counters({ CCCD: "0x0001 (Notify)", "ATT Notify": "72 bpm", Polling: "0 packets" }),
      },
      pkt("phone", "sensor", 12 + intervalMs * 3, "CCCD", "Write Req 0x0013 = 0x0001 (Notify)", [
        blePhyLayer(24, ACCESS_ADDR, "LL Data", 9),
        attGattLayer("12", "Write Request", "0013", "2902", "0001", "Enable Notifications"),
      ]),
      pkt("sensor", "phone", 12 + intervalMs * 4, "72bpm", "Notification 0x0012: 72 bpm", [
        blePhyLayer(7, ACCESS_ADDR, "LL Data", 8),
        attGattLayer("1b", "Handle Value Notification", "0012", "2a37", "0048", "72 bpm"),
      ]),
    );
  }

  const meshStart = isOwn ? 12 + intervalMs : 12 + intervalMs * 5;
  step(
    {
      title: isOwn ? `BLE Mesh floods with TTL ${meshTtl}` : "BLE Mesh scales via managed flooding",
      text: `Point-to-point GATT stalls beyond ~7-10 links. BLE Mesh broadcasts over channels 37-39 with TTL = ${meshTtl} and a SEQ cache so relays forward each message once without routing tables.`,
      field: "Mesh TTL",
      lines: [6, 7],
      counters: counters({ "Mesh TTL": meshTtl, "Max hops": meshTtl, Routing: "Managed flood" }),
    },
    pkt("sensor", "router", meshStart, "MESH", `Mesh Publish TTL=${meshTtl}: LIGHT_ON`, [
      blePhyLayer(38, "8e89bed6", "ADV_NONCONN", 22),
      bleMeshLayer(meshTtl, 1042, "000a", "c001", "LIGHT_ON"),
    ]),
    pkt("router", "phone", meshStart + 8, `TTL${Math.max(0, meshTtl - 1)}`, `Relay TTL=${Math.max(0, meshTtl - 1)}: LIGHT_ON`, [
      blePhyLayer(39, "8e89bed6", "ADV_NONCONN", 22),
      bleMeshLayer(Math.max(0, meshTtl - 1), 1042, "000a", "c001", "LIGHT_ON"),
    ]),
  );

  if (!isOwn) {
    step({
      title: "Tight intervals and high TTL burn power",
      text: "Setting a 7.5 ms connection interval or leaving Mesh relays on mains with TTL=127 causes broadcast storms and drains batteries fast. Battery nodes use Low Power Node (LPN) + Friend queues.",
      callout: { kind: "watch-out", text: "Every 3-channel Mesh relay burst competes with advertising; keep Mesh TTL tight (3-5)." },
      active: "router",
      quiet: true,
      counters: counters({ "7.5 ms interval": "~18 days", "LPN + Friend": "Poll on wake" }),
    });

    step({
      title: "The whole idea",
      text: "BLE stays ultra-low-power by advertising on 3 Wi-Fi-safe channels, sleeping between negotiated connection intervals, exposing GATT Services/Characteristics with push Notify, and scaling via TTL-bounded Mesh flooding.",
      quiet: true,
      active: "phone",
      counters: counters({ Discovery: "Ch 37/38/39", Data: "GATT Notify", Scale: "BLE Mesh" }),
    });
  }

  return { steps: steps.map(({ sent: _s, field: _f, ...rest }) => rest) };
}

export const build: BuildSteps = ({ intervalMs, meshTtl }) => {
  const interval = readNumber(intervalMs, "Connection interval (ms)", 10, 4000);
  if (typeof interval === "string") return { error: interval };
  const ttl = readNumber(meshTtl, "BLE Mesh TTL", 1, 127);
  if (typeof ttl === "string") return { error: ttl };
  return run(interval, ttl, true);
};

const { steps } = run(30, 3);

export const lesson: Lesson = {
  subject: "networking",
  slug: "bluetooth-ble-and-mesh",
  title: "Bluetooth Low Energy (BLE) & GATT",
  seoTitle: "BLE & GATT Explained: Advertising, Intervals & Mesh",
  description:
    "Trace Bluetooth Low Energy packets from channels 37-39 advertising to GATT Notify handles and TTL-bounded BLE Mesh flooding.",
  intro:
    "Bluetooth Low Energy lets coin-cell sensors run for months or years by keeping the radio asleep almost all the time. Devices announce themselves on three advertising channels, wake on strict connection intervals, exchange structured GATT attributes, and scale to whole buildings with BLE Mesh.",
  code: [
    "peripheral.advertise(ch=[37,38,39], uuid=0x180D)",
    "central.scan() -> recv ADV_IND",
    "central.send(CONNECT_IND, interval=30ms, lat=4)",
    "radios.sleep() until next connection event",
    "discover GATT Services -> Char @ handle 0x0012",
    "write(CCCD=0x0013, 0x0001) -> push Notify",
    "mesh.publish(dst=0xC001, ttl=3, seq=1042)",
    "relay: if seq unseen && ttl > 1 -> rebroadcast",
  ],
  steps,
  input: [
    { name: "intervalMs", label: "Connection interval (ms, 10 to 4000)", value: "30" },
    { name: "meshTtl", label: "BLE Mesh TTL (1 to 127)", value: "3" },
  ],
  questions: [
    {
      after: "Advertise on channels 37, 38, and 39",
      ask: "Why does BLE place its three primary advertising channels at 2402, 2426, and 2480 MHz?",
      options: [
        "They sit in the gaps between Wi-Fi channels 1, 6, and 11 to avoid interference",
        "They run at 5 GHz instead of 2.4 GHz",
        "They double transmit power to 100 mW",
      ],
      answer: 0,
      why: "Channels 37, 38, and 39 deliberately avoid the center frequencies of Wi-Fi channels 1, 6, and 11.",
    },
    {
      after: "Write CCCD to enable push Notify",
      ask: "What happens when a BLE central writes 0x0001 to a Characteristic's CCCD handle?",
      options: [
        "The peripheral locks into continuous 24/7 radio streaming",
        "The peripheral can push Notifications whenever data changes without polling",
        "The peripheral switches from GATT to BLE Mesh flooding",
      ],
      answer: 1,
      why: "Writing 0x0001 to the Client Characteristic Configuration Descriptor (0x2902) subscribes the central to push Notifications.",
    },
  ],
  notes: [
    {
      title: "GATT hierarchy: Profile -> Service -> Characteristic",
      list: [
        "Service (e.g., 0x180D Heart Rate): groups related measurements under one UUID.",
        "Characteristic (e.g., 0x2A37): holds the typed value and properties (Read, Write, Notify, Indicate).",
        "Descriptor (e.g., 0x2902 CCCD): configures metadata such as enabling Notify (0x0001) or Indicate (0x0002).",
      ],
    },
    {
      title: "ATT MTU vs Link Layer Data Length",
      paragraphs: [
        "Classic BLE 4.0 caps ATT MTU at 23 bytes (20 bytes of usable GATT payload). BLE 4.2+ Data Length Extension (DLE) expands link PDUs up to 251 bytes and ATT MTU up to 517 bytes, boosting throughput by over 5x.",
      ],
    },
    {
      title: "BLE Mesh Friend & Low Power Nodes",
      paragraphs: [
        "Because BLE Mesh relays must listen continuously on channels 37-39, mains-powered lights act as Friend nodes that buffer messages for battery-powered Low Power Nodes (LPNs), which wake briefly to poll.",
      ],
    },
  ],
  keywords: ["bluetooth low energy", "ble", "gatt", "att", "advertising", "cccd", "ble mesh", "connection interval"],
  related: [
    { path: "/networking/wi-fi-802-11", why: "Compare 2.4 GHz channel planning and CSMA/CA against BLE's 40-channel FHSS." },
    { path: "/networking/mqtt-iot-messaging", why: "See how IoT devices push telemetry once bridged from BLE to IP networks." },
    { path: "/networking/lora-and-lpwan", why: "Contrast BLE's short-range 1-2 Mbps bursts with kilometer-scale sub-GHz LPWAN." },
  ],
};
