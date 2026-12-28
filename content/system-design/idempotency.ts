import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** How many times a customer gets charged across `attempts` retries. */
export const chargesMade = (attempts: number, idempotent: boolean) => (idempotent ? 1 : attempts);

const places = {
  phone: [-9.5, 6.6],
  api: [-2, 6.6],
  store: [6, 2],
  bank: [6, 11.2],
} satisfies Record<string, Place>;

type Picture = {
  hasKeyStore?: boolean;
  charges: number;
  messages?: Entity[];
  bad?: boolean;
};

function draw({ hasKeyStore, charges, messages = [], bad }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "customer"),
    ...machine("server", "api", places.api, "payments API", { tone: bad ? "active" : "done" }),
    ...machine("database", "bank", places.bank, `bank (${charges}x charged)`, { tone: charges > 1 ? "active" : "done" }),
    line("phone", "api"),
    line("api", "bank"),
  ];
  if (hasKeyStore) {
    entities.push(
      ...machine("cache", "store", places.store, "idempotency keys", { tone: "done" }),
      line("api", "store"),
    );
  }
  return { entities: [...entities, ...messages], focus: ["phone", "api", "bank"] };
}

const steps: Step[] = [
  {
    title: "Ann taps “Pay \$50” once",
    text: "Ann clicks Pay \$50. Her phone sends the request to the payments API, which charges her card at the bank—and right then her subway enters a tunnel, dropping the reply!",
    scene: draw({
      charges: 1,
      messages: [message("drop", "api", leftOf(places.api), { text: "ok?", tone: "active", from: "bank", size: 0.78 })],
    }),
    counters: counters({ "Bank charged": "$50 (1x)", "Ann saw": "Network error" }),
  },
  {
    title: "Retrying without a key charges twice!",
    text: "Ann's app sees no answer, so it retries “Pay \$50”. The server thinks it is a brand-new order and charges Ann a second \$50! Network retries without protection create duplicate charges.",
    callout: { kind: "watch-out", text: "Never retry a payment or order blindly unless the server can recognize duplicates." },
    scene: draw({
      charges: 2,
      bad: true,
      messages: [message("dup", "bank", leftOf(places.bank), { text: "2x $50!", tone: "active", from: "api", size: 0.78 })],
    }),
    counters: counters({ "Bank charged": "$100 (2x!)", Retries: 1 }),
  },
  {
    title: "Attach a unique Idempotency-Key",
    text: "Before sending, Ann's phone creates one unique key for this checkout (key = k82f) and sends it with the request—and uses the exact same key on every retry.",
    callout: { kind: "idea", text: "An operation is idempotent if running it 1 time or 10 times produces the exact same result." },
    scene: draw({
      hasKeyStore: true,
      charges: 1,
      messages: [message("k1", "api", leftOf(places.api), { text: "k82f", tone: "done", from: "phone", size: 0.78 })],
    }),
    counters: counters({ Key: "k82f", "Seen before": "No" }),
    lines: [0, 1],
  },
  {
    title: "Save the key together with the result",
    text: "The payments API checks its key store, sees k82f is new, charges the bank once (\$50), and saves (k82f → ok, receipt #9) before replying.",
    scene: draw({
      hasKeyStore: true,
      charges: 1,
      messages: [
        message("savek", "store", rightOf(places.store), { text: "k82f:ok", tone: "done", from: "api", size: 0.78 }),
      ],
    }),
    counters: counters({ "Bank charged": "$50 (1x)", "Key store": "Saved k82f" }),
    lines: [2, 3, 4],
  },
  {
    title: "Retry hits the saved answer—never the bank",
    text: "The reply drops again! Ann's phone retries with the same key k82f. The API finds k82f in the store, skips the bank completely, and hands back the saved receipt #9.",
    scene: draw({
      hasKeyStore: true,
      charges: 1,
      messages: [
        message("safe", "phone", rightOf(places.phone), { text: "saved ok", tone: "done", from: "api", size: 0.78 }),
      ],
    }),
    counters: counters({ Retries: 2, "Bank charged": "$50 (still 1x)" }),
    lines: [0, 1],
  },
  {
    title: "What it costs: key storage & locking",
    text: "If two identical retries arrive at the exact same millisecond, both could read “not seen” unless you lock or insert the key uniquely first. Keys also need storage for 24+ hours.",
    callout: { kind: "cost", text: "Insert the key with a unique database constraint so two racing retries cannot both run." },
    scene: draw({ hasKeyStore: true, charges: 1 }),
    counters: counters({ "Key TTL": "24 hours", "Locking": "Unique key" }),
  },
  {
    title: "The whole idea",
    text: "Have callers generate a unique Idempotency-Key per intent, store the key and first outcome safely, and return that saved outcome on any retry. Retries become 100% safe.",
    scene: draw({ hasKeyStore: true, charges: 1 }),
  },
];

