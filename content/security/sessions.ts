import type { Lesson, Step } from "@/lib/lesson";
import type { Tone } from "@/lib/scene";
import { counters, spot } from "../kit";
import { note, table, theatre } from "../security";

const BITS = 128;
const VISITORS = 1e6;
const GUESSES = 1e9; // a second
/** How long it takes on average until a guessed number belongs to somebody who is logged in. */
export const yearsToGuess = 2 ** BITS / 2 / VISITORS / GUESSES / (365 * 24 * 3600);

const draw = theatre(
  {
    browser: { piece: "phone", place: [-8, 4], name: "Ann's browser" },
    shop: { piece: "server", place: [4, 4], name: "shop" },
    thief: { piece: "phone", place: [-8, 13], name: "thief", bad: true },
  },
  [
    ["browser", "shop"],
    ["thief", "shop"],
  ],
);

type Row = [number: string, user: string, tone?: Tone];
/** What the shop remembers: which number belongs to whom. */
const list = (...rows: Row[]) => table("visit", spot(8.6, 1), rows.map(([number, user, tone]) => ({ id: number, cells: [number, user], tone })));
const others: Row[] = [["b71e", "Ben"], ["40c9", "Zoe"]];
const ANN = "8f3a";
const visits = (tone?: Tone) => list([ANN, "Ann", tone], ...others);

const cookie = (tone: Tone = "done") => note("cookie", [-11.8, 5.4], ANN, { tone });
const stolen = note("stolen", [-11.8, 14.4], ANN, { tone: "active" });
const toShop = (id: string, text: string, from: "browser" | "thief", tone?: Tone) => note(id, [0.4, from === "browser" ? 4.8 : 7.4], text, { host: "shop", from, tone });

const steps: Step[] = [
  {
    title: "The web forgets you",
    text: "Ann logs in to a shop, and clicks on her basket. For the server, that click is a new message from a stranger. HTTP remembers nothing. Should she send her password with every click?",
    scene: draw({ without: ["thief"], props: [list(...others), toShop("click", "my basket?", "browser")].flat() }),
    counters: counters({ "The shop sees": "somebody" }),
  },
  {
    title: "A number for the visit",
    text: `After the login, the server makes up a long random number and writes down whose it is. Then it gives the number to Ann's browser, in a cookie. This is a session. We show only the first four signs: ${ANN}.`,
    scene: draw({ without: ["thief"], props: [...visits("done"), note("cookie", [-11.8, 5.4], ANN, { host: "browser", from: "shop", tone: "done" })] }),
    lines: [0, 1, 2, 3],
  },
  {
    title: "The browser shows it every time",
    text: "From now on, the cookie goes along with every click. The server looks it up in its list, and finds Ann. It is like the ticket for your coat: whoever has it, gets the coat.",
    callout: { kind: "idea", text: "During the visit, the number is worth as much as the password." },
    scene: draw({ without: ["thief"], props: [...visits("done"), cookie(), toShop("shown", ANN, "browser", "done")] }),
    counters: counters({ "The shop sees": "Ann" }),
    lines: [4, 5],
  },
  {
    title: "What if the numbers just count up?",
    text: "A careless shop hands out 1001, 1002, 1003. The thief logs in with their own name and gets 1003. So 1002 must belong to somebody. They write it into their own cookie, and are Ann.",
    scene: draw({ props: [...list(["1001", "Ben"], ["1002", "Ann", "active"], ["1003", "thief"]), toShop("guess", "1002", "thief", "active")] }),
    counters: counters({ "The shop sees": "Ann" }),
  },
  {
    title: "Too many to guess",
    text: `So take ${BITS} random bits. Even with a million visitors to hit, and a billion guesses a second, the first hit would take about 5 million billion years.`,
    callout: { kind: "watch-out", text: "Random must mean random: use the generator made for secrets, not the one for games." },
    scene: draw({ props: [...visits(), cookie(), toShop("guess", "8f3b", "thief", "active")] }),
    counters: counters({ "Random bits": BITS, "Years to hit one": "5 million billion" }),
    lines: [1],
  },
  {
    title: "Stealing is easier than guessing",
    text: "The thief copies the number instead. Perhaps it crossed the café's Wi-Fi without encryption. Perhaps a program in the page read it. No password is needed, and no second factor is asked.",
    scene: draw({ props: [...visits("active"), cookie(), stolen, toShop("copied", ANN, "thief", "active")] }),
    counters: counters({ "The shop sees": "Ann" }),
    lines: [4, 5],
  },
  {
    title: "Three marks on the cookie",
    text: "Secure: the browser sends it only over HTTPS. HttpOnly: programs in the page cannot read it. SameSite: it stays at home when another site sends something. Together they close the usual ways out.",
    scene: draw({ green: ["browser"], props: [...visits(), cookie()] }),
    lines: [3],
  },
  {
    title: "A number from before the login",
    text: "Another trick: the thief gets a number of their own into Ann's browser first, and waits. If the shop keeps it when Ann logs in, the thief's number is now hers. So make a new one at every login.",
    callout: { kind: "watch-out", text: "This is called session fixation. Most frameworks can change the number for you: check that yours does." },
    scene: draw({ props: [...list(["c0de", "Ann", "active"], ...others), note("cookie", [-11.8, 5.4], "c0de", { tone: "active" }), note("stolen", [-11.8, 14.4], "c0de", { tone: "active" })] }),
    lines: [0, 1],
  },
  {
    title: "Log out on the server, too",
    text: "Forgetting the cookie in the browser is not enough: a copy would still work. The shop must cross the number off its list. It also does this by itself after some time, in case nobody logs out.",
    callout: { kind: "cost", text: "A bank waits minutes, a shop perhaps weeks. Short is safer, long is less annoying." },
    scene: draw({ props: [...list(...others), stolen, toShop("copied", ANN, "thief", "muted")] }),
    counters: counters({ "The shop sees": "nobody" }),
    lines: [6, 7],
  },
  {
    title: "The whole idea",
    text: "A session is a list on the server: this number is Ann. The number must be random, travel only encrypted, stay hidden from scripts, change at login and end at logout. Whoever has it, is Ann.",
    scene: draw({ without: ["thief"], green: ["browser", "shop"], props: [...visits("done"), cookie()] }),
  },
];

