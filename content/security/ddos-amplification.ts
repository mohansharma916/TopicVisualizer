import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  bot: [-10.5, 4],
  bcp38: [-3.5, 4],
  amp: [3.5, 1.5],
  scrub: [3.5, 6.5],
  victim: [10.5, 4],
};

const LINKS: LinkSpec[] = [
  ["bot", "bcp38"],
  ["bcp38", "amp"],
  ["amp", "scrub"],
  ["scrub", "victim"],
];

type TableRow = { id: string; cells: string[]; tone?: Tone };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  down?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  rows?: TableRow[];
  extra?: Entity[];
};

function draw({ green = [], red = [], down = [], pulse = [], pkt, pkt2, rows, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "bot", piece: "phone", place: NODES.bot, name: "Spoofer Bot", tone: toneOf("bot", true), down: down.includes("bot"), pulse: pulse.includes("bot") },
    { id: "bcp38", piece: "gate", place: NODES.bcp38, name: "ISP BCP-38 Filter", tone: toneOf("bcp38"), down: down.includes("bcp38"), pulse: pulse.includes("bcp38") },
    { id: "amp", piece: "server", place: NODES.amp, name: "Open NTP/DNS/Mem", tone: toneOf("amp"), down: down.includes("amp"), pulse: pulse.includes("amp") },
    { id: "scrub", piece: "balancer", place: NODES.scrub, name: "Scrubbing Center", tone: toneOf("scrub"), down: down.includes("scrub"), pulse: pulse.includes("scrub") },
    { id: "victim", piece: "server", place: NODES.victim, name: "Victim Origin", tone: toneOf("victim"), down: down.includes("victim"), pulse: pulse.includes("victim") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...(rows ? ruleTable("amp", [-5.4, 11.5], rows) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Why UDP allows source IP spoofing",
    text: "UDP has no handshake to prove the sender owns its IP address. A bot on an unfiltered network crafts raw UDP packets with Source IP set to the victim's address.",
    scene: draw({
      down: ["bcp38", "scrub"],
      pulse: ["bot"],
      pkt: { id: "u1", host: "amp", from: "bot", text: "src=Victim!", tone: "active" },
      rows: [
        { id: "h", cells: ["Spoofed UDP Header", "Value", "Truth"], tone: "base" },
        { id: "r1", cells: ["Source IP", "203.0.113.99", "Victim (Forged!)"], tone: "active" },
        { id: "r2", cells: ["Dest IP", "192.0.2.123", "Open Reflector"], tone: "base" },
      ],
    }),
    counters: counters({ Handshake: "None (UDP)", "Src IP": "Forged" }),
    lines: [0],
  },
  {
    title: "Tiny request triggers a 50x giant reply",
    text: "The bot sends a 60-byte request (such as DNS ANY or NTP monlist) to an open reflector. The reflector sends a 3,000-byte reply straight to the forged Source IP—amplifying bandwidth 50x.",
    callout: { kind: "watch-out", text: "Reflectors never see the bot's real IP; every giant reply lands on the innocent victim." },
    scene: draw({
      down: ["bcp38", "scrub"],
      red: ["victim"],
      pulse: ["bot", "amp"],
      pkt: { id: "u2", host: "amp", from: "bot", text: "60B Req", tone: "active" },
      pkt2: { id: "u3", host: "victim", from: "amp", text: "3000B Flood!", tone: "active" },
      rows: [
        { id: "h", cells: ["Leg", "Packet Size", "Bandwidth"], tone: "base" },
        { id: "l1", cells: ["Bot -> Reflector", "60 bytes", "1x (tiny)"], tone: "base" },
        { id: "l2", cells: ["Reflector -> Victim", "3,000 bytes", "50x (flood!)"], tone: "active" },
      ],
    }),
    counters: counters({ Request: "60 B", Reply: "3,000 B (50x)" }),
    lines: [1, 2],
  },
  {
    title: "Reflectors hide botnets and swamp links",
    text: "By spraying 10,000 exposed NTP/DNS servers, a 100 Mbps botnet unleashes 5–50 Gbps of reflected UDP toward the victim, saturating its ISP pipe before packets even reach its firewall.",
    scene: draw({
      down: ["bcp38", "scrub", "victim"],
      pulse: ["bot", "amp"],
      pkt: { id: "u4", host: "victim", from: "amp", text: "50 Gbps UDP!", lost: true },
      rows: [
        { id: "h", cells: ["Victim Sees", "Reality", "Local Firewall?"], tone: "base" },
        { id: "v1", cells: ["Src: port 123/53", "Innocent servers", "Pipe already full!"], tone: "active" },
      ],
    }),
    counters: counters({ "Bot uplink": "100 Mbps", "Victim load": "5+ Gbps (Down)" }),
    lines: [2],
  },
  {
    title: "Amplification factors by UDP protocol",
    text: "Any UDP protocol that returns huge replies to unauthenticated short requests becomes an amplifier. Exposed Memcached (11211) reaches 51,000x, NTP monlist ~556x, DNSSEC ANY ~50x, and SSDP ~30x.",
    scene: draw({
      down: ["bcp38", "scrub"],
      rows: [
        { id: "h", cells: ["Protocol / Port", "Abused Command", "Amplification"], tone: "base" },
        { id: "p1", cells: ["Memcached (11211)", "stats / get", "10,000x - 51,000x"], tone: "active" },
        { id: "p2", cells: ["NTP (123)", "monlist", "~556x"], tone: "active" },
        { id: "p3", cells: ["DNS (53)", "ANY + DNSSEC", "~28x - 54x"], tone: "active" },
      ],
    }),
    counters: counters({ Worst: "Memcached 51,000x", Common: "NTP / DNS / CLDAP" }),
    lines: [1],
  },
  {
    title: "Fix 1: Harden reflectors and disable UDP",
    text: "Operators close open amplifiers at the source: disable NTP monlist (`noquery`), restrict DNS recursion to local subnets, and bind Memcached to localhost with UDP turned off (`-U 0`).",
    scene: draw({
      down: ["bcp38", "scrub"],
      green: ["amp", "victim"],
      pkt: { id: "u5", host: "amp", from: "bot", text: "monlist OFF", lost: true },
      rows: [
        { id: "h", cells: ["Service", "Insecure Default", "Hardening Fix"], tone: "base" },
        { id: "f1", cells: ["Memcached", "UDP 11211 open", "-l 127.0.0.1 -U 0"], tone: "done" },
        { id: "f2", cells: ["NTPd", "monlist enabled", "disable monitor"], tone: "done" },
      ],
    }),
    counters: counters({ Amplification: "Eliminated", "Open UDP": "Closed" }),
    lines: [3],
  },
  {
    title: "Fix 2: BCP-38 egress anti-spoofing",
    text: "Source Address Validation (BCP-38 / uRPF) at the bot's access ISP checks that outgoing packets use a source IP inside the customer's assigned prefix—dropping forged src=Victim packets immediately.",
    callout: { kind: "idea", text: "If every edge ISP enforced BCP-38, IP-spoofed reflection attacks could not even leave the source network." },
    scene: draw({
      green: ["bcp38", "amp", "victim"],
      pulse: ["bcp38"],
      pkt: { id: "u6", host: "bcp38", from: "bot", text: "BCP-38 Drop!", lost: true },
      rows: [
        { id: "h", cells: ["ISP Check", "Bot Prefix", "Packet Src IP"], tone: "base" },
        { id: "b1", cells: ["Egress uRPF", "198.51.100.0/24", "203.0.113.99 (DROP)"], tone: "done" },
      ],
    }),
    counters: counters({ Filter: "BCP-38 / uRPF", Spoofed: "Dropped at edge" }),
    lines: [4, 5],
  },
  {
    title: "Fix 3: Anycast scrubbing absorbs the flood",
    text: "A victim cannot force distant ISPs to adopt BCP-38. Instead, defenders route traffic via BGP Anycast through terabit scrubbing centers that drop unsolicited UDP 123/11211/53 floods before forwarding clean flows.",
    callout: { kind: "cost", text: "Cloud scrubbing protects the origin link, though legitimate UDP services (DNS, QUIC, VoIP) need careful rate tuning." },
    scene: draw({
      down: ["bcp38"],
      green: ["scrub", "victim"],
      pulse: ["scrub"],
      pkt: { id: "u7", host: "scrub", from: "amp", text: "Scrubbed!", lost: true },
      rows: [
        { id: "h", cells: ["Traffic at Scrubber", "Match", "Action"], tone: "base" },
        { id: "s1", cells: ["Unsolicited UDP/123", "No prior request", "Drop at Anycast"], tone: "done" },
        { id: "s2", cells: ["TCP/443 HTTPS", "Valid flow", "Forward to Origin"], tone: "done" },
      ],
    }),
    counters: counters({ Capacity: "Multi-Tbps Anycast", Origin: "Online" }),
    lines: [6, 7],
  },
  {
    title: "The whole idea",
    text: "UDP reflection exploits IP spoofing and asymmetric reply sizes to multiply attack traffic 50x to 50,000x. Stop spoofing with BCP-38 egress filtering, close open UDP amplifiers, and absorb floods with BGP Anycast scrubbing.",
    scene: draw({
      green: ["bcp38", "scrub", "victim"],
      pkt: { id: "u8", host: "bcp38", from: "bot", text: "Blocked", lost: true },
    }),
  },
];

const FACTORS: Record<string, { factor: number; port: number }> = {
  dns: { factor: 50, port: 53 },
  ntp: { factor: 550, port: 123 },
  memcached: { factor: 10000, port: 11211 },
};

export const build: BuildSteps = (values) => {
  const protocol = values.protocol.trim().toLowerCase();
  if (!(protocol in FACTORS)) {
    return { error: "Protocol must be dns, ntp, or memcached." };
  }
  const uplinkMbps = readNumber(values.uplinkMbps, "Attacker uplink Mbps", 10, 1000);
  if (typeof uplinkMbps === "string") return { error: uplinkMbps };

  const { factor, port } = FACTORS[protocol];
  const reflectedGbps = (uplinkMbps * factor) / 1000;

  return {
    steps: [
      {
        title: `Bot spoofs ${uplinkMbps} Mbps to UDP/${port}`,
        text: `The botnet sends ${uplinkMbps} Mbps of tiny spoofed ${protocol.toUpperCase()} requests (src = Victim IP) toward open UDP/${port} reflectors.`,
        scene: draw({
          down: ["bcp38", "scrub"],
          pulse: ["bot"],
          pkt: { id: "ba1", host: "amp", from: "bot", text: `${uplinkMbps}M -> :${port}`, tone: "active" },
        }),
        counters: counters({ Protocol: `${protocol.toUpperCase()} (${port})`, Uplink: `${uplinkMbps} Mbps` }),
        lines: [0, 1],
      },
      {
        title: `Reflectors amplify ${factor}x to ${reflectedGbps} Gbps`,
        text: `Without BCP-38 or scrubbing, open ${protocol.toUpperCase()} servers amplify requests ${factor}x, slamming the victim origin with ${reflectedGbps} Gbps of junk UDP.`,
        scene: draw({
          down: ["bcp38", "scrub", "victim"],
          pulse: ["amp"],
          pkt: { id: "ba2", host: "victim", from: "amp", text: `${reflectedGbps}G Flood!`, lost: true },
          rows: [
            { id: "h", cells: ["Protocol", "Factor", "Reflected Load"], tone: "base" },
            { id: "r1", cells: [protocol.toUpperCase(), `${factor}x`, `${reflectedGbps} Gbps`], tone: "active" },
          ],
        }),
        counters: counters({ Amplification: `${factor}x`, Flood: `${reflectedGbps} Gbps` }),
        lines: [2],
      },
      {
        title: "BCP-38 and Anycast scrubbing stop flood",
        text: `ISP BCP-38 blocks spoofed packets at ingress, while Anycast scrubbing absorbs residual ${reflectedGbps} Gbps UDP/${port} floods before reaching the origin.`,
        scene: draw({
          green: ["bcp38", "scrub", "victim"],
          pkt: { id: "ba3", host: "bcp38", from: "bot", text: "BCP-38 Drop!", lost: true },
        }),
        counters: counters({ "Spoof filter": "BCP-38", "Origin status": "Protected" }),
        lines: [4, 5, 6, 7],
      },
    ],
  };
};

type AmpState = { absorbedGbps: number; victimLoadGbps: number; tick: number };

export const live: Live<AmpState> = {
  machines: [
    { id: "bcp38", name: "ISP BCP-38 Filter" },
    { id: "scrub", name: "Scrubbing Center" },
  ],
  every: 1.5,
  start: { absorbedGbps: 0, victimLoadGbps: 0, tick: 0 },
  next: (state, [bcpUp, scrubUp]) => {
    const floodGbps = bcpUp ? 0 : 25;
    const hitVictim = scrubUp ? 0 : floodGbps;
    const stopped = bcpUp ? 25 : scrubUp ? 25 : 0;
    return {
      absorbedGbps: state.absorbedGbps + stopped,
      victimLoadGbps: hitVictim,
      tick: state.tick + 1,
    };
  },
  show: (state, [bcpUp, scrubUp]) => {
    const downVictim = !bcpUp && !scrubUp;
    const title = bcpUp
      ? "BCP-38 stops spoofed requests at source"
      : scrubUp
        ? "Scrubber absorbs 50x reflection flood"
        : "25 Gbps UDP flood overwhelms victim!";
    const text = bcpUp
      ? "ISP egress filtering drops spoofed src=Victim packets before they ever reach open reflectors, keeping the victim completely dry."
      : scrubUp
        ? "Spoofed requests still reach reflectors, yet the Anycast scrubbing center drops the amplified UDP flood before it hits the origin."
        : "With both BCP-38 and scrubbing offline, open NTP/DNS reflectors hammer the victim origin with a 25 Gbps UDP flood.";

    return {
      title,
      text,
      scene: draw({
        down: [
          ...(bcpUp ? [] : (["bcp38"] as const)),
          ...(scrubUp ? [] : (["scrub"] as const)),
          ...(downVictim ? (["victim"] as const) : []),
        ],
        green: [
          ...(bcpUp ? (["bcp38", "amp", "victim"] as const) : []),
          ...(scrubUp ? (["scrub", "victim"] as const) : []),
        ],
        pulse: downVictim ? ["bot", "amp"] : ["bot"],
        pkt: {
          id: `live-${state.tick % 2}`,
          host: bcpUp ? "bcp38" : scrubUp ? "scrub" : "victim",
          from: bcpUp ? "bot" : "amp",
          text: bcpUp ? "BCP-38 Drop" : scrubUp ? "Scrubbed!" : "25G Flood!",
          lost: true,
        },
      }),
      counters: counters({
        "Victim load": `${state.victimLoadGbps} Gbps`,
        "Stopped total": `${state.absorbedGbps} Gbps`,
        Status: downVictim ? "ORIGIN DOWN" : "Online",
      }),
    };
  },
};

export const lesson: Lesson = {
  subject: "security",
  slug: "ddos-amplification",
  title: "UDP Reflection & Amplification DDoS",
  seoTitle: "UDP Reflection & Amplification DDoS Explained",
  description:
    "Watch tiny spoofed NTP, DNS, and Memcached packets trigger 50x+ reply floods, and see how BCP-38 filtering and Anycast scrubbing stop them.",
  intro:
    "UDP reflection attacks forge the victim's IP address in tiny requests to exposed UDP services like NTP, DNS, and Memcached, causing innocent reflectors to flood the victim with 50x to 50,000x larger replies. Stopping them requires BCP-38 anti-spoofing, closing open amplifiers, and BGP Anycast scrubbing.",
  code: [
    "bot crafts UDP packet with src = VICTIM_IP",
    "send 60B query (DNS ANY / NTP monlist) to amp",
    "reflector sends 3000B+ reply to VICTIM_IP",
    "fix 1: disable UDP / monlist / open recursion",
    "fix 2: ISP checks src_ip in customer_prefix",
    "  if spoofed: drop_at_egress()  # BCP-38",
    "fix 3: Anycast scrubber drops unsolicited UDP",
    "forward only valid traffic to victim origin",
  ],
  steps,
  input: [
    { name: "protocol", label: "Protocol: dns, ntp, or memcached", value: "ntp" },
    { name: "uplinkMbps", label: "Attacker uplink Mbps (10 to 1000)", value: "100" },
  ],
  live: true,
  questions: [
    {
      after: "Tiny request triggers a 50x giant reply",
      ask: "Why can't the victim simply block the attacker's IP address during a UDP reflection attack?",
      options: [
        "The packets hitting the victim come from thousands of innocent third-party reflectors",
        "UDP headers do not contain a source IP field",
        "BCP-38 encrypts the source IP of every packet",
      ],
      answer: 0,
      why: "The victim only sees replies coming from legitimate NTP, DNS, or Memcached servers; the botnet's real IP never touches the victim.",
    },
    {
      after: "Fix 2: BCP-38 egress anti-spoofing",
      ask: "Where must BCP-38 (Source Address Validation) be deployed to stop UDP reflection attacks?",
      options: [
        "On the victim's origin web server",
        "At the edge ISP network where the spoofing botnet sits",
        "Inside the victim's DNS recursive resolver",
      ],
      answer: 1,
      why: "Only the source edge ISP knows which IP prefix belongs to that customer port; once a spoofed packet enters the internet core, its origin is hard to verify.",
    },
  ],
  notes: [
    {
      title: "Why TCP is rarely used as an amplifier",
      paragraphs: [
        "A TCP server responds to a spoofed SYN only with a small SYN-ACK (~60 bytes) and refuses to send large application data until the client returns a valid ACK—preventing massive bandwidth amplification (though TCP reflection can still contribute modest SYN-ACK floods).",
      ],
    },
    {
      title: "Hardening common amplifiers",
      code: [
        {
          language: "Shell",
          source: `# Memcached: bind localhost and disable UDP completely\nmemcached -l 127.0.0.1 -U 0\n\n# NTP (/etc/ntp.conf): disable monlist amplification\nrestrict default kod nomodify notrap nopeer noquery`,
        },
      ],
    },
    {
      title: "Victim-side defense checklist",
      list: [
        "Route origin IPs behind an Anycast DDoS scrubbing provider (or Cloudflare Magic Transit) so multi-terabit UDP floods never reach your local ISP link.",
        "Use BGP Flowspec rules upstream to drop high-rate UDP traffic from ports 123, 11211, 1900, and 389 when your origin does not serve those protocols.",
        "Verify your own network enforces BCP-38 / uRPF via CAIDA Spoofer tests so you never host spoofing bots.",
      ],
    },
  ],
  keywords: [
    "DDoS amplification",
    "UDP reflection",
    "BCP-38",
    "NTP monlist",
    "Memcached DDoS",
    "Anycast scrubbing",
  ],
  related: [
    { path: "/networking/udp", why: "Understand why connectionless UDP lacks a handshake to verify source IPs." },
    { path: "/security/syn-flood-and-syn-cookies", why: "Compare volumetric UDP reflection with stateful TCP SYN queue exhaustion." },
    { path: "/security/rate-limiting", why: "See how token buckets and edge throttling protect origin capacity." },
  ],
};
