import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, ringStack, theatre } from "../security";

const draw = theatre(
  {
    root: { piece: "server", place: [-9, 2], name: "Root CA (offline)" },
    inter: { piece: "server", place: [-2, 2], name: "Intermediate CA" },
    leaf: { piece: "server", place: [5, 2], name: "shop.example" },
    browser: { piece: "phone", place: [12, 2], name: "your browser" },
    attacker: { piece: "phone", place: [-4, 7], name: "attacker", bad: true },
  },
  [
    ["root", "inter"],
    ["inter", "leaf"],
    ["leaf", "browser"],
    ["attacker", "browser"],
  ],
);

type Ring = { label: string; tone?: Tone; pulse?: boolean };
const chain = (rings: Ring[]): Entity[] => ringStack("x509-chain", [-5.5, 11.5], rings);
const pkt = (id: string, host: "inter" | "leaf" | "browser", from: "root" | "inter" | "leaf" | "attacker", text: string, tone?: Tone) => {
  const places = { inter: [-3, 3.2], leaf: [4, 3.2], browser: [10.5, 3.2] } as const;
  return note(id, [...places[host]], text, { host, from, tone });
};

const steps: Step[] = [
  {
    title: "Public keys need a trusted owner",
    text: "A server hands your browser a public key and claims to be shop.example. Anyone on the network could swap that key for their own unless an authority your browser already trusts vouches for who owns it.",
    scene: draw({
      red: ["attacker"],
      pulse: ["attacker"],
      props: [
        pkt("rogue-key", "browser", "attacker", "key: shop.example?", "active"),
        ...chain([{ label: "Leaf: shop.example?", tone: "active", pulse: true }]),
      ],
    }),
    counters: counters({ Trust: "Unverified", Risk: "MitM key swap" }),
  },
  {
    title: "Inside an X.509 certificate",
    text: "An X.509 certificate binds a domain list (SAN), a public key, validity dates, and constraints like BasicConstraints (CA=true or false), all hashed and signed by an issuer.",
    scene: draw({
      without: ["attacker"],
      green: ["leaf"],
      props: [
        ...chain([
          { label: "SAN: shop.example", tone: "done" },
          { label: "PubKey: EC P-256" },
          { label: "CA=false" },
          { label: "Issuer Sig", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ SubjectAltName: "shop.example", BasicConstraints: "CA=false" }),
    lines: [0],
  },
  {
    title: "Root CA: the offline trust anchor",
    text: "Your OS and browser ship roughly 150 pre-installed Root CA certificates. Root private keys stay offline inside hardware security modules (HSMs) and sign only Intermediate CAs, never website leaf certs directly.",
    callout: { kind: "idea", text: "Root CAs are self-signed trust anchors: browsers trust them because they sit in the local root store." },
    scene: draw({
      without: ["attacker"],
      green: ["root"],
      props: [...chain([{ label: "Root CA (Trust Store)", tone: "done" }])],
    }),
    counters: counters({ "Root location": "Offline HSM", "In OS store": "Yes" }),
    lines: [1],
  },
  {
    title: "Intermediate CA: isolating blast radius",
    text: "The Root CA signs an Intermediate CA certificate with CA=true. Day-to-day issuance happens here online. If an Intermediate is ever breached, browsers revoke it without rebuilding every device's root store.",
    scene: draw({
      without: ["attacker"],
      green: ["root", "inter"],
      tunnels: [["root", "inter"]],
      props: [
        pkt("inter-cert", "inter", "root", "CA=true, Root Sig", "done"),
        ...chain([
          { label: "Root CA", tone: "done" },
          { label: "Intermediate (CA=true)", tone: "done" },
        ]),
      ],
    }),
    lines: [1, 2],
  },
  {
    title: "Leaf cert signed by the Intermediate",
    text: "shop.example generates a keypair and sends a CSR. After proving domain control (e.g., via ACME), the Intermediate signs the leaf cert with CA=false and KeyUsage=DigitalSignature.",
    scene: draw({
      without: ["attacker"],
      green: ["inter", "leaf"],
      tunnels: [["inter", "leaf"]],
      props: [
        pkt("leaf-cert", "leaf", "inter", "Leaf + Inter Sig", "done"),
        ...chain([
          { label: "Root CA", tone: "done" },
          { label: "Intermediate CA", tone: "done" },
          { label: "Leaf: shop.example", tone: "done" },
        ]),
      ],
    }),
    lines: [2],
  },
  {
    title: "Walking the chain back to the Root",
    text: "In TLS, the server sends [Leaf, Intermediate]. Your browser checks the Leaf signature using the Intermediate's key, then the Intermediate signature using the Root CA key from its local trust store.",
    scene: draw({
      without: ["attacker"],
      green: ["root", "inter", "leaf", "browser"],
      tunnels: [
        ["root", "inter"],
        ["inter", "leaf"],
        ["leaf", "browser"],
      ],
      props: [
        pkt("chain-pkt", "browser", "leaf", "Leaf + Inter", "done"),
        ...chain([
          { label: "Root (Stored)", tone: "done" },
          { label: "Inter (Verified)", tone: "done" },
          { label: "Leaf (Verified)", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Chain links": "3 valid", Anchor: "Local Root CA" }),
    lines: [3, 4],
  },
  {
    title: "Exploit: missing BasicConstraints check",
    text: "An attacker buys a real leaf cert for evil.com and signs a fake cert for shop.example with it. If a buggy verifier skips checking CA=true on every signer in the chain, it accepts the forgery!",
    callout: { kind: "watch-out", text: "Every signing cert in the chain must have BasicConstraints CA=true and respect PathLen." },
    scene: draw({
      red: ["attacker"],
      pulse: ["attacker"],
      props: [
        pkt("forged", "browser", "attacker", "Fake shop.example", "active"),
        ...chain([
          { label: "Root CA", tone: "done" },
          { label: "Intermediate", tone: "done" },
          { label: "evil.com (CA=false!)", tone: "active", pulse: true },
          { label: "Fake shop.example", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "Signer CA flag": "false!", Verdict: "Must reject" }),
    lines: [5],
  },
  {
    title: "SAN matching and clock validation",
    text: "Browsers ignore legacy Common Name (CN) and match only SubjectAlternativeName (SAN). Wildcards like *.example cover one label (api.example), never nested subdomains (a.b.example), and expired certs fail immediately.",
    scene: draw({
      green: ["browser"],
      pulse: ["attacker"],
      props: [
        pkt("cn-trick", "browser", "attacker", "CN=shop, SAN=evil", "active"),
        ...chain([
          { label: "Root CA", tone: "done" },
          { label: "Intermediate", tone: "done" },
          { label: "SAN != host", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Expected: "shop.example", SAN: "evil.com (reject)" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Trust flows from offline Root CAs in your local store, through CA=true Intermediates, to CA=false Leaf certs. Verifiers check every signature, CA constraint, expiry window, and SAN before trusting a key.",
    scene: draw({
      without: ["attacker"],
      green: ["root", "inter", "leaf", "browser"],
      tunnels: [
        ["root", "inter"],
        ["inter", "leaf"],
        ["leaf", "browser"],
      ],
      props: [
        ...chain([
          { label: "Root CA (Trust Store)", tone: "done" },
          { label: "Intermediate (CA=true)", tone: "done" },
          { label: "Leaf (SAN Match)", tone: "done" },
        ]),
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const host = values.host.trim().toLowerCase();
  const san = values.san.trim().toLowerCase();
  const caFlag = values.caFlag.trim().toLowerCase();
  if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) {
    return { error: "Enter a valid target hostname like shop.example." };
  }
  if (!san || !/^(\*\.)?[a-z0-9.-]+\.[a-z]{2,}$/.test(san)) {
    return { error: "Enter a certificate SAN like shop.example or *.example." };
  }
  if (caFlag !== "true" && caFlag !== "false") {
    return { error: "Intermediate CA=true must be true or false." };
  }
  const sanMatch =
    san === host ||
    (san.startsWith("*.") &&
      host.endsWith(san.slice(1)) &&
      !host.slice(0, host.length - san.slice(1).length).includes("."));
  const caValid = caFlag === "true";
  const trusted = sanMatch && caValid;

  return {
    steps: [
      {
        title: sanMatch ? "Step 1: Leaf SAN matches target host" : "Step 1: Leaf SAN mismatch",
        text: sanMatch
          ? `Leaf SAN "${san}" matches "${host}" cleanly. Now the browser checks the signature using the Intermediate CA.`
          : `Browser wanted "${host}", but Leaf SAN is "${san}". Wildcards only match a single label, so verification fails.`,
        scene: draw({
          without: ["attacker"],
          green: sanMatch ? ["leaf", "browser"] : [],
          red: sanMatch ? [] : ["leaf"],
          props: [
            pkt("own-leaf", "browser", "leaf", `SAN: ${san}`, sanMatch ? "done" : "active"),
            ...chain([{ label: `Leaf: ${san}`, tone: sanMatch ? "done" : "active" }]),
          ],
        }),
        counters: counters({ Target: host, SAN: san, Match: sanMatch ? "Yes" : "No" }),
        lines: [3, 6],
      },
      {
        title: caValid ? "Step 2: Intermediate CA=true valid" : "Step 2: Signer lacks CA=true",
        text: caValid
          ? "The Intermediate cert carries BasicConstraints CA=true and a valid signature from the Root CA."
          : "BasicConstraints is CA=false on the signing cert. Treating a leaf cert as a CA is a critical bypass, so the browser aborts.",
        scene: draw({
          without: ["attacker"],
          green: caValid ? ["inter", "leaf", "browser"] : [],
          red: caValid ? [] : ["inter"],
          props: [
            ...chain([
              { label: `Inter (CA=${caFlag})`, tone: caValid ? "done" : "active", ...(caValid ? {} : { pulse: true }) },
              { label: `Leaf: ${san}`, tone: sanMatch ? "done" : "active" },
            ]),
          ],
        }),
        counters: counters({ "CA constraint": caFlag, "Chain check": caValid ? "Pass" : "Fail" }),
        lines: [4, 5],
      },
      {
        title: trusted ? "Step 3: Anchored in Root CA store" : "Step 3: Connection rejected",
        text: trusted
          ? `Root CA in the local trust store validates the Intermediate. Your browser trusts the public key for ${host}.`
          : `Chain verification failed (${!sanMatch ? "SAN mismatch" : "CA=false signer"}). The browser blocks the TLS connection.`,
        scene: draw({
          without: ["attacker"],
          green: trusted ? ["root", "inter", "leaf", "browser"] : ["browser"],
          red: trusted ? [] : ["leaf"],
          tunnels: trusted ? [["root", "inter"], ["inter", "leaf"], ["leaf", "browser"]] : [],
          props: [
            ...chain([
              { label: "Root CA", tone: "done" },
              { label: `Inter (CA=${caFlag})`, tone: caValid ? "done" : "active" },
              { label: `Leaf: ${san}`, tone: trusted ? "done" : "active" },
            ]),
          ],
        }),
        counters: counters({ Result: trusted ? "Trusted" : "Blocked" }),
        lines: [4, 5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "x509-certificates-and-ca",
  title: "X.509 Certs & CA Trust Chains",
  seoTitle: "X.509 Certificates & CA Trust Chains Explained",
  description:
    "Follow how Root CAs, Intermediate CAs, and Leaf certs prove a server's public key, and see how missing CA=true or SAN checks break trust.",
  intro:
    "An X.509 certificate binds a domain name to a public key with a digital signature. Browsers verify a chain from the site's Leaf certificate through an Intermediate CA back to a Root CA pre-installed in the device trust store.",
  code: [
    "cert = { san, pubkey, dates, caFlag, sig }",
    "rootCA: offline HSM signs intermediate",
    "interCA: CA=true, signs leaf cert (CA=false)",
    "verifyChain(leaf, inter, rootStore):",
    "  check sig(leaf, inter) && sig(inter, root)",
    "  require caFlag == true on every signer",
    "  require host in leaf.san && now in dates",
  ],
  steps,
  input: [
    { name: "host", label: "Target hostname", value: "api.shop.example" },
    { name: "san", label: "Leaf SAN entry", value: "*.shop.example" },
    { name: "caFlag", label: "Intermediate CA=true (true/false)", value: "true" },
  ],
  questions: [
    {
      after: "Intermediate CA: isolating blast radius",
      ask: "Why don't Root CAs sign website Leaf certificates directly?",
      options: [
        "Root keys stay offline; an Intermediate limits breach blast radius",
        "Root keys cannot sign SHA-256 hashes",
        "Browsers only accept chains with at least five certs",
      ],
      answer: 0,
      why: "Keeping Root CAs offline protects the trust store; compromised Intermediates can be revoked without replacing OS roots.",
    },
    {
      after: "Exploit: missing BasicConstraints check",
      ask: "A leaf cert for evil.com signs a cert for shop.example. What stops this forgery?",
      options: [
        "Checking that every signing cert has BasicConstraints CA=true",
        "Using a shorter RSA key on the server",
        "Reading the Common Name instead of SAN",
      ],
      answer: 0,
      why: "Leaf certs carry CA=false; any verifier enforcing BasicConstraints rejects signatures created by non-CA certificates.",
    },
  ],
  notes: [
    {
      title: "Key X.509 fields to inspect",
      list: [
        "SubjectAlternativeName (SAN): authoritative list of DNS names and IPs (CN is deprecated).",
        "BasicConstraints: CA=true/false and optional pathlen limiting intermediate depth.",
        "KeyUsage / ExtendedKeyUsage: restricts keys to serverAuth, clientAuth, or codeSigning.",
        "Validity (NotBefore / NotAfter): maximum leaf lifetime is moving toward 47–90 days.",
      ],
    },
    {
      title: "Inspecting a live chain with OpenSSL",
      paragraphs: ["You can dump the full certificate chain returned by any HTTPS server and confirm which Root CA anchors it."],
      code: [
        {
          language: "Shell",
          source: `openssl s_client -connect shop.example:443 -showcerts\nopenssl x509 -in leaf.pem -noout -text | grep -A2 "Subject Alternative Name"`,
        },
      ],
    },
    {
      title: "Common deployment pitfalls",
      list: [
        "Omitting the Intermediate certificate from server config, causing mobile or API clients to fail.",
        "Disabling TLS verification (insecure / rejectUnauthorized: false) in staging code that ships to production.",
        "Expecting a wildcard *.example to match deep subdomains like a.b.example.",
      ],
    },
  ],
  keywords: ["x509", "certificate authority", "trust chain", "root ca", "intermediate ca", "san", "basic constraints", "pki"],
  related: [
    { path: "/security/digital-signatures", why: "How private keys sign and public keys verify each link." },
    { path: "/security/certificate-revocation-ocsp", why: "What happens when a trusted key is stolen before expiry." },
    { path: "/networking/tls", why: "Where the server presents this chain during the handshake." },
  ],
};
