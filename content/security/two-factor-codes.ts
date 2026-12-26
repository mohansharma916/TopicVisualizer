import type { Lesson, Step } from "@/lib/lesson";
import { counters, thousands } from "../kit";
import { note, theatre } from "../security";

/** Test values from RFC 6238, last six digits. The tests calculate them again from its example secret. */
export const codes = [
  { time: 1111111109, code: "081804" },
  { time: 1111111111, code: "050471" },
];
export const slotOf = (time: number) => Math.floor(time / 30);
const [first, second] = codes;

const draw = theatre(
  {
    phone: { piece: "phone", place: [-9, 4], name: "your phone" },
    server: { piece: "server", place: [5, 4], name: "mail server" },
    thief: { piece: "phone", place: [-9, 13], name: "thief", bad: true },
  },
  [
    ["phone", "server"],
    ["thief", "server"],
  ],
);

const secrets = [note("secret-phone", [-9, -1.2], "secret", { tone: "done" }), note("secret-server", [5, -1.6], "secret", { tone: "done" })];
/** The code each side has worked out, standing beside it. */
const codeAt = (side: "phone" | "server", code: string) => note(`code-${side}`, side === "phone" ? [-5.4, 2.6] : [9.4, 5], code);
const both = (code: string) => [...secrets, codeAt("phone", code), codeAt("server", code)];
const typed = (code: string) => note(`typed-${code}`, [1.6, 5.4], code, { host: "server", from: "phone", tone: "done" });
const stolen = note("password", [1.8, 7.8], "password", { host: "server", from: "thief", tone: "active" });

const steps: Step[] = [
  {
    title: "Somebody knows your password",
    text: "Perhaps you used it on another site, and that one was robbed. The thief types it in, and the mail server cannot tell the thief from you. Is a password enough to prove who you are?",
    scene: draw({ props: [stolen] }),
  },
  {
    title: "Ask for a second proof",
    text: "A password is something you know. Something you know can be copied without you noticing. So the server also asks for something you have: your phone.",
    callout: { kind: "idea", text: "Two proofs of different kinds. A thief far away seldom has both." },
    scene: draw({ green: ["phone"], props: [stolen] }),
    lines: [3],
  },
  {
    title: "Share a secret, just once",
    text: "When you turn this on, the server makes up a long random secret and shows it as a square code. You scan it with an app. From now on, both sides know the same secret, and it is never sent again.",
    scene: draw({ without: ["thief"], props: secrets }),
    lines: [0],
  },
  {
    title: "Both look at the clock",
    text: "Your phone and the server need the same number without talking to each other. Time is the same everywhere. So both count how many times 30 seconds have passed since the start of 1970.",
    scene: draw({ without: ["thief"], props: secrets }),
    counters: counters({ "Seconds since 1970": thousands(first.time), "30-second steps": thousands(slotOf(first.time)) }),
    lines: [1],
  },
  {
    title: "Mix secret and time",
    text: `Both put the secret and that number through a hash function, and shorten the result to six digits. Same secret, same time, so both get the same code: ${first.code}. Your phone does not even need a network.`,
    callout: { kind: "idea", text: "The code proves that you have the secret, without showing it." },
    scene: draw({ without: ["thief"], props: both(first.code) }),
    counters: counters({ "30-second steps": thousands(slotOf(first.time)), Code: first.code }),
    lines: [2],
  },
  {
    title: "Type it in",
    text: "You type your password and the six digits. The server compares them with its own. They are equal, so you know the password and you have the phone. You are in.",
    scene: draw({ without: ["thief"], props: [...both(first.code), typed(first.code)] }),
    lines: [3, 4],
  },
  {
    title: "Two seconds later, a new code",
    text: `The clock moved on to the next step, and the code is ${second.code} now. It has nothing to do with the old one. Somebody who read ${first.code} over your shoulder cannot use it for long.`,
    scene: draw({ without: ["thief"], props: both(second.code) }),
    counters: counters({ "30-second steps": thousands(slotOf(second.time)), Code: second.code }),
    lines: [1, 2],
  },
  {
    title: "The password alone is worth little",
    text: "The thief still has your password, but no secret. One guess out of a million possible codes is right. After a few wrong ones the server stops listening for a while.",
    callout: { kind: "watch-out", text: "Without that limit, a program could try many codes a second. Always count wrong ones." },
    scene: draw({ green: ["phone"], props: [...both(second.code), note("guess", [1.6, 7.8], "123456", { host: "server", from: "thief", tone: "active" })] }),
    counters: counters({ "Possible codes": thousands(1_000_000) }),
    lines: [3, 5],
  },
  {
    title: "What it cannot stop",
    text: "A false copy of the site can ask you for both, and pass them on at once. The code is real and still fresh, so the server lets the thief in. Check the address before you type.",
    callout: { kind: "idea", text: "Passkeys close this gap: your device only answers to the real site's name." },
    scene: draw({ names: { thief: "false site" }, props: [...both(second.code), note("passed", [1.6, 7.8], second.code, { host: "server", from: "thief", tone: "active" })] }),
  },
  {
    title: "The whole idea",
    text: "Share a secret once. Later, both sides mix it with the time and get the same six digits. A thief needs your password and your phone. It is not perfect, but it stops most stolen passwords.",
    scene: draw({ green: ["phone", "server"], without: ["thief"], props: both(second.code) }),
  },
];

