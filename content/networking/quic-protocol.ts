import type { BuildSteps, Layer, Lesson, Packet, Step } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { PHONE, phoneToServer, SERVER, story } from "../network";
import { leftOf, packetAt, rightOf, topology, type Place } from "../networking";
import { bytes, data, textToHex, udpPacket } from "../packets";

const CLIENT_CID = "c0112233";
const SERVER_CID = "8a3f91c2";
const ALT_IP = "198.51.100.42";

function quicLayer({
  headerType,
  dcid,
  scid,
  pktNum,
  frames,
  streamId,
}: {
  headerType: "Initial" | "Handshake" | "0-RTT" | "1-RTT";
  dcid: string;
  scid?: string;
  pktNum: number;
  frames: string;
  streamId?: number;
}): Layer {
  const isLong = headerType !== "1-RTT";
  const firstByte = headerType === "Initial" ? 0xc3 : headerType === "0-RTT" ? 0xd3 : headerType === "Handshake" ? 0xe3 : 0x43;
  const fields = [
    {
      name: "QUIC Header",
      hex: bytes(firstByte, 1) + (isLong ? "00000001" : ""),
      value: isLong ? `${headerType} (Long, v1)` : "1-RTT (Short, v1)",
      note: isLong ? "Long header carries version and both CIDs during setup." : "Short header omits version and SCID after handshake.",
    },
    {
      name: "Destination CID",
      hex: dcid,
      value: `0x${dcid}`,
      note: "Routes packets to the right QUIC connection even if the client IP changes.",
    },
    ...(scid ? [{ name: "Source CID", hex: scid, value: `0x${scid}` }] : []),
    {
      name: "Packet Number",
      hex: bytes(pktNum, 2),
      value: String(pktNum),
      note: "Monotonic per number space; never reused even on retransmission.",
    },
    ...(streamId !== undefined
      ? [
          {
            name: "Stream ID",
            hex: bytes(streamId, 1),
            value: `Stream ${streamId} (${streamId % 2 === 0 ? "client" : "server"}-${streamId % 4 < 2 ? "bidi" : "uni"})`,
            note: "Lowest 2 bits encode initiator (0=client, 1=server) and direction (0=bidi, 2=uni).",
          },
        ]
      : []),
    {
      name: "Frames",
      hex: textToHex(frames),
      value: frames,
      note: "QUIC packets carry typed frames such as CRYPTO, STREAM, ACK, or PATH_CHALLENGE.",
    },
  ];
  return { name: "QUIC", fields };
}

