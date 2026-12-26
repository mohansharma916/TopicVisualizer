import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity } from "@/lib/scene";
import { count, counters, readNumber, readNumbers, thousands } from "../kit";
import { message, traffic, type Place } from "../machines";
import { theatre } from "../security";

type Result = { at: number; allowed: boolean; /** Tokens left afterwards, in whole ones. */ left: number };

/** A token bucket. It starts full, gets one token every `every` seconds, and each request takes one. */
export function bucket(times: number[], size: number, every: number): Result[] {
  let [tokens, last] = [size, times[0] ?? 0];
  return times.map((at) => {
    tokens = Math.min(size, tokens + (at - last) / every);
    last = at;
    const allowed = tokens >= 1;
    if (allowed) tokens--;
    return { at, allowed, left: Math.floor(tokens) };
  });
}

const SIZE = 5;
const EVERY = 12; // seconds, so 5 a minute
const PINS = 10_000;
const FAST = 100; // guesses a second

const gate: Place = [-1, 5];
const draw = theatre(
  {
    sender: { piece: "phone", place: [-10, 5], name: "visitor" },
    gate: { piece: "gate", place: gate, name: "limiter" },
    server: { piece: "server", place: [10, 5], name: "login server" },
  },
  [
    ["sender", "gate"],
    ["gate", "server"],
  ],
);

/** Requests that never stop coming, over the line that is there. */
const flood = (to: string): Entity => ({ ...traffic("sender", to, 3), id: `flood-${to}`, tone: "active" });

/** The bucket: a row of places above the limiter, and the tokens left in it. */
const tokens = (left: number, size = SIZE): Entity[] =>
  Array.from({ length: size }, (_, i): Entity[] => {
    const at: Place = [gate[0] + (i - (size - 1) / 2) * 2.2, 0];
    const { at: corner } = message("", "", at, { size: 0.8 });
    const place: Entity = { kind: "platform", id: `place${i}`, at: [corner[0] - 0.1, corner[1] - 0.1], size: [1, 1] };
    return i < left ? [place, message(`token${i}`, "gate", at, { size: 0.8 })] : [place];
  }).flat();

/** Requests that got through stand at the server. Refused ones lie flat before the limiter. */
function requests(results: Result[], first = 1): Entity[] {
  let [through, refused] = [0, 0];
  return results.map(({ allowed }, i) => {
    const place: Place = allowed ? [7.4 - 1.5 * through++, 5.4] : [-3.6 - 1.5 * refused++, 5.4];
    const block = message(`r${first + i}`, allowed ? "server" : "gate", place, { text: String(first + i), size: 0.7, from: "sender", tone: allowed ? "done" : "active" });
    return allowed ? block : { ...block, size: [0.7, 0.7, 0.12] };
  });
}

const rush = bucket([0, 0, 0, 0, 0, 0, 0, 0, 12], SIZE, EVERY);
const perMinute = 60 / EVERY;
export const secondsWithout = PINS / FAST;
export const hoursWith = Math.round(PINS / perMinute / 60);

