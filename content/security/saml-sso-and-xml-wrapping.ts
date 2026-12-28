import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { headerStack, leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  user: [-10.5, 2],
  attacker: [-10.5, 6.5],
  idp: [0, 1.5],
  sp: [9.5, 4.2],
};

const LINKS: LinkSpec[] = [
  ["user", "idp"],
  ["user", "sp"],
  ["attacker", "idp"],
  ["attacker", "sp"],
  ["idp", "sp", { dashed: true, tone: "done" }],
];

type LayerSpec = { label: string; tone?: Tone; height?: number };

type DrawOpts = {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean };
  stack?: LayerSpec[];
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], pkt, stack, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "user", piece: "phone", place: NODES.user, name: "Employee Browser", tone: toneOf("user") },
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker (eve)", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "idp", piece: "gate", place: NODES.idp, name: "IdP (SAML Issuer)", tone: toneOf("idp"), pulse: pulse.includes("idp") },
    { id: "sp", piece: "server", place: NODES.sp, name: "Service Provider", tone: toneOf("sp"), pulse: pulse.includes("sp") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(stack ? headerStack("saml", [-6.2, 11.5], stack) : []),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "How SAML 2.0 browser SSO works",
    text: "In SAML SSO, the IdP signs an XML Response containing an Assertion (such as NameID=alice@corp) and sends it via the user's browser to the Service Provider (SP).",
    scene: draw({
      green: ["user", "idp", "sp"],
      pkt: { id: "s0", host: "sp", from: "user", text: "SAML Response", tone: "done" },
      stack: [
        { label: "<Response>", tone: "base", height: 0.42 },
        { label: "<Assertion #id1: alice>", tone: "done", height: 0.56 },
        { label: "<Signature ref=#id1>", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Format: "XML 2.0", Subject: "alice@corp" }),
  },
  {
    title: "XML signatures reference nodes by ID",
    text: "Unlike JWTs that sign flat byte strings, XMLDSig embeds a Signature element with Reference URI=\"#id1\". The validator finds ID #id1 anywhere in the XML tree, hashes it, and verifies the RSA signature.",
    scene: draw({
      green: ["idp", "sp"],
      pkt: { id: "s1", host: "sp", from: "user", text: "ref=#id1", tone: "done" },
      stack: [
        { label: "Find ID=#id1", tone: "done", height: 0.48 },
        { label: "C14N + SHA-256", tone: "done", height: 0.48 },
        { label: "Verify IdP Sig", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Reference: "#id1", Lookup: "By ID attribute" }),
    lines: [0, 1],
  },
  {
    title: "The split: validator vs app parser",
    text: "A fatal gap opens when two parsers read the same XML differently: the crypto library verifies whichever node has ID=\"#id1\", while the login handler reads getElementsByTagName(\"Assertion\")[0].",
    callout: { kind: "watch-out", text: "XML Signature Wrapping (XSW) succeeds without forging any cryptographic signature." },
    scene: draw({
      pulse: ["sp"],
      stack: [
        { label: "Crypto: xpath(//*[@ID='id1'])", tone: "done", height: 0.56 },
        { label: "App: //Assertion[0]", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ "Crypto looks at": "#id1", "App looks at": "First Assertion" }),
  },
  {
    title: "XSW Step 1: Capture and wrap the signed node",
    text: "First, the attacker logs in normally as eve@corp to capture one genuinely signed Assertion (#id1). They move that signed element inside an <Extensions> wrapper or second Assertion slot.",
    scene: draw({
      pulse: ["attacker"],
      pkt: { id: "s3", host: "attacker", from: "idp", text: "Signed eve", tone: "base" },
      stack: [
        { label: "<Response>", tone: "base", height: 0.42 },
        { label: "<Extensions>", tone: "active", height: 0.48 },
        { label: "Signed <Assertion #id1: eve>", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "Genuine sig": "Preserved on #id1", Wrapper: "<Extensions>" }),
  },
  {
    title: "XSW Step 2: Inject an unsigned forged Assertion",
    text: "Next, the attacker inserts a brand-new, unsigned <Assertion ID=\"evil\"> claiming NameID=admin@corp right at the top of the Response, before the wrapped signed eve element.",
    scene: draw({
      pulse: ["attacker"],
      pkt: { id: "s4", host: "sp", from: "attacker", text: "Wrapped XML", tone: "active" },
      stack: [
        { label: "Forged <Assertion[0]: admin>", tone: "active", height: 0.64 },
        { label: "<Extensions>", tone: "base", height: 0.42 },
        { label: "Signed <Assertion #id1: eve>", tone: "done", height: 0.48 },
      ],
    }),
    counters: counters({ "Assertion[0]": "admin (UNSIGNED)", "Assertion #id1": "eve (SIGNED)" }),
  },
  {
    title: "Signed dummy passes, forged node logs in",
    text: "The SP validator resolves #id1 inside <Extensions>, checks the IdP signature on eve, and returns VALID! Then the app reads Assertion[0] and logs the attacker in as admin@corp.",
    scene: draw({
      red: ["sp"],
      pulse: ["sp"],
      pkt: { id: "s5", host: "sp", from: "attacker", text: "Admin login!", tone: "active" },
      stack: [
        { label: "Sig Check (#id1): VALID", tone: "done", height: 0.52 },
        { label: "App Reads [0]: admin", tone: "active", height: 0.64 },
        { label: "Session: admin@corp", tone: "active", height: 0.56 },
      ],
    }),
    counters: counters({ Validator: "VALID (eve)", "App Login": "admin@corp" }),
    lines: [0, 1],
  },
  {
    title: "Comment truncation tricks NameID parsers",
    text: "Another XML parser mismatch: an attacker registers admin@corp<!---->@evil.com. Signed canonical XML keeps the full string, but DOM parsers calling .firstChild.nodeValue stop at the comment and read admin@corp!",
    scene: draw({
      red: ["sp"],
      pkt: { id: "s6", host: "sp", from: "attacker", text: "NameID comment", tone: "active" },
      stack: [
        { label: "admin@corp", tone: "active", height: 0.56 },
        { label: "<!-- comment -->", tone: "muted", height: 0.35 },
        { label: "@evil.com", tone: "base", height: 0.42 },
      ],
    }),
    counters: counters({ Signed: "admin@corp@evil.com", "firstChild": "admin@corp" }),
  },
  {
    title: "Defense: XSD schema and exact node binding",
    text: "Validate every SAML XML payload against the strict SAML 2.0 XSD schema (which rejects unexpected wrappers and multiple Assertions), collapse text nodes, and read claims strictly from the verified DOM node.",
    callout: { kind: "idea", text: "Never re-query the XML document after verification; consume only the exact node the verifier returned." },
    scene: draw({
      green: ["sp", "idp"],
      pkt: { id: "s7", host: "sp", from: "attacker", text: "XSD Reject", lost: true },
      stack: [
        { label: "1. Strict SAML XSD", tone: "done", height: 0.56 },
        { label: "2. Reject >1 Assertion", tone: "done", height: 0.56 },
        { label: "3. Return Verified Node", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "XSW Blocked": "Yes", "Binding": "Verified node only" }),
    lines: [2, 3, 4, 5, 6],
  },
  {
    title: "The whole idea",
    text: "XML Signature Wrapping exploits a mismatch between the element checked by XMLDSig and the element read by login code. Enforce strict SAML XSD schemas and read claims only from the verified node.",
    scene: draw({
      green: ["user", "idp", "sp"],
      pkt: { id: "s8", host: "sp", from: "user", text: "Verified SSO", tone: "done" },
      stack: [
        { label: "Strict XSD", tone: "done", height: 0.56 },
        { label: "Single Assertion", tone: "done", height: 0.56 },
        { label: "Verified Subtree", tone: "done", height: 0.56 },
        { label: "Normalized Text", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ Protection: "XSD + Node binding" }),
  },
];

export const build: BuildSteps = (values) => {
  const mode = values.mode.trim().toLowerCase();
  const strict = values.strict.trim().toLowerCase();
  if (mode !== "none" && mode !== "wrap" && mode !== "comment") {
    return { error: "Attack mode must be none, wrap, or comment." };
  }
  if (strict !== "yes" && strict !== "no") {
    return { error: "Strict XSD + node binding must be yes or no." };
  }

  const isAttack = mode !== "none";
  const blocked = isAttack && strict === "yes";
  const pwned = isAttack && strict === "no";

  return {
    steps: [
      {
        title: mode === "none" ? "Clean signed SAML Response" : mode === "wrap" ? "Inject wrapped unsigned Assertion" : "Inject XML comment into NameID",
        text:
          mode === "none"
            ? "User sends a standard SAML Response with a single signed Assertion for alice@corp."
            : mode === "wrap"
              ? "Attacker puts an unsigned Assertion (admin@corp) first, and hides their genuine signed Assertion (#id1: eve) inside Extensions."
              : "Attacker submits a signed Assertion whose NameID contains an embedded XML comment: admin@corp<!---->@evil.com.",
        scene: draw({
          green: mode === "none" ? ["user", "idp"] : [],
          pulse: isAttack ? ["attacker"] : [],
          pkt: { id: "b1", host: "sp", from: isAttack ? "attacker" : "user", text: mode === "none" ? "alice" : mode, tone: isAttack ? "active" : "done" },
          stack:
            mode === "wrap"
              ? [
                  { label: "Unsigned [0]: admin", tone: "active", height: 0.62 },
                  { label: "Signed [#id1]: eve", tone: "done", height: 0.48 },
                ]
              : mode === "comment"
                ? [
                    { label: "admin@corp", tone: "active", height: 0.56 },
                    { label: "<!-- -->", tone: "muted", height: 0.35 },
                    { label: "@evil.com", tone: "base", height: 0.42 },
                  ]
                : [
                    { label: "Single <Assertion #id1>", tone: "done", height: 0.56 },
                    { label: "IdP Signature", tone: "done", height: 0.48 },
                  ],
        }),
        counters: counters({ Payload: mode, Defense: strict === "yes" ? "Strict" : "Naive" }),
        lines: strict === "yes" ? [2, 3] : [0],
      },
      {
        title: blocked ? "Schema and binding reject forgery" : "Signature check runs on XML tree",
        text: blocked
          ? "Strict XSD validation and single-node extraction immediately reject the malformed wrapper or comment split before login logic runs."
          : "XMLDSig resolves the referenced #id1 element and verifies the IdP's cryptographic signature—returning VALID.",
        scene: draw({
          green: blocked ? ["sp"] : ["idp"],
          pkt: { id: "b2", host: "sp", from: isAttack ? "attacker" : "user", text: blocked ? "XSD Reject" : "Sig VALID", tone: blocked ? "done" : "base", lost: blocked },
          stack: [
            { label: blocked ? "Strict Check: BLOCK" : "XMLDSig: VALID", tone: blocked ? "done" : "base", height: 0.56 },
          ],
        }),
        counters: counters({ "Verifier": blocked ? "REJECTED" : "VALID" }),
        lines: strict === "yes" ? [2, 3, 4] : [1],
      },
      {
        title: pwned ? "Parser trusts forged admin identity" : blocked ? "Attack blocked safely" : "Normal user logged in",
        text: pwned
          ? `Because the SP did not enforce XSD + verified-node binding, login code reads the ${mode === "wrap" ? "unsigned Assertion[0]" : "truncated firstChild text"} and logs the attacker in as admin@corp!`
          : blocked
            ? "No session is created. Strict XSD checks and reading claims strictly from the verified DOM node neutralize the parser split."
            : "The SP reads alice@corp directly from the verified Assertion and creates her SSO session.",
        scene: draw({
          red: pwned ? ["sp"] : [],
          green: pwned ? [] : ["sp", "idp"],
          pulse: pwned ? ["sp"] : [],
          pkt: { id: "b3", host: "sp", from: isAttack ? "attacker" : "user", text: pwned ? "admin PWN" : blocked ? "403 Deny" : "alice OK", tone: pwned ? "active" : "done", lost: blocked },
          stack: [
            { label: pwned ? "Logged in: admin!" : blocked ? "403 Blocked" : "Logged in: alice", tone: pwned ? "active" : "done", height: 0.6 },
          ],
        }),
        counters: counters({ Outcome: pwned ? "Admin takeover" : blocked ? "Blocked" : "Alice OK" }),
        lines: strict === "yes" ? [5, 6] : [1],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "saml-sso-and-xml-wrapping",
  title: "SAML SSO & XML Signature Wrapping",
  seoTitle: "SAML SSO & XML Signature Wrapping (XSW) Explained",
  description:
    "See how XML Signature Wrapping fools SAML Service Providers with a forged unsigned Assertion while a wrapped signed dummy passes, and how to stop it.",
  intro:
    "SAML 2.0 signs XML elements by ID reference rather than raw message bytes. When the signature validator checks one element while the login code reads another, XML Signature Wrapping lets attackers forge admin logins without breaking any cryptography.",
  code: [
    "doc = parseXml(samlResponse)",
    "verifiedNode = verifyXmlSigById(doc, idpCert)",
    "require validateAgainstSamlXsd(doc)",
    "require doc.assertions.length === 1",
    "require verifiedNode.isSameNode(doc.assertion)",
    "nameId = normalizeText(verifiedNode.subject)",
    "loginUser(nameId)",
  ],
  steps,
  input: [
    { name: "mode", label: "Attack mode (none, wrap, or comment)", value: "wrap" },
    { name: "strict", label: "Strict XSD + node binding (yes or no)", value: "no" },
  ],
  questions: [
    {
      after: "Signed dummy passes, forged node logs in",
      ask: "Why does an XML Signature Wrapping attack succeed even though the attacker does not have the IdP's signing key?",
      options: [
        "The attacker keeps a genuinely signed Assertion for the validator to verify, while placing an unsigned forged Assertion where the app reads the user",
        "XML signatures use symmetric keys shared with every user",
        "SAML strips signatures before reaching the Service Provider",
      ],
      answer: 0,
      why: "XMLDSig validates the wrapped legitimate element by its ID reference, while the application parser grabs the unverified first Assertion.",
    },
    {
      after: "Comment truncation tricks NameID parsers",
      ask: "What happens when an XML NameID contains admin@corp<!---->@evil.com and the SP reads .firstChild.nodeValue?",
      options: [
        "The signature verification fails automatically",
        "The DOM parser stops at the comment node and reads only admin@corp",
        "The browser strips the @evil.com suffix before sending",
      ],
      answer: 1,
      why: "XML comments split text into multiple DOM child nodes, so reading only the first child truncates the verified string.",
    },
    {
      after: "Defense: XSD schema and exact node binding",
      ask: "Which rule directly eliminates the validator-vs-parser split in SAML libraries?",
      options: [
        "Only extract user claims from the exact DOM node returned by the signature verifier, after strict XSD validation",
        "Switch from RSA-SHA256 to SHA-1 signatures",
        "Store the SAML Response inside a cookie",
      ],
      answer: 0,
      why: "Consuming the exact verified node after XSD schema validation ensures unsigned wrapped elements are never read.",
    },
  ],
  notes: [
    {
      title: "Why XMLDSig is vulnerable to wrapping",
      list: [
        "Signatures point to elements via ID attributes (Reference URI='#id1') rather than fixed byte offsets.",
        "Without strict schema checks, signed elements can be relocated into <Extensions> or sibling <Assertion> tags.",
        "Also enforce Recipient, Destination, InResponseTo, and NotOnOrAfter to prevent cross-SP or replay attacks.",
      ],
    },
    {
      title: "Eight classic XSW variants",
      paragraphs: [
        "Security researchers catalogued XSW1 through XSW8, differing in whether the signature wraps the Response or the Assertion and where the cloned signed element is hidden (Extensions, Object, sibling Assertion, or nested inside Signature). Strict XSD validation plus verified-node binding blocks all eight.",
      ],
    },
    {
      title: "Safe SAML implementation checklist",
      list: [
        "Validate XML against the official SAML 2.0 Core XSD schema before verification.",
        "Reject responses with duplicate IDs or multiple Assertions.",
        "Join adjacent text nodes and strip/reject comments inside NameID and AttributeValue elements.",
      ],
    },
  ],
  keywords: ["SAML", "SSO", "XML Signature Wrapping", "XSW", "Assertion", "XMLDSig", "NameID"],
  related: [
    { path: "/security/oidc-identity-tokens", why: "Compare XML-based SAML assertions with JSON-based OIDC id_tokens." },
    { path: "/security/xxe-xml-external-entities", why: "See other parser dangers when consuming untrusted XML documents." },
    { path: "/security/digital-signatures", why: "Learn how asymmetric signatures protect message integrity." },
  ],
};
