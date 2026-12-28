import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene } from "@/lib/scene";
import { counters, letterSum, line, readNames, readNumber, row, type LookName } from "../kit";
import { leftOf, machine, message, type Place } from "../machines";

/** Two simple independent bit positions 0..(size-1) for a short word. */
export function bloomHashes(word: string, size: number): [number, number] {
  const sum = letterSum(word);
  const h1 = sum % size;
  const h2 = (sum * 7 + word.length * 3) % size;
  return [h1, h2];
}

export function buildFilter(words: string[], size: number): number[] {
  const bits = Array(size).fill(0);
  for (const w of words) {
    const [a, b] = bloomHashes(w, size);
    bits[a] = 1;
    bits[b] = 1;
  }
  return bits;
}

export function bloomCheck(bits: number[], word: string): boolean {
  const [a, b] = bloomHashes(word, bits.length);
  return bits[a] === 1 && bits[b] === 1;
}

const SIZE = 8;
const seeded = ["Ann", "Cat"];
const baseBits = buildFilter(seeded, SIZE);

function drawBits(bits: number[], look: (i: number) => LookName): Scene {
  return {
    entities: row(bits, look),
    focus: bits.map((_, i) => `n${i}`),
  };
}

const places = {
  app: [-8.5, 6.6],
  bloom: [-1, 6.6],
  disk: [7, 6.6],
} satisfies Record<string, Place>;

const [annA, annB] = bloomHashes("Ann", SIZE);
const [catA, catB] = bloomHashes("Cat", SIZE);
const [eveA, eveB] = bloomHashes("Eve", SIZE);

