import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

const places = {
  phone: [-10.5, 6.6],
  shop: [-4.5, 6.6],
  breaker: [1.8, 6.6],
  payments: [8.2, 6.6],
} satisfies Record<string, Place>;

export type BreakerMode = "closed" | "open" | "half-open";

export type BreakerState = {
  mode: BreakerMode;
  failures: number;
  cooldown: number;
  succeeded: number;
  fastFailed: number;
  paymentErrors: number;
};

const FAILURE_LIMIT = 3;
const COOLDOWN_TICKS = 3;

/** Advances the circuit breaker by one tick of incoming traffic. */
export function nextBreaker(state: BreakerState, paymentsUp: boolean): BreakerState {
  if (state.mode === "open") {
    const cooldown = state.cooldown - 1;
    return {
      ...state,
      mode: cooldown <= 0 ? "half-open" : "open",
      cooldown: Math.max(0, cooldown),
      fastFailed: state.fastFailed + 10,
    };
  }

  if (state.mode === "half-open") {
    if (paymentsUp) {
      return { ...state, mode: "closed", failures: 0, cooldown: 0, succeeded: state.succeeded + 1 };
    }
    return {
      ...state,
      mode: "open",
      failures: FAILURE_LIMIT,
      cooldown: COOLDOWN_TICKS,
      paymentErrors: state.paymentErrors + 1,
    };
  }

  // Closed mode: normal traffic flows to payments.
  if (paymentsUp) {
    return { ...state, failures: 0, succeeded: state.succeeded + 10 };
  }
  const failures = state.failures + 1;
  const tripped = failures >= FAILURE_LIMIT;
  return {
    ...state,
    mode: tripped ? "open" : "closed",
    failures,
    cooldown: tripped ? COOLDOWN_TICKS : 0,
    paymentErrors: state.paymentErrors + 10,
  };
}

type Picture = {
  withBreaker?: boolean;
  breakerMode?: BreakerMode;
  paymentsDown?: boolean;
  shopBusy?: boolean;
  paymentLoad?: number;
  flowToShop?: number;
  flowToPay?: number;
  messages?: Entity[];
  payLabel?: string;
};

function draw({
  withBreaker,
  breakerMode = "closed",
  paymentsDown,
  shopBusy,
  paymentLoad,
  flowToShop,
  flowToPay,
  messages = [],
  payLabel,
}: Picture): Scene {
  const way = (from: string, to: string, flow?: number, tone?: Tone) =>
    flow === undefined ? line(from, to, tone) : traffic(from, to, flow);

  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "customer"),
    ...machine("server", "shop", places.shop, "shop", { tone: shopBusy ? "active" : undefined }),
    way("phone", "shop", flowToShop),
    ...machine("server", "payments", places.payments, payLabel ?? (paymentsDown ? "payments (down)" : "payments"), {
      down: paymentsDown,
      load: paymentLoad,
      tone: paymentLoad && paymentLoad > 0.9 ? "active" : undefined,
    }),
  ];

  if (withBreaker) {
    const label =
      breakerMode === "open"
        ? "breaker: OPEN"
        : breakerMode === "half-open"
          ? "breaker: HALF-OPEN"
          : "breaker: CLOSED";
    const tone: Tone | undefined = breakerMode === "open" ? "active" : breakerMode === "half-open" ? "base" : "done";
    entities.push(
      ...machine("gate", "breaker", places.breaker, label, { tone }),
      way("shop", "breaker", flowToShop),
      breakerMode === "open" ? line("breaker", "payments", "muted") : way("breaker", "payments", flowToPay),
    );
  } else {
    entities.push(way("shop", "payments", flowToPay));
  }

  return { entities: [...entities, ...messages], focus: ["phone", "shop", "payments"] };
}

