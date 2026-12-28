import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { ringStack, wordRow } from "../security";

type RingSpec = { label: string; tone?: Tone; pulse?: boolean };
type SlotSpec = { text: string; tone?: Tone };

function defenseScene(
  rings: RingSpec[],
  stackSlots?: SlotSpec[],
  pointers: { id: string; col: number; text: string }[] = [],
): Scene {
  const ringBlocks = ringStack("mitigations", [-5.2, 11.5], rings);
  const stackBlocks = stackSlots
    ? wordRow("mem", [-4.6, 4.2], stackSlots, [2.1, 2.2, 2.3, 2.5], 0.42)
    : [];
  const ptrs: Entity[] = pointers.map(({ id, col, text }) => {
    const b = stackBlocks[col];
    return {
      kind: "pointer",
      id,
      at: [b.at[0] + (b.size?.[0] ?? 2) / 2, b.at[1] + 0.5, 0.42],
      text,
    };
  });
  const labels: Entity[] = [
    ...(stackSlots ? [{ kind: "label" as const, id: "lbl-stack", at: [-4.6, 2.8] as [number, number], text: "Process Memory" }] : []),
    { kind: "label", id: "lbl-rings", at: [-5.2, 9.8], text: "Binary Mitigations" },
  ];
  return {
    entities: [
      ...labels,
      ...stackBlocks,
      ...ptrs,
      ...ringBlocks,
    ],
  };
}