const steps: Step[] = [
  {
    title: "Checking disk for missing keys is slow",
    text: "A database stores millions of usernames across slow disk files. Whenever someone types a new username like “Eve”, checking every disk file just to learn “not taken” wastes precious disk reads.",
    scene: {
      entities: [
        ...machine("server", "app", places.app, "signup API"),
        ...machine("database", "disk", places.disk, "slow disk SSTables", { tone: "active" }),
        line("app", "disk"),
        message("ask", "disk", leftOf(places.disk), { text: "Eve?", tone: "active", from: "app", size: 0.78 }),
      ],
    },
    counters: counters({ Query: "Eve", "Disk check": "Slow miss" }),
  },
  {
    title: "Keep a tiny bit array in memory",
    text: "A Bloom filter is a compact array of zeros and ones kept in RAM—taking just a few bits per item instead of storing full usernames.",
    callout: { kind: "idea", text: "A Bloom filter answers either “definitely NOT here” or “maybe here”." },
    scene: drawBits(Array(SIZE).fill(0), () => "waiting"),
    counters: counters({ Bits: SIZE, Set: 0 }),
    lines: [0],
  },
  {
    title: "Add “Ann” by flipping 2 bits to 1",
    text: `Two hash functions turn “Ann” into positions ${annA} and ${annB}. Set both bits to 1. We never store the word “Ann” itself!`,
    scene: drawBits(buildFilter(["Ann"], SIZE), (i) => (i === annA || i === annB ? "done" : "waiting")),
    counters: counters({ Word: "Ann", "Bits set": `${annA}, ${annB}` }),
    lines: [1, 2],
  },
  {
    title: "Add “Cat” in the same array",
    text: `“Cat” hashes to ${catA} and ${catB}, flipping those bits to 1 too. Notice how compact it stays even as thousands of keys are added.`,
    scene: drawBits(baseBits, (i) => (i === catA || i === catB ? "done" : baseBits[i] ? "active" : "waiting")),
    counters: counters({ Added: "Ann, Cat", "Ones": baseBits.filter(Boolean).length }),
    lines: [1, 2],
  },
  {
    title: "Look up “Eve”: a zero says NO right away",
    text: `Check “Eve”: its bits are ${eveA} and ${eveB}. At least one bit is still 0! That proves “Eve” was never added—we skip the slow disk read completely.`,
    callout: { kind: "idea", text: "Zero false negatives: if any checked bit is 0, the item is 100% absent." },
    scene: drawBits(baseBits, (i) =>
      i === eveA || i === eveB ? (baseBits[i] ? "active" : "lost") : baseBits[i] ? "done" : "waiting",
    ),
    counters: counters({ Check: `Eve (${eveA}, ${eveB})`, "Skip disk": "Yes!" }),
    lines: [3, 4],
  },
  {
    title: "What it costs: rare false positives",
    text: "Sometimes a missing word happens to hash to bits that other words already turned to 1. The filter says “maybe here”, so the database checks disk once and sees it is not there.",
    callout: { kind: "cost", text: "You trade tiny rare false positives (extra disk checks) for massive memory savings." },
    scene: drawBits(Array(SIZE).fill(1), () => "active"),
    counters: counters({ "False negatives": "Never (0%)", "False positives": "Small (~1%)" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Use a tiny in-memory bit array and a few hashes to filter out missing keys in nanoseconds before touching disk. Never misses a real key, and saves huge I/O.",
    scene: {
      entities: [
        ...machine("server", "app", places.app, "API"),
        ...machine("cache", "bloom", places.bloom, "Bloom filter (RAM)", { tone: "done" }),
        ...machine("database", "disk", places.disk, "disk (hits only)"),
        line("app", "bloom"),
        line("bloom", "disk"),
      ],
    },
  },
];

export const build: BuildSteps = (values) => {
  const words = readNames(values.words, 2, 4);
  if (typeof words === "string") return { error: words };
  const probe = readNames(values.probe, 1, 1);
  if (typeof probe === "string") return { error: "Enter one short word (up to 4 letters) to look up." };
  const size = readNumber(values.bits, "Filter bits", 6, 12);
  if (typeof size === "string") return { error: size };

  const target = probe[0];
  const bits = buildFilter(words, size);
  const [pA, pB] = bloomHashes(target, size);
  const maybe = bloomCheck(bits, target);
  const actuallyIn = words.includes(target);

  return {
    steps: [
      {
        title: `Set bits for ${words.join(", ")}`,
        text: `Adding ${words.length} words flipped ${bits.filter(Boolean).length} of ${size} bits to 1.`,
        scene: drawBits(bits, (i) => (bits[i] ? "done" : "waiting")),
        counters: counters({ Bits: size, "1s set": bits.filter(Boolean).length }),
        lines: [1, 2],
      },
      {
        title: `Check "${target}" at bits ${pA} & ${pB}`,
        text: maybe
          ? actuallyIn
            ? `Both bits are 1—"${target}" is in the set, so we read it from disk.`
            : `Both bits happen to be 1 even though "${target}" was not added—a false positive! Disk check safely confirms it is absent.`
          : `At least one bit is 0—"${target}" is definitely NOT in the database. Disk read skipped!`,
        scene: drawBits(bits, (i) =>
          i === pA || i === pB ? (bits[i] ? (actuallyIn ? "done" : "active") : "lost") : bits[i] ? "done" : "waiting",
        ),
        counters: counters({
          Result: maybe ? "Maybe (check disk)" : "Definitely NO",
          "Disk saved": maybe ? "No" : "Yes",
        }),
        lines: [3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "bloom-filters",
  title: "Bloom Filters",
  seoTitle: "Bloom Filters Explained With Animations",
  description:
    "See how a tiny in-memory bit array lets databases skip slow disk reads for missing keys, with zero false negatives and tiny false positives.",
  intro:
    "A Bloom filter is a compact bit array that quickly tells you whether an item is definitely absent or might be present. Databases, caches and CDNs use it in memory to skip slow disk lookups for keys that do not exist.",
  code: [
    "bits = [0, 0, ..., 0]  // tiny RAM array",
    "add(word):",
    "  for h in hashes(word): bits[h] = 1",
    "might_exist(word):",
    "  if any bits[h] == 0: return NO",
    "  return MAYBE   // check disk",
  ],
  steps,
  input: [
    { name: "words", label: "Words to add, 2 to 4 short names", value: "Ann, Cat, Sam" },
    { name: "probe", label: "Word to look up, 1 short name", value: "Zoe" },
    { name: "bits", label: "Bit array size, 6 to 12", value: "10" },
  ],
  questions: [
    {
      after: "Look up “Eve”: a zero says NO right away",
      ask: "A Bloom filter checks a username and finds one of its bit positions is 0. What do you know for sure?",
      options: [
        "The username was definitely never added",
        "The username might be on disk",
        "The Bloom filter is full",
      ],
      answer: 0,
      why: "Adding a key turns all its bit positions to 1 and never clears them, so a 0 guarantees absence.",
    },
    {
      after: "What it costs: rare false positives",
      ask: "Why can't you normally delete a single item from a plain Bloom filter?",
      options: [
        "Clearing its bits to 0 could break other items that share those bit positions",
        "Bits can never be stored in RAM",
        "Hashes only run once per hour",
      ],
      answer: 0,
      why: "Multiple words can share the same 1 bit, so flipping it back to 0 would create false negatives for another word.",
    },
  ],
  notes: [
    {
      title: "Where Bloom filters shine",
      list: [
        "LSM-tree databases (RocksDB, Cassandra, LevelDB): skip checking SSTable files that do not hold a key.",
        "CDNs (one-hit wonders): only cache a file on SSD after it is requested twice, using a Bloom filter to remember the first hit.",
        "Weak-password or malicious-URL checks in browsers without storing huge lists.",
      ],
    },
    {
      title: "Sizing the filter",
      paragraphs: [
        "About 10 bits per stored item with 7 hash functions gives roughly a 1% false-positive rate—meaning 100 million keys fit in ~120 MB of RAM.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Trying to delete items from a standard Bloom filter (use a Counting Bloom Filter or rebuild periodically instead).",
        "Overfilling a small bit array until almost every bit becomes 1 and false positives soar.",
      ],
    },
  ],
  keywords: ["bloom filter", "probabilistic data structure", "false positive", "lsm tree", "sstable", "rocksdb"],
  related: [
    { path: "/algorithms/hash-table", why: "Compare an exact hash lookup with a compact bit-array filter." },
    { path: "/system-design/caching", why: "Stop one-hit wonders from polluting a cache." },
  ],
};
