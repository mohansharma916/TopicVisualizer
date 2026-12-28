import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack, wordRow } from "../security";

const NODES: Record<string, Place> = {
  attacker: [-11, 4.5],
  app: [-2, 4.5],
  disk: [6.5, 1.5],
  internal: [6.5, 7],
};

const LINKS: LinkSpec[] = [
  ["attacker", "app"],
  ["app", "disk"],
  ["app", "internal"],
];

type NodeId = keyof typeof NODES;
type EntityKind = "file" | "ssrf" | "billion-laughs" | "safe";
type ParserMode = "unsafe" | "no-external" | "no-doctype";

type DrawOpts = {
  green?: NodeId[];
  red?: NodeId[];
  pulse?: NodeId[];
  pkt?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  down?: NodeId[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], down = [], pkt, pkt2, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: NodeId, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "app", piece: "server", place: NODES.app, name: "XML Parser", tone: toneOf("app"), down: down.includes("app"), pulse: pulse.includes("app") },
    { id: "disk", piece: "database", place: NODES.disk, name: "/etc/passwd", tone: toneOf("disk"), pulse: pulse.includes("disk") },
    { id: "internal", piece: "server", place: NODES.internal, name: "Internal HTTP", tone: toneOf("internal"), pulse: pulse.includes("internal") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...extra,
  ]);
}

const xmlTokens = (cells: { text: string; tone?: Tone }[]): Entity[] =>
  wordRow("xml-tok", [-6.4, 11.5], cells);

