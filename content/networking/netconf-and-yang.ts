import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const places: Record<string, Place> = {
  ctrl: [-10, 3.5],
  yang: [-3, 1.2],
  cand: [3.5, 1.2],
  run: [3.5, 5.8],
  router: [10.5, 3.5],
};

function mgmtScene({
  ctrlTone = "base",
  yangTone = "base",
  candTone = "base",
  runTone = "done",
  routerTone = "done",
  restconf = false,
  candDown = false,
  props = [],
}: {
  ctrlTone?: Tone;
  yangTone?: Tone;
  candTone?: Tone;
  runTone?: Tone;
  routerTone?: Tone;
  restconf?: boolean;
  candDown?: boolean;
  props?: Entity[];
} = {}): Scene {
  const nodes: NodeSpec[] = [
    { id: "ctrl", piece: "server", place: places.ctrl, name: restconf ? "API Client (HTTPS)" : "Automation (SSH/830)", tone: ctrlTone },
    { id: "yang", piece: "database", place: places.yang, name: "YANG Schema", tone: yangTone },
    { id: "cand", piece: "cache", place: places.cand, name: "<candidate>", tone: candTone, ...(candDown ? { down: true } : {}) },
    { id: "run", piece: "cache", place: places.run, name: "<running>", tone: runTone },
    { id: "router", piece: "router", place: places.router, name: "Router Data Plane", tone: routerTone },
  ];
  const links: LinkSpec[] = [
    ["ctrl", "yang", { dashed: true, tone: yangTone === "done" ? "done" : "base", flow: 1 }],
    ["ctrl", "cand", { tone: candTone === "active" ? "active" : "done", flow: 1 }],
    ["yang", "cand", { tone: yangTone === "active" ? "active" : "base" }],
    ["cand", "run", { tone: runTone === "active" ? "active" : "done", flow: 1 }],
    ["run", "router", { tone: routerTone === "active" ? "active" : "done", flow: 1 }],
  ];
  return topology(nodes, links, props);
}

function storeTable(rows: { id: string; cells: string[]; tone?: Tone }[]) {
  return ruleTable("stores", [-2.5, 11.5], [
    { id: "hdr", cells: ["Datastore / Layer", "Protocol / Format", "State"], tone: "muted" },
    ...rows,
  ]);
}

