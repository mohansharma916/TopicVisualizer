import type { Lesson, Step } from "@/lib/lesson";
import { counters, spot, thousands } from "../kit";
import { note, table, theatre } from "../security";

/** The first 8 of the 64 characters of each text's SHA-256. The tests calculate them again. */
export const fingerprints: Record<string, string> = {
  tulip7: "3bbda921",
  tulip8: "aaccb606",
  sunshine: "a941a4c4",
  x7tulip7: "a21628b0",
  k3sunshine: "16132121",
  p9sunshine: "95346432",
};

/** What one graphics card can try each second, roughly: plain SHA-256, and a slow password hash. */
const FAST = 20_000_000_000;
const SLOW = 1000;
export const COMBINATIONS = 26 ** 8;
export const secondsFast = Math.round(COMBINATIONS / FAST);
export const yearsSlow = Number((COMBINATIONS / SLOW / (365 * 86_400)).toFixed(1));

const draw = theatre(
  {
    phone: { piece: "phone", place: [-12, 4], name: "Ann" },
    shop: { piece: "server", place: [-6.5, 4], name: "shop" },
    database: { piece: "database", place: [-0.5, 4], name: "database" },
    thief: { piece: "phone", place: [-6.5, 11.5], name: "thief", bad: true },
  },
  [
    ["phone", "shop"],
    ["shop", "database"],
    ["thief", "database"],
  ],
);

const users = [
  { id: "ann", name: "Ann", password: "tulip7", salt: "x7" },
  { id: "cem", name: "Cem", password: "sunshine", salt: "k3" },
  { id: "eve", name: "Eve", password: "sunshine", salt: "p9" },
];
type User = (typeof users)[number];
const at = spot(4.2, 0.2);
/** The table of users. `secret` says what is stored for each. */
const stored = (secret: (user: User) => string[], tones: Partial<Record<string, "active" | "done">> = {}) =>
  table("user", at, users.map((user) => ({ id: user.id, cells: [user.name, ...secret(user)], tones: [undefined, ...secret(user).map(() => tones[user.id])] })));

const plain = (user: User) => [user.password];
const hashed = (user: User) => [fingerprints[user.password]];
const salted = (user: User) => [user.salt, fingerprints[user.salt + user.password]];
const all = { ann: "active", cem: "active", eve: "active" } as const;

const steps: Step[] = [
  {
    title: "The list gets stolen",
    text: "A shop keeps the password of every customer in its database. One night a thief copies the whole table. Now the thief can log in as anybody. What should the shop have done?",
    scene: draw({ props: [...stored(plain, all), note("copy", [-3.6, 12.2], "copy", { host: "thief", from: "database", tone: "active" })] }),
  },
  {
    title: "It is not only about this shop",
    text: "Many people use the same password in several places. So the thief tries each name and password at mail services, banks and other shops. One careless shop opens doors everywhere.",
    callout: { kind: "watch-out", text: "This happens after nearly every theft. Use a different password for every site." },
    scene: draw({ props: stored(plain, all) }),
  },
  {
    title: "Store a fingerprint instead",
    text: "A hash function turns any text into a fixed jumble. The same text always gives the same jumble, and there is no way to calculate back. So the shop stores only that, and forgets the password.",
    callout: { kind: "idea", text: "The shop does not need to know your password. It only needs to recognise it." },
    scene: draw({ without: ["thief"], props: stored(hashed, { ann: "done", cem: "done", eve: "done" }) }),
    counters: counters({ tulip7: fingerprints.tulip7, sunshine: fingerprints.sunshine }),
    lines: [1],
  },
  {
    title: "Logging in still works",
    text: `Ann types tulip7. The shop makes the fingerprint again, and compares it with the stored one. They are equal, so it must be Ann. With tulip8 it would be ${fingerprints.tulip8}: nothing like it.`,
    scene: draw({ without: ["thief"], props: [...stored(hashed, { ann: "done" }), note("typed", [-9.2, 5.4], "tulip7", { host: "shop", from: "phone", tone: "done" })] }),
    counters: counters({ tulip7: fingerprints.tulip7, tulip8: fingerprints.tulip8 }),
    lines: [4, 5],
  },
  {
    title: "Equal passwords stand out",
    text: "Cem and Eve have the same fingerprint, so they have the same password. And thieves own lists with the fingerprints of millions of common passwords. One look, and both are open.",
    callout: { kind: "watch-out", text: "A fingerprint alone does not protect a common password." },
    scene: draw({ props: [...stored(hashed, { cem: "active", eve: "active" }), note("list", [-2.4, 12.4], "a941a4c4 = sunshine", { host: "thief", tone: "active" })] }),
  },
  {
    title: "Add some salt",
    text: "For each customer the shop makes up a few random letters, the salt. It puts them in front of the password before making the fingerprint, and stores them next to it. Now Cem and Eve look different.",
    callout: { kind: "idea", text: "The salt is no secret. It makes the thief's ready-made lists useless." },
    scene: draw({ without: ["thief"], props: stored(salted, { cem: "done", eve: "done" }) }),
    counters: counters({ k3sunshine: fingerprints.k3sunshine, p9sunshine: fingerprints.p9sunshine }),
    lines: [0, 1],
  },
  {
    title: "The thief can still guess",
    text: `Salt or not, a thief can take one customer and try password after password. An ordinary hash is made to be fast: a single graphics card tries 20 billion a second. All passwords of eight small letters take ${secondsFast} seconds.`,
    scene: draw({ props: [...stored(salted, { cem: "active" }), note("guess", [-2.6, 12.4], "k3 + aaaaaaaa ?", { host: "thief", tone: "active" })] }),
    counters: counters({ Combinations: thousands(COMBINATIONS), "Time to try all": `${secondsFast} seconds` }),
  },
  {
    title: "So be slow on purpose",
    text: `Password hashes such as Argon2id repeat the work and need a lot of memory. One login takes a blink longer, and nobody notices. But if the thief can try only 1,000 a second, all combinations take ${yearsSlow} years.`,
    callout: { kind: "cost", text: "Each login costs the shop some time and memory, too. That is the price." },
    scene: draw({ props: [...stored(salted, { ann: "done", cem: "done", eve: "done" }), note("guess", [-2.6, 12.4], "k3 + aaaaaaaa ?", { host: "thief", tone: "active" })] }),
    counters: counters({ Combinations: thousands(COMBINATIONS), "Time to try all": `${yearsSlow} years` }),
    lines: [1, 2],
  },
  {
    title: "The whole idea",
    text: "Never store a password. Store a random salt and a slow fingerprint of both. To check a login, make the fingerprint again and compare. Then a stolen table gives the thief a lot of work and few passwords.",
    scene: draw({ props: stored(salted, { ann: "done", cem: "done", eve: "done" }) }),
  },
];

