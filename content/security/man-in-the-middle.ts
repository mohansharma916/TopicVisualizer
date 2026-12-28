import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { publicPart } from "../networking/tls";
import { note, theatre } from "../security";

const MIDDLE = 13; // the attacker's secret

/** What everyone holds when both sides swap halves in the open, and when somebody in between swaps them for their own. */
export function exchange(ann: number, shop: number, middle = MIDDLE) {
  const half = { ann: publicPart(ann), shop: publicPart(shop), middle: publicPart(middle) };
  return {
    half,
    shared: publicPart(ann, half.shop),
    annKey: publicPart(ann, half.middle),
    shopKey: publicPart(shop, half.middle),
    /** The attacker works out both. */
    middleKeys: [publicPart(middle, half.ann), publicPart(middle, half.shop)],
  };
}

const draw = theatre(
  {
    ann: { piece: "phone", place: [-9, 4], name: "Ann" },
    router: { piece: "router", place: [0, 4], name: "café Wi-Fi" },
    shop: { piece: "server", place: [9, 4], name: "shop.example" },
    middle: { piece: "phone", place: [0, 13], name: "attacker", bad: true },
  },
  [
    ["ann", "router"],
    ["router", "shop"],
    ["router", "middle"],
  ],
);

type Party = "ann" | "shop" | "middle";
/** A key somebody has worked out, standing beside them. */
const key = (who: Party, value: number, tone: Tone = "done", id = `key-${who}`) => note(id, who === "ann" ? [-9, -1.6] : who === "shop" ? [9, -2.6] : id === "key-other" ? [4.4, 15] : [-4.4, 15], `key ${value}`, { tone });
const arrives = (id: string, host: Party, from: Party, text: string, tone?: Tone) => note(id, host === "ann" ? [-5.4, 5.2] : host === "shop" ? [5, 5.4] : [3.4, 11.6], text, { host, from, tone });

const [ANN, SHOP] = [6, 15];
const { half, shared, annKey, shopKey } = exchange(ANN, SHOP);
const twoKeys = [key("ann", annKey, "active"), key("shop", shopKey, "active"), key("middle", annKey, "active"), key("middle", shopKey, "active", "key-other")];