const steps: Step[] = [
  {
    title: "What XML entities were built to do",
    text: "XML supports a Document Type Definition (<!DOCTYPE>) header that declares shorthand macros called entities. External entities with the SYSTEM keyword tell the parser to load replacement text from a local file or remote URI.",
    scene: draw({
      green: ["app"],
      pkt: { id: "x0", host: "app", from: "attacker", text: "<?xml ...?>", tone: "base" },
      extra: xmlTokens([
        { text: "<!DOCTYPE>", tone: "base" },
        { text: "<!ENTITY co 'ACME'>", tone: "done" },
        { text: "<msg>&co;</msg>", tone: "done" },
      ]),
    }),
    counters: counters({ Feature: "DTD Entities", Keyword: "SYSTEM URI" }),
  },
  {
    title: "Weaponizing SYSTEM to read local files",
    text: "An attacker injects <!DOCTYPE foo [<!ENTITY xxe SYSTEM 'file:///etc/passwd'>]> above the root tag and writes <name>&xxe;</name>. An unsafe parser treats the DTD as trusted instructions and opens the file.",
    scene: draw({
      red: ["app", "disk"],
      pulse: ["disk"],
      pkt: { id: "x1", host: "disk", from: "app", text: "file:///etc/passwd", tone: "active" },
      extra: xmlTokens([
        { text: "<!ENTITY xxe", tone: "active" },
        { text: "SYSTEM 'file://'>", tone: "active" },
        { text: "<name>&xxe;</name>", tone: "active" },
      ]),
    }),
    counters: counters({ Entity: "&xxe;", File: "/etc/passwd" }),
    lines: [0, 1, 2],
  },
  {
    title: "Parser expands file secrets into output",
    text: "When the application echoes <name> in an API reply, error log, or generated PDF, the substituted contents of /etc/passwd or SSH keys return straight to the attacker.",
    callout: { kind: "watch-out", text: "XXE hides inside SVG uploads, DOCX/XLSX spreadsheets, SAML assertions, and SOAP endpoints—not just raw XML APIs." },
    scene: draw({
      red: ["app", "disk"],
      pulse: ["app"],
      pkt: { id: "x2", host: "attacker", from: "app", text: "root:x:0:0:...", tone: "active" },
      extra: ringStack("xxe-leak", [-6.2, 11.5], [
        { label: "Read /etc/passwd", tone: "active" },
        { label: "Substitute &xxe;", tone: "active" },
        { label: "Echo in Response", tone: "active", pulse: true },
      ]),
    }),
    counters: counters({ Reflected: "Yes", Leaked: "/etc/passwd" }),
    lines: [2, 3],
  },
  {
    title: "XXE pivots into internal SSRF",
    text: "Swapping file:// for http://169.254.169.254/latest/ turns the XML parser into an SSRF proxy. It probes internal services, scans ports by response timing, and steals cloud instance credentials.",
    scene: draw({
      red: ["app", "internal"],
      pulse: ["internal"],
      pkt: { id: "x3", host: "internal", from: "app", text: "http://169.254...", tone: "active" },
      extra: xmlTokens([
        { text: "SYSTEM", tone: "active" },
        { text: "'http://169.254...'", tone: "active" },
        { text: "&xxe; -> SSRF", tone: "active" },
      ]),
    }),
    counters: counters({ Vector: "HTTP SYSTEM", Impact: "Internal SSRF" }),
  },
  {
    title: "Blind XXE and Billion Laughs DoS",
    text: "When nothing is echoed back, parameter entities (%exfil;) exfiltrate data via an attacker-hosted DTD URL. Or nested entities ('Billion Laughs': lol9 expanding lol8 tenfold) exhaust gigabytes of RAM and crash the parser.",
    scene: draw({
      red: ["app"],
      down: ["app"],
      pkt: { id: "x4", host: "app", from: "attacker", text: "lol9 -> OOM!", tone: "active" },
      extra: ringStack("xxe-dos", [-6.2, 11.5], [
        { label: "lol1 (10x)", tone: "base" },
        { label: "lol5 (10^5)", tone: "active" },
        { label: "lol9 (10^9 RAM!)", tone: "active", pulse: true },
      ]),
    }),
    counters: counters({ Blind: "Out-of-band DTD", DoS: "Billion Laughs" }),
  },
  {
    title: "Why regex checks on XML input fail",
    text: "Stripping '<!ENTITY' or 'file://' with a regex breaks against UTF-16 encoding, compressed DOCX/SVG XML parts, or external parameter entities loaded from a second URL. Only parser-level hardening stops every variant.",
    scene: draw({
      red: ["app", "disk"],
      pkt: { id: "x5", host: "app", from: "attacker", text: "UTF-16 / SVG", tone: "active" },
      extra: xmlTokens([
        { text: "UTF-16 BOM", tone: "active" },
        { text: "Bypasses Regex", tone: "active" },
        { text: "Parser Expands!", tone: "active" },
      ]),
    }),
    counters: counters({ Regex: "Bypassed", Reason: "Encoding + ZIP" }),
  },
  {
    title: "Exact fix: Disable DTDs in parser flags",
    text: "Configure every XML library to forbid DOCTYPE declarations completely (disallow-doctype-decl = true) and disable external general/parameter entities. Where legacy schemas are unneeded, migrate endpoints from XML to JSON.",
    callout: { kind: "idea", text: "Disabling DTDs entirely defeats local file reads, SSRF, blind OOB exfiltration, and Billion Laughs expansion in one setting." },
    scene: draw({
      green: ["app", "disk", "internal"],
      pkt: { id: "x6", host: "app", from: "attacker", text: "<!DOCTYPE> Denied", lost: true },
      extra: ringStack("xxe-fix", [-6.2, 11.5], [
        { label: "disallow-doctype=true", tone: "done" },
        { label: "external-entities=false", tone: "done" },
        { label: "Prefer JSON", tone: "done" },
      ]),
    }),
    counters: counters({ DTDs: "Disabled", "Entity DoS": "Blocked" }),
    lines: [4, 5, 6, 7],
  },
  {
    title: "The whole idea",
    text: "XXE happens because default XML parsers treat <!DOCTYPE> and SYSTEM URIs inside untrusted documents as live file and network instructions. Disable DTD processing in every XML parser flag—including SVG and Office upload pipelines.",
    scene: draw({
      green: ["app", "disk", "internal"],
      extra: ringStack("xxe-end", [-6.2, 11.5], [
        { label: "No DTD / SYSTEM", tone: "done" },
        { label: "Safe SVG / Office", tone: "done" },
        { label: "Secrets Protected", tone: "done" },
      ]),
    }),
  },
];