const steps: Step[] = [
  {
    title: "Why classic stack exploits used to be easy",
    text: "Early binaries had no memory protections. An attacker overflowed a buffer, wrote shellcode right onto the stack, and jumped to its fixed, predictable address.",
    scene: defenseScene(
      [
        { label: "Canary: OFF", tone: "active" },
        { label: "NX/DEP: OFF", tone: "active" },
        { label: "ASLR: OFF", tone: "active" },
      ],
      [
        { text: "Shellcode", tone: "active" },
        { text: "No Canary", tone: "muted" },
        { text: "Saved RBP", tone: "active" },
        { text: "RET -> Stack", tone: "active" },
      ],
      [{ id: "p-old", col: 0, text: "RWX Stack!" }],
    ),
    counters: counters({ Stack: "RWX (Exec)", Addresses: "Fixed", Canary: "None" }),
    lines: [0],
  },
  {
    title: "Mitigation 1: NX / DEP stops stack execution",
    text: "No-Execute (NX / DEP) sets page-table permissions so data pages (stack and heap) are `RW-` (readable, writable, never executable). Jumping to stack bytes triggers an instant CPU fault.",
    callout: { kind: "idea", text: "W^X (Write XOR Execute) enforces that memory is either writable or executable, never both." },
    scene: defenseScene(
      [
        { label: "Canary: OFF", tone: "muted" },
        { label: "NX/DEP: RW-", tone: "done", pulse: true },
        { label: "ASLR: OFF", tone: "muted" },
      ],
      [
        { text: "Shellcode", tone: "active" },
        { text: "No Canary", tone: "muted" },
        { text: "Saved RBP", tone: "base" },
        { text: "SIGSEGV!", tone: "done" },
      ],
      [{ id: "p-nx", col: 0, text: "NX Fault!" }],
    ),
    counters: counters({ "Stack Perm": "RW- (No X)", Shellcode: "Blocked", Fault: "SIGSEGV" }),
    lines: [1],
  },
  {
    title: "How attackers adapt with code reuse",
    text: "Blocked by NX, attackers stop injecting code. Instead, they redirect `RET` to existing `R-X` library functions (like `system()`) or small gadget sequences at known addresses.",
    scene: defenseScene(
      [
        { label: "Canary: OFF", tone: "muted" },
        { label: "NX/DEP: RW-", tone: "done" },
        { label: "ASLR: OFF", tone: "active", pulse: true },
      ],
      [
        { text: "Padding", tone: "base" },
        { text: "No Canary", tone: "muted" },
        { text: "libc: 0x7f10", tone: "active" },
        { text: "RET -> libc", tone: "active" },
      ],
      [{ id: "p-reuse", col: 3, text: "Fixed libc!" }],
    ),
    counters: counters({ Technique: "Code reuse", Target: "Fixed libc", BlockedByNX: "No" }),
    lines: [1, 2],
  },
  {
    title: "Mitigation 2: ASLR randomizes layout",
    text: "Address Space Layout Randomization (ASLR) shifts the stack, heap, and shared libraries (`libc`) to random base addresses on every launch, breaking hardcoded jump targets.",
    scene: defenseScene(
      [
        { label: "Canary: OFF", tone: "muted" },
        { label: "NX/DEP: RW-", tone: "done" },
        { label: "ASLR: ON", tone: "done", pulse: true },
      ],
      [
        { text: "Padding", tone: "base" },
        { text: "No Canary", tone: "muted" },
        { text: "libc: ???", tone: "done" },
        { text: "Guess Crash", tone: "done" },
      ],
      [{ id: "p-aslr", col: 2, text: "Randomized!" }],
    ),
    counters: counters({ "libc Base": "Random / run", "Guess Odds": "Tiny", PIE: "Needed for main" }),
    lines: [3],
  },
  {
    title: "Watch out: ASLR falls to info leaks",
    text: "ASLR is a secret, not an integrity check. A single format-string read or uninitialized leak exposes one `libc` pointer, letting attackers compute the randomized base.",
    callout: { kind: "watch-out", text: "Always pair ASLR with PIE (-fPIE) so the main binary itself is randomized too, not just shared libraries." },
    scene: defenseScene(
      [
        { label: "Canary: OFF", tone: "muted" },
        { label: "NX/DEP: RW-", tone: "done" },
        { label: "ASLR Leaked", tone: "active", pulse: true },
      ],
      [
        { text: "printf(%p)", tone: "active" },
        { text: "No Canary", tone: "muted" },
        { text: "Leak Base!", tone: "active" },
        { text: "RET -> libc", tone: "active" },
      ],
      [{ id: "p-leak", col: 2, text: "Base known!" }],
    ),
    counters: counters({ Leak: "1 pointer", Derived: "Full libc base", Status: "Bypassed" }),
    lines: [3, 4],
  },
  {
    title: "Mitigation 3: Stack Canaries guard RET",
    text: "With `-fstack-protector`, the compiler places a random secret word between local buffers and `Saved RBP`. Before `ret`, the epilogue checks it and aborts on mismatch.",
    scene: defenseScene(
      [
        { label: "Canary: ON", tone: "done", pulse: true },
        { label: "NX/DEP: RW-", tone: "done" },
        { label: "ASLR: ON", tone: "done" },
      ],
      [
        { text: "A A A A", tone: "active" },
        { text: "Canary HIT!", tone: "done" },
        { text: "Saved RBP", tone: "done" },
        { text: "SIGABRT!", tone: "done" },
      ],
      [{ id: "p-can", col: 1, text: "Check fails!" }],
    ),
    counters: counters({ Guard: "Random + \\0", Check: "Before ret", Action: "__stack_chk_fail" }),
    lines: [5, 6],
  },
  {
    title: "All three layers work together",
    text: "Canaries catch sequential stack smashes before `ret`, NX blocks injected shellcode, and ASLR hides code gadgets—forcing attackers to chain info leaks with non-linear bugs.",
    scene: defenseScene(
      [
        { label: "1. Canary", tone: "done" },
        { label: "2. NX/DEP", tone: "done" },
        { label: "3. ASLR+PIE", tone: "done" },
      ],
      [
        { text: "buf[8]", tone: "base" },
        { text: "0x7a..00", tone: "done" },
        { text: "Saved RBP", tone: "done" },
        { text: "RET Safe", tone: "done" },
      ],
      [{ id: "p-all", col: 1, text: "Layered!" }],
    ),
    counters: counters({ Layers: "3 active", Sequential: "Aborted", CodeExec: "Blocked" }),
    lines: [1, 3, 6],
  },
  {
    title: "The whole idea",
    text: "Stack canaries detect contiguous overwrites before return, NX forbids executing writable data, and ASLR randomizes code locations. Together they turn trivial memory bugs into hard multi-step problems.",
    scene: defenseScene([
      { label: "Canary: Detect", tone: "done" },
      { label: "NX/DEP: No Exec", tone: "done" },
      { label: "ASLR: Randomize", tone: "done" },
    ]),
    counters: counters({ Canary: "Integrity", NX: "Permissions", ASLR: "Randomization" }),
  },
];

