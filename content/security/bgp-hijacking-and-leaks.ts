import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  user: [-10.5, 4],
  isp: [-1.5, 4],
  victim: [7.5, 1.5],
  rogue: [7.5, 7],
};

const LINKS: LinkSpec[] = [
  ["user", "isp"],
  ["isp", "victim"],
  ["isp", "rogue"],
  ["victim", "rogue"],
];

type TableRow = { id: string; cells: string[]; tone?: Tone };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  withoutRogue?: boolean;
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  rows?: TableRow[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], withoutRogue = false, pkt, pkt2, rows, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "user", piece: "phone", place: NODES.user, name: "Eyeball AS 64501", tone: toneOf("user"), pulse: pulse.includes("user") },
    { id: "isp", piece: "router", place: NODES.isp, name: "Transit AS 3356", tone: toneOf("isp"), pulse: pulse.includes("isp") },
    { id: "victim", piece: "server", place: NODES.victim, name: "Owner AS 64512", tone: toneOf("victim"), pulse: pulse.includes("victim") },
    ...(withoutRogue
      ? []
      : [{ id: "rogue", piece: "router" as const, place: NODES.rogue, name: "Rogue AS 64999", tone: toneOf("rogue", true), pulse: pulse.includes("rogue") }]),
  ];
  const links = withoutRogue ? LINKS.filter(([a, b]) => a !== "rogue" && b !== "rogue") : LINKS;

  return topology(nodes, links, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...(rows ? ruleTable("bgp", [-5.4, 11.5], rows) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "BGP announces prefixes on blind trust",
    text: "Autonomous Systems exchange IP prefix reachability using BGP UPDATE messages. Classic BGP checks syntax and loops, yet never verified whether an announcing AS actually owned the IP block.",
    scene: draw({
      withoutRogue: true,
      green: ["user", "isp", "victim"],
      pkt: { id: "b1", host: "isp", from: "victim", text: "203.0.112.0/23", tone: "done" },
      rows: [
        { id: "h", cells: ["Transit RIB", "AS Path", "Next Hop"], tone: "base" },
        { id: "r1", cells: ["203.0.112.0/23", "64512", "Owner AS"], tone: "done" },
      ],
    }),
    counters: counters({ Prefix: "203.0.112.0/23", Origin: "AS 64512" }),
    lines: [0],
  },
  {
    title: "Longest prefix match prefers /24 over /23",
    text: "Internet routers always pick the most specific (longest) prefix covering a destination IP. A /24 route (256 IPs) automatically beats a /23 route (512 IPs), regardless of AS path length.",
    scene: draw({
      withoutRogue: true,
      green: ["user", "isp", "victim"],
      pkt: { id: "b2", host: "victim", from: "isp", text: "-> 203.0.113.5", tone: "done" },
      rows: [
        { id: "h", cells: ["Destination", "Candidate Routes", "Winner"], tone: "base" },
        { id: "m1", cells: ["203.0.113.5", "/23 vs /24", "/24 (More specific)"], tone: "base" },
      ],
    }),
    counters: counters({ Rule: "Longest prefix wins", Tie: "Then shortest path" }),
    lines: [1],
  },
  {
    title: "Sub-prefix hijack steals global traffic",
    text: "Rogue AS 64999 injects a BGP UPDATE for 203.0.113.0/24—half of the victim's /23 block. Transit AS 3356 installs the /24 route and steers every packet for 203.0.113.x straight to the attacker!",
    callout: { kind: "watch-out", text: "A single more-specific /24 announcement hijacks traffic worldwide without breaking the owner's /23 route." },
    scene: draw({
      red: ["user", "isp"],
      pulse: ["rogue"],
      pkt: { id: "b3", host: "isp", from: "rogue", text: "203.0.113.0/24", tone: "active" },
      pkt2: { id: "b4", host: "rogue", from: "isp", text: "Stolen Traffic!", tone: "active" },
      rows: [
        { id: "h", cells: ["Prefix", "Origin AS", "Chosen?"], tone: "base" },
        { id: "h1", cells: ["203.0.112.0/23", "64512 (Owner)", "Loses to /24"], tone: "muted" },
        { id: "h2", cells: ["203.0.113.0/24", "64999 (Rogue)", "WIN (Hijacked!)"], tone: "active" },
      ],
    }),
    counters: counters({ Hijacked: "203.0.113.0/24", Impact: "Blackhole / MITM" }),
    lines: [1, 2],
  },
  {
    title: "Route leaks vs forged AS paths",
    text: "Even accidental route leaks—when a small customer re-exports peer routes to transit—can collapse regions. Worse, a clever attacker can forge AS_PATH [3356, 64512] to impersonate the true origin.",
    scene: draw({
      red: ["isp"],
      pulse: ["rogue"],
      pkt: { id: "b5", host: "isp", from: "rogue", text: "Path: 64999 64512", tone: "active" },
      rows: [
        { id: "h", cells: ["Threat", "Mechanism", "Stops Origin ROA?"], tone: "base" },
        { id: "t1", cells: ["Origin Hijack", "Wrong origin AS", "Yes (RPKI ROV)"], tone: "done" },
        { id: "t2", cells: ["Path Spoofing", "Fake AS_PATH hop", "Needs ASPA/BGPsec"], tone: "active" },
      ],
    }),
    counters: counters({ "Origin hijack": "Common", "Path forgery": "Stealthier" }),
  },
  {
    title: "RPKI binds prefixes to origin AS via ROAs",
    text: "Using RPKI, the rightful owner signs a Route Origin Authorization (ROA) under their Regional Internet Registry key: AS 64512 is authorized to originate 203.0.112.0/23 with maxLength /23.",
    callout: { kind: "idea", text: "Keep ROA maxLength tight (/23, not /24) so a rogue AS cannot steal unused sub-prefixes." },
    scene: draw({
      green: ["victim", "isp"],
      pkt: { id: "b6", host: "isp", from: "victim", text: "Signed ROA", tone: "done" },
      rows: [
        { id: "h", cells: ["RPKI ROA Field", "Signed Value", "Meaning"], tone: "base" },
        { id: "r1", cells: ["Prefix", "203.0.112.0/23", "Owned supernet"], tone: "done" },
        { id: "r2", cells: ["Origin AS", "AS 64512", "Only allowed origin"], tone: "done" },
        { id: "r3", cells: ["maxLength", "/23", "Blocks /24 splits"], tone: "done" },
      ],
    }),
    counters: counters({ ROA: "AS 64512 -> /23", maxLength: "/23" }),
    lines: [3],
  },
  {
    title: "RPKI ROV classifies Valid, Unknown, Invalid",
    text: "Transit routers pull verified ROAs via an RPKI-RTR cache and label each incoming BGP UPDATE: Valid (matches ROA), Unknown (no ROA exists yet), or Invalid (wrong AS or too-long prefix).",
    scene: draw({
      green: ["isp", "victim"],
      rows: [
        { id: "h", cells: ["Announcement", "ROA Match", "ROV State"], tone: "base" },
        { id: "v1", cells: ["AS 64512: /23", "AS & maxLen OK", "Valid"], tone: "done" },
        { id: "v2", cells: ["AS 64999: /24", "Wrong AS + >/23", "Invalid"], tone: "active" },
        { id: "v3", cells: ["AS 64555: /22", "No ROA found", "Unknown"], tone: "base" },
      ],
    }),
    counters: counters({ States: "Valid / Unknown / Invalid", Protocol: "RPKI-RTR" }),
    lines: [4, 5],
  },
  {
    title: "Drop RPKI Invalid routes at ingress",
    text: "Transit AS 3356 configures BGP ingress policy to drop RPKI Invalid routes immediately. Rogue AS 64999's /24 hijack is rejected before entering the RIB, keeping victim traffic safely on AS 64512.",
    scene: draw({
      green: ["user", "isp", "victim"],
      pulse: ["isp"],
      pkt: { id: "b7", host: "isp", from: "rogue", text: "Invalid Drop!", lost: true },
      pkt2: { id: "b8", host: "victim", from: "isp", text: "Safe Path", tone: "done" },
      rows: [
        { id: "h", cells: ["Ingress Filter", "Result", "Traffic Path"], tone: "base" },
        { id: "f1", cells: ["AS 64999 /24", "DROPPED (Invalid)", "Blocked"], tone: "done" },
        { id: "f2", cells: ["AS 64512 /23", "INSTALLED (Valid)", "User -> Owner"], tone: "done" },
      ],
    }),
    counters: counters({ "Hijack /24": "Dropped", Traffic: "Owner AS 64512" }),
    lines: [6, 7],
  },
  {
    title: "The whole idea",
    text: "BGP longest-prefix routing lets unauthorized announcements steal global traffic. Publishing tight RPKI ROAs and dropping Invalid routes stops origin and sub-prefix hijacks—while IRR filters and ASPA help against route leaks and path forgery.",
    callout: { kind: "cost", text: "Drop Invalid only—never drop Unknown—while global RPKI adoption finishes." },
    scene: draw({
      green: ["user", "isp", "victim"],
      pkt: { id: "b9", host: "isp", from: "rogue", text: "Blocked", lost: true },
    }),
  },
];

