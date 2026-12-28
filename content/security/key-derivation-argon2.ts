import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber, thousands } from "../kit";
import { leftOf, packetAt, topology, windowSlots, type Place } from "../networking";

const AUTH: Place = [-8, 3];
const DB: Place = [0, 3];
const FARM: Place = [8, 3];
const SLOTS_ORIGIN: [number, number] = [-5.0, 11.5];

type SlotSpec = { text: string; tone?: Tone; height?: number; pulse?: boolean };

function draw({
  slots,
  authTone = "done",
  farmPulse = false,
  authPulse = false,
  pkt,
  extra = [],
}: {
  slots: SlotSpec[];
  authTone?: Tone;
  farmPulse?: boolean;
  authPulse?: boolean;
  pkt?: { host: "auth" | "db" | "farm"; from: "auth" | "db" | "farm"; text: string; tone?: Tone };
  extra?: Entity[];
}): Scene {
  return topology(
    [
      { id: "auth", piece: "server", place: AUTH, name: "auth server", tone: authTone, pulse: authPulse },
      { id: "db", piece: "database", place: DB, name: "leaked hashes" },
      { id: "farm", piece: "balancer", place: FARM, name: "8-GPU rig", tone: "active", pulse: farmPulse },
    ],
    [
      ["auth", "db"],
      ["db", "farm"],
    ],
    [
      ...windowSlots("mem", SLOTS_ORIGIN, slots),
      ...(pkt ? [packetAt("pkt", pkt.host, pkt.from, leftOf(pkt.host === "auth" ? AUTH : pkt.host === "db" ? DB : FARM), pkt.text, { tone: pkt.tone })] : []),
      ...extra,
    ],
  );
}

const emptySlots = (filled: number, label: string, tone: Tone = "done", high = 0.56): SlotSpec[] =>
  Array.from({ length: 8 }, (_, i) =>
    i < filled
      ? { text: `${label}${i + 1}`, tone, height: high }
      : { text: "free", tone: "muted", height: 0.22 },
  );

