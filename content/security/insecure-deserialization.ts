import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack, table } from "../security";

const NODES: Record<string, Place> = {
  attacker: [-11, 4.5],
  api: [-2, 4.5],
  runtime: [6.5, 4.5],
  os: [13, 4.5],
};

const LINKS: LinkSpec[] = [
  ["attacker", "api"],
  ["api", "runtime"],
  ["runtime", "os"],
];

type NodeId = keyof typeof NODES;
type PayloadKind = "user-dto" | "gadget-chain" | "tampered";
type DefenseKind = "none" | "allowlist" | "signed-json";

type DrawOpts = {
  green?: NodeId[];
  red?: NodeId[];
  pulse?: NodeId[];
  pkt?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  rings?: { label: string; tone?: Tone; pulse?: boolean }[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], pkt, rings, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: NodeId, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "api", piece: "server", place: NODES.api, name: "Deserializer", tone: toneOf("api"), pulse: pulse.includes("api") },
    { id: "runtime", piece: "cache", place: NODES.runtime, name: "Object Graph", tone: toneOf("runtime"), pulse: pulse.includes("runtime") },
    { id: "os", piece: "database", place: NODES.os, name: "OS Runtime.exec", tone: toneOf("os"), pulse: pulse.includes("os") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(rings ? ringStack("deser-stack", [-6.4, 11.5], rings) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Why native object streams are dangerous",
    text: "Binary serialization (Java ObjectInputStream, Python pickle, PHP unserialize) embeds class names directly inside the byte stream. Decoding an untrusted cookie or body lets the sender choose which classes enter memory.",
    scene: draw({
      green: ["api"],
      pkt: { id: "d0", host: "api", from: "attacker", text: "Class + Fields", tone: "base" },
      rings: [
        { label: "Byte Stream", tone: "base" },
        { label: "Class Name Tag", tone: "active" },
        { label: "Instantiate()", tone: "base" },
      ],
    }),
    counters: counters({ Format: "Native Binary", Control: "Sender picks type" }),
    lines: [0],
  },
  {
    title: "Magic methods fire before type checks",
    text: "Deserializers automatically call lifecycle hooks—readObject() in Java, __wakeup() in PHP, __reduce__() in Python—while building objects. Even if your code rejects the wrong class later, the hook has already executed.",
    callout: { kind: "watch-out", text: "Casting the return value to (User) happens too late; exploit code runs inside readObject() during decoding." },
    scene: draw({
      red: ["api", "runtime"],
      pulse: ["api"],
      pkt: { id: "d1", host: "runtime", from: "api", text: "readObject()", tone: "active" },
      rings: [
        { label: "Untrusted Bytes", tone: "active" },
        { label: "readObject()", tone: "active", pulse: true },
        { label: "App Cast (Too Late)", tone: "muted" },
      ],
    }),
    counters: counters({ Hook: "readObject / __reduce__", Timing: "Before app check" }),
    lines: [1],
  },
  {
    title: "Chaining existing classes into gadgets",
    text: "Attackers do not need to upload code. They assemble Property-Oriented Programming (POP) chains from harmless library classes already on the classpath, linking one magic method to another method call.",
    scene: draw({
      red: ["api", "runtime"],
      pulse: ["runtime"],
      pkt: { id: "d2", host: "runtime", from: "api", text: "POP Chain", tone: "active" },
      rings: [
        { label: "HashMap.readObject", tone: "active" },
        { label: "key.hashCode()", tone: "active" },
        { label: "ChainedTransformer", tone: "active", pulse: true },
      ],
    }),
    counters: counters({ Source: "Existing classpath", Technique: "POP gadget chain" }),
    lines: [2],
  },
  {
    title: "Gadget trampoline to Remote Code Execution",
    text: "In classic chains, HashMap.readObject() hashes a proxy key, invoking ChainedTransformer and InvokerTransformer. That invokes Runtime.getRuntime().exec('sh ...'), giving instant Remote Code Execution.",
    scene: draw({
      red: ["api", "runtime", "os"],
      pulse: ["os"],
      pkt: { id: "d3", host: "os", from: "runtime", text: "exec('sh ...')", tone: "active" },
      rings: [
        { label: "HashMap", tone: "active" },
        { label: "InvokerTransformer", tone: "active" },
        { label: "Runtime.exec()", tone: "active", pulse: true },
      ],
    }),
    counters: counters({ Sink: "Runtime.exec", Impact: "Pre-auth RCE" }),
    lines: [2, 3],
  },
  {
    title: "Why class blocklists keep breaking",
    text: "Adding InvokerTransformer to a denylist stops one payload while leaving dozens of JDK, Spring, and Jackson gadgets untouched. Researchers continually publish new ysoserial chains that bypass incomplete blocklists.",
    scene: draw({
      red: ["api", "runtime"],
      pkt: { id: "d4", host: "runtime", from: "api", text: "New Gadget!", tone: "active" },
      extra: table("bl-tbl", [-5.4, 11.5], [
        { id: "g1", cells: ["InvokerTransformer", "Blocked", "Denylist"], tone: "done" },
        { id: "g2", cells: ["TemplatesImpl", "Allowed!", "Bypass"], tone: "active" },
        { id: "g3", cells: ["JdbcRowSetImpl", "Allowed!", "JNDI RCE"], tone: "active" },
      ]),
    }),
    counters: counters({ Strategy: "Denylist", Weakness: "New JDK gadgets" }),
  },
  {
    title: "Best fix: Data-only JSON with strict schema",
    text: "Never deserialize untrusted binary objects. Use data-only formats like JSON or Protobuf mapped strictly to passive fields (no polymorphic '@type' hints) and validate every field against a strict schema.",
    callout: { kind: "idea", text: "JSON parses strings and numbers into fixed DTO fields—attackers cannot ask JSON.parse() to instantiate Runtime." },
    scene: draw({
      green: ["api", "runtime", "os"],
      pkt: { id: "d5", host: "runtime", from: "api", text: "{user:'alice'}", tone: "done" },
      rings: [
        { label: "JSON Bytes", tone: "done" },
        { label: "Schema Check", tone: "done" },
        { label: "Passive UserDTO", tone: "done" },
      ],
    }),
    counters: counters({ Format: "JSON / Protobuf", Polymorphism: "Disabled" }),
    lines: [4, 5],
  },
  {
    title: "Legacy fix: ObjectInputFilter + HMAC seal",
    text: "When legacy binary streams cannot be retired, enforce an ObjectInputFilter allowlist permitting only exact DTO classes with max depth and array bounds. Also sign every blob with HMAC-SHA256 before sending it to clients.",
    callout: { kind: "cost", text: "Allowlists require testing every legitimate class in the stream; HMAC requires safe key rotation." },
    scene: draw({
      green: ["api", "runtime", "os"],
      pkt: { id: "d6", host: "api", from: "attacker", text: "Bad HMAC / Class", lost: true },
      rings: [
        { label: "Verify HMAC-SHA256", tone: "done" },
        { label: "Type Allowlist", tone: "done" },
        { label: "Depth <= 4", tone: "done" },
      ],
    }),
    counters: counters({ Integrity: "HMAC-SHA256", Filter: "Strict allowlist" }),
    lines: [6, 7],
  },
  {
    title: "The whole idea",
    text: "Insecure deserialization lets untrusted bytes instantiate arbitrary classes whose magic methods chain into RCE. Replace native object streams with schema-validated JSON, or enforce HMAC verification plus strict class allowlists.",
    scene: draw({
      green: ["api", "runtime", "os"],
      rings: [
        { label: "Data-Only JSON", tone: "done" },
        { label: "HMAC Envelope", tone: "done" },
        { label: "No Gadget RCE", tone: "done" },
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const payload = values.payload.trim().toLowerCase() as PayloadKind;
  if (!payload) return { error: "Choose payload: user-dto, gadget-chain, or tampered." };
  if (payload !== "user-dto" && payload !== "gadget-chain" && payload !== "tampered") {
    return { error: "Payload must be user-dto, gadget-chain, or tampered." };
  }
  const defense = values.defense.trim().toLowerCase() as DefenseKind;
  if (!defense) return { error: "Choose defense: none, allowlist, or signed-json." };
  if (defense !== "none" && defense !== "allowlist" && defense !== "signed-json") {
    return { error: "Defense must be none, allowlist, or signed-json." };
  }

  const isEvil = payload !== "user-dto";
  const blocked =
    isEvil && (defense === "signed-json" || (defense === "allowlist" && payload === "gadget-chain"));
  const rce = payload === "gadget-chain" && defense === "none";

  return {
    steps: [
      {
        title: `Receive ${payload} blob`,
        text: `Deserializer inspects incoming ${payload} bytes under defense '${defense}'.`,
        scene: draw({
          red: isEvil ? ["api"] : [],
          green: isEvil ? [] : ["api"],
          pkt: { id: "db1", host: "api", from: "attacker", text: payload, tone: isEvil ? "active" : "done" },
          rings: [
            { label: `Payload: ${payload}`, tone: isEvil ? "active" : "done" },
            { label: `Guard: ${defense}`, tone: defense === "none" ? "active" : "done" },
          ],
        }),
        counters: counters({ Payload: payload, Defense: defense }),
        lines: defense === "signed-json" ? [4, 5] : defense === "allowlist" ? [6, 7] : [0],
      },
      {
        title: blocked ? `Stopped by ${defense}` : rce ? "Gadget chain executes RCE" : payload === "tampered" ? "Tampered DTO accepted!" : "UserDTO decoded safely",
        text: blocked
          ? `${defense} rejects the untrusted ${payload} before any magic method or gadget runs.`
          : rce
            ? "InvokerTransformer gadget runs during readObject(), executing shell commands on OS Runtime."
            : payload === "tampered"
              ? "Type allowlist allows UserDTO, so unsigned tampered fields (e.g. role='admin') still slip through without HMAC!"
              : "Clean UserDTO payload decodes safely into passive fields.",
        scene: draw({
          red: !blocked && isEvil ? ["api", "runtime", ...(rce ? (["os"] as NodeId[]) : [])] : [],
          green: blocked || !isEvil ? ["api", "runtime", "os"] : [],
          pulse: rce ? ["os"] : [],
          pkt: {
            id: "db2",
            host: rce ? "os" : "runtime",
            from: rce ? "runtime" : "api",
            text: blocked ? "Rejected!" : rce ? "RCE!" : payload === "tampered" ? "role=admin!" : "UserDTO OK",
            tone: blocked ? undefined : isEvil ? "active" : "done",
            lost: blocked,
          },
          rings: blocked
            ? [{ label: "Check Failed", tone: "done" }, { label: "Zero Gadgets Run", tone: "done" }]
            : rce
              ? [{ label: "HashMap", tone: "active" }, { label: "Transformer", tone: "active" }, { label: "Runtime.exec", tone: "active", pulse: true }]
              : payload === "tampered"
                ? [{ label: "Type == UserDTO", tone: "done" }, { label: "No HMAC Check!", tone: "active", pulse: true }]
                : [{ label: "Safe DTO", tone: "done" }],
        }),
        counters: counters({
          Outcome: blocked ? "Blocked" : rce ? "RCE!" : payload === "tampered" ? "Tampered!" : "Safe OK",
          Safe: blocked || !isEvil ? "Yes" : "No",
        }),
        lines: blocked ? [5, 7] : rce ? [1, 2, 3] : [0],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "insecure-deserialization",
  title: "Insecure Deserialization Gadgets",
  seoTitle: "Insecure Deserialization & Gadget Chains Explained",
  description:
    "Learn how untrusted serialized bytes trigger magic methods and gadget chains to achieve RCE, and how type allowlists and JSON stop it.",
  intro:
    "Native binary deserializers reconstruct objects directly from untrusted byte streams, invoking lifecycle magic methods before application code even checks the object's type. Attackers chain existing library classes into POP gadget chains that execute arbitrary OS commands.",
  code: [
    "obj = ObjectInputStream(bytes).read()",
    "// readObject() runs BEFORE type cast!",
    "HashMap -> hashCode() -> Transformer",
    "  -> InvokerTransformer -> Runtime.exec",
    "// Fix 1: data-only JSON + strict DTO",
    "dto = json_parse_strict(body, UserDTO)",
    "// Fix 2: HMAC + ObjectInputFilter",
    "verify_hmac(blob); allowlist(UserDTO)",
  ],
  steps,
  input: [
    { name: "payload", label: "Payload (user-dto, gadget-chain, tampered)", value: "gadget-chain" },
    { name: "defense", label: "Defense (none, allowlist, signed-json)", value: "allowlist" },
  ],
  questions: [
    {
      after: "Magic methods fire before type checks",
      ask: "Why does writing `User u = (User) ois.readObject();` fail to stop deserialization exploits?",
      options: [
        "Magic methods like readObject() execute inside the deserializer before the cast to User runs",
        "Java casts automatically convert arbitrary classes into User objects safely",
        "Deserializers ignore class names inside byte streams",
      ],
      answer: 0,
      why: "The JVM instantiates the attacker's chosen class and invokes its readObject() hook before returning to your cast.",
    },
    {
      after: "Legacy fix: ObjectInputFilter + HMAC seal",
      ask: "If you enforce a strict type allowlist allowing UserDTO, why should you still sign client-side serialized blobs with HMAC?",
      options: [
        "An allowlist stops gadget RCE, but without HMAC an attacker can tamper with allowed UserDTO fields like role='admin'",
        "HMAC speeds up binary object allocation in memory",
        "HMAC encrypts class names so JSON parsers can read them",
      ],
      answer: 0,
      why: "Type allowlists constrain which class is built, not whether a client modified field values inside an allowed DTO.",
    },
  ],
  notes: [
    {
      title: "Dangerous deserialization APIs by stack",
      list: [
        "Java: ObjectInputStream.readObject() and polymorphic Jackson enableDefaultTyping() / '@class'.",
        "Python: pickle.loads(), shelve, and yaml.load() (use yaml.safe_load instead).",
        "PHP: unserialize() on cookies or parameters triggering __wakeup() / __destruct() chains.",
        ".NET: BinaryFormatter and SoapFormatter (deprecated due to RCE risk).",
      ],
    },
    {
      title: "How a POP gadget chain works",
      paragraphs: [
        "Property-Oriented Programming (POP) repurposes classes already loaded by the application. By nesting crafted properties inside serialized objects, an entry magic method (like HashMap.readObject) cascades through hashCode(), toString(), or compare() into a command-execution sink.",
      ],
    },
    {
      title: "Migration & defense order",
      list: [
        "Replace native binary serialization with JSON or Protobuf mapped to passive DTOs.",
        "Disable polymorphic type resolution unless strictly bound to a sealed allowlist.",
        "Use ObjectInputFilter (JEP 290) and HMAC integrity checks wherever legacy binary formats remain.",
      ],
    },
  ],
  keywords: [
    "insecure deserialization",
    "gadget chain",
    "readObject",
    "pickle rce",
    "objectinputfilter",
    "pop chain",
    "ysoserial",
  ],
  related: [
    { path: "/security/command-injection", why: "See how command-execution sinks like Runtime.exec turn input into shell execution." },
    { path: "/security/merkle-trees-and-hmac", why: "Learn how HMAC-SHA256 prevents tampering with client-held tokens and blobs." },
    { path: "/security/supply-chain-attacks", why: "Understand why third-party libraries on your classpath supply gadget classes." },
  ],
};