export const build: BuildSteps = (values) => {
  const originAs = values.originAs.trim();
  const prefixLen = values.prefixLen.trim().replace("/", "");
  const rov = values.rov.trim().toLowerCase();

  if (originAs !== "64512" && originAs !== "64999") {
    return { error: "Origin AS must be 64512 (owner) or 64999 (rogue)." };
  }
  if (prefixLen !== "23" && prefixLen !== "24") {
    return { error: "Prefix length must be 23 or 24." };
  }
  if (rov !== "on" && rov !== "off") {
    return { error: "ROV must be on or off." };
  }

  const isValid = originAs === "64512" && prefixLen === "23";
  const dropped = rov === "on" && !isValid;
  const stolen = !dropped && originAs === "64999" && prefixLen === "24";
  const prefix = prefixLen === "23" ? "203.0.112.0/23" : "203.0.113.0/24";
  const sender: keyof typeof NODES = originAs === "64512" ? "victim" : "rogue";

  return {
    steps: [
      {
        title: `AS ${originAs} announces ${prefix}`,
        text: `Transit AS 3356 receives a BGP UPDATE for ${prefix} with origin AS ${originAs}. ROA on record permits AS 64512 up to maxLength /23.`,
        scene: draw({
          pulse: [sender],
          pkt: { id: "bg1", host: "isp", from: sender, text: `${prefix}`, tone: isValid ? "done" : "active" },
        }),
        counters: counters({ Announcement: prefix, Origin: `AS ${originAs}`, ROV: rov }),
        lines: [0, 3],
      },
      {
        title: dropped ? "RPKI ROV drops Invalid route" : isValid ? "RPKI Valid route installed" : stolen ? "Hijack /24 steals traffic!" : "Rogue /23 competes unchecked",
        text: dropped
          ? `Because ${prefix} from AS ${originAs} violates the ROA (AS 64512, max /23), Transit AS 3356 marks it Invalid and drops it.`
          : isValid
            ? `${prefix} from AS 64512 matches the ROA and is marked Valid, keeping user traffic flowing to the owner.`
            : stolen
              ? `With ROV off, the more-specific /24 from rogue AS 64999 overrides /23 and steals traffic.`
              : `With ROV off, rogue AS 64999's equal-length /23 bypasses origin checks and splits or captures routes.`,
        scene: draw({
          green: dropped || isValid ? ["user", "isp", "victim"] : [],
          red: dropped || isValid ? [] : ["user", "isp"],
          pkt: {
            id: "bg2",
            host: dropped ? "isp" : sender,
            from: dropped ? sender : "isp",
            text: dropped ? "Invalid Drop" : isValid ? "Valid Path" : "Stolen!",
            lost: dropped,
            tone: dropped ? undefined : isValid ? "done" : "active",
          },
          rows: [
            { id: "h", cells: ["Route", "RPKI Status", "Transit Action"], tone: "base" },
            { id: "r1", cells: [`AS ${originAs} ${prefix}`, isValid ? "Valid" : "Invalid", dropped ? "Drop" : "Install"], tone: dropped || isValid ? "done" : "active" },
          ],
        }),
        counters: counters({ "ROA Status": isValid ? "Valid" : "Invalid", Outcome: dropped ? "Blocked" : isValid ? "Delivered" : "Hijacked" }),
        lines: dropped ? [4, 5, 6] : [1, 2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "bgp-hijacking-and-leaks",
  title: "BGP Hijacking & RPKI Route Filter",
  seoTitle: "BGP Prefix Hijacking & RPKI Route Filtering",
  description:
    "Watch a rogue AS announce a more-specific /24 prefix to steal global traffic, and see how RPKI ROAs and Route Origin Validation drop hijacks.",
  intro:
    "BGP selects routes using longest-prefix matching and historically trusted every Autonomous System's prefix claims. Resource Public Key Infrastructure (RPKI) lets prefix owners publish signed Route Origin Authorizations (ROAs) so transit routers drop unauthorized hijacks.",
  code: [
    "owner AS 64512 announces 203.0.112.0/23",
    "routers prefer more-specific /24 over /23",
    "rogue AS 64999 announces 203.0.113.0/24",
    "ROA: (203.0.112.0/23, AS 64512, maxLen /23)",
    "for each BGP UPDATE at transit ingress:",
    "  status = check_roa(prefix, origin_as)",
    "  if status == INVALID: drop_update()",
    "  else: install_best_path()",
  ],
  steps,
  input: [
    { name: "originAs", label: "Origin AS: 64512 or 64999", value: "64999" },
    { name: "prefixLen", label: "Prefix length: 23 or 24", value: "24" },
    { name: "rov", label: "RPKI ROV on transit: on or off", value: "on" },
  ],
  questions: [
    {
      after: "Sub-prefix hijack steals global traffic",
      ask: "Why does announcing 203.0.113.0/24 steal traffic away from the owner's 203.0.112.0/23 route?",
      options: [
        "Routers always forward via longest-prefix match (/24 beats /23)",
        "BGP prefers even-numbered ASNs",
        "/23 prefixes expire every 60 seconds in BGP",
      ],
      answer: 0,
      why: "IP forwarding matches the longest subnet mask first, so a /24 overrides a covering /23 regardless of AS path length.",
    },
    {
      after: "RPKI binds prefixes to origin AS via ROAs",
      ask: "If the owner publishes a ROA for 203.0.112.0/23 with maxLength /24 (instead of /23), what can still fail?",
      options: [
        "Valid announcements from AS 64512 get dropped",
        "An attacker forging AS_PATH to claim AS 64512 origin can announce /24",
        "RPKI stops working over IPv4",
      ],
      answer: 1,
      why: "Setting maxLength looser than what you actually announce lets a path-forging attacker announce unused sub-prefixes that look RPKI Valid.",
    },
  ],
  notes: [
    {
      title: "Why maxLength should stay minimal",
      paragraphs: [
        "Only set `maxLength` to the longest prefix your organization actually originates on the internet. Leaving slack like `/24` on a `/20` ROA lets forged-path attackers sneak in unannounced `/24` sub-prefixes.",
      ],
    },
    {
      title: "Example ROA and router filter check",
      code: [
        {
          language: "Config",
          source: `# RPKI ROA record (signed at RIR)\nAS64512  203.0.112.0/23  maxLength 23\n\n# FRRouting / Cisco style RPKI policy\nroute-map RPKI-IN deny 10\n  match rpki invalid\nroute-map RPKI-IN permit 20`,
        },
      ],
    },
    {
      title: "Closing the remaining BGP gaps",
      list: [
        "Combine RPKI ROV with IRR-based prefix filters (`bgpq4`) on customer peering sessions.",
        "Deploy ASPA (Autonomous System Provider Authorization) to catch valley-free route leaks and forged AS_PATH hops.",
        "Monitor global looking glasses (RIPE RIS, BGPStream) for unexpected origin or sub-prefix changes.",
      ],
    },
  ],
  keywords: [
    "BGP hijacking",
    "RPKI",
    "ROA",
    "route origin validation",
    "route leak",
    "longest prefix match",
  ],
  related: [
    { path: "/security/firewalls", why: "Understand packet filtering rules versus routing control-plane validation." },
    { path: "/security/x509-certificates-and-ca", why: "Compare RPKI's RIR certificate hierarchy with WebPKI trust anchors." },
    { path: "/security/man-in-the-middle", why: "See why TLS prevents eavesdropping even if BGP routes traffic through an attacker." },
  ],
};
