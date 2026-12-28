import type { BuildSteps, Exchange, Field, Layer, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity, Machine, Scene, Tone } from "@/lib/scene";
import { counters, FLAT, line, readNumber } from "../kit";
import { machine, message, type Place } from "../machines";
import { bytes, tcpPacket, textToHex, udpPacket } from "../packets";

const ALICE_IP = "192.168.1.20";
const PROXY_IP = "203.0.113.50";
const BOB_IP = "198.51.100.8";

type VoipHost = { id: "alice" | "proxy" | "bob"; name: string; piece: Machine; place: Place };
const HOSTS: VoipHost[] = [
  { id: "alice", name: "Alice phone", piece: "phone", place: [-8.5, 5] },
  { id: "proxy", name: "SIP Proxy :5060", piece: "router", place: [0, 1] },
  { id: "bob", name: "Bob phone", piece: "phone", place: [8.5, 5] },
];
const LINKS: ["alice" | "proxy" | "bob", "alice" | "proxy" | "bob"][] = [
  ["alice", "proxy"],
  ["proxy", "bob"],
  ["alice", "bob"],
];

const f = (name: string, hex: string, value: string, note?: string): Field =>
  note ? { name, hex, value, note } : { name, hex, value };

function sipLayer(first: string, headers: Record<string, string>, sdp = ""): Layer {
  return {
    name: "SIP",
    fields: [
      f(first.startsWith("SIP/") ? "Status line" : "Request line", textToHex(`${first}\r\n`), first),
      ...Object.entries(headers).map(([k, v]) => f(k, textToHex(`${k}: ${v}\r\n`), v)),
      f("Empty line", "0d0a", "End of headers"),
      ...(sdp ? [f("SDP media", textToHex(sdp), sdp.replaceAll("\r\n", " | "))] : []),
    ],
  };
}

function rtpLayer(pt: number, seq: number, ts: number, ssrc: number, audioHex: string): Layer {
  const byte0 = 0x80; // V=2, P=0, X=0, CC=0
  const byte1 = pt & 0x7f;
  return {
    name: "RTP",
    fields: [
      f("Version & PT", bytes(byte0, 1) + bytes(byte1, 1), `V=2, PT=${pt} (${pt === 111 ? "Opus" : "PCMU"})`, "12-byte fixed RTP header identifies payload codec and version."),
      f("Sequence & TS", bytes(seq, 2) + bytes(ts, 4), `Seq=${seq}, TS=${ts}`, "Seq detects packet loss/reordering; Timestamp drives smooth playout."),
      f("SSRC", bytes(ssrc, 4), `0x${bytes(ssrc, 4)}`, "Synchronization source ID distinguishing this audio stream."),
      f("Audio payload", audioHex, `${audioHex.length / 2} B voice frame`),
    ],
  };
}

function voipStory() {
  const steps: Step[] = [];
  const packets: Packet[] = [];
  let shown: Packet[] = [];
  const atHost = (id: string) => HOSTS.find((h) => h.id === id)!;

  function draw(active?: string): Scene {
    const landed = new Map<string, number>();
    const messages = shown.flatMap((pkt): Entity[] => {
      const n = packets.indexOf(pkt);
      const end = pkt.lost ? "proxy" : pkt.to;
      const place = landed.get(end) ?? 0;
      landed.set(end, place + 1);
      const [across, down] = atHost(end).place;
      const side = atHost(pkt.from).place[0] > across ? 1 : -1;
      const tone: Tone | undefined = pkt.lost ? "active" : pkt.to === "alice" ? "done" : undefined;
      const block = message(`pkt${n}`, end, [across + side * (2.3 + place * 1.7), down + 0.4], {
        text: pkt.short,
        from: pkt.from,
        tone,
      });
      return pkt.lost ? { ...block, size: [0.8, 0.8, FLAT] } : block;
    });
    return {
      entities: [
        ...HOSTS.flatMap(({ id, name, piece, place }) =>
          machine(piece, id, place, name, { tone: id === active ? "active" : undefined }),
        ),
        ...LINKS.map(([a, b]) =>
          a === "alice" && b === "bob"
            ? { kind: "arrow" as const, id: `${a}-${b}`, from: a, to: b, plain: true, dashed: true, tone: "done" as const }
            : line(a, b),
        ),
        ...messages,
      ],
    };
  }

  return {
    steps,
    exchange: { hosts: HOSTS.map(({ id, name }) => ({ id, name })), packets } as Exchange,
    step({ active, quiet, ...words }: Omit<Step, "scene" | "sent"> & { active?: string; quiet?: boolean }, ...sent: Packet[]) {
      packets.push(...sent);
      if (sent.length > 0 || quiet) shown = sent;
      steps.push({ ...words, scene: draw(active), sent: packets.length });
    },
  };
}

