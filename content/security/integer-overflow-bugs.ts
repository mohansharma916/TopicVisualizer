import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, theatre, wordRow } from "../security";

const draw = theatre(
  {
    attacker: { piece: "phone", place: [-10.5, 5], name: "Attacker", bad: true },
    app: { piece: "server", place: [-1.5, 4.5], name: "Parser / Alloc" },
    heap: { piece: "cache", place: [5.5, 4.5], name: "Heap Chunk" },
    adj: { piece: "database", place: [12.5, 4.5], name: "Adjacent Data" },
  },
  [
    ["attacker", "app"],
    ["app", "heap"],
    ["heap", "adj"],
  ],
);

type Cell = { text: string; tone?: Tone };

const memRow = (cells: Cell[]): Entity[] =>
  wordRow("intov", [-6.5, 11.5], cells, undefined, 0.45);

const steps: Step[] = [
  {
    title: "Normal allocation: count times item size",
    text: "A file parser reads an item count and allocates count * 16 bytes for 16-byte structs. When count is 10, malloc(160) reserves plenty of room and the copy loop stays safely inside bounds.",
    scene: draw({
      green: ["app", "heap", "adj"],
      props: [
        note("io0", [-6.0, 4.7], "count = 10", { host: "app", from: "attacker", tone: "done" }),
        note("io0b", [2.0, 4.5], "malloc(160)", { host: "heap", from: "app", tone: "done" }),
        ...memRow([
          { text: "count: 10", tone: "base" },
          { text: "* 16 B", tone: "base" },
          { text: "malloc(160 B)", tone: "done" },
          { text: "copy 10 OK", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ count: 10, "malloc(bytes)": "160 B" }),
  },
  {
    title: "Fixed-width integers wrap modulo 2^32",
    text: "A 32-bit unsigned integer (uint32_t) only holds 0 through 4,294,967,295 (0xFFFFFFFF). Adding 1 to the maximum wraps silently back to 0—throwing away the high carry bit without raising any error.",
    scene: draw({
      props: [
        note("io1", [2.0, 4.5], "0xFFFFFFFF + 1 = 0", { host: "heap", from: "app", tone: "active" }),
        ...memRow([
          { text: "0xFFFFFFFF", tone: "base" },
          { text: "+ 1", tone: "base" },
          { text: "carry dropped", tone: "active" },
          { text: "= 0x00000000", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Width: "32-bit uint32_t", Max: "4,294,967,295" }),
    lines: [0],
  },
  {
    title: "Attacker picks count to wrap to 16 bytes",
    text: "The attacker sends count = 268,435,457 (0x10000001). Multiplying by 16 produces 4,294,967,312 (2^32 + 16), which truncates in 32 bits down to just 16 bytes!",
    callout: { kind: "watch-out", text: "Multiplication grows fast—even modest counts overflow 32-bit size calculations." },
    scene: draw({
      red: ["app"],
      pulse: ["attacker"],
      props: [
        note("io2", [-6.0, 4.7], "count=0x10000001", { host: "app", from: "attacker", tone: "active" }),
        ...memRow([
          { text: "0x10000001", tone: "active" },
          { text: "* 16 B", tone: "base" },
          { text: "true: 4GB+16", tone: "muted" },
          { text: "wrap: 16 B!", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ count: "268,435,457", "32-bit bytes": "16 B" }),
    lines: [0],
  },
  {
    title: "malloc(16) succeeds with a tiny buffer",
    text: "Because 16 is a small valid positive size, malloc(16) succeeds immediately and returns a real pointer. The developer's null check (if (!arr) return;) passes without noticing anything wrong.",
    scene: draw({
      red: ["app", "heap"],
      props: [
        note("io3", [2.0, 4.5], "malloc(16) != NULL", { host: "heap", from: "app", tone: "active" }),
        ...memRow([
          { text: "bytes = 16", tone: "active" },
          { text: "malloc(16) OK", tone: "active" },
          { text: "[16B chunk]", tone: "base" },
          { text: "[next obj]", tone: "base" },
        ]),
      ],
    }),
    counters: counters({ Allocated: "16 bytes", "Null check": "Passed" }),
    lines: [1],
  },
  {
    title: "Copy loop uses the unwrapped count",
    text: "Next, the copy loop runs for i < count (268 million iterations), streaming attacker bytes far past the 16-byte heap chunk into adjacent heap metadata, vtables, and function pointers.",
    scene: draw({
      red: ["app", "heap", "adj"],
      pulse: ["adj"],
      props: [
        note("io4", [9.0, 4.5], "massive overflow", { host: "adj", from: "heap", tone: "active" }),
        ...memRow([
          { text: "[16B chunk]", tone: "base" },
          { text: "OVERFLOW ->", tone: "active" },
          { text: "Heap Header", tone: "active" },
          { text: "Fn Ptr Smashed", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Allocated: "16 B", Copied: "MBs out-of-bounds" }),
    lines: [2, 3],
  },
  {
    title: "Signedness bugs make checks pass too",
    text: "Signed integer overflow is undefined behavior in C/C++, and negative lengths bypass bounds checks like if (len <= MAX). Casting a negative int to size_t turns -1 into 18 quintillion bytes inside memcpy.",
    callout: { kind: "watch-out", text: "Always use unsigned size_t for lengths and check bounds before casting." },
    scene: draw({
      red: ["app", "heap"],
      props: [
        note("io5", [2.0, 4.5], "(size_t)-1 -> huge", { host: "heap", from: "app", tone: "active" }),
        ...memRow([
          { text: "len = -1", tone: "active" },
          { text: "len <= 1024: OK", tone: "active" },
          { text: "(size_t)-1", tone: "active" },
          { text: "Heap Smash!", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "Signed check": "-1 <= 1024", "size_t cast": "2^64 - 1" }),
    lines: [2, 3],
  },
  {
    title: "Check before multiplying or use calloc",
    text: "Divide before multiplying: if (count > SIZE_MAX / sizeof(Item)) abort(); Or use calloc(count, sizeof(Item)) and compiler intrinsics like __builtin_mul_overflow, which detect wraparound cleanly and return NULL.",
    callout: { kind: "idea", text: "Check for overflow before computing the size—never after the wrapped multiply." },
    scene: draw({
      green: ["app", "heap", "adj"],
      props: [
        note("io6", [2.0, 4.5], "overflow -> abort", { host: "heap", from: "app", tone: "done" }),
        ...memRow([
          { text: "count > MAX/16?", tone: "done" },
          { text: "Caught!", tone: "done" },
          { text: "calloc -> NULL", tone: "done" },
          { text: "Safe Abort", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Guard: "SIZE_MAX / size", Outcome: "Blocked safely" }),
    lines: [4, 5],
  },
  {
    title: "The whole idea",
    text: "Integer wraparound lets attackers shrink count * size into a tiny malloc(16) while the copy loop still uses the huge count, causing a massive heap overflow. Use size_t, pre-multiply bounds checks, or calloc() to stop it.",
    scene: draw({
      green: ["app", "heap", "adj"],
      props: [
        note("io7", [2.0, 4.5], "Safe alloc math", { host: "heap", from: "app", tone: "done" }),
        ...memRow([
          { text: "size_t math", tone: "done" },
          { text: "mul_overflow", tone: "done" },
          { text: "calloc()", tone: "done" },
        ]),
      ],
    }),
  },
];

function parseU32(raw: string): number | null {
  const s = raw.trim();
  if (/^0x[0-9a-f]+$/i.test(s)) {
    const n = Number.parseInt(s, 16);
    return n >= 1 && n <= 0xffffffff ? n : null;
  }
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 0xffffffff ? n : null;
  }
  return null;
}

export const build: BuildSteps = (values) => {
  const count = parseU32(values.count ?? "");
  if (count === null) {
    return { error: "Enter count as a decimal or hex uint32 (1 to 4294967295, e.g. 0x10000001)." };
  }
  const sizeRaw = (values.itemSize ?? "").trim();
  if (!/^\d+$/.test(sizeRaw)) return { error: "Item size must be a whole number from 1 to 256." };
  const itemSize = Number(sizeRaw);
  if (itemSize < 1 || itemSize > 256) {
    return { error: "Item size must be between 1 and 256 bytes." };
  }

  const exact = count * itemSize;
  const wrapped = exact >>> 0;
  const overflowed = exact > 0xffffffff;

  return {
    steps: [
      {
        title: "Compute 32-bit allocation size",
        text: `${count.toLocaleString("en")} * ${itemSize} equals ${exact.toLocaleString("en")} bytes. Stored in a 32-bit uint32_t, bytes becomes ${wrapped}.`,
        scene: draw({
          red: overflowed ? ["app"] : [],
          green: overflowed ? [] : ["app"],
          props: [
            note("bi0", [-6.0, 4.7], `count=${count}`, { host: "app", from: "attacker", tone: overflowed ? "active" : "done" }),
            ...memRow([
              { text: `count: ${count}`, tone: "base" },
              { text: `* ${itemSize} B`, tone: "base" },
              { text: `32b: ${wrapped} B`, tone: overflowed ? "active" : "done" },
            ]),
          ],
        }),
        counters: counters({ Exact: `${exact} B`, "uint32_t": `${wrapped} B` }),
        lines: [0],
      },
      overflowed
        ? {
            title: `Tiny malloc(${wrapped}) smashed by ${count} writes`.slice(0, 48),
            text: `malloc(${wrapped}) allocates only ${wrapped} bytes, then the loop writes ${count} items past the chunk! Safe code aborts via count > 0xFFFFFFFF / ${itemSize}.`,
            scene: draw({
              red: ["app", "heap", "adj"],
              pulse: ["adj"],
              props: [
                note("bi1", [9.0, 4.5], `overflow ${wrapped}B!`, { host: "adj", from: "heap", tone: "active" }),
                ...memRow([
                  { text: `malloc(${wrapped})`, tone: "active" },
                  { text: `loop ${count}x`, tone: "active" },
                  { text: "Heap Smashed!", tone: "active" },
                  { text: "Fix: calloc()", tone: "done" },
                ]),
              ],
            }),
            counters: counters({ Allocated: `${wrapped} B`, Needed: `${exact} B`, Status: "Overflow!" }),
            lines: [1, 2, 3, 4],
          }
        : {
            title: `Safe malloc(${wrapped}) fits all ${count} items`.slice(0, 48),
            text: `No 32-bit wrap occurred (${exact} <= 2^32 - 1), so malloc(${wrapped}) matches the loop count. Try count = 0x10000001 with size = 16 to trigger wraparound!`,
            scene: draw({
              green: ["app", "heap", "adj"],
              props: [
                note("bi2", [2.0, 4.5], `malloc(${wrapped}) OK`, { host: "heap", from: "app", tone: "done" }),
                ...memRow([
                  { text: `malloc(${wrapped})`, tone: "done" },
                  { text: `loop ${count}x`, tone: "done" },
                  { text: "In Bounds", tone: "done" },
                ]),
              ],
            }),
            counters: counters({ Allocated: `${wrapped} B`, Status: "No wrap" }),
            lines: [1, 2, 3],
          },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "integer-overflow-bugs",
  title: "Integer Overflow Allocation Bugs",
  seoTitle: "Integer Overflow Allocation Bugs Explained",
  description:
    "Watch count * size wrap past 32-bit max into a tiny malloc(16) buffer, causing a massive heap overflow, and learn safe overflow-checked allocation.",
  intro:
    "When a program multiplies an attacker-controlled count by an element size using fixed-width integers, the product can wrap modulo 2^32 into a tiny number like 16. malloc(16) succeeds cleanly, and the subsequent loop writes megabytes past the end of the heap buffer.",
  code: [
    "uint32_t bytes = count * sizeof(Item); // wrap",
    "Item *arr = malloc(bytes);    // tiny chunk!",
    "for (i = 0; i < count; i++)   // huge loop!",
    "  arr[i] = input[i];          // heap smash",
    "if (count > SIZE_MAX / sizeof(Item)) abort();",
    "Item *arr = calloc(count, sizeof(Item));",
  ],
  steps,
  input: [
    { name: "count", label: "Item count (decimal or 0x... hex)", value: "268435457" },
    { name: "itemSize", label: "Item size in bytes (1-256)", value: "16" },
  ],
  questions: [
    {
      after: "Attacker picks count to wrap to 16 bytes",
      ask: "Why does uint32_t bytes = 0x10000001 * 16 equal 16?",
      options: [
        "malloc caps every allocation at 16 bytes",
        "The product 2^32 + 16 exceeds 32 bits, so the high bit drops and leaves 16",
        "The compiler optimizes 0x10000001 down to 1",
      ],
      answer: 1,
      why: "Unsigned 32-bit arithmetic wraps modulo 2^32, discarding bit 32 and leaving only the low 32 bits (16).",
    },
    {
      after: "Copy loop uses the unwrapped count",
      ask: "Why doesn't checking if (arr == NULL) stop the overflow after wraparound?",
      options: [
        "malloc(16) succeeds and returns a valid 16-byte pointer, not NULL",
        "NULL checks are ignored by C compilers",
        "malloc allocates 4 GB anyway when passed 16",
      ],
      answer: 0,
      why: "To malloc, 16 bytes is a normal small allocation. Only the mismatch with the unwrapped loop count creates the overflow.",
    },
    {
      after: "Signedness bugs make checks pass too",
      ask: "Why is calloc(count, sizeof(Item)) safer than malloc(count * sizeof(Item))?",
      options: [
        "calloc expands the heap automatically when overflowing",
        "calloc checks for count * size multiplication overflow internally and returns NULL",
        "calloc runs inside a sandboxed thread",
      ],
      answer: 1,
      why: "Standard C calloc accepts count and element size separately and rejects overflowing products by returning NULL.",
    },
  ],
  notes: [
    {
      title: "Safe multiplication helpers by language",
      list: [
        "C / GCC / Clang: __builtin_mul_overflow(count, sizeof(Item), &bytes) returns true on overflow.",
        "C++ / SafeInt / C23: <stdckdint.h> provides ckd_mul(&bytes, count, sizeof(Item)).",
        "Rust: count.checked_mul(size) returns Option<usize>, forcing callers to handle overflow.",
        "C# / Go: checked { ... } throws OverflowException in C#; Go requires manual overflow checks.",
      ],
    },
    {
      title: "Real-world impact",
      paragraphs: [
        "Integer overflow allocation bugs have caused critical CVEs in image decoders (libpng, WebP), SSH servers (OpenSSH), browsers, and kernel network drivers—often leading to remote code execution from a single crafted packet or file.",
      ],
    },
    {
      title: "Zero-size allocation edge case",
      paragraphs: [
        "If count * size wraps cleanly to 0, malloc(0) on glibc still returns a valid minimum-sized chunk (~24 usable bytes) instead of NULL—allowing an immediate overflow if the loop uses a non-zero count.",
      ],
    },
  ],
  keywords: [
    "integer overflow",
    "heap overflow",
    "malloc wraparound",
    "uint32_t truncation",
    "signedness bug",
    "calloc",
    "checked multiplication",
  ],
  related: [
    { path: "/security/heap-overflow-and-use-after-free", why: "What happens inside the heap once an allocation overflows adjacent chunks." },
    { path: "/security/stack-buffer-overflow", why: "Compare stack buffer corruption with heap chunk corruption." },
    { path: "/security/aslr-dep-and-stack-canaries", why: "Why ASLR and NX still matter when heap overflows hijack function pointers." },
  ],
};