const steps: Step[] = [
  {
    title: "A program that never gets tired",
    text: `A lock on a website has a code of four digits. A person would give up after ten tries. A program sends ${FAST} guesses a second, and after ${secondsWithout} seconds it has tried all ${thousands(PINS)}.`,
    scene: draw({ without: ["gate"], names: { sender: "attacker" }, red: ["sender"], props: [flood("server"), ...[1, 2, 3, 4].map((n) => message(`r${n}`, "server", [7.4 - 1.5 * (n - 1), 5.4], { text: String(n), size: 0.7, tone: "active" }))] }),
    counters: counters({ "Possible codes": thousands(PINS), "Time to try all": `${secondsWithout} seconds` }),
  },
  {
    title: "Put a limiter in front",
    text: `Each visitor gets a bucket with ${SIZE} tokens. The limiter stands before the server, and every request must pay with one token. This method is called a token bucket.`,
    callout: { kind: "idea", text: "Slow the program down so much that guessing is no longer worth it." },
    scene: draw({ props: tokens(SIZE) }),
    counters: counters({ Tokens: `${SIZE} of ${SIZE}` }),
    lines: [0],
  },
  {
    title: "The first ones pass",
    text: "Three requests arrive together. Each takes a token and goes on to the server. A person who types quickly, or opens three pages at once, does not notice anything.",
    scene: draw({ props: [...tokens(rush[2].left), ...requests(rush.slice(0, 3))] }),
    counters: counters({ Tokens: `${rush[2].left} of ${SIZE}`, Passed: 3, Refused: 0 }),
    lines: [2, 3],
  },
  {
    title: "The bucket is empty",
    text: "Five more arrive at once. Two find a token. The other three are sent back at the limiter with the number 429: too many requests. The server does not even see them.",
    scene: draw({ props: [...tokens(rush[7].left), ...requests(rush.slice(3, 8), 4)] }),
    counters: counters({ Tokens: `${rush[7].left} of ${SIZE}`, Passed: 5, Refused: 3 }),
    lines: [2, 3, 4],
  },
  {
    title: "It fills up slowly",
    text: `Every ${EVERY} seconds a new token drops into the bucket, until it is full again. So the next request passes, and then it is time to wait. In the long run, that is ${perMinute} a minute.`,
    callout: { kind: "idea", text: "The size allows a short rush. The refill sets the steady pace." },
    scene: draw({ props: [...tokens(rush[8].left), ...requests(rush.slice(8), 9)] }),
    counters: counters({ Tokens: `${rush[8].left} of ${SIZE}`, "Per minute": perMinute }),
    lines: [1, 2, 3],
  },
  {
    title: `Guessing takes ${hoursWith} hours`,
    text: `At ${perMinute} a minute, all ${thousands(PINS)} codes take ${hoursWith} hours. That is long enough to notice, and to ask for another proof after a few wrong tries. A longer code would help as well.`,
    scene: draw({ names: { sender: "attacker" }, red: ["sender"], props: tokens(0) }),
    counters: counters({ Before: `${secondsWithout} seconds`, Now: `${hoursWith} hours` }),
  },
  {
    title: "Whose bucket is it?",
    text: "One bucket for each address on the network stops one computer. But an attacker may use thousands. So logins also count wrong tries for each account, wherever they come from.",
    callout: { kind: "watch-out", text: "A whole school can share one address. A limit that is too strict locks out everybody." },
    scene: draw({ props: [...tokens(2), ...requests([{ at: 0, allowed: true, left: 2 }])] }),
    lines: [0],
  },
  {
    title: "When the whole world knocks",
    text: "In a denial-of-service attack, thousands of computers fill the line itself. Then no limiter at your door can help. A large network in front of your server must stop it earlier.",
    callout: { kind: "cost", text: "Few can do this alone. Most sites pay a provider that can take the load." },
    scene: draw({ names: { sender: "thousands" }, red: ["sender"], props: [flood("gate"), ...tokens(0), ...requests(Array.from({ length: 3 }, () => ({ at: 0, allowed: false, left: 0 })), 20)] }),
    lines: [4],
  },
  {
    title: "The whole idea",
    text: "Give each visitor a bucket of tokens that fills up slowly. A request costs one, and without a token it is refused. People hardly notice, and programs that guess or flood are slowed to a crawl.",
    scene: draw({ props: [...tokens(3), ...requests([{ at: 0, allowed: true, left: 3 }])] }),
  },
];