const steps: Step[] = [
  {
    title: "Fast hashes meet GPU cracking farms",
    text: "Once a database hash dump leaks, attackers crack offline without rate limits. An 8-GPU rig runs plain SHA-256 at hundreds of billions of guesses per second.",
    scene: draw({
      farmPulse: true,
      pkt: { host: "farm", from: "db", text: "200B/s!", tone: "active" },
      slots: Array.from({ length: 8 }, (_, i) => ({ text: `GPU${i + 1}`, tone: "active", height: 0.58, pulse: true })),
    }),
    counters: counters({ "SHA-256 rate": "200B / sec", "Memory used": "Registers" }),
    lines: [0],
  },
  {
    title: "PBKDF2 buys time, not memory",
    text: "PBKDF2 repeats HMAC-SHA256 for 600,000 iterations. It slows one guess, yet each thread uses only tiny CPU registers—so GPUs and ASICs pack thousands of parallel crackers on one chip.",
    callout: { kind: "watch-out", text: "CPU-only KDFs leave GPU parallel arithmetic cores wide open." },
    scene: draw({
      farmPulse: true,
      pkt: { host: "farm", from: "db", text: "PBKDF2 x600k", tone: "active" },
      slots: Array.from({ length: 8 }, (_, i) => ({ text: `Core${i + 1}`, tone: "active", height: 0.34 })),
    }),
    counters: counters({ Iterations: "600,000", "VRAM/thread": "< 1 KB", "Parallelism": "Massive" }),
    lines: [1, 2],
  },
  {
    title: "Why memory hardness defeats ASICs",
    text: "Arithmetic transistors are tiny and cheap; megabytes of high-bandwidth RAM per core are expensive. Forcing each password check to fill megabytes of RAM starves parallel GPU/ASIC threads.",
    callout: { kind: "idea", text: "Make RAM bandwidth—not ALU gates—the cracking bottleneck." },
    scene: draw({
      slots: emptySlots(6, "RAM", "done", 0.56),
    }),
    counters: counters({ "Target RAM": "19–64 MiB", "GPU threads": "Starved" }),
    lines: [3],
  },
  {
    title: "scrypt fills and reads a big lookup table",
    text: "scrypt writes 128*r*N bytes (e.g. 32 MiB) into array V, then fetches pseudo-random slots in a second pass. Skipping memory forces exponential recomputation.",
    scene: draw({
      pkt: { host: "auth", from: "db", text: "scrypt 32M", tone: "done" },
      slots: [
        { text: "V[0]", tone: "done", height: 0.45 },
        { text: "V[1]", tone: "done", height: 0.56 },
        { text: "V[2]", tone: "done", height: 0.45 },
        { text: "V[3]", tone: "active", height: 0.58 },
        { text: "V[4]", tone: "done", height: 0.45 },
        { text: "V[5]", tone: "done", height: 0.56 },
        { text: "V[6]", tone: "done", height: 0.45 },
        { text: "V[7]", tone: "done", height: 0.45 },
      ],
    }),
    counters: counters({ Parameter: "N=2^15, r=8", Memory: "32 MiB" }),
    lines: [4],
  },
  {
    title: "Argon2i vs Argon2d vs Argon2id",
    text: "Argon2d indexes RAM using password data (maximum ASIC defense, but timing-leak risk). Argon2i uses fixed indexes (side-channel safe). Argon2id runs both—first Argon2i, then Argon2d.",
    scene: draw({
      slots: [
        { text: "2i-P1", tone: "done", height: 0.42 },
        { text: "2i-P1", tone: "done", height: 0.42 },
        { text: "2d-P2", tone: "active", height: 0.58 },
        { text: "2d-P2", tone: "active", height: 0.58 },
        { text: "2d-P3", tone: "active", height: 0.58 },
        { text: "2d-P3", tone: "active", height: 0.58 },
        { text: "Mix", tone: "done", height: 0.52 },
        { text: "Hash", tone: "done", height: 0.52 },
      ],
    }),
    counters: counters({ "Pass 1": "Argon2i (safe)", "Pass 2+": "Argon2d (hard)" }),
    lines: [5, 6],
  },
  {
    title: "How Argon2id fills memory lanes",
    text: "Argon2id divides m kilobytes across p parallel lanes and sweeps them for t iterations. Each 1 KB block combines two prior blocks via Blake2b rounds, locking time and memory together.",
    scene: draw({
      pkt: { host: "auth", from: "db", text: "m=19M t=2 p=1", tone: "done" },
      slots: emptySlots(8, "1KB", "done", 0.52),
    }),
    counters: counters({ "Memory (m)": "19 MiB", "Time (t)": 2, "Lanes (p)": 1 }),
    lines: [5, 6, 7],
  },
  {
    title: "Tuning m, t, and p for your auth box",
    text: "Benchmark your login server to spend 100–300 ms per check: OWASP suggests m = 19 MiB, t = 2, p = 1 (or m = 46 MiB, t = 1). Raise m first until memory fits.",
    scene: draw({
      pkt: { host: "farm", from: "db", text: "VRAM full!", tone: "done" },
      slots: [
        { text: "19M", tone: "done", height: 0.54 },
        { text: "19M", tone: "done", height: 0.54 },
        { text: "19M", tone: "done", height: 0.54 },
        { text: "19M", tone: "done", height: 0.54 },
        { text: "VRAM", tone: "active", height: 0.58 },
        { text: "FULL", tone: "active", height: 0.58 },
        { text: "Wait", tone: "muted", height: 0.24 },
        { text: "Wait", tone: "muted", height: 0.24 },
      ],
    }),
    counters: counters({ "Login time": "~150 ms", "GPU speedup": "Crippled" }),
    lines: [7],
  },
  {
    title: "Cost tradeoff: prevent memory-exhaustion DoS",
    text: "Allocating 64 MiB per login means 100 simultaneous login requests consume 6.4 GiB! Bound concurrent KDF worker slots, reject long passwords (>128 B), and pair with rate limiting.",
    callout: { kind: "cost", text: "High memory per hash protects against offline crackers, so cap concurrent requests online." },
    scene: draw({
      authTone: "active",
      authPulse: true,
      pkt: { host: "auth", from: "db", text: "Max 16 jobs", tone: "active" },
      slots: [
        { text: "Slot1", tone: "done", height: 0.56 },
        { text: "Slot2", tone: "done", height: 0.56 },
        { text: "Slot3", tone: "done", height: 0.56 },
        { text: "Slot4", tone: "done", height: 0.56 },
        { text: "Queue", tone: "active", height: 0.36 },
        { text: "429", tone: "active", height: 0.24 },
        { text: "429", tone: "active", height: 0.24 },
        { text: "429", tone: "active", height: 0.24 },
      ],
    }),
    counters: counters({ "Worker cap": 16, "Peak RAM": "1 GiB", Defense: "Queue + 429" }),
    lines: [8],
  },
  {
    title: "The whole idea",
    text: "PBKDF2 scales CPU work alone, leaving GPUs and ASICs free to parallelize. Argon2id (and scrypt) force high memory bandwidth per guess—raise memory m and passes t to fit your server budget, and cap concurrency.",
    scene: draw({
      slots: emptySlots(8, "Argon", "done", 0.52),
    }),
    lines: [5, 6, 7, 8],
  },
];

