import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, topology, windowSlots, type LinkSpec, type NodeSpec, type Place } from "../networking";

const NODES: Record<string, Place> = {
  attacker: [-10, 4.5],
  api1: [-1, 1.5],
  api2: [-1, 7],
  db: [8.5, 4.5],
};

const LINKS: LinkSpec[] = [
  ["attacker", "api1"],
  ["attacker", "api2"],
  ["api1", "db"],
  ["api2", "db"],
];

type SlotSpec = { text: string; tone?: Tone; height?: number; pulse?: boolean };

function draw({
  green = [],
  red = [],
  pulse = [],
  pkt1,
  pkt2,
  slots,
  extra = [],
}: {
  green?: (keyof typeof NODES)[];
  red?: (keyof typeof NODES)[];
  pulse?: (keyof typeof NODES)[];
  pkt1?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone };
  pkt2?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone };
  slots: SlotSpec[];
  extra?: Entity[];
}): Scene {
  const toneOf = (id: keyof typeof NODES, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Client Threads", tone: toneOf("attacker", red.includes("attacker")), pulse: pulse.includes("attacker") },
    { id: "api1", piece: "server", place: NODES.api1, name: "Worker A", tone: toneOf("api1"), pulse: pulse.includes("api1") },
    { id: "api2", piece: "server", place: NODES.api2, name: "Worker B", tone: toneOf("api2"), pulse: pulse.includes("api2") },
    { id: "db", piece: "database", place: NODES.db, name: "Ledger DB", tone: toneOf("db"), pulse: pulse.includes("db") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt1 ? [packetAt(pkt1.id, pkt1.host, pkt1.from, leftOf(NODES[pkt1.host]), pkt1.text, { tone: pkt1.tone })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host]), pkt2.text, { tone: pkt2.tone })] : []),
    ...windowSlots("race", [-4.6, 11.5], slots),
    ...extra,
  ]);
}