export const lesson: Lesson = {
  subject: "security",
  slug: "password-hashing",
  title: "Password Hashing",
  seoTitle: "Password Hashing and Salt, Explained With Animations",
  description:
    "See why sites must never store passwords, how hashing and salt protect a stolen table, and why a good password hash is slow on purpose.",
  intro:
    "Password hashing stores a fingerprint of each password and not the password itself. A random salt makes equal passwords look different, and a slow hash function makes guessing expensive.",
  code: [
    "to store a password:",
    "  hash = slow_hash(random salt + password)",
    "  save the salt and the hash",
    "to check a login:",
    "  again = slow_hash(saved salt + typed password)",
    "  let in only if again == saved hash",
  ],
  steps,
  questions: [
    {
      after: "Equal passwords stand out",
      ask: "Cem and Eve should no longer have the same fingerprint. What helps?",
      options: ["Something random, added to each password", "A longer fingerprint", "Hiding the table better"],
      answer: 0,
      why: "The same password with something different in front gives a different fingerprint.",
    },
    {
      after: "The thief can still guess",
      ask: "Guessing is quick because the hash is quick. Which hash is better for passwords?",
      options: ["A faster one", "A secret one that you invent", "A slow one"],
      answer: 2,
      why: "You make one fingerprint for each login. The thief has to make billions.",
    },
  ],
  notes: [
    {
      title: "In Python, with nothing to install",
      paragraphs: [
        "Use a library made for passwords if you can. This example uses scrypt, which comes with Python, and compares in a way that takes the same time for every wrong answer.",
      ],
      code: [
        {
          language: "Python",
          source: `import hashlib, hmac, os

def slow_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt,
                          n=2**17, r=8, p=1, maxmem=2**28)

def store(password):
    salt = os.urandom(16)
    return salt, slow_hash(password, salt)

def check(password, salt, saved):
    return hmac.compare_digest(slow_hash(password, salt), saved)`,
        },
      ],
    },
    {
      title: "Which function to use",
      list: [
        "Argon2id is the first choice for new programs.",
        "scrypt is a good second, and bcrypt is fine where it is already in use. bcrypt ignores everything after 72 bytes.",
        "MD5, SHA-1 and SHA-256 are far too fast for passwords, although SHA-256 is fine for other things.",
        "Follow the settings your library or the OWASP Password Storage Cheat Sheet recommends. They grow as computers get faster.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "One salt for everybody. Then equal passwords look equal again.",
        "Encrypting passwords. Whoever steals the key can read all of them. A hash has no key.",
        "Writing passwords to a log file by accident.",
        "Forcing people to change good passwords every few months. They pick weaker ones.",
      ],
    },
    {
      title: "What you can do as a user",
      list: [
        "Let a password manager make a long, different password for every site.",
        "Turn on a second factor wherever you can.",
        "If a site can send you your old password, it stores it readable. Do not reuse that one anywhere.",
      ],
    },
  ],
  keywords: ["hash", "salt", "argon2", "bcrypt", "scrypt", "sha-256", "brute force", "rainbow table", "credential stuffing", "login"],
  related: [
    { path: "/security/two-factor-codes", why: "What still protects you when somebody knows your password." },
    { path: "/algorithms/hash-table", why: "The same word, another job: there a hash must be fast, and says where to look." },
  ],
};