export const build: BuildSteps = (values) => {
  const attempts = readNumber(values.attempts, "Total attempts", 1, 10);
  if (typeof attempts === "string") return { error: attempts };

  const withoutKey = chargesMade(attempts, false);
  const withKey = chargesMade(attempts, true);
  return {
    steps: [
      {
        title: `Without key: ${count(withoutKey, "charge")}`,
        text: `If the phone retries ${attempts} times over flaky Wi-Fi without an Idempotency-Key, the bank sees ${withoutKey} separate charges.`,
        scene: draw({ charges: withoutKey, bad: withoutKey > 1 }),
        counters: counters({ Attempts: attempts, "Charges": withoutKey }),
      },
      {
        title: `With key: ${withKey} charge across ${attempts} tries`,
        text: `Every retry sends the same Idempotency-Key, so attempts 2 to ${attempts} return the saved receipt and charge the bank only once.`,
        scene: draw({ hasKeyStore: true, charges: withKey }),
        counters: counters({ Attempts: attempts, "Charges": withKey }),
        lines: [0, 1, 2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "idempotency",
  title: "Idempotency",
  seoTitle: "Idempotency Keys Explained With Animations",
  description:
    "See why network retries cause duplicate payments and how an Idempotency-Key with stored results makes retries completely safe.",
  intro:
    "Networks drop replies, forcing apps and message queues to retry requests. An idempotent endpoint remembers each request's unique Idempotency-Key and returns the original result instead of charging or creating it twice.",
  code: [
    "on pay(key, amount):",
    "  if key in store: return store[key]",
    "  res = bank.charge(amount)",
    "  store[key] = res   // save with key",
    "  return res",
  ],
  steps,
  input: [{ name: "attempts", label: "Total attempts (1 original + retries), 1 to 10", value: "4" }],
  questions: [
    {
      after: "Retrying without a key charges twice!",
      ask: "Who should generate the Idempotency-Key for a checkout request?",
      options: [
        "The client app once per checkout click, reused across retries",
        "The server randomly on every incoming request",
        "The database after the charge completes",
      ],
      answer: 0,
      why: "If the server created a new key per request, it could never tell a retry apart from a fresh click.",
    },
    {
      after: "Save the key together with the result",
      ask: "What if the user intentionally clicks Pay a second time for a brand-new order?",
      options: [
        "Reuse yesterday's key",
        "Generate a fresh Idempotency-Key for the new checkout intent",
        "Disable retries",
      ],
      answer: 1,
      why: "Each distinct user action gets its own new key; only retries of that same action reuse the key.",
    },
  ],
  notes: [
    {
      title: "Which HTTP methods are already idempotent?",
      list: [
        "GET, PUT and DELETE are designed to be idempotent: deleting item 7 twice still leaves item 7 deleted.",
        "POST (creating orders or charging cards) is NOT idempotent by default—which is why Stripe and payment APIs require an Idempotency-Key header.",
      ],
    },
    {
      title: "Handling concurrent racing retries",
      paragraphs: [
        "If two retries arrive simultaneously, insert (key, status='in_progress') inside a unique database key first. The second request sees the lock and returns 409 Conflict (try again shortly) rather than double-charging.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Reusing the same key when the request body changed (reject mismatched parameters with 422/400!).",
        "Saving the key only in one server's local RAM instead of a shared store.",
      ],
    },
  ],
  keywords: ["idempotency", "idempotency key", "duplicate payment", "safe retries", "stripe", "distributed systems"],
  related: [
    { path: "/system-design/retries-and-circuit-breakers", why: "Retries are only safe when the receiver is idempotent." },
    { path: "/system-design/message-queues", why: "Queues deliver at-least-once, so workers rely on idempotency too." },
  ],
};
