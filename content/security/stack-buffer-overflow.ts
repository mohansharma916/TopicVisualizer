import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { wordRow } from "../security";

const CELL_WIDTHS = [2.3, 2.3, 2.5, 2.7];

type Slot = { text: string; tone?: Tone };

function stackScene(
  slots: [Slot, Slot, Slot, Slot],
  pointers: { id: string; col: number; text: string }[] = [],
  noteText?: string,
): Scene {
  const blocks = wordRow("stack", [-4.6, 5], slots, CELL_WIDTHS, 0.42);
  const extra: Entity[] = pointers.map(({ id, col, text }) => {
    const b = blocks[col];
    return {
      kind: "pointer",
      id,
      at: [b.at[0] + (b.size?.[0] ?? 2) / 2, b.at[1] + 0.5, 0.42],
      text,
    };
  });
  if (noteText) {
    extra.push({ kind: "label", id: "dir", at: [-2.8, 3.3], text: noteText });
  }
  return { entities: [...blocks, ...extra] };
}

const steps: Step[] = [
  {
    title: "How a C call stack frame is laid out",
    text: "When a function runs, the stack stores local buffers at lower addresses, followed upward by the caller's saved frame pointer (RBP) and the return address (RET).",
    scene: stackScene(
      [
        { text: "buf[0..3]", tone: "base" },
        { text: "buf[4..7]", tone: "base" },
        { text: "Saved RBP", tone: "done" },
        { text: "RET: main+24", tone: "done" },
      ],
      [{ id: "p-ret", col: 3, text: "Control flow" }],
      "Low Addr -> High Addr",
    ),
    counters: counters({ "buf size": "8 bytes", "Saved RBP": "8 bytes", "Return Addr": "8 bytes" }),
    lines: [0, 1],
  },
  {
    title: "Writing normal input into buf[8]",
    text: "Suppose the user sends \"hello\" (6 bytes including the zero terminator). `strcpy` writes from low to high addresses, stopping cleanly inside `buf`.",
    scene: stackScene(
      [
        { text: "h e l l", tone: "done" },
        { text: "o \\0 . .", tone: "done" },
        { text: "Saved RBP", tone: "done" },
        { text: "RET: main+24", tone: "done" },
      ],
      [{ id: "p-ok", col: 1, text: "Stops at \\0" }],
      "Input: 6 bytes (Safe)",
    ),
    counters: counters({ Written: "6 bytes", Overflow: "0 bytes", Status: "Safe" }),
    lines: [2],
  },
  {
    title: "Unbounded strcpy ignores buffer size",
    text: "`strcpy(buf, input)` takes no length parameter. It keeps copying byte after byte until it hits a null terminator, even when the input exceeds 8 bytes.",
    callout: { kind: "watch-out", text: "C arrays do not carry their runtime length. Functions like strcpy and gets trust the caller blindly." },
    scene: stackScene(
      [
        { text: "A A A A", tone: "active" },
        { text: "A A A A", tone: "active" },
        { text: "Saved RBP", tone: "done" },
        { text: "RET: main+24", tone: "done" },
      ],
      [{ id: "p-full", col: 1, text: "Buffer full!" }],
      "Input: 20 bytes",
    ),
    counters: counters({ Capacity: "8 bytes", Incoming: "20 bytes", Guard: "None" }),
    lines: [2, 3],
  },
  {
    title: "Smashing the saved frame pointer",
    text: "Bytes 9 through 16 spill straight out of `buf` and overwrite `Saved RBP`. The program keeps running for now because `parse()` has not returned yet.",
    scene: stackScene(
      [
        { text: "A A A A", tone: "active" },
        { text: "A A A A", tone: "active" },
        { text: "B B B B B B B B", tone: "active" },
        { text: "RET: main+24", tone: "done" },
      ],
      [{ id: "p-rbp", col: 2, text: "RBP smashed" }],
      "Overflow +8 bytes",
    ),
    counters: counters({ "buf[0..7]": "Overwritten", "Saved RBP": "Corrupted", "Return Addr": "Intact" }),
    lines: [3],
  },
  {
    title: "Corrupting the saved return address",
    text: "Bytes 17 through 20 overwrite the return address slot with an attacker-chosen target (`0x401190`). Control data on the stack now belongs to the input.",
    scene: stackScene(
      [
        { text: "A A A A", tone: "active" },
        { text: "A A A A", tone: "active" },
        { text: "B B B B B B B B", tone: "active" },
        { text: "RET: 0x401190", tone: "active" },
      ],
      [{ id: "p-hijack", col: 3, text: "Hijacked RET!" }],
      "Overflow +12 bytes",
    ),
    counters: counters({ "Saved RBP": "Corrupted", "Return Addr": "Attacker ptr", Risk: "Code exec" }),
    lines: [3, 4],
  },
  {
    title: "ret pops the hijacked address into RIP",
    text: "At the end of `parse()`, the `ret` instruction pops the stack's return slot into the CPU instruction pointer `RIP`, redirecting execution to `0x401190`.",
    callout: { kind: "watch-out", text: "Even jumping to a random garbage address crashes the process (DoS); a valid address redirects execution." },
    scene: stackScene(
      [
        { text: "A A A A", tone: "muted" },
        { text: "A A A A", tone: "muted" },
        { text: "B B B B B B B B", tone: "muted" },
        { text: "RIP -> 0x401190", tone: "active" },
      ],
      [{ id: "p-rip", col: 3, text: "CPU jumps!" }],
      "Function epilogue: ret",
    ),
    counters: counters({ Instruction: "ret", RIP: "0x401190", Control: "Hijacked" }),
    lines: [4],
  },
  {
    title: "Close the hole with bounded writes",
    text: "Replace `strcpy` with length-checked `snprintf(buf, sizeof(buf), ...)` or safe Rust/Go slices. Excess bytes are truncated or rejected before touching adjacent stack slots.",
    callout: { kind: "idea", text: "Combine bounds-safe code with compiler stack canaries, NX/DEP, and ASLR as defense-in-depth." },
    scene: stackScene(
      [
        { text: "A A A A", tone: "done" },
        { text: "A A A \\0", tone: "done" },
        { text: "Saved RBP", tone: "done" },
        { text: "RET: main+24", tone: "done" },
      ],
      [{ id: "p-safe", col: 1, text: "Clamped at 7" }],
      "snprintf(buf, 8, ...)",
    ),
    counters: counters({ Copied: "7 + \\0", "Saved RBP": "Intact", "Return Addr": "Intact" }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "Local stack buffers sit just below saved frame pointers and return addresses. An unbounded write spills across that boundary and hijacks where the CPU jumps on function return.",
    scene: stackScene(
      [
        { text: "buf[0..3]", tone: "done" },
        { text: "buf[4..7]", tone: "done" },
        { text: "Saved RBP", tone: "done" },
        { text: "RET: main+24", tone: "done" },
      ],
      [{ id: "p-end", col: 3, text: "Protected" }],
      "Bounds check + Mitigations",
    ),
    counters: counters({ RootCause: "Unbounded copy", Target: "Saved RET", Fix: "Bounds + Safe lang" }),
  },
];

export const build: BuildSteps = (values) => {
  const len = readNumber(values.inputLen, "Input length", 1, 24);
  if (typeof len === "string") return { error: len };
  const check = values.boundsCheck.trim().toLowerCase();
  if (check !== "on" && check !== "off") return { error: "Bounds check must be 'on' or 'off'." };

  const bounded = check === "on";
  const written = bounded ? Math.min(len, 7) : len;
  const rbpHit = !bounded && written > 8;
  const retHit = !bounded && written > 16;

  return {
    steps: [
      {
        title: `1. Allocate 8-byte buf (${len}-byte input)`,
        text: `The frame places buf[8] below Saved RBP and Return Addr. Bounds checking is ${check.toUpperCase()}.`,
        scene: stackScene(
          [
            { text: "buf[0..3]", tone: "base" },
            { text: "buf[4..7]", tone: "base" },
            { text: "Saved RBP", tone: "done" },
            { text: "RET: main+24", tone: "done" },
          ],
          [{ id: "b-0", col: 0, text: `len=${len}` }],
        ),
        counters: counters({ Capacity: "8 bytes", Input: `${len} bytes`, BoundsCheck: check }),
        lines: [0, 1],
      },
      {
        title: retHit
          ? "2. Overflow corrupts Return Address!"
          : rbpHit
            ? "2. Overflow smashes Saved RBP"
            : bounded && len > 7
              ? "2. Input clamped safely inside buf"
              : "2. Copy fits inside buf[8]",
        text: retHit
          ? `Writing ${written} bytes spills past RBP and overwrites RET. Function return hijacks RIP.`
          : rbpHit
            ? `Writing ${written} bytes overflows buf and corrupts Saved RBP, risking caller crash.`
            : bounded && len > 7
              ? `snprintf clamps the ${len}-byte input to 7 chars + \\0. Saved RBP and RET stay untouched.`
              : `Writing ${written} bytes stays within the 8-byte buffer. Control data remains safe.`,
        scene: stackScene(
          [
            { text: "X X X X", tone: retHit || rbpHit ? "active" : "done" },
            { text: written > 4 ? "X X X X" : "X \\0 . .", tone: retHit || rbpHit ? "active" : "done" },
            { text: rbpHit ? "B B B B B B B B" : "Saved RBP", tone: rbpHit ? "active" : "done" },
            { text: retHit ? "RET: 0x414141" : "RET: main+24", tone: retHit ? "active" : "done" },
          ],
          [{ id: "b-1", col: retHit ? 3 : rbpHit ? 2 : 1, text: retHit ? "Hijacked!" : rbpHit ? "Smashed!" : "Safe" }],
        ),
        counters: counters({ Written: `${written} bytes`, "RBP OK": rbpHit ? "No" : "Yes", "RET OK": retHit ? "No" : "Yes" }),
        lines: bounded ? [5, 6] : retHit ? [3, 4] : [2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "stack-buffer-overflow",
  title: "Stack Buffer Overflows Explained",
  seoTitle: "Stack Buffer Overflows Explained Step-by-Step",
  description:
    "Watch an unbounded strcpy overflow a local buffer, smash the saved frame pointer, and hijack the CPU return address.",
  intro:
    "A stack buffer overflow happens when a program writes more bytes into a local stack array than it can hold. Because saved frame pointers and return addresses sit right next to local buffers in memory, spilling past the boundary lets an attacker redirect where the CPU executes next.",
  code: [
    "void parse(const char *input) {",
    "  char buf[8]; // sits below RBP and RET",
    "  strcpy(buf, input); // no length check!",
    "  // >8B smashes RBP; >16B overwrites RET",
    "} // ret pops corrupted RET into RIP",
    "void parse_safe(const char *input) {",
    "  snprintf(buf, sizeof(buf), \"%s\", input);",
  ],
  steps,
  input: [
    { name: "inputLen", label: "Input bytes (1 to 24)", value: "20" },
    { name: "boundsCheck", label: "Bounds check: on or off", value: "off" },
  ],
  questions: [
    {
      after: "Smashing the saved frame pointer",
      ask: "Why does overwriting bytes 9-16 into Saved RBP not redirect control flow immediately?",
      options: [
        "Execution only jumps when ret pops the Return Address into RIP",
        "Saved RBP is read-only hardware memory that ignores writes",
        "The CPU checks RBP on every strcpy byte automatically",
      ],
      answer: 0,
      why: "The CPU continues executing instructions in parse() until the function epilogue runs ret to pop the return address.",
    },
    {
      after: "ret pops the hijacked address into RIP",
      ask: "Which coding change eliminates the root cause of a stack buffer overflow?",
      options: [
        "Enforcing strict buffer bounds (or using a memory-safe language)",
        "Declaring buf[8] as a global variable instead of local",
        "Putting the return address before buf in C source code",
      ],
      answer: 0,
      why: "Bounding every write to the allocated buffer size prevents out-of-bounds memory corruption altogether.",
    },
  ],
  notes: [
    {
      title: "Why stacks grow downward while writes go upward",
      paragraphs: [
        "On x86-64, pushing a new stack frame subtracts from the stack pointer `RSP`, moving toward lower memory addresses. However, array indexing (`buf[0]`, `buf[1]`, ...) still increments upward toward higher addresses—straight into the caller's saved `RBP` and return address.",
      ],
    },
    {
      title: "Common dangerous C functions vs safe alternatives",
      list: [
        "Avoid `gets()` (removed in C11), `strcpy()`, `strcat()`, and unbounded `sprintf()`.",
        "Prefer `fgets()`, `snprintf()`, or bounds-checked C++ `std::string` / Rust slices.",
      ],
    },
    {
      title: "Why compiler flags alone are not a license for unsafe C",
      paragraphs: [
        "Compiler protections like stack canaries, NX, and ASLR raise the bar for turning a bug into remote code execution, yet an overflow still crashes the service (Denial of Service) or corrupts adjacent local variables.",
      ],
    },
  ],
  keywords: [
    "stack buffer overflow",
    "strcpy vulnerability",
    "return address overwrite",
    "saved frame pointer",
    "memory safety",
    "c security",
    "control flow hijack",
  ],
  related: [
    { path: "/security/aslr-dep-and-stack-canaries", why: "See how NX/DEP, ASLR, and Stack Canaries block stack exploits." },
    { path: "/security/return-oriented-programming", why: "Learn how attackers chain gadgets when NX stops stack shellcode." },
    { path: "/security/format-string-vulnerabilities", why: "Another classic C memory bug that leaks stack addresses." },
  ],
};