export const lesson: Lesson = {
  subject: "security",
  slug: "sessions",
  title: "Sessions",
  seoTitle: "Sessions and Cookies: How a Site Remembers You",
  description:
    "How does a site know who you are after the login? Follow a session cookie, see how a thief uses a copy, and what keeps the number safe.",
  intro:
    "A session is how a website remembers that you logged in. The server makes up a long random number, notes whose it is, and your browser shows it with every click. Whoever has that number is you, so it must be protected like a password.",
  code: [
    "when a login is right:",
    `  number = ${BITS} random bits, always new`,
    "  list[number] = user, until tonight",
    "  set cookie: Secure, HttpOnly, SameSite",
    "for each request:",
    "  user = list[number in the cookie]",
    "  not there, or too old: ask to log in",
    "at logout: remove list[number]",
  ],
  steps,
  questions: [
    {
      after: "The browser shows it every time",
      ask: "A careless shop gives out 1001, 1002 and 1003. The thief gets 1003. What will they try?",
      options: ["To find Ann's password", "The number 1002", "To log in again"],
      answer: 1,
      why: "The numbers before their own were given to other people, who may still be logged in.",
    },
    {
      after: "A number from before the login",
      ask: "Ann logs out, and her browser forgets the cookie. The thief has a copy. Does it still work?",
      options: ["No, she has logged out", "No, a cookie works in one browser only", "Yes, until the server forgets the number"],
      answer: 2,
      why: "The server only compares numbers. It cannot see that this one comes from a copy.",
    },
  ],
  notes: [
    {
      title: "In a real program",
      paragraphs: ["Use the sessions of your framework, and check its settings. If you ever make a token yourself, it takes one line. The name of the cookie can start with __Host-, and then browsers accept it only with Secure, for this exact host and the whole site."],
      code: [
        { language: "Python", source: `import secrets\n\nnumber = secrets.token_urlsafe(16)  # 128 random bits` },
        { language: "HTTP", source: `Set-Cookie: __Host-session=…; Path=/; Secure; HttpOnly; SameSite=Lax` },
      ],
    },
    {
      title: "A list on the server, or a signed note?",
      list: [
        "A list, as in this lesson: the server can end any session at once. It has to look the number up each time.",
        "A signed token, such as a JWT: it says “this is Ann, until five o'clock”, and any server can check the signature without a list. But nobody can take it back before five.",
        "If you are not sure, use a list. If you use tokens, let them end after minutes, and renew them with a number from a list.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "The number stands in the address. Then it ends up in the history, in log files and in links that people share.",
        "It is kept in localStorage, where every program in the page can read it.",
        "The same number is kept when somebody logs in, or gets more rights.",
        "After a new password, the old sessions go on. End them all, and show people a list of their devices.",
        "The list holds the numbers themselves. Store a fingerprint of each, and a stolen list is worth nothing.",
      ],
    },
  ],
  keywords: ["session", "cookie", "session id", "login", "logout", "session hijacking", "session fixation", "jwt", "token", "httponly", "owasp"],
  related: [
    { path: "/security/cross-site-request-forgery", why: "What another site can do with your cookie, without ever seeing it." },
    { path: "/networking/http", why: "Why every request starts from nothing, and what a cookie looks like in it." },
  ],
};