function run(codec: "opus" | "pcmu" = "opus", ptime = 20, custom = false) {
  const { step, steps, exchange } = voipStory();
  const pt = codec === "opus" ? 111 : 0;
  const clockRate = codec === "opus" ? 48000 : 8000;
  const tsStep = Math.round((clockRate * ptime) / 1000);
  const ssrc = 0x1a2b3c4d;
  let at = 0;
  let id = 100;

  const sipPkt = (from: "alice" | "proxy" | "bob", to: "alice" | "proxy" | "bob", short: string, info: string, layer: Layer): Packet => {
    const ipOf = { alice: ALICE_IP, proxy: PROXY_IP, bob: BOB_IP };
    const pkt: Packet = {
      from,
      to,
      at,
      short,
      info,
      layers: tcpPacket(
        { from: ipOf[from], to: ipOf[to], fromPort: from === "proxy" ? 5060 : 51400, toPort: to === "proxy" ? 5060 : 51400, id: id++ },
        { seq: 1000 + id, ack: 5000 + id, flags: ["PSH", "ACK"] },
        [layer],
      ),
    };
    at += 25;
    return pkt;
  };

  const rtpPkt = (short: string, info: string, seq: number, ts: number, lost = false): Packet => {
    const pkt: Packet = {
      from: "alice",
      to: "bob",
      at,
      short,
      info,
      ...(lost ? { lost: true } : {}),
      layers: udpPacket(
        { from: ALICE_IP, to: BOB_IP, fromPort: 40000, toPort: 50020, id: id++ },
        [rtpLayer(pt, seq, ts, ssrc, "aa55cc339911")],
      ),
    };
    at += ptime;
    return pkt;
  };

  if (!custom) {
    step({
      title: "VoIP separates SIP signaling from RTP media",
      text: "VoIP splits call setup (SIP over port 5060 through proxies) from live voice (RTP over direct UDP ports). Proxies route who you are calling, then step out of the audio path.",
      active: "alice",
      counters: counters({ Signaling: "SIP :5060", Media: "Direct UDP RTP" }),
    });
  }

  const sdpOffer = `v=0\r\nm=audio 40000 RTP/AVP ${pt}\r\na=rtpmap:${pt} ${codec === "opus" ? "opus/48000/2" : "PCMU/8000"}`;
  step(
    {
      title: custom ? `SIP INVITE (${codec.toUpperCase()}, ${ptime}ms)` : "Alice sends SIP INVITE with SDP offer",
      text: `Alice dials sip:bob@voip.example. Her INVITE carries an SDP offer advertising UDP port 40000 and ${codec.toUpperCase()} (payload type ${pt}) to the SIP Proxy.`,
      field: "SDP media",
      lines: [0, 1],
      counters: counters({ Method: "INVITE", "Alice media": "UDP :40000" }),
    },
    sipPkt("alice", "proxy", "INV", "INVITE sip:bob@voip.example", sipLayer("INVITE sip:bob@voip.example SIP/2.0", {
      Via: `SIP/2.0/TCP ${ALICE_IP}:51400`,
      "Call-ID": "call-918@alice",
      "Content-Type": "application/sdp",
    }, sdpOffer)),
  );

  if (!custom) {
    step(
      {
        title: "Proxy forwards INVITE and rings Bob (180)",
        text: "The SIP proxy locates Bob's registered IP and forwards INVITE. Bob's phone plays a ringtone locally and sends 180 Ringing back through the proxy to Alice.",
        field: "Status line",
        lines: [2],
        counters: counters({ Status: "180 Ringing", Hop: "Via SIP Proxy" }),
      },
      sipPkt("proxy", "bob", "INV", "Forwarded INVITE to Bob", sipLayer("INVITE sip:bob@198.51.100.8 SIP/2.0", {
        Via: `SIP/2.0/TCP ${PROXY_IP}:5060`,
        "Call-ID": "call-918@alice",
      }, sdpOffer)),
      sipPkt("bob", "proxy", "180", "180 Ringing", sipLayer("SIP/2.0 180 Ringing", { "Call-ID": "call-918@alice" })),
      sipPkt("proxy", "alice", "180", "180 Ringing", sipLayer("SIP/2.0 180 Ringing", { "Call-ID": "call-918@alice" })),
    );
  }

  const sdpAnswer = `v=0\r\nm=audio 50020 RTP/AVP ${pt}\r\na=ptime:${ptime}`;
  step(
    {
      title: "Bob answers 200 OK with SDP port 50020",
      text: `Bob picks up and sends 200 OK containing his SDP answer: UDP port 50020 and ${ptime} ms packetization (${codec.toUpperCase()}, PT=${pt}).`,
      field: "SDP media",
      lines: [3],
      counters: counters({ Status: "200 OK", "Bob media": "UDP :50020" }),
    },
    sipPkt("bob", "proxy", "200", "200 OK (SDP port 50020)", sipLayer("SIP/2.0 200 OK", {
      "Call-ID": "call-918@alice",
      "Content-Type": "application/sdp",
    }, sdpAnswer)),
    sipPkt("proxy", "alice", "200", "200 OK (SDP port 50020)", sipLayer("SIP/2.0 200 OK", {
      "Call-ID": "call-918@alice",
      "Content-Type": "application/sdp",
    }, sdpAnswer)),
  );

  step(
    {
      title: "Alice sends ACK to complete INVITE 3-way",
      text: "Alice sends SIP ACK to confirm she received Bob's 200 OK. Unlike HTTP's 2-step request/reply, INVITE requires ACK so Bob never starts billing or streaming into a dead connection.",
      callout: { kind: "idea", text: "SIP INVITE -> 200 OK -> ACK is a 3-way application handshake, even over UDP SIP." },
      field: "Request line",
      lines: [4],
      counters: counters({ Handshake: "INVITE/200/ACK", State: "Call active" }),
    },
    sipPkt("alice", "bob", "ACK", "ACK sip:bob@198.51.100.8", sipLayer("ACK sip:bob@198.51.100.8 SIP/2.0", {
      "Call-ID": "call-918@alice",
    })),
  );

  step(
    {
      title: `RTP streams ${ptime}ms UDP audio frames`,
      text: `Audio bypasses the SIP proxy and flows directly from Alice:40000 to Bob:50020. Each 12-byte RTP header stamps Seq=1001 and Timestamp=${tsStep} (${tsStep} samples per ${ptime} ms at ${clockRate / 1000} kHz).`,
      field: "Sequence & TS",
      lines: [5, 6],
      counters: counters({ "RTP header": "12 bytes", "TS step": `+${tsStep} samples` }),
    },
    rtpPkt("RTP1", `RTP Seq=1001 TS=${tsStep} (${codec})`, 1001, tsStep),
    rtpPkt("RTP2", `RTP Seq=1002 TS=${tsStep * 2} (${codec})`, 1002, tsStep * 2),
  );

  if (!custom) {
    step(
      {
        title: "Lost RTP packet is skipped, never retried",
        text: "Packet Seq=1003 drops on the wire. UDP never stalls to retransmit old speech; Bob's jitter buffer (40–60 ms) orders Seq=1004 by Timestamp and fills the 20 ms gap via Packet Loss Concealment.",
        callout: { kind: "watch-out", text: "TCP head-of-line blocking would freeze live voice for 200+ ms; RTP trades brief loss for constant cadence." },
        field: "Sequence & TS",
        lines: [6, 7],
        counters: counters({ "Seq 1003": "Lost -> PLC", "Jitter buf": "40-60 ms" }),
      },
      rtpPkt("RTP3", "RTP Seq=1003 (dropped)", 1003, tsStep * 3, true),
      rtpPkt("RTP4", `RTP Seq=1004 TS=${tsStep * 4}`, 1004, tsStep * 4),
    );

    step(
      {
        title: "SIP BYE tears down the media session",
        text: "When Bob hangs up, his phone sends SIP BYE and Alice replies 200 OK. Both endpoints close their UDP RTP sockets on ports 40000 and 50020.",
        field: "Request line",
        lines: [8],
        counters: counters({ Teardown: "BYE -> 200 OK", Ports: "Freed" }),
      },
      sipPkt("bob", "alice", "BYE", "BYE sip:alice@192.168.1.20", sipLayer("BYE sip:alice@192.168.1.20 SIP/2.0", { "Call-ID": "call-918@alice" })),
      sipPkt("alice", "bob", "200", "200 OK (Call ended)", sipLayer("SIP/2.0 200 OK", { "Call-ID": "call-918@alice" })),
    );

    step({
      title: "The whole idea",
      text: "SIP negotiates call setup and SDP media endpoints (INVITE, 200 OK, ACK, BYE) via proxies, while RTP streams lightweight 12-byte-header UDP voice packets directly between peers without retransmission stalls.",
      quiet: true,
      lines: [0, 3, 5],
      counters: counters({ Control: "SIP + SDP", Media: "Direct UDP RTP" }),
    });
  }

  return { steps, exchange };
}