function run() {
  const { step, steps, exchange } = story(phoneToServer);
  let id = 100;

  const pkt = (
    from: "phone" | "server",
    at: number,
    short: string,
    info: string,
    opts: Parameters<typeof quicLayer>[0],
    ipOverride?: string,
    payloadText?: string,
  ): Packet => {
    const isPhone = from === "phone";
    const route = isPhone
      ? { from: ipOverride ?? PHONE, to: SERVER, fromPort: 54120, toPort: 443, id: id++ }
      : { from: SERVER, to: ipOverride ?? PHONE, fromPort: 443, toPort: 54120, ttl: 55, id: id++ };
    const extra = payloadText ? [data(payloadText, "Encrypted Payload")] : [];
    return {
      from,
      to: isPhone ? "server" : "phone",
      at,
      short,
      info,
      layers: udpPacket(route, [quicLayer(opts), ...extra]),
    };
  };

  step({
    title: "TCP plus TLS needs 2 to 3 round trips",
    text: "Classic HTTPS opens TCP first (SYN, SYN-ACK, ACK) and only then runs the TLS 1.3 handshake. Your phone waits 2 round trips before sending GET /.",
    active: "phone",
    counters: counters({ "TCP + TLS": "2 RTTs", "First GET": "Delayed" }),
  });

  step(
    {
      title: "Client Initial packs TLS inside UDP",
      text: "QUIC combines transport setup and TLS 1.3 into one Initial UDP packet on port 443. It pads to 1,200 bytes so spoofed requests cannot amplify traffic.",
      callout: { kind: "idea", text: "Padding Client Initial to 1,200 B stops UDP reflection attacks and verifies path MTU." },
      field: "Frames",
      lines: [0, 1],
      counters: counters({ "QUIC RTT": "0.5", "Min size": "1,200 B" }),
    },
    pkt("phone", 0, "INIT", "Initial: ClientHello + params", {
      headerType: "Initial",
      dcid: SERVER_CID,
      scid: CLIENT_CID,
      pktNum: 0,
      frames: "CRYPTO(ClientHello) + PADDING",
    }),
  );

  step(
    {
      title: "Server replies with keys and cert",
      text: "In one flight, the server sends Initial (ServerHello + ACK) and Handshake (EncryptedExtensions, Certificate, Finished). Both sides now derive 1-RTT application keys.",
      field: "QUIC Header",
      lines: [2, 3],
      counters: counters({ Handshake: "1 RTT total", "Cipher": "TLS 1.3 AEAD" }),
    },
    pkt("server", 25, "SH+C", "Initial+Handshake: ServerHello, Cert", {
      headerType: "Handshake",
      dcid: CLIENT_CID,
      scid: SERVER_CID,
      pktNum: 1,
      frames: "ACK(0) + CRYPTO(SH, Cert, Fin)",
    }),
  );

  step(
    {
      title: "1-RTT sends Finished plus HTTP GET",
      text: "The phone confirms the handshake and immediately bundles Stream 0 (GET /index) in a compact Short-header 1-RTT packet. Total setup took just 1 RTT.",
      field: "Stream ID",
      lines: [3, 4],
      counters: counters({ "Setup RTT": "1 RTT", "Stream": "0 (client-bidi)" }),
    },
    pkt(
      "phone",
      50,
      "GET",
      "Handshake Fin + 1-RTT Stream 0 GET",
      {
        headerType: "1-RTT",
        dcid: SERVER_CID,
        pktNum: 2,
        frames: "CRYPTO(Fin) + STREAM(0)",
        streamId: 0,
      },
      undefined,
      "GET /index",
    ),
  );

  step(
    {
      title: "Stream IDs separate independent lanes",
      text: "Stream 0 carries HTML while Stream 4 carries CSS—both inside encrypted UDP packets. Bits 0–1 of the Stream ID identify client vs server and bidirectional vs unidirectional.",
      callout: { kind: "idea", text: "Client bidirectional streams are 0, 4, 8; server unidirectional control streams are 3, 7." },
      field: "Stream ID",
      lines: [4],
      counters: counters({ "Stream 0": "HTML", "Stream 4": "CSS", "HoL cross-stream": "None" }),
    },
    pkt(
      "server",
      75,
      "CSS",
      "1-RTT Stream 4 CSS payload",
      {
        headerType: "1-RTT",
        dcid: CLIENT_CID,
        pktNum: 3,
        frames: "ACK(2) + STREAM(4, data)",
        streamId: 4,
      },
      undefined,
      "body{margin:0}",
    ),
  );

  step(
    {
      title: "0-RTT sends early data on reconnect",
      text: "With a cached session ticket, the client skips waiting and sends encrypted GET /cart inside packet 0 using 0-RTT keys alongside ClientHello.",
      callout: { kind: "watch-out", text: "0-RTT early data is replayable by attackers, so allow only idempotent GET requests." },
      field: "Frames",
      lines: [5],
      counters: counters({ Reconnect: "0 RTT", Replayable: "Yes (idempotent only)" }),
    },
    pkt(
      "phone",
      120,
      "0RTT",
      "0-RTT: Early GET /cart with ticket",
      {
        headerType: "0-RTT",
        dcid: SERVER_CID,
        scid: CLIENT_CID,
        pktNum: 0,
        frames: "CRYPTO(CH+PSK) + STREAM(8)",
        streamId: 8,
      },
      undefined,
      "GET /cart",
    ),
  );

  step(
    {
      title: "Connection IDs survive IP migration",
      text: "Your phone leaves Wi-Fi (192.168.1.23) for 5G (198.51.100.42). Because Destination CID stays 0x8a3f91c2, the server validates the path via PATH_CHALLENGE without dropping the socket.",
      callout: { kind: "idea", text: "TCP breaks when the 4-tuple changes; QUIC routes on Destination CID instead." },
      field: "Destination CID",
      lines: [6, 7],
      counters: counters({ "Old IP": PHONE, "New IP": ALT_IP, DCID: `0x${SERVER_CID}` }),
    },
    pkt(
      "phone",
      160,
      "MIG",
      "1-RTT from 5G IP: PATH_CHALLENGE",
      {
        headerType: "1-RTT",
        dcid: SERVER_CID,
        pktNum: 4,
        frames: "PATH_CHALLENGE + STREAM(0)",
        streamId: 0,
      },
      ALT_IP,
    ),
  );

  step({
    title: "Trade-offs: encrypted headers and UDP blocks",
    text: "QUIC encrypts packet numbers and frames so middleboxes cannot ossify or inspect flows. However, some strict firewalls block UDP 443, forcing browsers to fall back to TCP.",
    callout: { kind: "cost", text: "User-space crypto and UDP lack legacy NIC offload on older servers, raising CPU slightly." },
    active: "router",
    quiet: true,
    counters: counters({ "UDP blocked": "~3-5% nets", Fallback: "TCP + TLS" }),
  });

  step({
    title: "The whole idea",
    text: "QUIC folds TLS 1.3 into UDP for 1-RTT setup and 0-RTT reconnects, isolates streams by Stream ID to avoid HoL blocking, and migrates across IPs using Connection IDs.",
    quiet: true,
    active: "server",
    counters: counters({ Setup: "1-RTT / 0-RTT", Identity: "Connection ID" }),
  });

  return { steps, exchange };
}

