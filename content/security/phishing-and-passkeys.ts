import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Tone } from "@/lib/scene";
import { counters, letterSum } from "../kit";
import { note, theatre } from "../security";
import { N, OPEN, powerMod, SECRET } from "./public-key-encryption";

const SITE = "mail.example";
const FALSE_SITE = "mail.example.login-check.test";

/** The browser's rule: a passkey made for a site works there and on its subdomains, and nowhere else. */
export const fits = (page: string, site = SITE) => page === site || page.endsWith(`.${site}`);

/** Site and number together, made small enough to sign by hand. Real devices sign a SHA-256 hash. */
const digest = (site: string, number: number) => (letterSum(site.replace(/[^a-z]/g, "")) + number) % N;
export const answer = (site: string, number: number) => powerMod(digest(site, number), SECRET);
export const isRight = (site: string, number: number, signature: number) => powerMod(signature, OPEN) === digest(site, number);

const draw = theatre(
  {
    you: { piece: "phone", place: [-8, 6], name: "your phone" },
    mail: { piece: "server", place: [6, 1], name: SITE },
    fake: { piece: "server", place: [6, 12], name: "false site", bad: true },
  },
  [
    ["you", "mail"],
    ["you", "fake"],
    ["fake", "mail"],
  ],
);

const toFake = (id: string, text: string) => note(id, [2, 10.6], text, { host: "fake", from: "you", tone: "active" });
const passedOn = (id: string, text: string) => note(id, [9.6, 4.6], text, { host: "mail", from: "fake", tone: "active" });
const toMail = (id: string, text: string, tone?: Tone) => note(id, [2.2, 2.2], text, { host: "mail", from: "you", tone });
const asks = (number: number) => note(`number-${number}`, [-4.4, 5.4], String(number), { host: "you", from: "mail" });
const privateKey = note("private", [-8, 0], "private key", { tone: "done" });
const publicKey = note("public", [6, -5], "public key");

export const [NUMBER, LATER] = [18, 29];
const signed = answer(SITE, NUMBER);

