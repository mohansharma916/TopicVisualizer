import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { note, theatre } from "../security";

export const N = 33; // 3 × 11
export const OPEN = 3;
export const SECRET = 7;

/** number × number × … (power times), and of that only the remainder when divided by N. */
export function powerMod(number: number, power: number) {
  let result = 1;
  for (let i = 0; i < power; i++) result = (result * number) % N;
  return result;
}

const draw = theatre(
  {
    ann: { piece: "phone", place: [-8, 4], name: "Ann" },
    router: { piece: "router", place: [0, 4], name: "café Wi-Fi" },
    ben: { piece: "phone", place: [8, 4], name: "Ben" },
    thief: { piece: "phone", place: [0, 12.6], name: "thief", bad: true },
  },
  [
    ["ann", "router"],
    ["router", "ben"],
    ["thief", "router"],
  ],
);

const benPublic = note("open", [6.6, -1.6], "public 3");
const benPrivate = note("private", [10.6, -1.4], "private 7", { tone: "done" });
const annHas = note("open-ann", [-8, -1.6], "public 3", { host: "ann", from: "ben" });
const thiefHas = note("open-thief", [3.6, 13.4], "public 3", { host: "thief", from: "ben" });
const keys = [benPublic, benPrivate, annHas, thiefHas];

const MESSAGE = 4;
const LOCKED = powerMod(MESSAGE, OPEN);
const cubed = (m: number) => `${m} × ${m} × ${m} = ${m ** OPEN}`;

const steps: Step[] = [
  {
    title: "A secret for somebody you never met",
    text: "Ann wants to send Ben the number 4, and nobody else may know it. But everything she sends passes through other people's machines, and a thief in the café reads along.",
    scene: draw({ props: [note("plain", [2.4, 5.2], "4", { host: "router", from: "ann", tone: "active" })] }),
  },
  {
    title: "One key for both is a problem",
    text: "They could lock the message with a key that both have. This is quick and safe. But how does Ben get the key? If Ann sends it to him, the thief gets it as well.",
    callout: { kind: "watch-out", text: "One key for locking and opening is called symmetric encryption, for example AES." },
    scene: draw({ props: [note("shared", [5.2, 5.4], "key", { host: "ben", from: "ann" }), note("shared-copy", [2.8, 13.4], "key", { host: "thief", from: "ann", tone: "active" })] }),
  },
  {
    title: "Ben makes two keys",
    text: `They belong together: what one locks, only the other opens. Ben's public key is ${OPEN}, his private key is ${SECRET}, and both work with the number ${N}. Real keys are hundreds of digits long.`,
    scene: draw({ props: [benPublic, benPrivate] }),
    counters: counters({ "Public key": `${OPEN} and ${N}`, "Private key": `${SECRET} and ${N}` }),
    lines: [0],
  },
  {
    title: "The public key is for everyone",
    text: "Ben sends his public key to Ann, in the open. The thief gets a copy too, and that does no harm. The private key never leaves Ben's phone.",
    callout: { kind: "idea", text: "Think of open padlocks that Ben hands out. Anyone can snap one shut. Only he can open it." },
    scene: draw({ props: keys }),
    lines: [1],
  },
  {
    title: "Ann locks the message",
    text: `She multiplies 4 by itself three times, because the public key is ${OPEN}: ${cubed(MESSAGE)}. Then she divides by ${N} and keeps only the remainder: ${LOCKED}. That is what she sends.`,
    scene: draw({ props: [...keys, note("locked", [-5, 5.4], String(LOCKED), { host: "ann" })] }),
    counters: counters({ Message: MESSAGE, Locked: LOCKED }),
    lines: [2],
  },
  {
    title: "The thief sees 31",
    text: `And the thief knows the public key: ${OPEN} and ${N}. But it only locks. To go back, you need the ${SECRET}. Locking 31 again with ${OPEN} gives ${powerMod(LOCKED, OPEN)}, which is no help.`,
    scene: draw({ props: [...keys, note("locked", [2.4, 5.2], String(LOCKED), { host: "router" }), note("copy", [-2.6, 13.4], String(LOCKED), { host: "thief", from: "router", tone: "active" })] }),
    counters: counters({ "The thief has": `${LOCKED}, ${OPEN}, ${N}` }),
  },
  {
    title: "Ben opens it",
    text: `Ben multiplies ${LOCKED} by itself ${SECRET} times, divides by ${N} and keeps the remainder: ${powerMod(LOCKED, SECRET)}. That is Ann's message. Both used the same kind of calculation, with different keys.`,
    scene: draw({ props: [...keys, note("locked", [5.2, 5.4], String(powerMod(LOCKED, SECRET)), { host: "ben", tone: "done" })] }),
    counters: counters({ Locked: LOCKED, Opened: powerMod(LOCKED, SECRET) }),
    lines: [3],
  },
  {
    title: "Why can't the thief find the 7?",
    text: `Whoever knows that ${N} is 3 × 11 can work it out. But a real key has 617 digits, and nobody knows a quick way to find the two numbers it was made from.`,
    callout: { kind: "watch-out", text: "Large quantum computers could do it one day, so new methods are being introduced." },
    scene: draw({ props: keys }),
    counters: counters({ Here: "2 digits", "In real life": "617 digits" }),
  },
  {
    title: "It is slow, so use it once",
    text: "Calculating with such huge numbers takes long. So Ann does not lock a whole film this way. She locks a small random key, sends that, and both then use quick encryption with one key.",
    callout: { kind: "idea", text: "Public keys solve the start. The one shared key does the work." },
    scene: draw({ props: [...keys, note("session", [5.2, 5.4], "key", { host: "ben", from: "ann", tone: "done" })] }),
  },
  {
    title: "But is it really Ben's key?",
    text: "A thief who controls the Wi-Fi could swap Ben's public key for their own on the way. Ann would lock her message for the thief, and never notice. This is called a man in the middle.",
    callout: { kind: "watch-out", text: "So somebody trusted must confirm whose key it is. On the web, certificates do that." },
    scene: draw({ props: [benPublic, benPrivate, note("false", [-8, -1.6], "public 5", { host: "ann", from: "thief", tone: "active" })] }),
  },
  {
    title: "The whole idea",
    text: "Two keys belong together. Everyone may have the public one, which locks. Only you have the private one, which opens. So strangers can send you secrets without meeting you first.",
    scene: draw({ without: ["thief"], props: [benPublic, benPrivate, annHas] }),
  },
];