export const build: BuildSteps = (values) => {
  const rtt = readNumber(values.rtt, "One RTT in ms", 10, 400);
  const zeroRtt = readNumber(values.zeroRtt, "Reconnect mode (0 = 1-RTT, 1 = 0-RTT)", 0, 1);
  if (typeof rtt === "string") return { error: rtt };
  if (typeof zeroRtt === "string") return { error: zeroRtt };

  const tcpTlsMs = rtt * 2;
  const quicFirstByteMs = zeroRtt === 1 ? 0 : rtt;

  const draw = (
    pktId: string,
    host: "phone" | "server",
    from: "phone" | "server",
    text: string,
    tone: "active" | "done",
    linkTone: "base" | "done" | "active" = tone,
  ) => {
    const p: Place = host === "server" ? [6, 4] : [-6, 4];
    return topology(
      [
        { id: "phone", piece: "phone", place: [-6, 4], name: "phone" },
        { id: "server", piece: "server", place: [6, 4], name: "server" },
      ],
      [["phone", "server", { tone: linkTone, flow: 1 }]],
      [packetAt(pktId, host, from, host === "server" ? leftOf(p, 0, 1.3) : rightOf(p, 0, 1.3), text, { tone })],
    );
  };

  return {
    steps: [
      {
        title: `TCP + TLS 1.3 takes ${tcpTlsMs} ms before GET`,
        text: `At ${rtt} ms per RTT, TCP needs 1 RTT for SYN/ACK and TLS 1.3 needs another RTT before the browser can send its first HTTP request (${tcpTlsMs} ms total).`,
        scene: draw("b-tcp", "server", "phone", "2 RTTs", "active"),
        counters: counters({ RTT: `${rtt} ms`, "TCP+TLS wait": `${tcpTlsMs} ms` }),
      },
      {
        title: zeroRtt === 1 ? "QUIC 0-RTT sends GET immediately (0 ms)" : `QUIC 1-RTT sends GET after ${quicFirstByteMs} ms`,
        text:
          zeroRtt === 1
            ? `With a cached PSK ticket, QUIC sends encrypted early data in packet 0 without waiting a full RTT—saving ${tcpTlsMs} ms over TCP+TLS.`
            : `QUIC merges transport and TLS 1.3 into one flight, delivering the first GET after ${quicFirstByteMs} ms—cutting ${rtt} ms off TCP+TLS.`,
        scene: draw("b-quic", "server", "phone", zeroRtt === 1 ? "0-RTT GET" : "1-RTT GET", "done"),
        counters: counters({
          "QUIC first GET": `${quicFirstByteMs} ms`,
          Saved: `${tcpTlsMs - quicFirstByteMs} ms`,
        }),
        lines: zeroRtt === 1 ? [5] : [1, 3],
      },
    ],
  };
};

const { steps, exchange } = run();