const steps: Step[] = [
  {
    title: "CLI screen-scraping breaks at scale",
    text: "Legacy scripts SSH into 500 routers, push raw CLI lines, and regex-parse text output. If a firmware upgrade adds one space or changes a warning prompt, automation silently misconfigures half the fleet.",
    scene: mgmtScene({
      ctrlTone: "active",
      candDown: true,
      routerTone: "active",
      props: [
        packetAt("cli", "router", "run", leftOf(places.router), "regex parse error!", { tone: "active" }),
      ],
    }),
    counters: counters({ Transport: "SSH CLI (22)", Format: "Unstructured text", Risk: "Silent failure" }),
  },
  {
    title: "YANG defines a strict typed schema",
    text: "YANG (RFC 7950) models interfaces, VLANs, and BGP neighbors as a typed tree—enforcing ranges like MTU 1500..9216, mandatory keys, and leaf types before any packet is touched.",
    callout: { kind: "idea", text: "Think of YANG as Protobuf or OpenAPI for network hardware: vendor-neutral (OpenConfig) or vendor-native." },
    scene: mgmtScene({
      yangTone: "done",
      props: storeTable([
        { id: "y1", cells: ["ietf-interfaces:mtu", "uint16 (1500..9216)", "9000 (Valid)"], tone: "done" },
        { id: "y2", cells: ["openconfig-bgp:asn", "uint32 (1..4294967295)", "65001 (Valid)"], tone: "done" },
      ]),
    }),
    counters: counters({ Schema: "YANG (RFC 7950)", Constraint: "MTU 1500..9216" }),
    lines: [0],
  },
  {
    title: "NETCONF separates config datastores",
    text: "NETCONF (RFC 6241, SSH port 830) splits staging from live state: <candidate> holds uncommitted edits while <running> drives the router data plane undisturbed.",
    scene: mgmtScene({
      ctrlTone: "done",
      candTone: "base",
      runTone: "done",
      props: storeTable([
        { id: "c", cells: ["<candidate>", "NETCONF XML / 830", "Staging (Idle)"], tone: "base" },
        { id: "r", cells: ["<running>", "Live forwarding", "MTU 1500"], tone: "done" },
      ]),
    }),
    counters: counters({ Transport: "SSH / TCP 830", Datastores: "candidate vs running" }),
    lines: [1],
  },
  {
    title: "Lock and edit the candidate datastore",
    text: "The controller sends RPC <lock> on <candidate> so two engineers never collide, then stages a multi-interface change via <edit-config>. Live traffic still sees MTU 1500.",
    scene: mgmtScene({
      ctrlTone: "done",
      candTone: "done",
      runTone: "done",
      props: [
        packetAt("edit", "cand", "ctrl", leftOf(places.cand), "<edit-config> MTU 9000", { tone: "done" }),
        ...storeTable([
          { id: "c", cells: ["<candidate>", "Locked by ctrl", "MTU 9000 (Staged)"], tone: "done" },
          { id: "r", cells: ["<running>", "Unchanged", "MTU 1500 (Live)"], tone: "base" },
        ]),
      ],
    }),
    counters: counters({ Lock: "Held on <candidate>", Live_MTU: "1500 (Safe)" }),
    lines: [2, 3],
  },
  {
    title: "Validate YANG rules before commit",
    text: "RPC <validate> checks <candidate> against the YANG tree. If someone staged MTU 12000 (above 9216) or a duplicate IP, <validate> rejects it immediately with structured <rpc-error> XML.",
    scene: mgmtScene({
      yangTone: "active",
      candTone: "active",
      runTone: "done",
      props: [
        packetAt("val", "cand", "yang", leftOf(places.cand), "Check 1500..9216", { tone: "active" }),
        ...storeTable([
          { id: "v", cells: ["<validate>", "YANG constraint check", "Pass / Reject"], tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Check: "YANG <validate>", Impact: "Zero live outage" }),
    lines: [4],
  },
  {
    title: "Commit confirmed prevents lockout",
    text: "RPC <commit confirmed 120/> applies <candidate> to <running> atomically. If the new ACL locks out SSH/830 so the second <commit/> never arrives, the router auto-rolls back after 120 seconds!",
    callout: { kind: "watch-out", text: "Always use commit-confirmed when pushing WAN ACLs or routing policy to remote sites." },
    scene: mgmtScene({
      ctrlTone: "done",
      candTone: "done",
      runTone: "done",
      routerTone: "done",
      props: [
        packetAt("c1", "run", "cand", leftOf(places.run), "commit confirmed 120s", { tone: "done" }),
        ...storeTable([
          { id: "r", cells: ["<running>", "Atomic swap", "Timer: 120s auto-undo"], tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Timer: "120s rollback", Atomicity: "All or nothing" }),
    lines: [5, 6],
  },
  {
    title: "RESTCONF exposes YANG over HTTPS/JSON",
    text: "RESTCONF (RFC 8040) maps the exact same YANG schema to HTTPS on port 443 using JSON payloads. PATCH /restconf/data/ietf-interfaces:interfaces replaces XML RPCs for web-native teams.",
    scene: mgmtScene({
      restconf: true,
      ctrlTone: "done",
      yangTone: "done",
      runTone: "done",
      props: [
        packetAt("rc", "cand", "ctrl", leftOf(places.cand), "HTTPS PATCH JSON", { tone: "done" }),
        ...storeTable([
          { id: "rc-row", cells: ["RESTCONF", "HTTPS / 443 + JSON", "Stateless CRUD"], tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Transport: "HTTPS / 443", Encoding: "JSON or XML" }),
    lines: [7],
  },
  {
    title: "gNMI streams YANG telemetry continuously",
    text: "Instead of polling SNMP every 5 minutes, modern routers stream YANG operational counters over gRPC (gNMI) every second—giving dashboards structured JSON/Protobuf metrics on interface drops and BGP flaps.",
    scene: mgmtScene({
      restconf: true,
      yangTone: "done",
      routerTone: "done",
      props: [
        packetAt("gnmi", "run", "router", rightOf(places.run), "gNMI stream 1s", { tone: "done" }),
      ],
    }),
    counters: counters({ Telemetry: "gNMI / gRPC", Cadence: "1s push stream" }),
  },
  {
    title: "The whole idea",
    text: "YANG defines a strict typed config schema. NETCONF adds locked <candidate> staging, pre-commit validation, and timed rollback over SSH/830, while RESTCONF offers HTTPS/JSON over the exact same model.",
    scene: mgmtScene({
      ctrlTone: "done",
      yangTone: "done",
      candTone: "done",
      runTone: "done",
      routerTone: "done",
      props: storeTable([
        { id: "nc", cells: ["NETCONF", "SSH 830 / XML", "Transactions + Rollback"], tone: "done" },
        { id: "rc", cells: ["RESTCONF", "HTTPS 443 / JSON", "Stateless REST API"], tone: "done" },
      ]),
    }),
  },
];

export const build: BuildSteps = ({ mtu, protocol }) => {
  const mtuNum = readNumber(mtu, "Interface MTU", 500, 16000);
  if (typeof mtuNum === "string") return { error: mtuNum };
  const proto = protocol.trim().toLowerCase();
  if (proto !== "netconf" && proto !== "restconf") {
    return { error: "Protocol must be netconf or restconf." };
  }

  const valid = mtuNum >= 1500 && mtuNum <= 9216;
  const isRest = proto === "restconf";

  return {
    steps: [
      {
        title: `Stage MTU ${mtuNum} via ${isRest ? "RESTCONF" : "NETCONF"}`,
        text: isRest
          ? `Client sends HTTPS PATCH /restconf/data/ietf-interfaces with JSON {"mtu": ${mtuNum}}.`
          : `Controller locks <candidate> over SSH/830 and sends <edit-config> with <mtu>${mtuNum}</mtu>.`,
        scene: mgmtScene({
          restconf: isRest,
          ctrlTone: "done",
          candTone: "base",
          props: [
            packetAt("s1", "cand", "ctrl", leftOf(places.cand), isRest ? `PATCH mtu=${mtuNum}` : `<mtu>${mtuNum}</mtu>`, { tone: "base" }),
          ],
        }),
        counters: counters({ Protocol: isRest ? "RESTCONF (443)" : "NETCONF (830)", "Staged MTU": mtuNum }),
        lines: isRest ? [7] : [1, 2, 3],
      },
      {
        title: valid ? "YANG check passes & commits" : "YANG rejects invalid MTU!",
        text: valid
          ? `YANG verifies ${mtuNum} is within 1500..9216 and commits atomically to <running>.`
          : `YANG constraint 1500..9216 fails for MTU ${mtuNum}! Router returns <rpc-error> and leaves <running> untouched at 1500.`,
        scene: mgmtScene({
          restconf: isRest,
          yangTone: valid ? "done" : "active",
          candTone: valid ? "done" : "active",
          runTone: "done",
          routerTone: "done",
          props: [
            packetAt("s2", "run", "cand", leftOf(places.run), valid ? `Commit MTU ${mtuNum}` : "Reject: 1500..9216", {
              tone: valid ? "done" : "active",
              lost: !valid,
            }),
            ...storeTable([
              { id: "res", cells: ["<running>", valid ? "Committed" : "Protected (1500)", valid ? `MTU ${mtuNum}` : "Rollback / Rejected"], tone: valid ? "done" : "active" },
            ]),
          ],
        }),
        counters: counters({ Validation: valid ? "Passed" : "Failed (1500..9216)", "Live MTU": valid ? mtuNum : 1500 }),
        lines: valid ? (isRest ? [4, 7] : [4, 5, 6]) : [4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "netconf-and-yang",
  title: "NETCONF, RESTCONF & YANG Models",
  seoTitle: "NETCONF, RESTCONF & YANG Data Models Explained",
  description:
    "Learn how YANG schemas and NETCONF/RESTCONF candidate datastores replace fragile CLI screen-scraping with atomic, validated transactions.",
  intro:
    "Parsing unstructured CLI text breaks whenever vendor output changes slightly. YANG provides a strongly typed schema for network configuration and state, while NETCONF and RESTCONF give automation safe, transactional APIs with pre-commit validation and automatic rollback.",
  code: [
    "model router config in YANG schema",
    "connect NETCONF over SSH port 830",
    "rpc <lock> target=<candidate/>",
    "rpc <edit-config> stage XML changes",
    "rpc <validate> check YANG constraints",
    "rpc <commit confirmed 120/>  # auto-undo",
    "rpc <commit/> confirm, then <unlock/>",
    "or RESTCONF: PATCH /restconf/data (JSON)",
  ],
  steps,
  input: [
    { name: "mtu", label: "Interface MTU (valid: 1500 to 9216)", value: "9000" },
    { name: "protocol", label: "Protocol: netconf or restconf", value: "netconf" },
  ],
  questions: [
    {
      after: "Validate YANG rules before commit",
      ask: "What happens if an engineer pushes an out-of-range MTU via NETCONF <edit-config> and runs <validate>?",
      options: [
        "The router applies it partially and reboots",
        "<validate> catches the YANG constraint error before <running> is touched",
        "NETCONF converts it silently to 1500",
      ],
      answer: 1,
      why: "Staging in <candidate> plus <validate> enforces YANG types and ranges before modifying the live <running> configuration.",
    },
    {
      after: "Commit confirmed prevents lockout",
      ask: "Why is <commit confirmed 120/> critical when automating remote router ACLs?",
      options: [
        "It automatically rolls back to the previous <running> config if the controller loses reachability and cannot confirm within 120s",
        "It encrypts the ACL with 120-bit keys",
        "It bypasses YANG schema validation",
      ],
      answer: 0,
      why: "If a bad ACL or route severs the SSH/830 session, the timer expires and restores connectivity automatically.",
    },
    {
      after: "RESTCONF exposes YANG over HTTPS/JSON",
      ask: "How do NETCONF and RESTCONF relate to YANG?",
      options: [
        "NETCONF uses YANG while RESTCONF uses SNMP MIBs",
        "Both manipulate the same YANG data tree, with NETCONF using XML/SSH-830 transactions and RESTCONF using JSON/HTTPS-443",
        "RESTCONF replaces YANG completely",
      ],
      answer: 1,
      why: "YANG is the shared data modeling language; NETCONF and RESTCONF are two transport/encoding protocols operating over it.",
    },
  ],
  notes: [
    {
      title: "NETCONF vs RESTCONF at a glance",
      list: [
        "NETCONF (RFC 6241): SSH port 830, XML encoding, explicit <lock>, <candidate> datastore, and <commit confirmed> transactions.",
        "RESTCONF (RFC 8040): HTTPS port 443, JSON or XML encoding, stateless REST methods (GET, POST, PUT, PATCH, DELETE) without native candidate locks.",
      ],
    },
    {
      title: "OpenConfig vs vendor-native YANG",
      paragraphs: [
        "OpenConfig defines shared multi-vendor YANG models (e.g. openconfig-bgp) so one Python/Go controller works across Arista, Juniper, and Cisco. Vendor-native YANG models expose hardware-specific features not covered by OpenConfig.",
      ],
    },
    {
      title: "Replacing SNMP polling with gNMI",
      paragraphs: [
        "Traditional SNMP walks burn CPU polling OIDs every 5 minutes and miss micro-bursts. gRPC Network Management Interface (gNMI) subscribes to YANG paths and streams compressed Protobuf telemetry on-change or every second.",
      ],
    },
  ],
  keywords: ["NETCONF", "RESTCONF", "YANG", "gNMI", "candidate datastore", "commit confirmed", "OpenConfig", "network automation"],
  related: [
    { path: "/networking/ssh-protocol", why: "Understand the encrypted SSH transport running underneath NETCONF port 830." },
    { path: "/networking/snmp-and-netflow", why: "Compare legacy SNMP MIB polling against YANG-based telemetry." },
    { path: "/networking/sd-wan-architecture", why: "See how controllers push policy across hundreds of edge routers." },
  ],
};
