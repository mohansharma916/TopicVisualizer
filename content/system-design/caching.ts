import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, count, counters, FLAT, line, listing, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

const CACHE_MS = 1;
const DATABASE_MS = 50;

type Event = { key: string; hit: boolean; evicted?: string; slots: (string | null)[]; oldest: string; hits: number; total: number };

/** A real least-recently-used cache. It records what happens for each request, and the lesson draws that record. */
export function run(keys: string[], size: number): Event[] {
  const slots: (string | null)[] = Array(size).fill(null);
  let byUse: string[] = []; // least recently used first
  let hits = 0;
  return keys.map((key, i) => {
    const hit = slots.includes(key);
    let evicted: string | undefined;
    if (hit) {
      hits++;
    } else {
      if (byUse.length === size) evicted = byUse.shift()!;
      slots[slots.indexOf(evicted ?? null)] = key;
    }
    byUse = [...byUse.filter((k) => k !== key), key];
    return { key, hit, evicted, slots: [...slots], oldest: byUse[0], hits, total: i + 1 };
  });
}

/** Average milliseconds per request. A miss pays for looking in the cache as well as for the database. */
export const averageTime = (hitRate: number) => CACHE_MS + (1 - hitRate) * DATABASE_MS;

const places = { phone: [-9.5, 7], app: [-4.5, 7], cache: [2, 1], database: [2, 13] } satisfies Record<string, Place>;
const slotPlace = (i: number) => rightOf(places.cache, i, 1.9);

type Picture = {
  slots?: (string | null)[];
  /** The item being used now. */
  used?: string;
  messages?: Entity[];
  active?: keyof typeof places;
  noCache?: boolean;
  names?: { cache?: string; database?: string };
  /** The share of a steady stream of customers that the cache can answer. Left out when the step follows single requests. */
  hitRate?: number;
};

function draw({ slots = [null, null, null], used, messages = [], active, noCache, names = {}, hitRate }: Picture): Scene {
  const way = (from: string, to: string, flow: number) => (hitRate === undefined ? line(from, to) : traffic(from, to, flow));
  const tone = (name: string) => (name === active ? "active" : undefined);
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "customer"),
    ...machine("server", "app", places.app, "web server"),
    ...machine("database", "database", places.database, names.database ?? `database, ${DATABASE_MS} ms`, { tone: tone("database") }),
    way("phone", "app", 1),
    way("app", "database", 1 - (hitRate ?? 0)),
  ];
  if (!noCache) {
    entities.push(...machine("cache", "cache", places.cache, names.cache ?? `cache, ${CACHE_MS} ms`, { tone: tone("cache") }), way("app", "cache", 1));
    slots.forEach((key, i) => {
      const { at } = message("", "", slotPlace(i), { size: 1 });
      entities.push({ kind: "block", id: `slot${i}`, at, size: [1, 1, FLAT], tone: "muted" });
      if (key) {
        entities.push(message(`item${key}`, "cache", slotPlace(i), { text: key, tone: key === used ? "done" : "base", from: "database", z: FLAT }));
      }
    });
  }
  return { entities: [...entities, ...messages] };
}

/** The answer on its way to the customer, from wherever it was found. */
const reply = (event: Event, lower = 0) =>
  message(`reply${event.total}`, "phone", [places.phone[0] + 2.3, places.phone[1] + 0.4 + lower], { text: event.key, tone: "done", from: event.hit ? "cache" : "database" });

const scoreOf = ({ hits, total }: Event) =>
  counters({
    Hits: `${hits} of ${total}`,
    "Hit rate": `${Math.round((hits / total) * 100)}%`,
    "Average time": `${Math.round(averageTime(hits / total))} ms`,
  });

const picture = (event: Event) => draw({ slots: event.slots, used: event.key, messages: [reply(event)] });

const requests = ["A", "A", "B", "C", "A", "D"];
const events = run(requests, 3);
const last = events.at(-1)!;