export const lesson: Lesson = {
  subject: "networking",
  slug: "quic-protocol",
  title: "QUIC Encrypted Transport Over UDP",
  seoTitle: "QUIC Protocol: 1-RTT, 0-RTT, Streams & Migration",
  description:
    "Trace a QUIC handshake over UDP: combined TLS 1.3 1-RTT and 0-RTT setup, independent Stream IDs, and seamless Connection ID migration.",
  intro:
    "QUIC replaces the rigid TCP plus TLS stack with a modern encrypted transport built on UDP. It combines transport and TLS 1.3 handshakes into a single round trip, eliminates cross-stream head-of-line blocking, and keeps connections alive across Wi-Fi and cellular switches.",
  code: [
    "send(Initial[CRYPTO(ClientHello)], pad=1200B)",
    "recv(Initial+Handshake[SH, Cert, Fin])",
    "derive_1rtt_keys() // TLS 1.3 integrated",
    "send(1RTT[Fin + STREAM(id=0, 'GET /')])",
    "multiplex(stream_0, stream_4) // no HoL",
    "if has_ticket: send(0RTT[early_GET])",
    "// Wi-Fi IP -> 5G IP: DCID stays 0x8a3f91c2",
    "send(1RTT[PATH_CHALLENGE], dcid=0x8a3f91c2)",
  ],
  steps,
  exchange,
  input: [
    { name: "rtt", label: "Network RTT in ms (10 to 400)", value: "40" },
    { name: "zeroRtt", label: "Reconnect (0 = 1-RTT, 1 = 0-RTT)", value: "1" },
  ],
  questions: [
    {
      after: "Client Initial packs TLS inside UDP",
      ask: "Why must a QUIC client pad its first Initial UDP packet to at least 1,200 bytes?",
      options: [
        "To prevent UDP amplification attacks and confirm the path supports QUIC's minimum MTU",
        "Because UDP forbids packets smaller than 1,200 bytes",
        "To fit the entire TLS certificate inside the first packet",
      ],
      answer: 0,
      why: "Padding ensures the client spends at least as many bytes as the server's initial reply and tests the 1,200-byte MTU floor.",
    },
    {
      after: "Connection IDs survive IP migration",
      ask: "What allows a QUIC download to continue when a phone switches from Wi-Fi to 5G?",
      options: [
        "Endpoints identify the connection by a Destination Connection ID rather than the IP/port 4-tuple",
        "The router rewrites the TCP sequence numbers automatically",
        "5G base stations keep the phone's home Wi-Fi IP address",
      ],
      answer: 0,
      why: "QUIC decouples connection identity from IP addresses using Connection IDs and verifies the new path with PATH_CHALLENGE.",
    },
  ],
  notes: [
    {
      title: "Packet number spaces in QUIC",
      list: [
        "Initial space: carries ClientHello/ServerHello and ACKs encrypted with keys derived from the initial DCID.",
        "Handshake space: carries TLS certificates and Finished messages until handshake keys are discarded.",
        "Application Data (1-RTT / 0-RTT) space: carries multiplexed STREAM frames, ACKs, and path migration frames.",
      ],
    },
    {
      title: "Stream ID bit encoding",
      paragraphs: [
        "QUIC encodes stream ownership in the lowest two bits of the Stream ID: bit 0 is 0 for client-initiated and 1 for server-initiated; bit 1 is 0 for bidirectional and 1 for unidirectional. Thus client request streams count 0, 4, 8, 12.",
      ],
    },
    {
      title: "Why QUIC chose UDP instead of a new IP protocol",
      paragraphs: [
        "Internet routers and NATs routinely drop unknown IP protocol numbers (protocol ossification). Tunneling over UDP port 443 passes existing middleboxes while encrypting nearly the entire header so middleboxes cannot freeze QUIC's evolution.",
      ],
    },
  ],
  keywords: ["quic", "udp", "tls 1.3", "0-rtt", "1-rtt", "connection id", "migration", "stream id"],
  related: [
    { path: "/networking/head-of-line-blocking", why: "Compare how TCP and QUIC behave when a multiplexed packet drops." },
    { path: "/networking/http-3-over-quic", why: "See how HTTP/3 and QPACK run on top of QUIC streams." },
    { path: "/networking/tls", why: "Review the TLS 1.3 cryptographic handshake embedded inside QUIC." },
  ],
};