const steps: Step[] = [
  {
    title: "A message in a hurry",
    text: "“Your mailbox is full. Confirm within 2 hours, or everything will be deleted.” The link leads to a page that looks exactly like your mail. Copying a page takes a minute. Would you notice?",
    scene: draw({ without: ["mail"], props: [note("lure", [-4.4, 7.4], "mailbox full!", { host: "you", from: "fake", tone: "active" })] }),
  },
  {
    title: "Only the address is different",
    text: `The page is ${FALSE_SITE}. Read a name from its end: the site is login-check.test. Its owner may write anything in front, also the name of your mail.`,
    callout: { kind: "watch-out", text: "A padlock does not help here. The false site can have a proper certificate, for its own name." },
    scene: draw({ without: ["mail"], props: [note("address", [-8, 0], "login-check.test", { tone: "active" })] }),
    counters: counters({ "Looks like": SITE, "Really is": "login-check.test" }),
  },
  {
    title: "You type your password",
    text: "It goes to the false site. A program there types it into the real one in the same second. This is phishing. No machine was broken into. A person was asked, and answered.",
    scene: draw({ props: [toFake("password", "password"), passedOn("password-on", "password")] }),
    counters: counters({ "The mail server sees": "you" }),
  },
  {
    title: "The six digits go the same way",
    text: "The mail server asks for the code from your phone. So the false site asks you for it, and passes it on while it is still fresh. A second factor stops a thief with a list of passwords, but not this one.",
    callout: { kind: "idea", text: "People get tired and overlook things. Let the comparing be done by a machine." },
    scene: draw({ props: [toFake("code", "081804"), passedOn("code-on", "081804")] }),
    counters: counters({ "The mail server sees": "you" }),
  },
  {
    title: "A passkey: two keys for one site",
    text: `On the real site, you choose “create a passkey”. Your phone makes two keys that belong together, and notes the site's name with them. The server gets the public one. The private one stays with you.`,
    scene: draw({ without: ["fake"], props: [privateKey, note("public", [6, -5], "public key", { host: "mail", from: "you" })] }),
    counters: counters({ "Made for": SITE }),
    lines: [0],
  },
  {
    title: "Next time, the server sends a number",
    text: `It is a new random number each time, here ${NUMBER}. Your phone asks for your finger or your PIN, only to be sure that it is you. That never leaves the phone.`,
    scene: draw({ without: ["fake"], props: [privateKey, publicKey, asks(NUMBER)] }),
    counters: counters({ Number: NUMBER }),
    lines: [1],
  },
  {
    title: "Your phone signs",
    text: `With the private key it signs the number, together with the name of the site: ${signed}. The server checks it with the public key. It fits, so you are in. Nothing secret was sent, and nothing had to be typed.`,
    scene: draw({ without: ["fake"], green: ["mail"], props: [privateKey, publicKey, toMail("signature", `sign ${signed}`, "done")] }),
    counters: counters({ Number: NUMBER, Signature: signed }),
    lines: [3, 4],
  },
  {
    title: "The false site gets nothing",
    text: `Now the same trap again. The page asks for your passkey. But the browser knows the page's real name, and for login-check.test there is no passkey. Your phone has nothing to offer, however good the copy looks.`,
    callout: { kind: "idea", text: "You cannot give it away by mistake, because you are not the one who decides." },
    scene: draw({ green: ["you"], props: [privateKey, publicKey, note("asked", [-4.4, 7.4], "passkey?", { host: "you", from: "fake", tone: "active" })] }),
    counters: counters({ "Made for": SITE, "This page": "login-check.test" }),
    lines: [2],
  },
  {
    title: "An old answer is worthless",
    text: `Suppose somebody copied the ${signed} from this morning. Now the server sends ${LATER}, and the right answer is ${answer(SITE, LATER)}. And if the server is robbed? It holds only public keys, and these open nothing.`,
    scene: draw({ props: [privateKey, publicKey, note("old", [9.6, 4.6], `sign ${signed}`, { host: "mail", from: "fake", tone: "active" })] }),
    counters: counters({ Number: LATER, "Expected signature": answer(SITE, LATER) }),
    lines: [1, 4],
  },
  {
    title: "The back door",
    text: "A house is as safe as its weakest door. If “forgot my passkey” still sends a link by email, or the password still works as well, the attacker will ask for that. Look after the ways back in, too.",
    callout: { kind: "cost", text: "Have two: a passkey that your phone maker keeps a copy of, or a second device." },
    scene: draw({ props: [privateKey, publicKey, toFake("password", "password"), passedOn("password-on", "password")] }),
  },
  {
    title: "The whole idea",
    text: "Phishing works because people compare names badly. A passkey belongs to one site, and the browser compares for you. It signs a new number each time, so there is no secret to give away.",
    scene: draw({ without: ["fake"], green: ["you", "mail"], props: [privateKey, publicKey] }),
  },
];