const steps: Step[] = [
  {
    title: "Everything passes through somebody",
    text: "Ann sits in a café and pays Ben 20. Her message goes through the café's Wi-Fi. If nothing protects it, whoever controls that Wi-Fi can read it, and also change it on the way.",
    scene: draw({ red: ["router"], props: [arrives("order", "shop", "ann", "pay Max 900", "active")] }),
    counters: counters({ "Ann sent": "pay Ben 20", "The shop got": "pay Max 900" }),
  },
  {
    title: "Then agree on a key first",
    text: `Both swap a number in the open, and mix what they got with a secret of their own. Ann sends ${half.ann}, the shop sends ${half.shop}. Both arrive at the same key: ${shared}. The lesson on TLS shows the calculation.`,
    scene: draw({ without: ["middle"], props: [arrives("half-shop", "ann", "shop", String(half.shop)), arrives("half-ann", "shop", "ann", String(half.ann)), key("ann", shared), key("shop", shared)] }),
    counters: counters({ "Ann's key": shared, "The shop's key": shared }),
    lines: [0, 1],
  },
  {
    title: "Reading along does not help",
    text: `The attacker sees ${half.ann} and ${half.shop} go by. With real numbers, hundreds of digits long, nobody can work out the key from that. So listening is not enough. They must do something else.`,
    scene: draw({ props: [note("seen", [3.6, 11.6], `${half.ann} and ${half.shop}`, { host: "middle", from: "router", tone: "active" }), key("ann", shared), key("shop", shared)] }),
  },
  {
    title: "Step in between",
    text: `The attacker keeps both numbers, and passes on their own instead: ${half.middle}. Ann believes that ${half.middle} comes from the shop. The shop believes that ${half.middle} comes from Ann. A number does not say who sent it.`,
    scene: draw({ red: ["router"], props: [arrives("false-ann", "ann", "middle", String(half.middle), "active"), arrives("false-shop", "shop", "middle", String(half.middle), "active")] }),
    lines: [0],
  },
  {
    title: "Two keys instead of one",
    text: `Now Ann shares key ${annKey} with the attacker, and the shop shares key ${shopKey} with the attacker. Both think that they are talking to each other, in private. In a way they are right: it is encrypted.`,
    callout: { kind: "watch-out", text: "Encrypted only means that nobody else can read it. It does not say who is at the other end." },
    scene: draw({ red: ["router"], props: twoKeys }),
    counters: counters({ "Ann's key": annKey, "The shop's key": shopKey }),
    lines: [1],
  },
  {
    title: "Open, change, close again",
    text: `The attacker opens Ann's message with key ${annKey}, reads it, changes it, and locks it again with key ${shopKey}. It fits perfectly at the shop. The answer goes back the same way. Nobody notices anything.`,
    scene: draw({ red: ["router"], props: [...twoKeys, arrives("order", "shop", "ann", "pay Max 900", "active")] }),
    counters: counters({ "Ann sent": "pay Ben 20", "The shop got": "pay Max 900" }),
  },
  {
    title: "The shop signs its number",
    text: `So the shop signs its half. An authority that Ann's browser already trusts has confirmed, in a certificate, which signature belongs to shop.example. The attacker can swap the ${half.shop}, but cannot sign the new number.`,
    callout: { kind: "idea", text: "First find out who it is. Then share a secret." },
    scene: draw({ green: ["shop"], props: [arrives("signed", "ann", "shop", `${half.shop} + signature`, "done"), key("ann", shared), key("shop", shared)] }),
    lines: [2, 3],
  },
  {
    title: "The browser stops",
    text: `If the attacker tries it now, the signature is missing or does not fit. The browser shows a warning over the whole page, and sends nothing. This is what that warning is for, so do not click it away.`,
    scene: draw({ red: ["router"], green: ["ann"], props: [arrives("false-ann", "ann", "middle", `${half.middle} + ?`, "active")] }),
    lines: [3, 4],
  },
  {
    title: "The one moment before",
    text: "Ann types shop.example without https. If her browser asks without encryption first, the attacker can answer that one request, and keep her on an open page. So the shop tells browsers: from now on, come only with HTTPS.",
    callout: { kind: "watch-out", text: "This rule is called HSTS. It counts from the second visit, unless the site is on the list built into browsers." },
    scene: draw({ red: ["router"], props: [note("first", [3.4, 11.6], "http, please", { host: "middle", from: "ann", tone: "active" })] }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Whoever controls the way can read, change and pretend. Encryption alone does not help, because you may share the key with the wrong person. A signature with a certificate proves who is there, and then the key is safe.",
    scene: draw({ without: ["middle"], green: ["ann", "shop"], props: [key("ann", shared), key("shop", shared)] }),
  },
];

/** The same attack on the learner's own secrets. */
export const build: BuildSteps = (values) => {
  const [ann, shop] = [readNumber(values.ann, "Ann's secret", 2, 21), readNumber(values.shop, "The shop's secret", 2, 21)];
  if (typeof ann === "string") return { error: ann };
  if (typeof shop === "string") return { error: shop };
  const own = exchange(ann, shop);
  return {
    steps: [
      {
        title: "Nobody in between",
        text: `Ann's secret is ${ann}, so she sends ${own.half.ann}. The shop's secret is ${shop}, so it sends ${own.half.shop}. Both work out the key ${own.shared}.`,
        scene: draw({ without: ["middle"], props: [arrives("half-shop", "ann", "shop", String(own.half.shop)), arrives("half-ann", "shop", "ann", String(own.half.ann)), key("ann", own.shared), key("shop", own.shared)] }),
        counters: counters({ "Ann's key": own.shared, "The shop's key": own.shared }),
        lines: [0, 1],
      },
      {
        title: "Somebody swaps the numbers",
        text: `The attacker's secret is ${MIDDLE}, so both sides get ${own.half.middle} instead of each other's number.`,
        scene: draw({ red: ["router"], props: [arrives("false-ann", "ann", "middle", String(own.half.middle), "active"), arrives("false-shop", "shop", "middle", String(own.half.middle), "active")] }),
        lines: [0],
      },
      {
        title: "The attacker has both keys",
        text: `Ann works out ${own.annKey}, and the shop ${own.shopKey}. The attacker works out both, from ${own.half.ann} and ${own.half.shop}. Whatever secrets you choose, this always works. Only a signature stops it.`,
        scene: draw({ red: ["router"], props: [key("ann", own.annKey, "active"), key("shop", own.shopKey, "active"), key("middle", own.middleKeys[0], "active"), key("middle", own.middleKeys[1], "active", "key-other")] }),
        counters: counters({ "Ann's key": own.annKey, "The shop's key": own.shopKey, "The attacker has": own.middleKeys.join(" and ") }),
        lines: [1],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "man-in-the-middle",
  title: "Man in the Middle",
  seoTitle: "Man-in-the-Middle Attack Explained, Step by Step",
  description:
    "Encrypted, and still read by a stranger: see how somebody in between swaps two keys, and how a certificate stops it. Try your own numbers.",
  intro:
    "In a man-in-the-middle attack, somebody on the way between you and a site pretends to each of you to be the other. Encryption alone does not stop this, because you may share the key with the attacker. A certificate does, because it proves who is at the other end.",
  code: [
    "swap one half each, in the open",
    "key = their half, mixed with your secret",
    "server: signs its half, sends a certificate",
    "browser: name, authority and signature right?",
    "  if not: stop and warn",
    "server: only come with HTTPS from now on",
  ],
  steps,
  input: [
    { name: "ann", label: "Ann's secret, 2 to 21", value: "4" },
    { name: "shop", label: "The shop's secret, 2 to 21", value: "9" },
  ],
  questions: [
    {
      after: "Reading along does not help",
      ask: "The attacker cannot work out the key from the two numbers. What else can they do in the middle?",
      options: ["Nothing at all", "Put in a number of their own", "Try all keys"],
      answer: 1,
      why: "Neither side can tell who a number comes from.",
    },
    {
      after: "Open, change, close again",
      ask: "What must Ann check before she uses the shop's number?",
      options: ["That the shop really sent it", "That it is large enough", "That nobody has seen it"],
      answer: 0,
      why: "Everybody may see it. But it must be the shop's own, and only a signature can prove that.",
    },
  ],
  notes: [
    {
      title: "Where somebody can stand in between",
      list: [
        "A Wi-Fi in a café, or a false one with the same name.",
        "A home router with an old password.",
        "The same local network, by claiming the router's address for themselves.",
        "A false DNS answer that leads to another server.",
        "Your own device, if somebody added an authority to it. Some companies do this on work laptops, to look for viruses.",
      ],
    },
    {
      title: "What to do",
      list: [
        "As a visitor: never click away a certificate warning, least of all in a public network.",
        "As the owner of a site: use HTTPS everywhere, and send the Strict-Transport-Security header.",
        "As a programmer: never switch off the certificate check, also not “just for testing”. Such lines stay.",
        "For SSH: the first time, compare the fingerprint of the server with one you got in another way.",
      ],
      code: [{ language: "HTTP", source: "Strict-Transport-Security: max-age=31536000; includeSubDomains" }],
    },
    {
      title: "Who watches the authorities?",
      paragraphs: [
        "Dozens of authorities can sign for any name. If one is careless, somebody gets a certificate for a site that is not theirs. So every new certificate must appear in public lists, called Certificate Transparency. Owners can look there for their own name.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "The numbers are a real key exchange, named after Diffie and Hellman, with the small numbers 5 and 23. They are the same as in our lesson on TLS. The tests work out all keys again, for every pair of secrets.",
      ],
    },
  ],
  keywords: ["mitm", "man in the middle", "diffie-hellman", "certificate", "https", "hsts", "wifi", "eavesdropping", "key exchange", "ssl stripping"],
  related: [
    { path: "/networking/tls", why: "The whole handshake, byte by byte, with the signature in it." },
    { path: "/security/digital-signatures", why: "Why the attacker cannot sign their own number." },
  ],
};