export const build: BuildSteps = (values) => {
  const codec = (values.codec ?? "").trim().toLowerCase();
  if (codec !== "opus" && codec !== "pcmu") return { error: "Codec must be opus or pcmu." };
  const ptime = readNumber(values.ptime, "Packet interval (ms)", 10, 60);
  if (typeof ptime === "string") return { error: ptime };
  return run(codec, ptime, true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "sip-and-rtp-voip",
  title: "VoIP: SIP Signaling & RTP Media",
  seoTitle: "VoIP Explained: SIP INVITE/200/ACK & UDP RTP Streams",
  description:
    "Trace a VoIP call packet by packet: SIP INVITE, 180 Ringing, 200 OK with SDP, ACK handshake, and direct UDP RTP audio frames with Seq and Timestamps.",
  intro:
    "Internet voice calls split signaling from media. SIP negotiates who is calling and which IP, UDP port, and audio codec to use via SDP, while RTP streams real-time voice directly between phones over low-latency UDP.",
  code: [
    "alice -> proxy: SIP INVITE + SDP offer (port, codec)",
    "SDP declares m=audio <port> RTP/AVP <payloadTypes>",
    "proxy -> bob: forward INVITE; bob -> 180 Ringing",
    "bob -> alice: 200 OK + SDP answer (chosen port/codec)",
    "alice -> bob: SIP ACK (completes 3-way INVITE)",
    "alice -> bob (UDP): 12B RTP header + voice frame",
    "increment RTP Seq (+1) and TS (+samples per ptime)",
    "on packet loss: jitter buffer conceals, no retry",
    "hangup: SIP BYE -> 200 OK, release UDP sockets",
  ],
  ...run(),
  input: [
    { name: "codec", label: "Audio codec (opus or pcmu)", value: "opus" },
    { name: "ptime", label: "Packet interval in ms (10-60)", value: "20" },
  ],
  questions: [
    {
      after: "Bob answers 200 OK with SDP port 50020",
      ask: "Which protocol inside the SIP INVITE and 200 OK tells each phone the other's UDP port and audio codec?",
      options: [
        "SDP (Session Description Protocol) carried in the SIP body",
        "DHCP Option 55",
        "TCP Window Scale option",
      ],
      answer: 0,
      why: "SIP manages call signaling while the embedded SDP payload negotiates IP addresses, UDP ports, and codec payload types.",
    },
    {
      after: "Lost RTP packet is skipped, never retried",
      ask: "Why does RTP run over UDP and avoid retransmitting lost voice packets?",
      options: [
        "UDP automatically hides packet loss from the OS",
        "Retransmitting a packet takes 1+ RTT, stalling live audio worse than a brief 20 ms concealment",
        "SIP proxies forbid TCP traffic on port 50020",
      ],
      answer: 1,
      why: "Real-time speech has a strict playout deadline; waiting for a late retransmission creates audible pauses and echoes.",
    },
  ],
  notes: [
    {
      title: "Why RTP Needs Both Sequence and Timestamp",
      list: [
        "Sequence number (+1 per packet) detects packet loss and reorders out-of-order UDP datagrams in the jitter buffer.",
        "Timestamp (+samples per frame, e.g. +960 for 20 ms Opus at 48 kHz) aligns playout cadence even during silence suppression (DTX).",
      ],
    },
    {
      title: "RTCP & SRTP",
      paragraphs: [
        "RTCP (usually odd port = RTP port + 1, or muxed via rtcp-mux) exchanges jitter, packet loss, and round-trip statistics. SRTP encrypts and authenticates the RTP audio payload against eavesdropping.",
      ],
    },
    {
      title: "SIP Proxy vs Media Path",
      paragraphs: [
        "SIP proxies handle user registration (REGISTER), DNS SRV lookup, and routing INVITEs, but once the 200 OK/ACK completes, RTP media flows directly peer-to-peer (or via ICE/TURN when behind NATs).",
      ],
    },
  ],
  keywords: ["VoIP", "SIP", "RTP", "SDP", "INVITE", "jitter buffer", "Opus", "UDP audio"],
  related: [
    { path: "/networking/udp", why: "Understand why connectionless UDP avoids head-of-line delays for live voice." },
    { path: "/networking/webrtc-and-ice", why: "See how ICE, STUN, and TURN traverse NATs when direct peer RTP is blocked." },
    { path: "/networking/ports-and-sockets", why: "Learn how ephemeral UDP ports separate SIP :5060 signaling from RTP audio." },
  ],
};