/** Whether a passkey would answer on a page the learner makes up. */
export const build: BuildSteps = (values) => {
  const page = values.page.trim().toLowerCase();
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(page)) return { error: `Type only the name of a site, such as ${SITE} or www.${SITE}` };
  if (page.length > 40) return { error: `Use at most 40 characters. You typed ${page.length}.` };
  const isOwn = fits(page);
  // shortcut: takes the last two parts as the site, which is wrong for endings such as co.uk; use the Public Suffix List if this ever guards something real
  const end = page.split(".").slice(-2).join(".");
  return {
    steps: [
      {
        title: "Read the name from its end",
        text: `The page is ${page}. The end that counts is ${end}. ${isOwn ? "That belongs to your mail." : page.includes("mail") ? "The word mail in it means nothing: anybody can write it into a name." : "That has nothing to do with your mail."}`,
        scene: isOwn ? draw({ without: ["fake"], props: [privateKey, publicKey, asks(NUMBER)] }) : draw({ props: [privateKey, publicKey, note("asked", [-4.4, 7.4], "passkey?", { host: "you", from: "fake", tone: "active" })] }),
        counters: counters({ "This page": page }),
        lines: [1],
      },
      {
        title: isOwn ? "The passkey answers" : "The passkey stays silent",
        text: isOwn
          ? `The passkey was made for ${SITE}, and works there and on every name that ends in .${SITE}. Your phone signs, and you are in.`
          : `The passkey was made for ${SITE}. This page is not ${SITE}, and does not end in .${SITE}. So the browser offers nothing.`,
        scene: isOwn ? draw({ without: ["fake"], green: ["mail"], props: [privateKey, publicKey, toMail("signature", `sign ${signed}`, "done")] }) : draw({ green: ["you"], props: [privateKey, publicKey] }),
        counters: counters({ "Made for": SITE, "This page": page, "Does it fit?": isOwn ? "yes" : "no" }),
        lines: isOwn ? [2, 3, 4] : [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "phishing-and-passkeys",
  title: "Phishing and Passkeys",
  seoTitle: "How Passkeys Stop Phishing, Step by Step",
  description:
    "A perfect copy of a site takes your password and your code. See why a passkey gives it nothing, then test which addresses it would answer.",
  intro:
    "Phishing means that a false site asks you for your password, and you type it in. A passkey cannot be given away like that. It belongs to one site name, your browser checks that name, and your phone only signs a number instead of sending a secret.",
  code: [
    "once: make two keys for this site",
    "server: send a new random number",
    "browser: page's name fits the passkey? or stop",
    "phone: finger or PIN, then sign number + name",
    "server: check it with the public key",
  ],
  steps,
  input: [{ name: "page", label: "Name of a page", value: "mail.example.help.test" }],
  questions: [
    {
      after: "You type your password",
      ask: "The mail server now also asks for the six digits from your app. Does that stop the false site?",
      options: ["Yes, the code is only on your phone", "No, it asks you for them as well", "Yes, the code changes every 30 seconds"],
      answer: 1,
      why: "You type the code where you typed the password. A program passes it on within a second.",
    },
    {
      after: "Your phone signs",
      ask: "The false site asks for your passkey. What does your phone do?",
      options: ["It signs, and the server refuses", "It asks if you trust the page", "It has no passkey for that name"],
      answer: 2,
      why: "The browser passes on the page's true name, and passkeys are looked up by name.",
    },
  ],
  notes: [
    {
      title: "How to tell a false message",
      list: [
        "It hurries you, frightens you, or promises something. That should stop you from thinking.",
        "The link's name does not end in the name you know. Look before you click, or do not click at all.",
        "Open the site as you always do, from a bookmark or by typing. If the message was true, you will see it there.",
        "A password manager is a good guard as well. It fills nothing in on a site with another name. If it stays silent, stop and look.",
      ],
    },
    {
      title: "Words you will meet",
      list: [
        "WebAuthn: the standard that browsers and sites use for passkeys.",
        "Relying party: the site a passkey was made for.",
        "Challenge: the new random number.",
        "Security key: a small device that keeps the private key, for those who do not want it copied anywhere.",
        "Spear phishing: a message made for one person, with details that are true.",
      ],
    },
    {
      title: "If it has happened",
      list: [
        "Change the password on the real site at once, and everywhere you used the same one.",
        "Log out all other devices. The thief may already have a session.",
        "Look for new rules in your mailbox that forward your mail.",
        "If money is involved, call the bank, with the number on your card.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "The signatures are real ones with the small keys from our lesson on public keys, so you can check them by hand. A real passkey signs a hash of the name and some more data. The rule for names is the one browsers use: the name of the site, or a name that ends in it.",
      ],
    },
  ],
  keywords: ["phishing", "passkey", "webauthn", "fido2", "security key", "fake site", "social engineering", "two-factor", "password manager", "login"],
  related: [
    { path: "/security/digital-signatures", why: "How the phone can prove that it has a key, without showing it." },
    { path: "/security/two-factor-codes", why: "Where the six digits come from, and what they do protect from." },
  ],
};