export const build: BuildSteps = (values) => {
  const payload = values.payload.trim().toLowerCase() as EntityKind;
  if (!payload) return { error: "Choose payload: file, ssrf, billion-laughs, or safe." };
  if (payload !== "file" && payload !== "ssrf" && payload !== "billion-laughs" && payload !== "safe") {
    return { error: "Payload must be file, ssrf, billion-laughs, or safe." };
  }
  const parser = values.parser.trim().toLowerCase() as ParserMode;
  if (!parser) return { error: "Choose parser: unsafe, no-external, or no-doctype." };
  if (parser !== "unsafe" && parser !== "no-external" && parser !== "no-doctype") {
    return { error: "Parser must be unsafe, no-external, or no-doctype." };
  }

  const isDoS = payload === "billion-laughs";
  const isExternal = payload === "file" || payload === "ssrf";
  const blocked =
    payload !== "safe" &&
    (parser === "no-doctype" || (parser === "no-external" && isExternal));

  const targetNode: NodeId = payload === "ssrf" ? "internal" : "disk";

  return {
    steps: [
      {
        title: `Parser receives ${payload} XML`,
        text: `XML Parser tokenizes the incoming document under mode '${parser}'. ${payload === "safe" ? "No DTD or external entities appear." : "A <!DOCTYPE> declaration is present."}`,
        scene: draw({
          red: payload === "safe" ? [] : ["app"],
          green: payload === "safe" ? ["app"] : [],
          pkt: { id: "xb1", host: "app", from: "attacker", text: payload, tone: payload === "safe" ? "done" : "active" },
        }),
        counters: counters({ Payload: payload, Parser: parser }),
        lines: parser === "no-doctype" ? [4, 5] : [0, 1],
      },
      {
        title: blocked ? `Rejected by ${parser}` : payload === "safe" ? "Clean XML parsed" : isDoS ? "Parser crashes on Billion Laughs" : `External ${payload} expanded!`,
        text: blocked
          ? `${parser} blocks ${payload} before entity expansion runs, keeping files, internal HTTP, and memory safe.`
          : payload === "safe"
            ? "Standard XML tags parse normally with zero file or network access."
            : isDoS
              ? "Disabling only external entities still permits internal recursive DTDs—lol9 exhausts memory!"
              : `Unsafe parser expands SYSTEM URI and leaks ${payload === "file" ? "/etc/passwd" : "internal HTTP data"}.`,
        scene: draw({
          red: !blocked && payload !== "safe" ? ["app", ...(isExternal ? [targetNode] : [])] : [],
          green: blocked || payload === "safe" ? ["app", "disk", "internal"] : [],
          down: !blocked && isDoS ? ["app"] : [],
          pkt: isExternal
            ? {
                id: "xb2",
                host: targetNode,
                from: "app",
                text: blocked ? "Blocked!" : "Leaked!",
                tone: blocked ? undefined : "active",
                lost: blocked,
              }
            : {
                id: "xb2",
                host: "app",
                from: "attacker",
                text: blocked ? "DTD Denied" : isDoS ? "OOM Crash" : "200 OK",
                tone: blocked ? undefined : isDoS ? "active" : "done",
                lost: blocked,
              },
        }),
        counters: counters({
          Outcome: blocked ? "Blocked" : payload === "safe" ? "Safe OK" : isDoS ? "OOM DoS" : "Data Leak",
          Safe: blocked || payload === "safe" ? "Yes" : "No",
        }),
        lines: blocked ? [5, 6] : isDoS ? [0] : [2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "xxe-xml-external-entities",
  title: "XXE: XML External Entity Reads",
  seoTitle: "XXE Attacks Explained: XML Entities & Parser Defense",
  description:
    "See how unsafe XML parsers expand <!ENTITY xxe SYSTEM 'file:///etc/passwd'> to read files and trigger SSRF, and how disabling DTDs fixes it.",
  intro:
    "XML External Entity (XXE) injection exploits parsers that evaluate <!DOCTYPE> declarations inside untrusted XML. By referencing SYSTEM URIs like file:///etc/passwd or internal HTTP endpoints, attackers read server files, perform SSRF, or crash services via recursive entity expansion.",
  code: [
    "<!DOCTYPE x [ <!ENTITY xxe",
    "  SYSTEM 'file:///etc/passwd'> ]>",
    "<user><name>&xxe;</name></user>",
    "# Unsafe parser returns /etc/passwd!",
    "parser = XMLParser(",
    "  disallow_doctype_decl=True,",
    "  resolve_entities=False,",
    ") # Blocks file, SSRF & DoS",
  ],
  steps,
  input: [
    { name: "payload", label: "Entity (file, ssrf, billion-laughs, safe)", value: "file" },
    { name: "parser", label: "Parser (unsafe, no-external, no-doctype)", value: "no-doctype" },
  ],
  questions: [
    {
      after: "Parser expands file secrets into output",
      ask: "Besides raw XML APIs, which everyday file upload can silently trigger XXE on the server?",
      options: [
        "SVG images and DOCX/XLSX Office documents, because both contain XML parsed server-side",
        "Plain PNG screenshots parsed only for pixel width and height",
        "Static CSS stylesheets served directly by a CDN",
      ],
      answer: 0,
      why: "SVGs are XML documents and DOCX/XLSX files are ZIP archives full of XML metadata processed by server libraries.",
    },
    {
      after: "Blind XXE and Billion Laughs DoS",
      ask: "If you disable external entities (SYSTEM) but leave DOCTYPE declarations enabled, what attack still works?",
      options: [
        "Billion Laughs (entity expansion DoS) using nested internal entities inside DOCTYPE",
        "Reading /etc/passwd using SYSTEM file:// URIs",
        "Executing arbitrary SQL queries against Postgres",
      ],
      answer: 0,
      why: "Internal recursive entities require no external URI; only disallowing DOCTYPE declarations completely stops both XXE and Billion Laughs.",
    },
  ],
  notes: [
    {
      title: "What makes XXE dangerous",
      list: [
        "Local file disclosure: SYSTEM 'file:///etc/passwd' or runtime keys when output is reflected.",
        "SSRF: SYSTEM 'http://169.254.169.254/...' queries internal VPC hosts and cloud metadata.",
        "Blind XXE: parameter entities (%dtd;) send file bytes to an attacker HTTP server via error messages or OOB requests.",
        "Billion Laughs: exponential internal entity expansion exhausts server memory.",
      ],
    },
    {
      title: "Hardening parsers across languages",
      list: [
        "Java DocumentBuilderFactory: set FEATURE_SECURE_PROCESSING and disallow-doctype-decl=true.",
        "Python: replace xml.etree/lxml defaults with defusedxml, which blocks DTDs and external entities.",
        "PHP: modern libxml disables external entity loading by default; never pass LIBXML_NOENT.",
      ],
    },
    {
      title: "Where XML hides",
      paragraphs: [
        "Audit image converters (SVG -> PNG), PDF generators, SAML SSO validators, and spreadsheet importers (XLSX/DOCX). Every XML parser in those dependencies needs DTD processing disabled.",
      ],
    },
  ],
  keywords: [
    "xxe",
    "xml external entity",
    "doctype",
    "billion laughs",
    "defusedxml",
    "file read",
    "ssrf",
  ],
  related: [
    { path: "/security/ssrf-server-side-forgery", why: "See how XXE SYSTEM http:// requests abuse internal VPC and metadata trust." },
    { path: "/security/path-traversal-and-lfi", why: "Compare XXE file disclosure with path traversal and local file inclusion." },
    { path: "/security/saml-sso-and-xml-wrapping", why: "Explore another critical parser flaw inside SAML XML authentication." },
  ],
};
