import type { BuildSteps, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { machine, message, type Place } from "../machines";
import { connection, phoneToServer, story } from "../network";
import { tls } from "../packets";
import { recording } from "../tls-recording";

const [BASE, PRIME] = [5, 23];

/** The remainder of base × base × … (power times) divided by the prime. */
export function publicPart(secret: number, base = BASE) {
  let result = 1;
  for (let i = 0; i < secret; i++) result = (result * base) % PRIME;
  return result;
}

function run() {
  const { step, steps, exchange } = story(phoneToServer);
  const next = connection(443);
  const packet = (from: "phone" | "server", at: number, short: string, info: string, hex: string): Packet => ({
    from,
    to: from === "phone" ? "server" : "phone",
    at,
    short,
    info,
    layers: next(from, [tls(hex)]),
  });
  const [mine, theirs] = [6, 15];
  const [mineOut, theirsOut] = [publicPart(mine), publicPart(theirs)];
  const shared = publicPart(mine, theirsOut);

  step({
    title: "Everyone on the way can read along",
    text: "You sit in a café and want to pay. Your packets pass its Wi-Fi, your provider and many routers. With plain HTTP, each of them can read your card number, or change the page.",
    active: "router",
  });
  step(
    {
      title: "Hello, here is what I can do",
      text: "Your phone sends a list of ciphers it knows, a random number, and the name of the site. In the same packet it sends one half of a key exchange.",
      callout: { kind: "watch-out", text: "The site's name is readable here. The page you ask for later is not." },
      active: "server",
      field: "Site wanted",
      lines: [0],
    },
    packet("phone", 0, "hi", "Client hello, and half of a key", recording.clientHello),
  );
  step(
    {
      title: "The server picks and answers",
      text: "It chooses a cipher and sends its own half of the key exchange. Both halves crossed the café in the open. And yet nobody there can work out the key.",
      field: "Public half of the key",
      lines: [1],
    },
    packet("server", 29, "hi", "Server hello, and the other half", recording.serverHello),
  );
  step({
    title: "Two secrets, one key",
    text: `With small numbers: your phone thinks of ${mine} and sends ${BASE} to the power of ${mine}, divided by ${PRIME}, only the remainder: ${mineOut}. The server thinks of ${theirs} and sends ${theirsOut}. Each raises what it got to its own secret, and both get ${shared}.`,
    callout: { kind: "idea", text: "A listener sees 8 and 19. With real, huge numbers, going back takes far too long." },
    lines: [2],
    quiet: true,
    counters: counters({ "Phone sends": mineOut, "Server sends": theirsOut, "Both get": shared }),
  });
  step(
    {
      title: "Now prove who you are",
      text: "A key is no use if you share it with a thief. So the server sends its certificate, and signs the whole conversation. This is already encrypted: the café sees only noise.",
      field: "Encrypted data",
      lines: [3],
    },
    packet("server", 30, "ID", "Encrypted: certificate, signature", recording.proof),
  );
  step({
    title: "Your phone checks the certificate",
    text: "Is it for shop.example? Is it still valid? Is it signed by an authority your phone trusts? Did the signature fit this conversation? One no, and the browser stops with a warning.",
    callout: { kind: "watch-out", text: "The padlock means: private, and really this site. It does not mean that the site is honest." },
    active: "phone",
    quiet: true,
    lines: [4],
  });
  step(
    {
      title: "Finished, and the first request",
      text: "Your phone confirms that nobody changed anything on the way. Right behind it goes the real request. One round trip was enough to set all this up.",
      field: "Encrypted data",
      lines: [5, 6],
      counters: counters({ "Round trips for TLS": 1 }),
    },
    packet("phone", 58, "ok", "Encrypted: finished", recording.finished),
    packet("phone", 58, "GET", "Encrypted: the request", recording.request),
  );
  step(
    {
      title: "The page comes back, locked",
      text: "Somewhere in these bytes is a page with the price of a blue cup. Only your phone can read it. If one bit is changed on the way, the seal at the end no longer fits, and it is thrown away.",
      field: "Encrypted data",
      lines: [6],
    },
    packet("server", 90, "page", "Encrypted: the page", recording.answer),
  );
  step({
    title: "What the café still knows",
    text: "It sees the addresses, the site's name, how many bytes were sent, and when. It does not see which page, what you typed, or what came back.",
    field: "To address",
    active: "router",
    quiet: true,
  });
  step({
    title: "The whole idea",
    text: "Swap two halves in the open, and each side makes the same key. The server proves who it is with a certificate. From then on, everything is encrypted and sealed. HTTPS is HTTP inside this.",
    quiet: true,
  });
  return { steps, exchange };
}

/** The key exchange alone, with the learner's numbers. */
export const build: BuildSteps = (values) => {
  const [mine, theirs] = [readNumber(values.phone, "The phone's secret", 2, 21), readNumber(values.server, "The server's secret", 2, 21)];
  if (typeof mine === "string") return { error: mine };
  if (typeof theirs === "string") return { error: theirs };
  const [mineOut, theirsOut] = [publicPart(mine), publicPart(theirs)];
  const [phoneKey, serverKey] = [publicPart(mine, theirsOut), publicPart(theirs, mineOut)];
  const draw = (messages: Entity[] = [], done = false) => ({
    entities: [
      ...phoneToServer.hosts.flatMap(({ id, name, piece, place }) => machine(piece, id, place, name, { tone: done && id !== "router" ? "done" : undefined })),
      ...phoneToServer.lines.map(([a, b]) => line(a, b)),
      ...messages,
    ],
  });
  const place = (id: string): Place => phoneToServer.hosts.find((host) => host.id === id)!.place;
  const near = (id: string, side: number): Place => [place(id)[0] + side * 2.5, place(id)[1] + 0.4];
  const power = (base: number, secret: number, result: number) => `${base} to the power of ${secret}, divided by ${PRIME}, leaves ${result}`;
  const steps: Step[] = [
    { title: "Two secrets that never travel", text: `The phone's secret is ${mine}, and the server's is ${theirs}. Everybody may know the rules: use the numbers ${BASE} and ${PRIME}.`, scene: draw(), counters: counters({ "Phone's secret": mine, "Server's secret": theirs }) },
    {
      title: "The phone sends its half",
      text: `${power(BASE, mine, mineOut)}. Only ${mineOut} is sent.`,
      scene: draw([message("mine", "server", near("server", -1), { text: String(mineOut), from: "phone" })]),
      lines: [0],
      counters: counters({ "Seen on the way": mineOut }),
    },
    {
      title: "The server sends its half",
      text: `${power(BASE, theirs, theirsOut)}. Only ${theirsOut} is sent.`,
      scene: draw([message("theirs", "phone", near("phone", 1), { text: String(theirsOut), from: "server" })]),
      lines: [1],
      counters: counters({ "Seen on the way": `${mineOut} and ${theirsOut}` }),
    },
    {
      title: `Both get ${phoneKey}`,
      text: `On the phone: ${power(theirsOut, mine, phoneKey)}. On the server: ${power(mineOut, theirs, serverKey)}. The same number, and it was never sent.`,
      callout: { kind: "watch-out", text: `With ${PRIME}, a listener just tries all secrets. Real keys have more possibilities than anyone could ever try.` },
      scene: draw([], true),
      lines: [2],
      counters: counters({ "Phone's key": phoneKey, "Server's key": serverKey }),
    },
  ];
  return { steps };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "tls",
  title: "TLS and HTTPS",
  seoTitle: "How HTTPS Works: The TLS 1.3 Handshake, Step by Step",
  description:
    "Follow a real recorded TLS 1.3 handshake: hello, key exchange, certificate and encrypted data. See what people on the way can read, byte by byte.",
  intro:
    "TLS puts HTTP in an envelope that only you and the site can open. The two sides make a shared key in the open, the server proves who it is with a certificate, and everything after that is encrypted. It takes one round trip.",
  code: [
    "phone: ciphers I know, my half of the key",
    "server: cipher chosen, my half of the key",
    "both: make the same key from the halves",
    "server: certificate and signature, encrypted",
    "phone: check name, dates, issuer, signature",
    "phone: finished",
    "both: send data, encrypted and sealed",
  ],
  ...run(),
  input: [
    { name: "phone", label: "The phone's secret", value: "6" },
    { name: "server", label: "Server's secret", value: "15" },
  ],
  questions: [
    {
      after: "Hello, here is what I can do",
      ask: "The server sends its half back, also in the open. Can the café make the key now?",
      options: ["Yes, it has seen both halves", "No, each side also keeps a secret"],
      answer: 1,
      why: "To make the key you need one of the two secrets, and those are never sent.",
    },
    {
      after: "Two secrets, one key",
      ask: "You share a key that nobody else has. What is still missing?",
      options: ["Proof that this is the right server", "A longer key", "Nothing"],
      answer: 0,
      why: "You might be sharing the key with a thief who pretends to be the shop.",
    },
  ],
  notes: [
    {
      title: "Where trust comes from",
      paragraphs: [
        "Your phone or browser comes with a list of about a hundred certificate authorities. One of them checks that a person controls shop.example, and signs a certificate for it. Your phone knows the authority, so it can check the signature without asking anyone.",
      ],
    },
    {
      title: "Words you will meet",
      list: [
        "X25519: the usual way to make the shared key today, on an elliptic curve. The idea is the same as with the small numbers.",
        "AES-GCM and ChaCha20-Poly1305: ciphers that encrypt and seal in one go.",
        "Forward secrecy: the halves are new for every visit. If the server's key is stolen later, old recordings stay locked.",
        "SNI: the site's name in the first packet. A newer addition, ECH, hides that as well.",
        "SSL: the old name. Its versions are all unsafe and no longer used.",
      ],
    },
    {
      title: "TLS 1.2 and TLS 1.3",
      paragraphs: [
        "TLS 1.2 needs two round trips and sends the certificate in the open. TLS 1.3, from 2018, needs one, encrypts the certificate, and dropped old ciphers that had been broken. Someone who visited before can even send data in the very first packet, though that data could be sent again by an attacker.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Letting a certificate run out. Renew it automatically.",
        "Clicking through a certificate warning. It may be a mistake by the site, or someone in between.",
        "Turning off certificate checks in a program “just for testing”, and forgetting it.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "The TLS bytes are one real handshake, recorded between two programs on one computer with a certificate made for it. The TCP and IPv4 headers around them were added, with the addresses of this example. Most browsers today also send a second kind of key that is meant to resist quantum computers, which makes the first packet much larger.",
      ],
    },
  ],
  keywords: ["https", "ssl", "tls handshake", "certificate", "encryption", "diffie hellman", "key exchange", "x25519", "padlock", "sni", "security"],
  related: [
    { path: "/networking/http", why: "The messages that travel inside the encrypted connection." },
    { path: "/system-design/how-a-request-travels", why: "Where this handshake fits in when you open a page, and how long it takes." },
    { path: "/security/man-in-the-middle", why: "What happens when somebody swaps the two halves." },
    { path: "/security/public-key-encryption", why: "How two keys can keep a secret, with numbers you can check by hand." },
  ],
};