const steps: Step[] = [
  {
    title: "A small glitch breaks one request",
    text: "The shop calls payments to charge a card. Once in a while a single packet drops or times out, even though payments is healthy.",
    scene: draw({
      messages: [message("err1", "shop", rightOf(places.shop), { text: "err", tone: "active", from: "payments", size: 0.78 })],
    }),
    counters: counters({ Attempt: 1, Result: "Timed out" }),
  },
  {
    title: "Retry once, and it works",
    text: "If the shop tries again right away, the second attempt reaches payments cleanly and the customer never notices the hiccup.",
    callout: { kind: "idea", text: "Retries fix brief, rare glitches automatically." },
    scene: draw({
      messages: [message("ok1", "shop", rightOf(places.shop), { text: "ok", tone: "done", from: "payments", size: 0.78 })],
    }),
    counters: counters({ Attempt: 2, Result: "Success" }),
    lines: [0, 1],
  },
  {
    title: "When retries turn into a storm",
    text: "Now payments is overloaded. Every slow request triggers 3 immediate retries from every server—multiplying traffic by 4× and crushing payments even harder.",
    callout: { kind: "watch-out", text: "Immediate retries hit a struggling service hardest right when it needs room to recover." },
    scene: draw({
      shopBusy: true,
      paymentLoad: 1,
      flowToShop: 1,
      flowToPay: 2.5,
      messages: [
        message("r1", "payments", leftOf(places.payments, 0, 1.3), { text: "×4", tone: "active", from: "shop", size: 0.78 }),
      ],
    }),
    counters: counters({ "Incoming": "100 / s", "With retries": "400 / s" }),
  },
  {
    title: "Wait longer each time, with jitter",
    text: "Wait 100 ms, then 200 ms, then 400 ms (exponential backoff), and add a small random delay (jitter) so thousands of callers do not retry on the exact same millisecond.",
    scene: draw({
      flowToShop: 1,
      flowToPay: 0.7,
      paymentLoad: 0.6,
      messages: [message("jit", "payments", leftOf(places.payments), { text: "wait", tone: "base", from: "shop", size: 0.78 })],
    }),
    counters: counters({ Delays: "100, 200, 400 ms", Jitter: "Random ±25%" }),
    lines: [1],
  },
  {
    title: "Still failing? Trip the circuit breaker",
    text: "Put a circuit breaker in front of payments. While healthy, it stays closed. After 3 failures in a row, it flips open and stops sending calls to payments.",
    callout: { kind: "idea", text: "Like an electrical breaker, it cuts the wire before the overload spreads." },
    scene: draw({
      withBreaker: true,
      breakerMode: "open",
      paymentsDown: true,
      messages: [message("trip", "breaker", leftOf(places.breaker), { text: "OPEN", tone: "active", from: "shop", size: 0.78 })],
    }),
    counters: counters({ Breaker: "OPEN", "Calls to pay": "0 / s" }),
    lines: [2, 3, 4],
  },
  {
    title: "Fail fast to protect the shop",
    text: "While open, new checkouts get a fast 1 ms fallback instead of hanging for 5 seconds. The shop stays responsive for browsing, and payments gets quiet time to recover.",
    scene: draw({
      withBreaker: true,
      breakerMode: "open",
      paymentsDown: true,
      flowToShop: 1,
      messages: [message("ff", "phone", rightOf(places.phone), { text: "later", tone: "base", from: "shop", size: 0.78 })],
    }),
    counters: counters({ "Wait time": "1 ms", "Shop threads": "Free" }),
    lines: [3, 4],
  },
  {
    title: "Test carefully with Half-Open",
    text: "After a short cool-down, the breaker moves to half-open and lets just one test request through. If payments is still broken, it snaps right back to open.",
    scene: draw({
      withBreaker: true,
      breakerMode: "half-open",
      flowToShop: 1,
      flowToPay: 0.2,
      paymentLoad: 0.2,
      messages: [message("probe", "payments", leftOf(places.payments), { text: "test?", tone: "base", from: "breaker", size: 0.78 })],
    }),
    counters: counters({ Breaker: "HALF-OPEN", "Test probes": 1 }),
    lines: [5, 6],
  },
  {
    title: "Success closes the circuit again",
    text: "The single probe succeeds! The breaker flips back to closed, and full checkout traffic flows smoothly again.",
    scene: draw({
      withBreaker: true,
      breakerMode: "closed",
      flowToShop: 1,
      flowToPay: 1,
      paymentLoad: 0.4,
      messages: [message("heal", "breaker", rightOf(places.breaker), { text: "ok", tone: "done", from: "payments", size: 0.78 })],
    }),
    counters: counters({ Breaker: "CLOSED", "Calls to pay": "100 / s" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Retry brief glitches with backoff and jitter, and stop retrying when a service is truly down. A circuit breaker fails fast, shields the rest of the site, and tests recovery automatically. Switch to Live and break payments yourself.",
    scene: draw({ withBreaker: true, breakerMode: "closed", flowToShop: 1, flowToPay: 1, paymentLoad: 0.4 }),
  },
];

export const live: Live<BreakerState> = {
  machines: [{ id: "payments", name: "payments" }],
  every: 1.5,
  start: { mode: "closed", failures: 0, cooldown: 0, succeeded: 0, fastFailed: 0, paymentErrors: 0 },
  next: (state, up) => nextBreaker(state, up[0]),
  show: (state, up) => {
    const payUp = up[0];
    const title =
      state.mode === "open"
        ? "Breaker is OPEN (failing fast)"
        : state.mode === "half-open"
          ? "Breaker is HALF-OPEN (probing)"
          : !payUp
            ? `Payments failing (${state.failures} of ${FAILURE_LIMIT})`
            : "Breaker is CLOSED (normal traffic)";
    const text =
      state.mode === "open"
        ? `Payments gets zero traffic so it can recover. Cool-down left: ${state.cooldown} ticks. Start payments again when ready.`
        : state.mode === "half-open"
          ? "Sending one test request to check whether payments has recovered."
          : !payUp
            ? "Requests to payments are failing. After 3 failures in a row, the breaker trips open."
            : "Requests flow through the breaker to payments. Click payments to stop it and watch the breaker trip.";

    return {
      title,
      text,
      scene: draw({
        withBreaker: true,
        breakerMode: state.mode,
        paymentsDown: !payUp,
        flowToShop: 1,
        flowToPay: state.mode === "open" ? undefined : state.mode === "half-open" ? 0.25 : 1,
        paymentLoad: !payUp ? undefined : state.mode === "half-open" ? 0.2 : 0.45,
        messages:
          state.mode === "open"
            ? [message("fast", "phone", rightOf(places.phone), { text: "fast err", tone: "base", from: "shop", size: 0.78 })]
            : state.mode === "half-open"
              ? [message("test", "payments", leftOf(places.payments), { text: "1?", tone: "base", from: "breaker", size: 0.78 })]
              : undefined,
      }),
      counters: counters({
        Breaker: state.mode.toUpperCase(),
        Succeeded: state.succeeded,
        "Fast-failed": state.fastFailed,
        "Pay errors": state.paymentErrors,
      }),
      lines: state.mode === "open" ? [3, 4] : state.mode === "half-open" ? [5, 6] : [0, 1],
    };
  },
};

export const build: BuildSteps = (values) => {
  const maxRetries = readNumber(values.retries, "Max retries", 1, 5);
  const failCount = readNumber(values.failures, "Failures in a row", 1, 6);
  if (typeof maxRetries === "string") return { error: maxRetries };
  if (typeof failCount === "string") return { error: failCount };

  const recovered = failCount <= maxRetries;
  const attempts = Math.min(failCount, maxRetries) + (recovered ? 1 : 0);
  const delays = Array.from({ length: Math.min(failCount, maxRetries) }, (_, i) => 100 * 2 ** i);
  const totalWait = delays.reduce((a, b) => a + b, 0);

  return {
    steps: [
      {
        title: `${count(failCount, "failure")} in a row`,
        text: `With up to ${count(maxRetries, "retry", "retries")}, backoff waits ${delays.join(" + ")} = ${totalWait} ms before ${recovered ? "trying once more" : "giving up"}.`,
        scene: draw({
          withBreaker: true,
          breakerMode: "closed",
          flowToPay: 0.7,
          messages: [message("try", "payments", leftOf(places.payments), { text: `${attempts}x`, tone: "base", from: "breaker", size: 0.78 })],
        }),
        counters: counters({ Attempts: attempts, "Backoff wait": `${totalWait} ms` }),
        lines: [0, 1],
      },
      {
        title: recovered ? "Retry succeeded" : "Retries exhausted — breaker opens",
        text: recovered
          ? `Payments recovered on attempt ${attempts}, so the customer got an answer after ${totalWait} ms of backoff.`
          : `All ${attempts} attempts failed. Stop retrying and trip the breaker open to protect the rest of the system.`,
        scene: draw({
          withBreaker: true,
          breakerMode: recovered ? "closed" : "open",
          paymentsDown: !recovered,
          messages: [
            message("res", recovered ? "shop" : "breaker", recovered ? rightOf(places.shop) : leftOf(places.breaker), {
              text: recovered ? "ok" : "OPEN",
              tone: recovered ? "done" : "active",
              from: recovered ? "payments" : "shop",
              size: 0.78,
            }),
          ],
        }),
        counters: counters({ Outcome: recovered ? "Succeeded" : "Breaker OPEN", "Total attempts": attempts }),
        lines: recovered ? [0, 1] : [2, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "retries-and-circuit-breakers",
  title: "Retries and Circuit Breakers",
  seoTitle: "Retries & Circuit Breakers Explained Visually",
  description:
    "See how naive retries cause cascading failures, how exponential backoff with jitter calms traffic, and how circuit breakers fail fast and heal.",
  intro:
    "Retrying a failed call fixes rare hiccups, but retrying blindly during an outage turns a small slowdown into a full retry storm. Pairing backoff with a circuit breaker stops the flood, fails fast, and tests recovery automatically.",
  code: [
    "try call(payments):",
    "  on glitch: wait 2^attempt * 100ms + jitter",
    "if recent_failures >= 3:",
    "  breaker = OPEN     // fail fast in 1 ms",
    "  return fallback",
    "after cool_down: breaker = HALF_OPEN",
    "if 1 probe succeeds: breaker = CLOSED",
  ],
  steps,
  input: [
    { name: "retries", label: "Max retries, 1 to 5", value: "2" },
    { name: "failures", label: "Failures in a row, 1 to 6", value: "4" },
  ],
  live: true,
  questions: [
    {
      after: "When retries turn into a storm",
      ask: "Why do immediate retries make an overloaded server worse?",
      options: [
        "They multiply traffic when capacity is lowest",
        "They delete the server's cache",
        "They slow down DNS lookups",
      ],
      answer: 0,
      why: "Each failing request turns into 3–4 new requests, burying the struggling server under extra load.",
    },
    {
      after: "Fail fast to protect the shop",
      ask: "How does an open circuit breaker know when payments is healthy again?",
      options: [
        "It stays open until an engineer restarts it",
        "After a cool-down, it sends one probe in half-open",
        "It sends all traffic back every 100 ms",
      ],
      answer: 1,
      why: "In half-open, one probe tests the waters without risking another full traffic flood.",
    },
  ],
  notes: [
    {
      title: "The three circuit breaker states",
      list: [
        "Closed: normal flow. Failures are counted; if they cross a threshold, the breaker opens.",
        "Open: calls fail immediately in ~1 ms without touching the broken service, giving it space to recover.",
        "Half-open: after a cool-down timer, one (or a few) probe requests test whether the service is well again.",
      ],
    },
    {
      title: "Safe retries need idempotency",
      paragraphs: [
        "Before retrying a payment or order creation, make sure the server checks an idempotency key so a timed-out request that actually succeeded is never charged twice.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Retrying without a cap or without jitter, causing synchronized thundering herds.",
        "Retrying inside every layer (browser → gateway → API → worker): 3 retries at 3 layers becomes 27× traffic.",
        "Opening the breaker on 4xx user errors (like a wrong password) instead of 5xx/timeout faults.",
      ],
    },
  ],
  keywords: ["circuit breaker", "retry storm", "exponential backoff", "jitter", "cascading failure", "fail fast", "half open", "resilience"],
  related: [
    { path: "/system-design/load-balancing", why: "Health checks take failed servers out of rotation at the edge." },
    { path: "/system-design/message-queues", why: "Buffer work instead of failing when a downstream worker is slow." },
  ],
};