export const build: BuildSteps = (values) => {
  const size = readNumber(values.size, "Tokens in the bucket", 1, 6);
  const every = readNumber(values.every, "Seconds for a new token", 1, 60);
  for (const value of [size, every]) if (typeof value === "string") return { error: value };
  const times = readNumbers(values.times, 1, 12);
  if (typeof times === "string") return { error: times };
  if (times.some((time, i) => time < (times[i - 1] ?? 0))) return { error: "The times must go up, because time does. For example: 0, 0, 5, 20" };

  const [full, wait] = [size as number, every as number];
  const results = bucket(times, full, wait);
  const moments = [...new Set(times)];
  return {
    steps: [
      {
        title: `${count(full, "token")}, one more every ${wait === 1 ? "second" : `${wait} seconds`}`,
        text: "The bucket is full at the start. Follow your requests and watch the tokens.",
        scene: draw({ props: tokens(full, full) }),
        counters: counters({ Tokens: `${full} of ${full}` }),
        lines: [0],
      },
      ...moments.map((moment): Step => {
        const first = times.indexOf(moment);
        const now = results.slice(first, times.lastIndexOf(moment) + 1);
        const [so, passed] = [results.slice(0, first + now.length), now.filter(({ allowed }) => allowed).length];
        const refused = now.length - passed;
        return {
          title: `After ${count(moment, "second")}`,
          text: `${count(now.length, "request arrives", "requests arrive")}. ${passed} ${passed === 1 ? "finds" : "find"} a token, and ${refused} ${refused === 1 ? "is" : "are"} refused.`,
          // shortcut: a row shows six requests; more in the same moment are only counted, enough for the lesson
          scene: draw({ props: [...tokens(now.at(-1)!.left, full), ...requests(now, first + 1).slice(0, 6)] }),
          counters: counters({ Tokens: `${now.at(-1)!.left} of ${full}`, Passed: so.filter(({ allowed }) => allowed).length, Refused: so.filter(({ allowed }) => !allowed).length }),
          lines: refused > 0 ? [1, 2, 3, 4] : [1, 2, 3],
        };
      }),
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "rate-limiting",
  title: "Rate Limiting",
  seoTitle: "Rate Limiting and the Token Bucket, Animated",
  description:
    "Watch a token bucket stop a program that guesses codes, without bothering people. Set the size and refill yourself, and send your own requests.",
  intro:
    "Rate limiting lets each visitor send only so many requests in a time. A token bucket allows a short rush and then a steady pace. It slows down programs that guess passwords, copy everything or flood a server.",
  code: [
    "bucket = one for each visitor, full at first",
    "add a token every 12 seconds, up to 5",
    "if the bucket has a token:",
    "  take it, and let the request pass",
    "else: refuse with 429, too many requests",
  ],
  steps,
  input: [
    { name: "times", label: "Requests, by the second they arrive", value: "0, 0, 0, 0, 1, 10, 12, 30" },
    { name: "size", label: "Tokens, 1 to 6", value: "3" },
    { name: "every", label: "New token every … s", value: "5" },
  ],
  questions: [
    {
      after: "The first ones pass",
      ask: "Two tokens are left, and five more requests arrive at once. How many pass?",
      options: ["All five", "Two", "None"],
      answer: 1,
      why: "Each one takes a token, and there is nothing left for the other three.",
    },
    {
      after: `Guessing takes ${hoursWith} hours`,
      ask: "The attacker now uses a thousand computers, each with its own bucket. What else should the server count?",
      options: ["The letters in the password", "Its own requests", "Wrong tries for each account"],
      answer: 2,
      why: "However many computers there are, they all try to open the same account.",
    },
  ],
  notes: [
    {
      title: "A token bucket in Python",
      paragraphs: ["Nobody has to drop tokens in every few seconds. It is enough to work out, at each request, how many would have arrived since the last one."],
      code: [
        {
          language: "Python",
          source: `import time

class Bucket:
    def __init__(self, size, every):
        self.size, self.every = size, every
        self.tokens, self.last = size, time.monotonic()

    def allow(self):
        now = time.monotonic()
        new = (now - self.last) / self.every
        self.tokens = min(self.size, self.tokens + new)
        self.last = now
        if self.tokens < 1:
            return False
        self.tokens -= 1
        return True`,
        },
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Counting in each server's own memory. With ten servers, a visitor gets ten buckets. Keep the count in a shared cache.",
        "Locking an account completely after wrong tries. Then an attacker can lock out anybody they like. Waiting longer each time is better.",
        "Not saying when to try again. Send the header Retry-After, so that honest programs wait.",
        "Limiting only the login. Also think of “forgot my password”, sending codes, and searches that cost a lot.",
      ],
    },
    {
      title: "Other ways to count",
      list: [
        "Fixed window: at most 5 in each minute on the clock. Simple, but 5 at the end of one minute and 5 at the start of the next make 10 in a moment.",
        "Sliding window: at most 5 in the last 60 seconds. Exact, but it has to remember the times.",
        "Leaky bucket: requests wait in line and go on at a steady pace.",
      ],
    },
  ],
  keywords: ["token bucket", "throttling", "429", "brute force", "ddos", "denial of service", "dos", "leaky bucket", "api limit"],
  related: [
    { path: "/algorithms/sliding-window", why: "Another way to count what happened in the last minute." },
    { path: "/system-design/load-balancing", why: "What to do when all the requests are honest." },
  ],
};