export const build: BuildSteps = (values) => {
  const nx = values.nx.trim().toLowerCase();
  const aslr = values.aslr.trim().toLowerCase();
  const canary = values.canary.trim().toLowerCase();
  if (!nx || !aslr || !canary) return { error: "Set nx, aslr, and canary to 'on' or 'off'." };
  for (const [k, v] of [["nx", nx], ["aslr", aslr], ["canary", canary]]) {
    if (v !== "on" && v !== "off") return { error: `${k} must be 'on' or 'off'.` };
  }

  const nxOn = nx === "on";
  const aslrOn = aslr === "on";
  const canaryOn = canary === "on";
  const stoppedBy = canaryOn ? "Stack Canary" : nxOn ? (aslrOn ? "ASLR + NX" : "NX (forces ROP)") : aslrOn ? "ASLR (unless leaked)" : "Nothing — Exploited!";

  return {
    steps: [
      {
        title: "1. Load binary with chosen mitigations",
        text: `Process launches with Canary=${canary.toUpperCase()}, NX=${nx.toUpperCase()}, ASLR=${aslr.toUpperCase()}.`,
        scene: defenseScene(
          [
            { label: `Canary: ${canary}`, tone: canaryOn ? "done" : "active" },
            { label: `NX: ${nx}`, tone: nxOn ? "done" : "active" },
            { label: `ASLR: ${aslr}`, tone: aslrOn ? "done" : "active" },
          ],
          [
            { text: "buf[8]", tone: "base" },
            { text: canaryOn ? "Canary" : "No Guard", tone: canaryOn ? "done" : "muted" },
            { text: "Saved RBP", tone: "base" },
            { text: aslrOn ? "Random RET" : "Fixed RET", tone: aslrOn ? "done" : "base" },
          ],
        ),
        counters: counters({ Canary: canary, NX: nx, ASLR: aslr }),
        lines: [1, 3, 5],
      },
      {
        title: canaryOn ? "2. Canary aborts overflow before ret" : nxOn && aslrOn ? "2. NX + ASLR thwart blind jump" : "2. Attack bypasses missing layer",
        text: canaryOn
          ? "The overflow hits the secret canary word first. The epilogue detects the mismatch and aborts with SIGABRT."
          : nxOn
            ? aslrOn
              ? "NX blocks stack shellcode and ASLR randomizes libc gadget addresses, crashing blind jumps."
              : "NX blocks stack shellcode, yet without ASLR or a canary an attacker can jump to fixed libc functions."
            : aslrOn
              ? "Without NX or a canary, a leaked stack pointer lets an attacker run injected stack shellcode."
              : "With all three off, stack shellcode executes at a predictable address.",
        scene: defenseScene(
          [
            { label: `Canary: ${canary}`, tone: canaryOn ? "done" : "active" },
            { label: `NX: ${nx}`, tone: nxOn ? "done" : "active" },
            { label: `ASLR: ${aslr}`, tone: aslrOn ? "done" : "active" },
          ],
          [
            { text: "Overflow", tone: "active" },
            { text: canaryOn ? "ABORT!" : "Smashed", tone: canaryOn ? "done" : "active" },
            { text: "Saved RBP", tone: canaryOn ? "done" : "active" },
            { text: canaryOn || (nxOn && aslrOn) ? "Blocked" : "Hijacked!", tone: canaryOn || (nxOn && aslrOn) ? "done" : "active" },
          ],
          [{ id: "b-out", col: canaryOn ? 1 : 3, text: canaryOn ? "SIGABRT" : nxOn && aslrOn ? "Crash" : "RCE Risk!" }],
        ),
        counters: counters({ StoppedBy: stoppedBy, Safe: canaryOn || (nxOn && aslrOn) ? "Yes" : "Vulnerable" }),
        lines: canaryOn ? [5, 6] : nxOn ? [1, 3] : [0],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "aslr-dep-and-stack-canaries",
  title: "NX/DEP, ASLR & Stack Canaries",
  seoTitle: "NX/DEP, ASLR & Stack Canaries Explained Simply",
  description:
    "Explore the three core binary exploit mitigations: non-executable memory (NX/DEP), ASLR randomization, and stack canaries.",
  intro:
    "Modern compilers and operating systems deploy three layered mitigations to stop memory corruption bugs from turning into instant code execution. Stack canaries detect sequential overwrites, NX/DEP forbids executing data pages, and ASLR randomizes memory addresses on every launch.",
  code: [
    "// Unprotected: RWX stack + fixed addresses",
    "mmu_protect(stack | heap, READ | WRITE); // NX",
    "// Bypass NX: jump to existing libc (ROP)",
    "aslr_offset = random_bits(); // per process",
    "// Bypass ASLR: leak 1 ptr -> compute base",
    "canary = rand_word_with_null(); // on entry",
    "if (*saved_canary != canary) abort(); // ret",
  ],
  steps,
  input: [
    { name: "nx", label: "NX / DEP: on or off", value: "on" },
    { name: "aslr", label: "ASLR: on or off", value: "on" },
    { name: "canary", label: "Stack Canary: on or off", value: "on" },
  ],
  questions: [
    {
      after: "Mitigation 1: NX / DEP stops stack execution",
      ask: "How do attackers commonly bypass NX / DEP when shellcode on the stack cannot execute?",
      options: [
        "By reusing existing executable code sequences (like libc or ROP gadgets)",
        "By writing JavaScript inside the stack buffer instead of machine code",
        "By converting the stack overflow into an integer addition",
      ],
      answer: 0,
      why: "NX blocks executing writable memory, so attackers chain existing executable instructions already mapped in memory.",
    },
    {
      after: "Mitigation 3: Stack Canaries guard RET",
      ask: "Why does a stack canary often start with a null byte (0x00)?",
      options: [
        "To stop string functions like strcpy from leaking or preserving it intact",
        "Because x86 CPUs cannot store non-zero values on the stack",
        "To make ASLR offsets deterministic across reboots",
      ],
      answer: 0,
      why: "String functions stop at 0x00, preventing an attacker from printing past the canary or overwriting past it without altering the null byte.",
    },
  ],
  notes: [
    {
      title: "Why PIE matters alongside ASLR",
      paragraphs: [
        "Enabling OS-level ASLR randomizes the stack, heap, and shared libraries (`libc`), yet leaves the main executable at a fixed address unless compiled with `-fPIE -pie` (Position Independent Executable). Always enable PIE in release builds.",
      ],
    },
    {
      title: "Recommended GCC / Clang hardening flags",
      code: [
        {
          language: "Shell",
          source: "gcc -fstack-protector-strong -D_FORTIFY_SOURCE=2 \\\n  -fPIE -pie -Wl,-z,relro,-z,now -z noexecstack app.c",
        },
      ],
    },
    {
      title: "What stack canaries cannot catch",
      list: [
        "Non-contiguous writes (such as an indexed write `arr[i] = val`) that jump straight over the canary into the return address.",
        "Heap-based overflows or Use-After-Free bugs, which happen away from the stack.",
      ],
    },
  ],
  keywords: [
    "aslr",
    "nx bit",
    "dep data execution prevention",
    "stack canary",
    "binary exploitation mitigations",
    "position independent executable",
    "w xor x",
  ],
  related: [
    { path: "/security/stack-buffer-overflow", why: "Review the exact stack layout overwritten when canaries are missing." },
    { path: "/security/return-oriented-programming", why: "See how ROP chains bypass NX when ASLR is leaked." },
    { path: "/security/format-string-vulnerabilities", why: "Understand how info leaks expose canaries and ASLR bases." },
  ],
};