const steps: Step[] = [
  {
    title: "The same question, again and again",
    text: `A thousand customers open the same product page, product A. Each time, the server asks the database, and each time that takes ${DATABASE_MS} ms. The answer is the same every time.`,
    scene: draw({ noCache: true, hitRate: 0, active: "database", messages: [message("ask", "database", leftOf(places.database), { text: "A", from: "phone" })] }),
    counters: counters({ "Average time": `${DATABASE_MS} ms` }),
  },
  {
    title: "Keep recent answers nearby",
    text: `A cache is a small, fast store that sits in memory. Looking there takes about ${CACHE_MS} ms in this example. It is much smaller than the database, so it can hold only some answers. Ours has room for three.`,
    callout: { kind: "idea", text: "Remember an answer you have already paid for, in case somebody asks again." },
    scene: draw({}),
  },
  {
    title: "Look in the cache first",
    text: "A customer asks for product A. The server looks in the cache first. It is empty, so A is not there. This is called a miss.",
    scene: draw({ active: "cache", messages: [message("ask", "cache", leftOf(places.cache), { text: "A", tone: "active", from: "phone" })] }),
    lines: [0],
  },
  {
    title: "On a miss, ask and keep a copy",
    text: `The server asks the database, answers the customer, and puts a copy of A in the cache. This first request took ${CACHE_MS + DATABASE_MS} ms, slightly longer than before.`,
    scene: picture(events[0]),
    counters: scoreOf(events[0]),
    lines: [2, 3, 4],
  },
  {
    title: "The next customer gets a hit",
    text: `Somebody else asks for A. It is in the cache, so the answer takes ${CACHE_MS} ms, and the database does no work at all. This is called a hit.`,
    scene: picture(events[1]),
    counters: scoreOf(events[1]),
    lines: [0, 1],
  },
  {
    title: "Two more misses fill the cache",
    text: "Customers ask for B and then C. Both are new, so both are misses, and both are kept. All three places are now taken.",
    scene: draw({ slots: events[3].slots, messages: [reply(events[2]), reply(events[3], 2.6)] }),
    counters: scoreOf(events[3]),
    lines: [2, 3, 4],
  },
  {
    title: "A is used again",
    text: "Another hit for A. The cache also notes that A was just used. B has now gone unused for the longest time.",
    scene: picture(events[4]),
    counters: scoreOf(events[4]),
    lines: [0, 1],
  },
  {
    title: "The cache is full, so B must go",
    text: "A customer asks for D. There is no room, so the cache drops B, the one that has gone unused the longest. If B is needed again, the database still has it.",
    callout: { kind: "idea", text: "This rule is called least recently used, or LRU. What was used lately is likely to be used again." },
    scene: picture(last),
    counters: scoreOf(last),
    lines: [2, 3, 4],
  },
  {
    title: "What if the price changes?",
    text: "The price of A goes up in the database, but the cache still holds the old page. Customers would see the wrong price. So when A changes, delete it from the cache. The next request fetches the new one.",
    callout: { kind: "watch-out", text: "Also give every item an end time, so a forgotten copy cannot stay wrong for ever." },
    scene: draw({
      slots: last.slots.map((key) => (key === "A" ? null : key)),
      active: "database",
      messages: [message("change", "database", leftOf(places.database), { text: "A", tone: "active", from: "app" })],
    }),
    lines: [5],
  },
  {
    title: "The hit rate decides everything",
    text: `At 50% hits, a request takes ${averageTime(0.5)} ms on average. At 90% it takes ${averageTime(0.9).toFixed(0)} ms. The database then gets only one request in ten.`,
    callout: { kind: "cost", text: "A cache costs memory, and copies can be wrong. With few repeated questions it is not worth it." },
    scene: {
      entities: bars(
        [0.9, 0.5, 0].map((hitRate) => ({ name: `${hitRate * 100}%`, value: averageTime(hitRate), label: `${averageTime(hitRate).toFixed(0)} ms` })),
      ),
    },
  },
  {
    title: "The whole idea",
    text: "Look in the fast place first. If the answer is missing, get it from the slow place and keep a copy. Drop what has gone unused the longest, and delete copies when the original changes.",
    scene: draw({ slots: last.slots, hitRate: 0.7 }),
  },
];

