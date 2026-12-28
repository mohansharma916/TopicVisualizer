import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, message, packetAt, rightOf, ruleTable, topology, type Place } from "../networking";

const places = {
  host: [-8, 3] satisfies Place,
  gw: [0, 3] satisfies Place,
  web: [8, 3] satisfies Place,
};

type RowId = "r10" | "r172" | "r192" | "r127" | "r169";

const rows: { id: RowId; cidr: string; scope: string; note: string }[] = [
  { id: "r10", cidr: "10.0.0.0/8", scope: "RFC 1918", note: "16.7M LAN" },
  { id: "r172", cidr: "172.16.0.0/12", scope: "RFC 1918", note: "1.0M LAN" },
  { id: "r192", cidr: "192.168.0.0/16", scope: "RFC 1918", note: "65K LAN" },
  { id: "r127", cidr: "127.0.0.0/8", scope: "Loopback", note: "This host" },
  { id: "r169", cidr: "169.254.0.0/16", scope: "APIPA", note: "No DHCP" },
];

function drawSpecial({
  activeRow,
  activeTone = "done",
  hostTone,
  gwTone,
  webTone,
  gwDown,
  gwPulse,
  msg,
}: {
  activeRow?: RowId;
  activeTone?: Tone;
  hostTone?: Tone;
  gwTone?: Tone;
  webTone?: Tone;
  gwDown?: boolean;
  gwPulse?: boolean;
  msg?: Entity[];
}): Scene {
  return topology(
    [
      { id: "host", piece: "phone", place: places.host, name: "your host", tone: hostTone },
      { id: "gw", piece: "router", place: places.gw, name: "ISP border", tone: gwTone, down: gwDown, pulse: gwPulse },
      { id: "web", piece: "server", place: places.web, name: "public web", tone: webTone },
    ],
    [
      ["host", "gw", { tone: hostTone ?? "base" }],
      ["gw", "web", { tone: webTone ?? "base" }],
    ],
    [
      ...(msg ?? []),
      ...ruleTable(
        "ranges",
        [-5, 11.5],
        rows.map((r) => ({
          id: r.id,
          cells: [r.cidr, r.scope, r.note],
          tone: r.id === activeRow ? activeTone : undefined,
        })),
      ),
    ],
  );
}

const steps: Step[] = [
  {
    title: "Some IPv4 blocks never cross the internet",
    text: "Public IPv4 has only ~4.3 billion addresses. To let billions of phones, containers, and local tools share numbers safely, IETF reserved private, loopback, and link-local ranges.",
    scene: drawSpecial({ hostTone: "done", gwTone: "base", webTone: "base" }),
    counters: counters({ "Reserved blocks": "5 core ranges" }),
  },
  {
    title: "10.0.0.0/8 gives enterprises 16.7M IPs",
    text: "RFC 1918's largest private block is 10.0.0.0/8 (10.0.0.0 to 10.255.255.255). Cloud VPCs, Kubernetes pods, and big corporate campuses carve subnets across 16.7 million addresses.",
    scene: drawSpecial({
      activeRow: "r10",
      hostTone: "done",
      gwTone: "base",
      msg: [message("m10", "gw", [-2, 3], { text: "10.4.1.9", from: "host", tone: "done" })],
    }),
    counters: counters({ Block: "10.0.0.0/8", Addresses: "16,777,216" }),
    lines: [0],
  },
  {
    title: "172.16/12 and 192.168/16 fit smaller LANs",
    text: "172.16.0.0/12 (172.16.x.x–172.31.x.x, 1M IPs) runs data centers and Docker bridges; 192.168.0.0/16 (65,536 IPs) powers home Wi-Fi routers everywhere.",
    callout: { kind: "watch-out", text: "172.15.x.x and 172.32.x.x are PUBLIC IPs! Only 172.16 through 172.31 is private." },
    scene: drawSpecial({
      activeRow: "r172",
      hostTone: "done",
      msg: [message("m172", "gw", [-2, 3], { text: "172.16.5.2", from: "host", tone: "done" })],
    }),
    counters: counters({ "172.16/12": "172.16–172.31", "192.168/16": "65,536 IPs" }),
    lines: [1, 2],
  },
  {
    title: "127.0.0.1 loopback never touches the wire",
    text: "The entire 127.0.0.0/8 block loops traffic straight back inside your OS kernel. Even with Wi-Fi and Ethernet unplugged, 127.0.0.1 tests local servers safely.",
    callout: { kind: "idea", text: "Loopback bypasses NIC hardware and routers completely—zero packets leave your machine." },
    scene: drawSpecial({
      activeRow: "r127",
      hostTone: "done",
      msg: [message("lo", "host", [-10.2, 3.2], { text: "127.0.0.1", from: "host", tone: "done" })],
    }),
    counters: counters({ Loopback: "127.0.0.0/8", Wire: "Never leaves OS" }),
    lines: [3],
  },
  {
    title: "169.254.x.x APIPA means DHCP failed",
    text: "If a host shouts DHCP Discover and gets no reply, APIPA (RFC 3927) picks a random 169.254.x.x address and ARP-probes to ensure link-local communication on that single wire.",
    scene: drawSpecial({
      activeRow: "r169",
      activeTone: "active",
      hostTone: "active",
      msg: [message("apipa", "host", [-10.2, 3.2], { text: "169.254.x", from: "host", tone: "active" })],
    }),
    counters: counters({ APIPA: "169.254.0.0/16", Cause: "No DHCP reply" }),
    lines: [4],
  },
  {
    title: "ISP borders drop private & special IPs",
    text: "Public internet routers treat RFC 1918, 127/8, and 169.254/16 as unroutable bogons and drop them at the border. Private LANs need NAT to reach public servers.",
    scene: drawSpecial({
      activeRow: "r192",
      activeTone: "active",
      hostTone: "done",
      gwTone: "active",
      gwPulse: true,
      webTone: "muted",
      msg: [packetAt("bogon", "gw", "host", leftOf(places.gw), "Drop!", { lost: true })],
    }),
    counters: counters({ "At ISP": "Dropped (bogon)", "To internet": "Needs NAT" }),
    lines: [5],
  },
  {
    title: "Watch out for 192.168.1.0/24 VPN collisions",
    text: "Because millions of homes use 192.168.1.0/24, connecting two offices or a remote laptop over VPN fails when both sides share the exact same subnet.",
    callout: { kind: "cost", text: "Pick uncommon 10.x or 172.16-31.x subnets early so VPN mergers never collide." },
    scene: drawSpecial({
      activeRow: "r192",
      activeTone: "active",
      hostTone: "active",
      gwTone: "active",
      webTone: "active",
      msg: [
        message("vpn-a", "gw", leftOf(places.gw), { text: "192.168.1.x", from: "host", tone: "active" }),
        message("vpn-b", "gw", rightOf(places.gw), { text: "192.168.1.x", from: "web", tone: "active" }),
      ],
    }),
    counters: counters({ Collision: "192.168.1.0/24", Fix: "Unique 10/8 blocks" }),
  },
  {
    title: "The whole idea",
    text: "RFC 1918 (10/8, 172.16/12, 192.168/16) lets private LANs reuse IPs behind NAT, 127/8 loops inside the kernel, and 169.254/16 signals DHCP failure on a local link.",
    scene: drawSpecial({ hostTone: "done", gwTone: "done", webTone: "done" }),
    counters: counters({ Private: "RFC 1918", Host: "127/8", Link: "169.254/16" }),
  },
];

