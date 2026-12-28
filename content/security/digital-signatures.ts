import type { Lesson, Step } from "@/lib/lesson";
import { counters, letterSum, letterSums } from "../kit";
import { note, theatre } from "../security";
import { N, OPEN, powerMod, SECRET } from "./public-key-encryption";

/** A fingerprint small enough to check by hand. Real ones have 256 bits. */
export const fingerprint = (word: string) => letterSum(word) % N;
export const sign = (word: string) => powerMod(fingerprint(word), SECRET);
export const isGenuine = (word: string, signature: number) => powerMod(signature, OPEN) === fingerprint(word);

const draw = theatre(
  {
    maker: { piece: "server", place: [-8, 4], name: "phone maker" },
    router: { piece: "router", place: [0, 4], name: "the internet" },
    phone: { piece: "phone", place: [8, 4], name: "your phone" },
    thief: { piece: "phone", place: [0, 12.6], name: "attacker", bad: true },
  },
  [
    ["maker", "router"],
    ["router", "phone"],
    ["thief", "router"],
  ],
);

const FILE = "SAFE";
const CHANGED = "EVIL";
const signature = sign(FILE);
const [good, bad] = [fingerprint(FILE), fingerprint(CHANGED)];
const back = powerMod(signature, OPEN);

const privateKey = note("private", [-9.6, -2], "private 7", { tone: "done" });
const publicKey = note("open", [8, -1.6], "public 3");
const keys = [privateKey, publicKey];
/** The update and its signature, lying at the maker or arrived at the phone. */
const parcel = (host: "maker" | "phone", { file = FILE, signed = true, tone }: { file?: string; signed?: boolean; tone?: "active" | "done" } = {}) => {
  const [across, down] = host === "maker" ? [-4.4, 5.6] : [4.2, 5.6];
  return [
    note(file === FILE ? "file" : "false-file", [across, down], file, { host, tone, from: file === FILE ? undefined : "thief" }),
    ...(signed ? [note("signature", [across, down + 2.4], `sign ${signature}`, { host, tone })] : []),
  ];
};

const steps: Step[] = [
  {
    title: "An update arrives",
    text: "Your phone gets a new version of its system, which may change everything on it. It says that it comes from the maker. But it passed through many machines. Is it really theirs, and nobody changed it?",
    scene: draw({ props: parcel("phone", { signed: false }) }),
  },
  {
    title: "Two keys, the other way round",
    text: `The maker has a private key, ${SECRET}, and nobody else knows it. The public key, ${OPEN}, was built into your phone in the factory. What the private key makes, everyone can check with the public one.`,
    callout: { kind: "idea", text: "For secrets, the public key locks. For signatures, the private key signs." },
    scene: draw({ without: ["thief"], props: keys }),
    lines: [0],
  },
  {
    title: "First, a fingerprint",
    text: `Files are long, and the calculation is slow. So the maker first makes a short fingerprint. Here we just add up the letters of ${FILE}: ${letterSums(FILE)} = ${good}. Real ones use SHA-256.`,
    scene: draw({ without: ["thief"], props: [...keys, ...parcel("maker", { signed: false })] }),
    counters: counters({ File: FILE, Fingerprint: good }),
    lines: [1],
  },
  {
    title: "Sign it with the private key",
    text: `The maker multiplies ${good} by itself ${SECRET} times, divides by ${N} and keeps the remainder: ${signature}. That is the signature. It belongs to this file and this key, and travels with the file.`,
    scene: draw({ without: ["thief"], props: [...keys, ...parcel("maker")] }),
    counters: counters({ Fingerprint: good, Signature: signature }),
    lines: [2],
  },
  {
    title: "Your phone checks it",
    text: `It takes the signature ${signature} and the public key: ${signature} × ${signature} × ${signature} = ${signature ** OPEN}, and divided by ${N}, ${back} is left. Then it makes the fingerprint of the file itself: also ${good}. They match, so it installs the update.`,
    scene: draw({ without: ["thief"], props: [...keys, ...parcel("phone", { tone: "done" })] }),
    counters: counters({ "From the signature": back, "From the file": good }),
    lines: [3, 4, 5],
  },
  {
    title: "Somebody changes the file",
    text: `An attacker on the way swaps the file for ${CHANGED}, and leaves the signature. Now the fingerprint is ${bad}, but the signature still says ${back}. They do not match, and your phone refuses.`,
    callout: { kind: "idea", text: "One changed letter is enough. A signature fits only the file it was made for." },
    scene: draw({ props: [...keys, ...parcel("phone", { file: CHANGED, tone: "active" })] }),
    counters: counters({ "From the signature": back, "From the file": bad }),
    lines: [3, 4, 5],
  },
  {
    title: "Can the attacker sign it again?",
    text: `For that they need the private key. They have the public key, the file and an old signature, and none of these leads to the ${SECRET}. With real keys, trying all possibilities would take longer than the age of the universe.`,
    scene: draw({ props: [...keys, note("wish", [3.4, 13.4], "sign ?", { host: "thief", tone: "active" })] }),
    lines: [2],
  },
  {
    title: "Signed is not secret",
    text: "A signature does not hide anything. Everyone can read the file. It says who made it, and that nobody changed it since. It does not say that the maker is honest, or that the file has no mistakes.",
    callout: { kind: "watch-out", text: "If you also need it secret, encrypt it as well." },
    scene: draw({ without: ["thief"], props: [...keys, ...parcel("phone", { tone: "done" })] }),
  },
  {
    title: "Everything hangs on one key",
    text: "If the private key is stolen, the thief can sign anything, and every phone believes it. So makers keep such keys in special devices that sign, but never give the key away. And they plan how to replace it.",
    callout: { kind: "cost", text: "A stolen key must be blocked on every phone. That is slow and expensive." },
    scene: draw({ props: [publicKey, { ...privateKey, tone: "active" }, note("copy", [3.8, 13.4], "private 7", { host: "thief", from: "maker", tone: "active" })] }),
  },
  {
    title: "The whole idea",
    text: "Make a fingerprint of the file and sign it with the private key. Everyone can check it with the public key. If a single letter changes, or somebody else signs, the two numbers no longer match.",
    scene: draw({ without: ["thief"], props: [...keys, ...parcel("phone", { tone: "done" })] }),
  },
];