export const build: BuildSteps = (values) => {
  const size = readNumber(values.size, "Room in the cache", 1, 4);
  if (typeof size === "string") return { error: size };
  const keys = values.keys.toUpperCase().split(/[\s,]+/).filter(Boolean);
  if (keys.length < 2 || keys.length > 10) return { error: `Enter between 2 and 10 requests. You entered ${keys.length}.` };
  const wrong = keys.find((key) => !/^[A-Z]$/.test(key));
  if (wrong) return { error: `"${wrong.slice(0, 20)}" can't be used. Use single letters, such as A, B, A.` };
  const record = run(keys, size);
  const { hits, total } = record.at(-1)!;
  return {
    steps: [
      {
        title: `Room for ${count(size, "item")}`,
        text: `The cache starts empty. Customers ask for ${listing(keys)}, in that order.`,
        scene: draw({ slots: Array(size).fill(null) }),
      },
      ...record.map((event, i): Step => {
        const next = i < record.length - 1 && size > 1 ? ` ${event.oldest} has now gone unused the longest.` : "";
        return {
          title: event.hit ? `${event.key} is a hit` : event.evicted ? `${event.key} is a miss, and ${event.evicted} must go` : `${event.key} is a miss`,
          text: event.hit
            ? `${event.key} is in the cache, so the answer takes ${CACHE_MS} ms.${next}`
            : `${event.key} is not in the cache. The database answers, and a copy is kept${event.evicted ? ` in the place of ${event.evicted}` : ""}.${next}`,
          scene: picture(event),
          counters: scoreOf(event),
          lines: event.hit ? [0, 1] : [2, 3, 4],
        };
      }),
      {
        title: `${hits} of ${count(total, "request")} were hits`,
        text:
          hits === 0
            ? "Nothing was asked for again while it was still in the cache, so the cache only added work. Try more repeats, or more room."
            : `The average request took ${Math.round(averageTime(hits / total))} ms, instead of ${DATABASE_MS} ms without a cache.`,
        scene: draw({ slots: record.at(-1)!.slots }),
        counters: scoreOf(record.at(-1)!),
      },
    ],
  };
};

export const python = `from collections import OrderedDict

class LRUCache:
    def __init__(self, size):
        self.size = size
        self.items = OrderedDict()   # least recently used first

    def get(self, key, load):
        if key in self.items:
            self.items.move_to_end(key)
            return self.items[key]
        value = load(key)            # ask the database
        self.items[key] = value
        if len(self.items) > self.size:
            self.items.popitem(last=False)
        return value

    def delete(self, key):
        self.items.pop(key, None)`;

export const lesson: Lesson = {
  subject: "system-design",
  slug: "caching",
  title: "Caching",
  seoTitle: "Caching Explained: Hits, Misses and LRU, Animated",
  description:
    "See how a cache answers repeated questions fast, what a hit and a miss cost, and which item goes when it is full. Try your own requests.",
  intro:
    "A cache is a small, fast store that keeps answers likely to be needed again. If the answer is there, you skip the slow database. If it is not, you fetch it once and keep a copy.",
  code: [
    "if key is in the cache:       # a hit",
    "  return the copy",
    "value = ask the database      # a miss",
    "keep a copy, drop the least recently used",
    "return value",
    "when the data changes: delete its copy",
  ],
  steps,
  input: [
    { name: "keys", label: "Requests, up to 10 letters", value: "A, B, A, C, A, D, B" },
    { name: "size", label: "Room in the cache, 1 to 4", value: "2" },
  ],
  questions: [
    {
      after: "On a miss, ask and keep a copy",
      ask: "Somebody else asks for A. How long does the answer take now?",
      options: ["1 ms", "50 ms", "51 ms"],
      answer: 0,
      why: "It is in the cache, so the database is not asked.",
    },
    {
      after: "A is used again",
      ask: "The cache holds A, B and C, and it is full. Now somebody asks for D. Which one is dropped?",
      options: ["A", "B", "C"],
      answer: 1,
      why: "A was just used and C is quite new. B has gone unused the longest.",
    },
  ],
  notes: [
    {
      title: "Caching in code",
      paragraphs: ["Here load is the function that asks the database. Real systems often use a shared cache such as Redis or Memcached, so that every server sees the same copies."],
      code: [{ language: "Python", source: python }],
    },
    {
      title: "Where caches live",
      list: [
        "In your browser, for images and scripts you have already downloaded.",
        "In a CDN, close to customers in many cities.",
        "Next to the servers, as in this lesson.",
        "Inside the database and the processor, without you asking.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Forgetting to delete or refresh a copy when the original changes.",
        "Keeping one customer's private page under a key that other customers share.",
        "Letting many copies end at the same moment. All the requests then hit the database at once.",
        "Relying on the cache to survive. It can be emptied at any time, so the system must still work without it.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: [
        "Use a cache when the same things are read often and change rarely, and when a slightly old answer does no harm. Measure the hit rate: it tells you if the cache is worth having.",
      ],
    },
  ],
  keywords: ["cache", "lru", "least recently used", "hit rate", "redis", "memcached", "cache invalidation", "ttl", "eviction", "cdn"],
  related: [
    { path: "/algorithms/linked-list", why: "Many LRU caches keep their order of use in a linked list." },
    { path: "/system-design/how-a-request-travels", why: "See the long trip that a cache close to the customer avoids." },
  ],
};