export const lesson: Lesson = {
  subject: "security",
  slug: "two-factor-codes",
  title: "Two-Factor Codes",
  seoTitle: "How Two-Factor Codes (TOTP) Work, Step by Step",
  description:
    "Why does your authenticator app work without a network? Watch your phone and a server turn one secret and the time into the same six digits.",
  intro:
    "A two-factor code proves that you have your phone, on top of knowing your password. Phone and server share a secret, mix it with the current time, and so get the same six digits without talking to each other.",
  code: [
    "once: share a random secret",
    "step = seconds since 1970 / 30, rounded down",
    "code = hash(secret, step), as 6 digits",
    "if password and code are both right:",
    "  let in",
    "else: count it, and wait after a few",
  ],
  steps,
  questions: [
    {
      after: "Share a secret, just once",
      ask: "Both should show the same new number every 30 seconds, without sending anything. What do both already share, besides the secret?",
      options: ["The password", "The time", "The network"],
      answer: 1,
      why: "Clocks agree well enough everywhere, so nothing has to be sent.",
    },
    {
      after: "The password alone is worth little",
      ask: "A false site asks you for the password and the code. Are you safe?",
      options: ["Yes, the code changes soon", "Yes, the code is secret", "No, it can use both at once"],
      answer: 2,
      why: "The code is good for about half a minute, and a program needs only a moment.",
    },
  ],
  notes: [
    {
      title: "The real thing, in Python",
      paragraphs: ["This is the whole method, called TOTP and described in RFC 6238. With the secret 12345678901234567890 and the time 1111111109 it gives the code from this lesson."],
      code: [
        {
          language: "Python",
          source: `import hmac, struct, time

def totp(secret, now=None):
    step = int(time.time() if now is None else now) // 30
    digest = hmac.digest(secret, struct.pack(">Q", step), "sha1")
    start = digest[-1] & 15
    number = int.from_bytes(digest[start:start + 4], "big")
    return f"{(number & 0x7fffffff) % 1_000_000:06}"`,
        },
      ],
    },
    {
      title: "Kinds of second factor, from weak to strong",
      list: [
        "A code by text message. Better than nothing, but a thief can sometimes move your number to another phone.",
        "A code from an app, as in this lesson. It needs no network.",
        "A passkey or a security key. It checks the name of the site itself, so a false site gets nothing.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "No backup. Print the recovery codes, or a lost phone locks you out.",
        "Reading a code to somebody on the phone. No honest company asks for it.",
        "On the server: accepting the same code twice, or allowing endless guesses.",
        "Clocks that are wrong. Servers usually also accept the step before and after.",
      ],
    },
  ],
  keywords: ["2fa", "mfa", "totp", "authenticator", "one-time password", "otp", "passkey", "multi-factor", "login", "phishing"],
  related: [
    { path: "/security/phishing-and-passkeys", why: "The false site that asks for both, and what gives it nothing." },
    { path: "/security/password-hashing", why: "How the first factor should be stored." },
    { path: "/security/rate-limiting", why: "How a server stops a program from trying all the codes." },
  ],
};