export const build: BuildSteps = (values) => {
  const memMb = readNumber(values.memoryMb, "Memory (MiB)", 1, 64);
  if (typeof memMb === "string") return { error: memMb };
  const iters = readNumber(values.iterations, "Iterations (t)", 1, 6);
  if (typeof iters === "string") return { error: iters };

  const gpuVramMb = 24_576; // 24 GB single high-end GPU
  const gpuThreads = Math.min(8192, Math.floor(gpuVramMb / memMb));
  const rigGuessesPerSec = Math.max(100, Math.round((8 * gpuThreads) / (iters * 0.45)));
  const loginMs = Math.round(memMb * iters * 3.8);
  const maxJobsFor1Gb = Math.max(1, Math.floor(1024 / memMb));

  const filled = Math.min(8, Math.max(1, Math.ceil(memMb / 8)));
  const isStrong = memMb >= 19 && iters >= 2;

  return {
    steps: [
      {
        title: `Allocate ${memMb} MiB for ${iters} passes`,
        text: `Each Argon2id check fills ${memMb} MiB across ${iters} iterations, taking roughly ${loginMs} ms on a single server thread and capping a 24 GiB GPU to ${thousands(gpuThreads)} parallel slots.`,
        scene: draw({
          slots: emptySlots(filled, `${memMb}M`, isStrong ? "done" : "active", isStrong ? 0.54 : 0.38),
          pkt: { host: "auth", from: "db", text: `${loginMs} ms`, tone: isStrong ? "done" : "active" },
        }),
        counters: counters({
          "Server latency": `${loginMs} ms`,
          "GPU slots": thousands(gpuThreads),
          "8-GPU rig": `${thousands(rigGuessesPerSec)}/s`,
        }),
        lines: [5, 6, 7],
      },
      {
        title: isStrong ? "Cracking starved; bound server pool" : "Low memory still favors GPUs",
        text: isStrong
          ? `An 8-GPU farm drops to ~${thousands(rigGuessesPerSec)} guesses/sec. Keep a worker cap of ${maxJobsFor1Gb} concurrent checks per 1 GiB of auth RAM so floods cannot OOM your server.`
          : `At only ${memMb} MiB and t=${iters}, a 24 GiB GPU still fits ${thousands(gpuThreads)} parallel checks (~${thousands(rigGuessesPerSec)}/s). Raise memory to >=19 MiB and t >= 2.`,
        scene: draw({
          farmPulse: !isStrong,
          authPulse: true,
          slots: Array.from({ length: 8 }, (_, i) => ({
            text: i < filled ? "Job" : "Free",
            tone: i < filled ? (isStrong ? "done" : "active") : "muted",
            height: i < filled ? 0.54 : 0.22,
          })),
          pkt: { host: isStrong ? "auth" : "farm", from: "db", text: isStrong ? `Cap ${maxJobsFor1Gb}` : "Too fast!", tone: isStrong ? "done" : "active" },
        }),
        counters: counters({
          Rating: isStrong ? "OWASP-grade" : "Too weak",
          "Max jobs/GiB": maxJobsFor1Gb,
        }),
        lines: [7, 8],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "key-derivation-argon2",
  title: "KDFs: PBKDF2, scrypt & Argon2id",
  seoTitle: "PBKDF2 vs scrypt vs Argon2id Password KDFs",
  description:
    "Compare PBKDF2, scrypt, and Argon2id, tune memory and iteration costs to starve GPU cracking rigs, and prevent auth server DoS.",
  intro:
    "Key Derivation Functions (KDFs) stretch user passwords into strong cryptographic keys or stored verifiers. While PBKDF2 only scales CPU iterations, memory-hard KDFs like scrypt and Argon2id force megabytes of RAM per guess to defeat massively parallel GPU and ASIC farms.",
  code: [
    "fast SHA256: 200B/s on 8-GPU rig (no RAM cost)",
    "PBKDF2: HMAC(pw, salt) repeated 600,000x",
    "  tiny registers -> GPUs run thousands at once",
    "memory-hard: force RAM fills per password try",
    "scrypt(N, r, p): fill & read 128*r*N bytes V",
    "Argon2id(m, t, p): pass 1 = Argon2i (safe)",
    "  passes 2..t = Argon2d (max ASIC resistance)",
    "tune: m=19MiB, t=2, p=1 (~100-300ms / login)",
    "limit concurrent KDF jobs to stop memory DoS",
  ],
  steps,
  input: [
    { name: "memoryMb", label: "Memory cost in MiB (1 to 64)", value: "19" },
    { name: "iterations", label: "Iterations t (1 to 6)", value: "2" },
  ],
  questions: [
    {
      after: "PBKDF2 buys time, not memory",
      ask: "Why do GPUs and ASICs crack PBKDF2-SHA256 far faster per dollar than Argon2id?",
      options: [
        "PBKDF2 does not support salts",
        "PBKDF2 needs almost no RAM per thread, letting thousands of cores run in parallel",
        "PBKDF2 leaks the salt in plaintext",
      ],
      answer: 1,
      why: "Without megabytes of memory bandwidth per guess, GPUs and ASICs pack massive numbers of parallel SHA-256 units on one die.",
    },
    {
      after: "Argon2i vs Argon2d vs Argon2id",
      ask: "Why does Argon2id start with Argon2i before switching to Argon2d?",
      options: [
        "To compress passwords shorter than 8 characters",
        "To resist cache-timing side channels on pass 1 and maximize ASIC resistance afterward",
        "To stay backward-compatible with MD5",
      ],
      answer: 1,
      why: "Data-independent pass 1 blocks timing leaks, while data-dependent passes 2..t block time-memory tradeoffs.",
    },
    {
      after: "Tuning m, t, and p for your auth box",
      ask: "What server risk increases when you raise Argon2id memory m from 19 MiB to 64 MiB?",
      options: [
        "Offline rainbow tables become smaller",
        "Concurrent login bursts can exhaust server RAM unless worker concurrency is capped",
        "Salts stop being random",
      ],
      answer: 1,
      why: "High per-request RAM turns login floods into memory-exhaustion DoS unless concurrency is bounded.",
    },
  ],
  notes: [
    {
      title: "Argon2id configuration in Python",
      paragraphs: [
        "Use an audited library like argon2-cffi with OWASP's recommended minimums (19 MiB memory, 2 iterations, 1 thread—or 46 MiB with 1 iteration). Always rehash on login when upgrading parameters.",
      ],
      code: [
        {
          language: "Python",
          source: `from argon2 import PasswordHasher

ph = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
stored = ph.hash("correct horse battery staple")
if ph.verify(stored, typed_password):
    if ph.check_needs_rehash(stored):
        stored = ph.hash(typed_password)`,
        },
      ],
    },
    {
      title: "Choosing between Argon2id, scrypt, and PBKDF2",
      list: [
        "Argon2id: First choice for all new password hashing and user-derived encryption keys.",
        "scrypt: Strong memory-hard alternative built into Python stdlib, Go x/crypto, and Node crypto.",
        "PBKDF2-HMAC-SHA256: Use only when FIPS-140 compliance requires it (600,000+ iterations).",
        "HKDF: Use for high-entropy keys (like ECDHE output), NEVER for low-entropy user passwords.",
      ],
    },
    {
      title: "Operational safeguards",
      list: [
        "Cap concurrent KDF evaluations with a semaphore or worker pool sized to available RAM.",
        "Reject absurdly long inputs (e.g. >128 bytes) before hashing to prevent CPU/memory DoS.",
        "Pepper hashes with an HMAC key in an HSM/KMS if you want database-only dumps to be useless.",
      ],
    },
  ],
  keywords: ["argon2id", "scrypt", "pbkdf2", "kdf", "memory-hard", "gpu cracking", "owasp", "password hashing"],
  related: [
    { path: "/security/password-hashing", why: "Learn the fundamentals of salts, rainbow tables, and slow hashes." },
    { path: "/security/rate-limiting", why: "Throttle online login bursts before they exhaust your Argon2id worker pool." },
    { path: "/security/credential-stuffing-defense", why: "Stop attackers replaying leaked passwords across sites." },
  ],
};