/** The same calculation with the learner's message. */
export const build: BuildSteps = (values) => {
  const message = readNumber(values.message, "Your message", 2, N - 1);
  if (typeof message === "string") return { error: message };
  const locked = powerMod(message, OPEN);
  const opened = powerMod(locked, SECRET);
  return {
    steps: [
      {
        title: `Lock the ${message}`,
        text: `Ann takes the public key ${OPEN} and calculates ${cubed(message)}. Divided by ${N}, ${locked} is left over.${locked === message ? " Here the result happens to be the message itself. With such small numbers this can happen." : ""}`,
        scene: draw({ props: [...keys, note("locked", [-5, 5.4], String(locked), { host: "ann" })] }),
        counters: counters({ Message: message, Locked: locked }),
        lines: [2],
      },
      {
        title: "On the way",
        text: `Everybody in the café can see ${locked}, ${OPEN} and ${N}.`,
        scene: draw({ props: [...keys, note("locked", [2.4, 5.2], String(locked), { host: "router" })] }),
        counters: counters({ "The thief has": `${locked}, ${OPEN}, ${N}` }),
      },
      {
        title: `Ben gets ${opened}`,
        text: `Ben takes his private key ${SECRET}: ${locked} multiplied by itself ${SECRET} times, divided by ${N}, leaves ${opened}. That is your message.`,
        scene: draw({ props: [...keys, note("locked", [5.2, 5.4], String(opened), { host: "ben", tone: "done" })] }),
        counters: counters({ Locked: locked, Opened: opened }),
        lines: [3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "public-key-encryption",
  title: "Public-Key Encryption",
  seoTitle: "Public-Key Encryption (RSA) With Small Numbers",
  description:
    "How can you send a secret to a stranger while others listen? Lock a number with a public key, open it with a private one, and check it by hand.",
  intro:
    "Public-key encryption uses two keys that belong together. Everyone may know the public key, which locks a message. Only the private key opens it, and its owner never sends it to anyone.",
  code: [
    "Ben: make a public key 3, a private key 7, n 33",
    "Ben: tell everyone 3 and 33, keep 7 secret",
    "Ann: locked = message to the power 3, mod 33",
    "Ben: message = locked to the power 7, mod 33",
  ],
  steps,
  input: [{ name: "message", label: "Your message, a number from 2 to 32", value: "9" }],
  questions: [
    {
      after: "One key for both is a problem",
      ask: "Which key could Ben send through the café without any harm?",
      options: ["One that only locks", "One that locks and opens", "None at all"],
      answer: 0,
      why: "If a thief gets a key that cannot open anything, nothing is lost.",
    },
    {
      after: "It is slow, so use it once",
      ask: "Ann gets a public key over the café's Wi-Fi. What can she not be sure of?",
      options: ["That it locks", "That it is Ben's", "That the thief has seen it"],
      answer: 1,
      why: "A key is just a number. It does not say who it belongs to.",
    },
  ],
  notes: [
    {
      title: "Where the numbers come from",
      paragraphs: [
        "This is RSA, named after Rivest, Shamir and Adleman. Ben picks two prime numbers, 3 and 11, and multiplies them: 33. Then he takes one less than each, 2 and 10, and multiplies those: 20.",
        "His two keys must give 1 when multiplied and divided by 20, looking only at the remainder. 3 × 7 is 21, and 1 is left over. To find the 7, you need the 20, and for that you need the 3 and the 11.",
      ],
      code: [
        {
          language: "Python",
          source: `p, q = 3, 11
n = p * q
public = 3
private = pow(public, -1, (p - 1) * (q - 1))

locked = pow(4, public, n)
opened = pow(locked, private, n)
print(private, locked, opened)  # 7 31 4`,
        },
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using the plain calculation from this lesson for real data. Real programs add random padding first, or the same message always looks the same.",
        "Writing encryption yourself. Use a library that experts have checked.",
        "Trusting a key because it arrived. Check whose it is.",
        "Sending the private key to a colleague. Then it is no longer private.",
      ],
    },
    {
      title: "Where you meet it",
      list: [
        "HTTPS: to prove who the server is. The shared key comes from a related method, the Diffie-Hellman exchange.",
        "Messengers with end-to-end encryption.",
        "SSH, for logging in to servers without a password.",
      ],
    },
  ],
  keywords: ["rsa", "asymmetric", "private key", "public key", "encryption", "cryptography", "man in the middle", "aes", "symmetric"],
  related: [
    { path: "/security/man-in-the-middle", why: "The swapped key, step by step, and what stops it." },
    { path: "/security/digital-signatures", why: "The same two keys, the other way round." },
    { path: "/networking/tls", why: "How your browser and a site agree on a key, packet by packet." },
  ],
};
