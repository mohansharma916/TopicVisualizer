import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, theatre, wordRow } from "../security";

const draw = theatre(
  {
    attacker: { piece: "phone", place: [-10.5, 5], name: "Attacker", bad: true },
    app: { piece: "server", place: [-2, 4.5], name: "Vulnerable Binary" },
    cpu: { piece: "gate", place: [5.5, 4.5], name: "CPU / NX Guard" },
    os: { piece: "database", place: [12.5, 4.5], name: "OS / Shell" },
  },
  [
    ["attacker", "app"],
    ["app", "cpu"],
    ["cpu", "os"],
  ],
);

type Cell = { text: string; tone?: Tone };

const stackRow = (cells: Cell[]): Entity[] =>
  wordRow("rop", [-6.5, 11.5], cells, undefined, 0.45);

const steps: Step[] = [
  {
    title: "NX/DEP blocks shellcode on the stack",
    text: "Classic stack overflows inject raw machine instructions into a buffer and jump there. With NX/DEP enabled, stack memory is marked read-write only (RW-), so jumping to stack bytes triggers an instant CPU fault.",
    scene: draw({
      green: ["cpu", "os"],
      pulse: ["cpu"],
      props: [
        note("nx1", [-6.2, 4.7], "shellcode", { host: "app", from: "attacker", tone: "active" }),
        note("nx2", [1.7, 4.5], "RIP -> stack", { host: "cpu", from: "app", tone: "active" }),
        ...stackRow([
          { text: "buf: shellcode", tone: "active" },
          { text: "ret -> buf", tone: "active" },
          { text: "NX: SIGSEGV", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Stack perms": "RW- (no exec)", Result: "SIGSEGV" }),
    lines: [0, 1],
  },
  {
    title: "Code reuse: executable gadgets exist",
    text: "Program code (.text) and shared libraries (libc) must remain executable (R-X). Attackers scan these regions for short instruction sequences ending in ret—called gadgets—that already exist in signed memory.",
    scene: draw({
      props: [
        note("g1", [1.7, 4.5], "scan .text / libc", { host: "cpu", from: "app", tone: "base" }),
        ...stackRow([
          { text: "pop rdi; ret", tone: "base" },
          { text: "pop rsi; ret", tone: "base" },
          { text: "system()", tone: "base" },
        ]),
      ],
    }),
    counters: counters({ ".text perms": "R-X", Gadgets: "end in ret" }),
    lines: [1, 2],
  },
  {
    title: "Overflow writes a fake stack frame",
    text: "Instead of machine code, the attacker overflows buf with addresses. Each address points to an existing gadget in .text or libc, interleaved with arguments like the string pointer for \"/bin/sh\".",
    callout: { kind: "watch-out", text: "Data on the stack never executes directly—only its addresses steer the instruction pointer." },
    scene: draw({
      red: ["app"],
      pulse: ["attacker"],
      props: [
        note("ov1", [-6.2, 4.7], "ROP payload", { host: "app", from: "attacker", tone: "active" }),
        ...stackRow([
          { text: "pad (16B)", tone: "muted" },
          { text: "&pop_rdi", tone: "active" },
          { text: "\"/bin/sh\"", tone: "active" },
          { text: "&system", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Bug: "gets(buf)", "Stack layout": "Gadget chain" }),
    lines: [0, 4],
  },
  {
    title: "First ret pops gadget into RIP",
    text: "When the vulnerable function finishes, ret pops the overwritten return slot (&pop_rdi) into RIP and advances RSP. The CPU allows execution because pop rdi; ret lives inside executable .text memory.",
    scene: draw({
      red: ["app"],
      pulse: ["cpu"],
      props: [
        note("r1", [1.7, 4.5], "RIP = &pop_rdi", { host: "cpu", from: "app", tone: "active" }),
        ...stackRow([
          { text: "pad", tone: "muted" },
          { text: "RIP: pop_rdi", tone: "active" },
          { text: "RSP -> /bin/sh", tone: "base" },
          { text: "&system", tone: "base" },
        ]),
      ],
    }),
    counters: counters({ RIP: "&pop_rdi", NX: "Allowed (R-X)" }),
    lines: [2, 5],
  },
  {
    title: "Gadget loads argument and returns",
    text: "The pop rdi instruction pops \"/bin/sh\" off the stack into register RDI (the first x86-64 function argument) and moves RSP to &system. Its trailing ret immediately pops the next address.",
    scene: draw({
      red: ["app"],
      pulse: ["cpu"],
      props: [
        note("r2", [1.7, 4.5], "RDI = /bin/sh", { host: "cpu", from: "app", tone: "active" }),
        ...stackRow([
          { text: "RDI=\"/bin/sh\"", tone: "done" },
          { text: "RSP -> &system", tone: "active" },
          { text: "ret -> RIP", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ RDI: "\"/bin/sh\"", Next: "ret pops &system" }),
    lines: [2, 4, 5],
  },
  {
    title: "Chained gadgets call system(\"/bin/sh\")",
    text: "The second ret jumps straight into system() with RDI already holding \"/bin/sh\". Even more complex chains run loops or mprotect()—achieving full remote code execution while NX stays enabled.",
    scene: draw({
      red: ["app", "os"],
      pulse: ["os"],
      props: [
        note("r3", [9.0, 4.5], "system(\"/bin/sh\")", { host: "os", from: "cpu", tone: "active" }),
        ...stackRow([
          { text: "RDI: /bin/sh", tone: "active" },
          { text: "RIP: system()", tone: "active" },
          { text: "Shell Opened!", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "NX bypassed": "Yes", Impact: "Shell / RCE" }),
    lines: [3, 5],
  },
  {
    title: "Fix the root bug and add ASLR + Canary",
    text: "Replace unbounded inputs with bounds-checked reads to stop the overwrite. Compile with stack canaries to catch stack tampering before ret, and enable ASLR + PIE so gadget addresses randomize on every run.",
    callout: { kind: "idea", text: "Canaries catch linear overwrites; ASLR/PIE force attackers to guess or leak code addresses." },
    scene: draw({
      green: ["app", "cpu", "os"],
      props: [
        note("fx1", [1.7, 4.5], "Canary + ASLR", { host: "cpu", from: "app", tone: "done" }),
        ...stackRow([
          { text: "bounds check", tone: "done" },
          { text: "canary OK", tone: "done" },
          { text: "ASLR random", tone: "done" },
          { text: "ROP fails", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Bounds: "Checked", Protections: "Canary + ASLR" }),
    lines: [6],
  },
  {
    title: "Hardware Shadow Stack and CFI stop ROP",
    text: "If an info leak reveals ASLR addresses, software can still fail. Hardware Shadow Stack (Intel CET, ARM PAC) keeps a protected copy of valid return addresses and faults on mismatch; CFI restricts indirect jumps.",
    callout: { kind: "cost", text: "Legacy binaries without CET or PAC compatibility fall back unless recompiled with modern toolchains." },
    scene: draw({
      green: ["app", "cpu", "os"],
      pulse: ["cpu"],
      props: [
        note("cet1", [1.7, 4.5], "Shadow mismatch", { host: "cpu", from: "app", tone: "done" }),
        ...stackRow([
          { text: "Data Stack", tone: "active" },
          { text: "Shadow Stack", tone: "done" },
          { text: "CET #CP Fault", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Hardware: "Intel CET / PAC", Enforcement: "Control-flow" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "ROP chains existing executable '...; ret' gadgets via overwritten stack addresses to bypass NX/DEP. Bounds checks prevent the corruption, while stack canaries, ASLR/PIE, CFI, and hardware Shadow Stacks block gadget chains.",
    scene: draw({
      green: ["app", "cpu", "os"],
      props: [
        note("end1", [1.7, 4.5], "Verified ret", { host: "cpu", from: "app", tone: "done" }),
        ...stackRow([
          { text: "Bounds Check", tone: "done" },
          { text: "Canary + ASLR", tone: "done" },
          { text: "CET / CFI", tone: "done" },
        ]),
      ],
    }),
  },
];

type Defense = "none" | "canary" | "aslr" | "cet";

export const build: BuildSteps = (values) => {
  const rawGadgets = (values.gadgets ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (rawGadgets.length < 2 || rawGadgets.length > 4) {
    return { error: "Enter 2 to 4 comma-separated stack entries (e.g. pop rdi; ret, /bin/sh, system)." };
  }
  if (rawGadgets.some((g) => g.length > 16)) {
    return { error: "Keep each stack entry at 16 characters or fewer." };
  }
  const def = (values.defense ?? "").trim().toLowerCase() as Defense;
  if (!["none", "canary", "aslr", "cet"].includes(def)) {
    return { error: "Defense must be one of: none, canary, aslr, cet." };
  }

  const builtSteps: Step[] = [
    {
      title: "Stack receives crafted ROP chain",
      text: `The overflow fills buf and writes ${rawGadgets.length} attacker slots onto the stack while defense is set to ${def}.`,
      scene: draw({
        red: ["app"],
        props: [
          note("b0", [-6.2, 4.7], `${rawGadgets.length} slots`, { host: "app", from: "attacker", tone: "active" }),
          ...stackRow([
            { text: "pad (16B)", tone: "muted" },
            ...(def === "canary" ? [{ text: "canary (smashed)", tone: "active" as const }] : []),
            ...rawGadgets.map((g) => ({ text: g, tone: "active" as const })),
          ]),
        ],
      }),
      counters: counters({ Slots: rawGadgets.length, Defense: def }),
      lines: [0, 4],
    },
  ];

  if (def === "canary") {
    builtSteps.push({
      title: "Canary check aborts before ret",
      text: "Before executing ret, the function epilogue compares the stack canary with its secret copy. The mismatch triggers __stack_chk_fail() and aborts before any gadget runs.",
      scene: draw({
        green: ["cpu", "os"],
        pulse: ["cpu"],
        props: [
          note("bc", [1.7, 4.5], "Canary mismatch", { host: "cpu", from: "app", tone: "done" }),
          ...stackRow([
            { text: "canary != gs:0x28", tone: "done" },
            { text: "SIGABRT", tone: "done" },
            { text: "Chain Blocked", tone: "done" },
          ]),
        ],
      }),
      counters: counters({ Check: "Failed", Outcome: "Blocked (SIGABRT)" }),
      lines: [6],
    });
    return { steps: builtSteps };
  }

  if (def === "aslr") {
    builtSteps.push({
      title: "ASLR invalidates hardcoded gadget",
      text: `With ASLR/PIE active, ${rawGadgets[0]} sits at an unpredictable base address. Jumping to the hardcoded address hits unmapped memory and crashes cleanly.`,
      scene: draw({
        green: ["cpu", "os"],
        pulse: ["cpu"],
        props: [
          note("ba", [1.7, 4.5], "Bad addr -> fault", { host: "cpu", from: "app", tone: "done" }),
          ...stackRow([
            { text: rawGadgets[0], tone: "active" },
            { text: "!= PIE base", tone: "done" },
            { text: "SIGSEGV", tone: "done" },
          ]),
        ],
      }),
      counters: counters({ Target: rawGadgets[0], Outcome: "Crash (SIGSEGV)" }),
      lines: [6],
    });
    return { steps: builtSteps };
  }

  if (def === "cet") {
    builtSteps.push({
      title: "Shadow Stack faults on ret",
      text: `The CPU checks ${rawGadgets[0]} against the hardware Shadow Stack's saved return address. They do not match, raising a Control Protection fault.`,
      scene: draw({
        green: ["cpu", "os"],
        pulse: ["cpu"],
        props: [
          note("bt", [1.7, 4.5], "#CP Shadow Fault", { host: "cpu", from: "app", tone: "done" }),
          ...stackRow([
            { text: rawGadgets[0], tone: "active" },
            { text: "!= Shadow", tone: "done" },
            { text: "#CP Fault", tone: "done" },
          ]),
        ],
      }),
      counters: counters({ Shadow: "Mismatch", Outcome: "Blocked (#CP)" }),
      lines: [6],
    });
    return { steps: builtSteps };
  }

  rawGadgets.forEach((gadget, idx) => {
    const isLast = idx === rawGadgets.length - 1;
    builtSteps.push({
      title: `Step ${idx + 1}: ret executes ${gadget}`.slice(0, 48),
      text: isLast
        ? `The final ret transfers control to ${gadget}. No stack bytes executed, yet the attacker's full chain succeeded.`
        : `ret pops ${gadget} into RIP inside executable code, consumes stack data, and hits the next ret.`,
      scene: draw({
        red: isLast ? ["app", "os"] : ["app"],
        pulse: [isLast ? "os" : "cpu"],
        props: [
          note(`bg-${idx}`, isLast ? [9.0, 4.5] : [1.7, 4.5], gadget, {
            host: isLast ? "os" : "cpu",
            from: isLast ? "cpu" : "app",
            tone: "active",
          }),
          ...stackRow(
            rawGadgets.map((g, j) => ({
              text: g,
              tone: j < idx ? ("muted" as const) : j === idx ? ("active" as const) : ("base" as const),
            })),
          ),
        ],
      }),
      counters: counters({ Active: gadget, Remaining: rawGadgets.length - 1 - idx }),
      lines: [2, 5],
    });
  });

  return { steps: builtSteps };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "return-oriented-programming",
  title: "ROP: Return-Oriented Programming",
  seoTitle: "ROP: Return-Oriented Programming Explained",
  description:
    "See how attackers chain existing ret gadgets on the stack to bypass NX/DEP, and how ASLR, stack canaries, and Shadow Stack / CFI stop ROP chains.",
  intro:
    "Non-executable memory (NX/DEP) stops attackers from running machine code injected onto the stack. Return-Oriented Programming (ROP) bypasses NX by overwriting return addresses to chain short '...; ret' instruction sequences—called gadgets—that already exist in executable code.",
  code: [
    "char buf[16]; gets(buf); // stack overflow",
    "// NX/DEP: stack memory is non-executable",
    "// Gadget 1: pop rdi ; ret  (in libc .text)",
    "// Gadget 2: system()     (or syscall; ret)",
    "stack: [pad][&pop_rdi][\"/bin/sh\"][&system]",
    "ret -> pops next addr from stack into RIP",
    "// Fix: bounds check + Canary + ASLR + CET",
  ],
  steps,
  input: [
    { name: "gadgets", label: "Gadget slots (comma-separated)", value: "pop rdi; ret, /bin/sh, system" },
    { name: "defense", label: "Defense: none, canary, aslr, cet", value: "none" },
  ],
  questions: [
    {
      after: "NX/DEP blocks shellcode on the stack",
      ask: "Why doesn't NX/DEP prevent Return-Oriented Programming?",
      options: [
        "ROP executes instructions directly from the writable stack",
        "ROP reuses instructions already in executable .text and libc pages",
        "ROP disables NX in the CPU flags before calling gets()",
      ],
      answer: 1,
      why: "Every gadget lives inside legitimate executable (R-X) code segments; only the pointers to them sit on the stack.",
    },
    {
      after: "Chained gadgets call system(\"/bin/sh\")",
      ask: "In a 64-bit ROP chain, what is the purpose of a 'pop rdi; ret' gadget?",
      options: [
        "It clears the stack canary before returning",
        "It loads the first function argument from the stack into RDI and jumps to the next slot",
        "It marks the stack page executable",
      ],
      answer: 1,
      why: "On x86-64 System V ABI, the first argument passes in RDI. 'pop rdi' pops the stack value into RDI, and 'ret' advances to the target function.",
    },
    {
      after: "Fix the root bug and add ASLR + Canary",
      ask: "Why does a hardware Shadow Stack (CET) stop ROP even if ASLR is leaked?",
      options: [
        "It encrypts all strings inside libc",
        "It compares each ret target against a hardware-protected copy of true return addresses",
        "It disables the ret instruction in user space",
      ],
      answer: 1,
      why: "An attacker cannot forge the isolated hardware Shadow Stack, so any overwritten return address triggers an immediate fault.",
    },
  ],
  notes: [
    {
      title: "Gadgets beyond ret: JOP and COP",
      paragraphs: [
        "When defenses target 'ret' instructions specifically, attackers look for Jump-Oriented Programming (JOP) or Call-Oriented Programming (COP) gadgets ending in indirect 'jmp reg' or 'call [reg]' instructions.",
        "Forward-edge Control-Flow Integrity (CFI) pairs with Shadow Stack (backward-edge) to restrict indirect calls and jumps to valid function targets only.",
      ],
    },
    {
      title: "Why gadgets exist inside normal instructions",
      list: [
        "On variable-length x86/x86-64 ISAs, byte 0xC3 (ret) can even appear in the middle of a multi-byte instruction if execution jumps unaligned.",
        "Even on fixed-width ARM64, function epilogues end in RET and provide rich register-popping sequences.",
        "Standard libraries like libc contain thousands of usable gadgets unless compiled with PAC/BTI or CET.",
      ],
    },
    {
      title: "Hardening checklist for C/C++ builds",
      code: [
        {
          language: "Shell",
          source: "gcc -O2 -fstack-protector-strong -fPIE -pie \\\n    -fcf-protection=full -Wl,-z,relro,-z,now app.c",
        },
      ],
    },
  ],
  keywords: [
    "return-oriented programming",
    "ROP chain",
    "gadgets",
    "NX",
    "DEP",
    "ASLR",
    "Intel CET",
    "shadow stack",
  ],
  related: [
    { path: "/security/stack-buffer-overflow", why: "How stack overflows overwrite the saved return address in the first place." },
    { path: "/security/aslr-dep-and-stack-canaries", why: "How NX/DEP, canaries, and ASLR work together to harden binaries." },
    { path: "/security/format-string-vulnerabilities", why: "How %p leaks defeat ASLR to enable reliable ROP chains." },
  ],
};