const steps: Step[] = [
  {
    title: "Sequential requests work as intended",
    text: "An account holds $100. When requests arrive one at a time, Worker A reads $100, verifies balance >= 100, and writes $0 before Worker B checks and sees $0.",
    scene: draw({
      green: ["api1", "db"],
      pkt1: { id: "seq1", host: "db", from: "api1", text: "debit $100", tone: "done" },
      slots: [
        { text: "A:Read $100", tone: "done", height: 0.48 },
        { text: "A:OK>=100", tone: "done", height: 0.48 },
        { text: "A:Write $0", tone: "done", height: 0.48 },
        { text: "B:Read $0", tone: "base", height: 0.36 },
        { text: "B:Deny", tone: "done", height: 0.48 },
      ],
    }),
    counters: counters({ Balance: "$100 -> $0", Paid: "$100" }),
  },
  {
    title: "Check-then-act opens a race window",
    text: "Worker A checks the balance in step 1, then plans to debit it in step 3. The milliseconds between Time-of-Check and Time-of-Use (TOCTOU) leave the database state unlocked.",
    callout: { kind: "watch-out", text: "Any gap between reading a guard value and updating it can be raced." },
    scene: draw({
      red: ["attacker"],
      pkt1: { id: "gap1", host: "api1", from: "attacker", text: "read $100", tone: "base" },
      slots: [
        { text: "A:Check $100", tone: "base", height: 0.5 },
        { text: "GAP!", tone: "active", height: 0.65, pulse: true },
        { text: "GAP!", tone: "active", height: 0.65, pulse: true },
        { text: "A:Debit $100", tone: "base", height: 0.5 },
        { text: "free", tone: "muted", height: 0.2 },
      ],
    }),
    counters: counters({ Pattern: "Check -> Gap -> Act", State: "Unlocked" }),
    lines: [0, 1],
  },
  {
    title: "Attacker fires parallel requests",
    text: "Using concurrent threads or HTTP/2 single-packet attacks, the attacker sends two $100 withdrawals in the same millisecond so Worker A and Worker B execute side by side.",
    scene: draw({
      red: ["attacker"],
      pulse: ["attacker"],
      pkt1: { id: "par1", host: "api1", from: "attacker", text: "withdraw $100", tone: "active" },
      pkt2: { id: "par2", host: "api2", from: "attacker", text: "withdraw $100", tone: "active" },
      slots: [
        { text: "A:Start", tone: "active", height: 0.54 },
        { text: "B:Start", tone: "active", height: 0.54 },
        { text: "Parallel", tone: "active", height: 0.54 },
        { text: "Window", tone: "active", height: 0.54 },
        { text: "Open", tone: "active", height: 0.54 },
      ],
    }),
    counters: counters({ Threads: "2 concurrent", Technique: "Single-packet burst" }),
  },
  {
    title: "Both workers pass the check",
    text: "Worker B queries the ledger before Worker A commits its write. Both read $100, both evaluate balance >= 100 as true, and both authorize the payout.",
    scene: draw({
      red: ["attacker", "api1", "api2"],
      pulse: ["api1", "api2"],
      pkt1: { id: "chk1", host: "db", from: "api1", text: "sees $100", tone: "active" },
      pkt2: { id: "chk2", host: "db", from: "api2", text: "sees $100", tone: "active" },
      slots: [
        { text: "A:Read $100", tone: "active", height: 0.58 },
        { text: "B:Read $100", tone: "active", height: 0.58 },
        { text: "A:OK>=100", tone: "active", height: 0.64 },
        { text: "B:OK>=100", tone: "active", height: 0.64 },
        { text: "No Lock!", tone: "active", height: 0.3 },
      ],
    }),
    counters: counters({ "Worker A saw": "$100", "Worker B saw": "$100" }),
    lines: [0, 1],
  },
  {
    title: "Double spend commits to the ledger",
    text: "Both workers reach the debit line and pay out $100 each. The attacker pockets $200 from a $100 account, driving the balance negative—or overwriting it to $0.",
    scene: draw({
      red: ["attacker", "db"],
      pulse: ["db"],
      pkt1: { id: "pay1", host: "db", from: "api1", text: "payout #1", tone: "active" },
      pkt2: { id: "pay2", host: "db", from: "api2", text: "payout #2", tone: "active" },
      slots: [
        { text: "A:Pay $100", tone: "active", height: 0.65 },
        { text: "B:Pay $100", tone: "active", height: 0.65 },
        { text: "Total: $200", tone: "active", height: 0.72, pulse: true },
        { text: "Bal: -$100", tone: "active", height: 0.5 },
        { text: "Overdraft!", tone: "active", height: 0.5 },
      ],
    }),
    counters: counters({ Balance: "-$100", Paid: "$200 on $100" }),
    lines: [2],
  },
  {
    title: "Beyond money: coupons and temp files",
    text: "The same TOCTOU pattern lets attackers redeem one-time promo codes dozens of times, bypass API rate limiters, or swap a /tmp file for a symlink between access() and open().",
    scene: draw({
      red: ["attacker", "db"],
      slots: [
        { text: "Coupons", tone: "active", height: 0.55 },
        { text: "RateLimit", tone: "active", height: 0.55 },
        { text: "2FA Codes", tone: "active", height: 0.55 },
        { text: "/tmp Link", tone: "active", height: 0.55 },
        { text: "GiftCards", tone: "active", height: 0.55 },
      ],
    }),
    counters: counters({ Targets: "Coupons, quotas, /tmp", Root: "Non-atomic check" }),
  },
  {
    title: "Fix 1: Atomic conditional UPDATE",
    text: "Move the guard into the write itself: UPDATE accounts SET bal = bal - 100 WHERE id = ? AND bal >= 100. The database locks the row and checks inside one atomic step.",
    callout: { kind: "idea", text: "If rowsAffected == 0, deny the request—no race window exists." },
    scene: draw({
      green: ["api1", "api2", "db"],
      pkt1: { id: "atm1", host: "db", from: "api1", text: "1 row", tone: "done" },
      pkt2: { id: "atm2", host: "db", from: "api2", text: "0 rows", tone: "done" },
      slots: [
        { text: "DB Lock", tone: "done", height: 0.62 },
        { text: "A:1 row", tone: "done", height: 0.56 },
        { text: "B:0 rows", tone: "done", height: 0.36 },
        { text: "B:Denied", tone: "done", height: 0.48 },
        { text: "Bal: $0", tone: "done", height: 0.56 },
      ],
    }),
    counters: counters({ "A rows": "1 (paid)", "B rows": "0 (denied)" }),
    lines: [3, 4],
  },
  {
    title: "Fix 2: Row locks and idempotency keys",
    text: "For multi-step transfers, wrap SELECT ... FOR UPDATE inside a SERIALIZABLE transaction, and require client idempotency keys so concurrent retries cannot execute twice.",
    callout: { kind: "cost", text: "Pessimistic row locks serialize hot accounts, trading peak throughput for strict correctness." },
    scene: draw({
      green: ["api1", "api2", "db"],
      slots: [
        { text: "TX Begin", tone: "done", height: 0.52 },
        { text: "FOR UPDATE", tone: "done", height: 0.62 },
        { text: "IdempKey", tone: "done", height: 0.52 },
        { text: "Commit", tone: "done", height: 0.52 },
        { text: "Safe!", tone: "done", height: 0.58 },
      ],
    }),
    counters: counters({ Isolation: "SERIALIZABLE / FOR UPDATE", Replay: "Idempotency key" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Never split a security check and state update across separate queries under concurrency. Collapse them into an atomic conditional write, database row lock, and idempotency check.",
    scene: draw({
      green: ["api1", "api2", "db"],
      pkt1: { id: "fin1", host: "db", from: "api1", text: "atomic OK", tone: "done" },
      slots: [
        { text: "Atomic", tone: "done", height: 0.58 },
        { text: "Row Lock", tone: "done", height: 0.58 },
        { text: "IdempKey", tone: "done", height: 0.58 },
        { text: "Paid:$100", tone: "done", height: 0.58 },
        { text: "Bal: $0", tone: "done", height: 0.58 },
      ],
    }),
  },
];

export const build: BuildSteps = ({ balance, threads }) => {
  const bal = readNumber(balance, "Starting balance", 100, 1000);
  if (typeof bal === "string") return { error: bal };
  const n = readNumber(threads, "Parallel requests", 2, 6);
  if (typeof n === "string") return { error: n };

  const unit = 100;
  const maxSafe = Math.floor(bal / unit);
  const stolen = n * unit;

  const raceSlots: SlotSpec[] = Array.from({ length: n }, (_, i) => ({
    text: `T${i + 1}:OK`,
    tone: "active",
    height: 0.62,
    pulse: true,
  }));

  const safeSlots: SlotSpec[] = Array.from({ length: n }, (_, i) => ({
    text: i < maxSafe ? `T${i + 1}:OK` : `T${i + 1}:No`,
    tone: "done",
    height: i < maxSafe ? 0.58 : 0.34,
  }));

  return {
    steps: [
      {
        title: `${n} parallel $${unit} withdrawals hit`,
        text: `All ${n} threads read balance $${bal} before any write commits. Every thread sees $${bal} >= $${unit} and approves.`,
        scene: draw({
          red: ["attacker", "api1", "api2"],
          pulse: ["api1", "api2"],
          pkt1: { id: "sim-r1", host: "db", from: "api1", text: `reads $${bal}`, tone: "active" },
          pkt2: { id: "sim-r2", host: "db", from: "api2", text: `reads $${bal}`, tone: "active" },
          slots: raceSlots,
        }),
        counters: counters({ Balance: `$${bal}`, "Approved (TOCTOU)": `${n} of ${n}` }),
        lines: [0, 1],
      },
      {
        title: "TOCTOU pays out too much",
        text: `Without an atomic lock, all ${n} threads commit their $${unit} payouts, paying $${stolen} from a $${bal} balance.`,
        scene: draw({
          red: ["attacker", "db"],
          pulse: ["db"],
          pkt1: { id: "sim-p1", host: "db", from: "api1", text: `paid $${stolen}`, tone: "active" },
          slots: [
            ...raceSlots.slice(0, 4),
            { text: `Out:$${stolen}`, tone: "active", height: 0.72, pulse: true },
          ],
        }),
        counters: counters({ Paid: `$${stolen}`, Overdrawn: `$${Math.max(0, stolen - bal)}` }),
        lines: [2],
      },
      {
        title: "Atomic DB update serializes threads",
        text: `Under UPDATE ... WHERE bal >= ${unit}, the database row lock lets only ${maxSafe} withdrawal succeed and rejects the remaining ${Math.max(0, n - maxSafe)}.`,
        scene: draw({
          green: ["api1", "api2", "db"],
          pkt1: { id: "sim-s1", host: "db", from: "api1", text: `${maxSafe} paid`, tone: "done" },
          slots: safeSlots,
        }),
        counters: counters({ "Paid (Atomic)": `$${maxSafe * unit}`, Remaining: `$${bal - maxSafe * unit}` }),
        lines: [3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "race-conditions-toctou",
  title: "TOCTOU & Race Condition Exploits",
  seoTitle: "TOCTOU & Race Condition Exploits Explained",
  description:
    "Watch concurrent requests slip between a balance check and debit commit in a TOCTOU race condition, and see how atomic DB locks fix it.",
  intro:
    "A Time-of-Check to Time-of-Use (TOCTOU) race condition occurs when parallel requests all pass a stale guard check before any of them updates state. Defeating it requires atomic conditional database writes, row locks, or idempotency keys.",
  code: [
    "// Vulnerable TOCTOU check-then-act",
    "if (db.getBalance(id) >= 100)",
    "  db.setBalance(id, bal - 100) // races!",
    "// Safe: atomic conditional update",
    "rows = db.exec('UPDATE .. WHERE bal>=100')",
    "// Or: SELECT ... FOR UPDATE + idempKey",
  ],
  steps,
  input: [
    { name: "balance", label: "Starting balance ($100–$1000)", value: "100" },
    { name: "threads", label: "Parallel $100 requests (2–6)", value: "3" },
  ],
  questions: [
    {
      after: "Both workers pass the check",
      ask: "Why did Worker B approve the second $100 withdrawal even though the balance was only $100?",
      options: [
        "Worker A had not committed the debit before Worker B read the balance",
        "The database skipped evaluating the >= comparison",
        "HTTPS allows two requests to share one TCP checksum",
      ],
      answer: 0,
      why: "Both threads read the stale $100 balance during the race gap before either write became visible.",
    },
    {
      after: "Fix 1: Atomic conditional UPDATE",
      ask: "How does `UPDATE accounts SET bal = bal - 100 WHERE bal >= 100` stop the race?",
      options: [
        "It caches the balance in the client browser",
        "The database checks the condition and updates under a single row lock",
        "It rejects all HTTP/2 connections automatically",
      ],
      answer: 1,
      why: "Combining the predicate and mutation in one statement lets the database engine serialize row updates.",
    },
  ],
  notes: [
    {
      title: "HTTP/2 single-packet attacks",
      paragraphs: [
        "Modern attackers pack 20–50 requests into a single TCP packet using HTTP/2 multiplexing so they arrive at the application server within microseconds—reliably hitting even tiny TOCTOU windows over the public internet.",
      ],
    },
    {
      title: "Common vulnerable flows",
      list: [
        "Gift card, promo code, and referral credit redemptions.",
        "Bank transfers, crypto withdrawals, and reward point conversions.",
        "Multi-step signup/invite limits and password-reset token verification.",
      ],
    },
    {
      title: "Layering concurrency defenses",
      list: [
        "Use atomic SQL predicates (WHERE balance >= amount) or Redis Lua scripts.",
        "Enforce UNIQUE constraints on one-time tokens (e.g., (user_id, promo_id)).",
        "Wrap critical workflows in SERIALIZABLE transactions with retry handling.",
      ],
    },
  ],
  keywords: [
    "TOCTOU",
    "race condition",
    "double spend",
    "single-packet attack",
    "atomic update",
    "SELECT FOR UPDATE",
    "concurrency vulnerability",
  ],
  related: [
    { path: "/security/access-control", why: "Combine atomic state transitions with strict authorization checks." },
    { path: "/security/rate-limiting", why: "Notice how rate limiters themselves need atomic Redis increments." },
    { path: "/security/broken-object-level-auth", why: "Explore another API business-logic flaw in account endpoints." },
  ],
};