export const lesson: Lesson = {
  subject: "security",
  slug: "digital-signatures",
  title: "Digital Signatures",
  seoTitle: "Digital Signatures Explained, Step by Step",
  description:
    "How does your phone know that an update is genuine? Follow a file, its fingerprint and its signature, change one word, and see the check fail.",
  intro:
    "A digital signature proves who made a file and that nobody changed it. The maker signs a fingerprint of the file with a private key, and anyone can check it with the public key.",
  code: [
    "maker: private key 7. everyone: public key 3",
    "maker: print = fingerprint(file)",
    "maker: signature = print to the power 7, mod 33",
    "phone: a = signature to the power 3, mod 33",
    "phone: b = fingerprint(file)",
    "phone: install only if a == b",
  ],
  steps,
  questions: [
    {
      after: "Your phone checks it",
      ask: "An attacker changes the file, but not the signature. What does your phone notice?",
      options: ["Nothing, the signature is still there", "The two numbers no longer match", "The file is too long"],
      answer: 1,
      why: "Another file has another fingerprint, and the signature still holds the old one.",
    },
    {
      after: "Can the attacker sign it again?",
      ask: "The update is signed. Can others on the way still read it?",
      options: ["Yes", "No, it is locked", "Only with the private key"],
      answer: 0,
      why: "The signature travels beside the file. The file itself is not changed.",
    },
  ],
  notes: [
    {
      title: "Signature, hash or encryption?",
      list: [
        "A hash alone shows damage by accident. An attacker can simply make a new hash for the changed file.",
        "A signature shows who made it, because only one person has the private key.",
        "Encryption hides the content. It does not always show who wrote it.",
      ],
    },
    {
      title: "Where you meet it",
      list: [
        "Updates and apps on your phone and computer.",
        "Certificates: an authority signs that a public key belongs to a site.",
        "Passkeys: your device signs a random number from the site, instead of sending a password.",
        "Git commits and packages for programmers.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Downloading the public key from the same place as the file. Whoever can change one can change the other.",
        "Checking the signature after the file has already been opened.",
        "Using this lesson's fingerprint. Many words have the same sum of letters, so an attacker could swap them. For SHA-256, nobody has ever found two such files.",
        "Leaving the private key on a server that builds the updates.",
      ],
    },
  ],
  keywords: ["signature", "rsa", "certificate", "code signing", "integrity", "private key", "hash", "passkey", "update"],
  related: [
    { path: "/security/public-key-encryption", why: "The same pair of keys, used to keep a secret." },
    { path: "/networking/tls", why: "Where a server signs to prove that it is the right one." },
  ],
};