type Match = { row?: RowId; kind: string; scope: string; internet: string; line: number };

function classify(o: number[]): Match {
  if (o[0] === 10) return { row: "r10", kind: "RFC 1918 Private (10/8)", scope: "Private LAN / VPC", internet: "Needs NAT (dropped if raw)", line: 0 };
  if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return { row: "r172", kind: "RFC 1918 Private (172.16/12)", scope: "Private LAN / Docker", internet: "Needs NAT (dropped if raw)", line: 1 };
  if (o[0] === 192 && o[1] === 168) return { row: "r192", kind: "RFC 1918 Private (192.168/16)", scope: "Home / Office LAN", internet: "Needs NAT (dropped if raw)", line: 2 };
  if (o[0] === 127) return { row: "r127", kind: "Loopback (127.0.0.0/8)", scope: "Local OS kernel only", internet: "Never leaves host", line: 3 };
  if (o[0] === 169 && o[1] === 254) return { row: "r169", kind: "APIPA Link-Local (169.254/16)", scope: "Single wire (DHCP failed)", internet: "Unroutable across routers", line: 4 };
  return { kind: "Public / Other IPv4", scope: "Globally routable", internet: "Forwarded by ISP border", line: 5 };
}

export const build: BuildSteps = ({ ip }) => {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return { error: "Enter a valid IPv4 address like 172.20.5.14." };
  const octets: number[] = [];
  for (const p of parts) {
    const n = readNumber(p, "Each octet", 0, 255);
    if (typeof n === "string") return { error: n };
    octets.push(n);
  }
  const addr = octets.join(".");
  const info = classify(octets);
  const isSpecial = Boolean(info.row);
  const isAlert = info.row === "r169";

  return {
    steps: [
      {
        title: `Inspect leading octets of ${addr}`,
        text: `Check the first two octets (${octets[0]}.${octets[1]}) against reserved IPv4 prefixes: 10/8, 172.16–31/12, 192.168/16, 127/8, and 169.254/16.`,
        scene: drawSpecial({ hostTone: "done" }),
        counters: counters({ Address: addr, Prefix: `${octets[0]}.${octets[1]}` }),
        lines: [info.line],
      },
      {
        title: `Matched: ${info.kind}`,
        text: `${addr} falls in ${info.kind}. Its valid scope is ${info.scope}.`,
        scene: drawSpecial({
          activeRow: info.row,
          activeTone: isAlert ? "active" : "done",
          hostTone: isAlert ? "active" : "done",
          gwTone: isSpecial ? "base" : "done",
        }),
        counters: counters({ Classification: info.kind, Scope: info.scope }),
        lines: [info.line],
      },
      {
        title: `Routing behavior: ${info.internet}`,
        text: info.row === "r127"
          ? `${addr} loops straight back inside your host's network stack and never hits a router.`
          : info.row
            ? `If sent raw toward the public internet, the ISP border router drops ${addr} as unroutable. RFC 1918 addresses require NAT.`
            : `${addr} is outside the private, loopback, and link-local ranges, so public border routers can forward it.`,
        scene: drawSpecial({
          activeRow: info.row,
          activeTone: isSpecial ? "active" : "done",
          hostTone: "done",
          gwTone: isSpecial ? "active" : "done",
          gwPulse: isSpecial && info.row !== "r127",
          webTone: isSpecial ? "muted" : "done",
          msg:
            info.row === "r127"
              ? [message("own-lo", "host", [-10.2, 3.2], { text: addr, from: "host", tone: "done" })]
              : isSpecial
                ? [packetAt("own-drop", "gw", "host", leftOf(places.gw), "Drop", { lost: true })]
                : [message("own-ok", "web", [6.2, 3], { text: addr, from: "host", tone: "done" })],
        }),
        counters: counters({ Address: addr, Internet: info.internet }),
        lines: [info.line],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "private-ip-and-loopback",
  title: "RFC 1918 Private IP, Loopback & APIPA",
  seoTitle: "RFC 1918 Private IPs, 127.0.0.1 Loopback & 169.254 APIPA",
  description:
    "Learn reserved IPv4 ranges—10/8, 172.16/12, 192.168/16, 127.0.0.1 loopback, and 169.254 APIPA—and test any IPv4 address against router bogon rules.",
  intro:
    "Not every IPv4 address belongs on the public internet. RFC 1918 reserves three private ranges for internal networks, 127.0.0.0/8 loops packets inside your own operating system, and 169.254.0.0/16 keeps a link alive when DHCP fails.",
  code: [
    "10.0.0.0/8       -> RFC 1918 private (16.7M)",
    "172.16.0.0/12    -> RFC 1918 private (1M)",
    "192.168.0.0/16   -> RFC 1918 private (65K)",
    "127.0.0.0/8      -> host loopback (OS only)",
    "169.254.0.0/16   -> APIPA link-local",
    "ISP border: drop unroutable ranges; else route",
  ],
  steps,
  input: [
    { name: "ip", label: "IPv4 address to classify", value: "172.20.5.14" },
  ],
  questions: [
    {
      after: "172.16/12 and 192.168/16 fit smaller LANs",
      ask: "Which of these addresses is a PUBLIC internet IP, NOT an RFC 1918 private address?",
      options: ["172.16.45.2", "172.31.255.10", "172.32.1.5"],
      answer: 2,
      why: "172.16.0.0/12 covers 172.16.0.0 through 172.31.255.255. 172.32.1.5 is public.",
    },
    {
      after: "169.254.x.x APIPA means DHCP failed",
      ask: "Your laptop shows IP 169.254.42.19 and cannot reach the gateway or internet. What happened?",
      options: [
        "Loopback mode was enabled on Wi-Fi",
        "DHCP failed to respond, so the OS fell back to APIPA link-local",
        "The ISP upgraded your router to IPv6",
      ],
      answer: 1,
      why: "169.254.0.0/16 is APIPA (Automatic Private IP Addressing), assigned by the OS when no DHCP server answers.",
    },
  ],
  notes: [
    {
      title: "The three RFC 1918 private blocks",
      list: [
        "10.0.0.0/8 (10.0.0.0 – 10.255.255.255): 16,777,216 addresses.",
        "172.16.0.0/12 (172.16.0.0 – 172.31.255.255): 1,048,576 addresses.",
        "192.168.0.0/16 (192.168.0.0 – 192.168.255.255): 65,536 addresses.",
      ],
    },
    {
      title: "Cloud metadata lives on 169.254.169.254",
      paragraphs: [
        "AWS, GCP, and Azure repurpose the single link-local IP 169.254.169.254 for their Instance Metadata Service (IMDS). Because link-local packets never cross routers, only VMs on that host link can reach it.",
      ],
    },
    {
      title: "Why 127.0.0.0/8 is a whole /8",
      paragraphs: [
        "Any address from 127.0.0.1 to 127.255.255.254 loops back to your own OS—handy for binding multiple local test services on 127.0.0.2, 127.0.0.3, and 127.0.0.53 (systemd-resolved).",
      ],
    },
  ],
  keywords: [
    "RFC 1918",
    "private IP",
    "127.0.0.1 loopback",
    "169.254 APIPA",
    "link-local",
    "bogon filtering",
  ],
  related: [
    { path: "/networking/nat-and-pat", why: "See how NAT translates RFC 1918 private IPs to a public IP." },
    { path: "/networking/dhcp", why: "Watch the DORA handshake that prevents APIPA fallback." },
    { path: "/networking/ipv4-addressing-and-classes", why: "Understand the binary masks behind /8, /12, and /16." },
  ],
};
