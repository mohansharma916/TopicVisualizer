import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, theatre, wordRow } from "../security";

const draw = theatre(
  {
    attacker: { piece: "phone", place: [-10.5, 5], name: "Attacker", bad: true },
    app: { piece: "server", place: [-1.5, 4.5], name: "C Program" },
    stack: { piece: "cache", place: [5.5, 4.5], name: "Stack / GOT" },
    os: { piece: "database", place: [12.5, 4.5], name: "Memory / Auth" },
  },
  [
    ["attacker", "app"],
    ["app", "stack"],
    ["stack", "os"],
  ],
);

type Cell = { text: string; tone?: Tone };

const fmtRow = (cells: Cell[]): Entity[] =>
  wordRow("fmt", [-6.5, 11.5], cells, undefined, 0.45);

const steps: Step[] = [
  {
    title: "How printf expects a format string",
    text: "Normally printf(\"%s %d\", name, age) receives a constant format string plus matching arguments. Each % specifier tells printf to pop the next register or stack slot and format it.",
    scene: draw({
      green: ["app", "stack"],
      props: [
        note("f0", [2.0, 4.5], "%s %d -> 2 args", { host: "stack", from: "app", tone: "done" }),
        ...fmtRow([
          { text: "fmt: \"%s %d\"", tone: "done" },
          { text: "arg1: name", tone: "base" },
          { text: "arg2: age", tone: "base" },
        ]),
      ],
    }),
    counters: counters({ Specifiers: 2, Arguments: 2 }),
  },
  {
    title: "Passing user input as the format",
    text: "When code calls printf(msg) directly instead of printf(\"%s\", msg), no extra arguments exist. Yet printf still parses every % specifier inside msg as an instruction to read stack slots.",
    scene: draw({
      pulse: ["app"],
      props: [
        note("f1", [-6.0, 4.7], "printf(msg)", { host: "app", from: "attacker", tone: "active" }),
        ...fmtRow([
          { text: "printf(msg)", tone: "active" },
          { text: "arg1: ???", tone: "muted" },
          { text: "arg2: ???", tone: "muted" },
          { text: "stack: ???", tone: "muted" },
        ]),
      ],
    }),
    counters: counters({ Call: "printf(msg)", "Passed args": 0 }),
    lines: [0, 1],
  },
  {
    title: "Leaking stack data with %x and %p",
    text: "Sending \"%p.%p.%p.%p\" forces printf to pop unpassed registers and stack words and print them in hex. Attackers dump stack canaries, saved frame pointers, and libc pointers to defeat ASLR.",
    callout: { kind: "watch-out", text: "One format bug leaks the exact runtime addresses needed to build a ROP chain." },
    scene: draw({
      red: ["app"],
      pulse: ["attacker"],
      props: [
        note("f2", [-6.0, 4.7], "%p.%p.%p.%p", { host: "app", from: "attacker", tone: "active" }),
        note("f2b", [2.0, 4.5], "0x7ffe.. 0x55a1..", { host: "stack", from: "app", tone: "active" }),
        ...fmtRow([
          { text: "\"%p.%p.%p\"", tone: "active" },
          { text: "RSI: 0x7ffe", tone: "active" },
          { text: "ret: 0x55a1", tone: "active" },
          { text: "ASLR leaked!", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Payload: "%p.%p.%p.%p", Leak: "Stack + ASLR" }),
    lines: [1, 2],
  },
  {
    title: "Direct access with %k$x targets offsets",
    text: "Positional syntax like %7$p jumps straight to the 7th argument slot—often the user's own msg buffer on the stack. Placing an address inside msg and using %7$s reads strings from arbitrary memory.",
    scene: draw({
      red: ["app", "stack"],
      props: [
        note("f3", [2.0, 4.5], "slot 7 -> *addr", { host: "stack", from: "app", tone: "active" }),
        ...fmtRow([
          { text: "slot7: 0x601020", tone: "base" },
          { text: "\"%7$s\"", tone: "active" },
          { text: "read *0x601020", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Syntax: "%7$s", Primitive: "Arbitrary read" }),
    lines: [2],
  },
  {
    title: "Writing arbitrary memory with %n",
    text: "The %n specifier prints zero characters—instead, it writes the count of bytes printed so far as an integer into the pointer popped from the stack! Using %100c%7$n writes 100 to a chosen address.",
    callout: { kind: "watch-out", text: "%n turns a read-only logging call into an arbitrary memory write primitive." },
    scene: draw({
      red: ["app", "stack"],
      pulse: ["stack"],
      props: [
        note("f4", [2.0, 4.5], "*ptr = byteCount", { host: "stack", from: "app", tone: "active" }),
        ...fmtRow([
          { text: "addr: is_admin", tone: "base" },
          { text: "\"%100c\"", tone: "active" },
          { text: "\"%7$n\"", tone: "active" },
          { text: "*addr = 100", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Specifier: "%n (write int)", Primitive: "Arbitrary write" }),
    lines: [1, 3],
  },
  {
    title: "Hijacking GOT or flags in one call",
    text: "By overwriting an authorization flag like is_admin or patching a Global Offset Table (GOT) pointer such as exit@GOT to point at system(), an attacker elevates privileges or gains RCE inside one printf call.",
    scene: draw({
      red: ["app", "stack", "os"],
      pulse: ["os"],
      props: [
        note("f5", [9.0, 4.5], "exit@GOT -> win()", { host: "os", from: "stack", tone: "active" }),
        ...fmtRow([
          { text: "exit@GOT", tone: "active" },
          { text: "%hn write", tone: "active" },
          { text: "-> system()", tone: "active" },
          { text: "RCE!", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Target: "exit@GOT / flag", Impact: "Hijacked flow" }),
    lines: [3],
  },
  {
    title: "Fix: constant format and compiler guards",
    text: "Always pass a literal format string: printf(\"%s\", msg) or fputs(msg, stdout). Compile with -Wformat-security to catch dynamic format strings, and enable _FORTIFY_SOURCE=2 plus Full RELRO to block %n and freeze GOT.",
    callout: { kind: "idea", text: "When msg is the argument to \"%s\", %x and %n inside msg are printed literally and never parsed." },
    scene: draw({
      green: ["app", "stack", "os"],
      props: [
        note("f6", [2.0, 4.5], "printf(\"%s\", msg)", { host: "stack", from: "app", tone: "done" }),
        ...fmtRow([
          { text: "printf(\"%s\",msg)", tone: "done" },
          { text: "-Wformat-security", tone: "done" },
          { text: "FORTIFY + RELRO", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Fix: "printf(\"%s\", msg)", Hardening: "FORTIFY + RELRO" }),
    lines: [4, 5],
  },
  {
    title: "The whole idea",
    text: "Never pass user-controlled text as the format string to printf-family functions. Doing so exposes %x/%p/%s stack and memory reads plus %n arbitrary writes; fixed format literals and compiler hardening close the hole completely.",
    scene: draw({
      green: ["app", "stack", "os"],
      props: [
        note("f7", [2.0, 4.5], "Literal fmt only", { host: "stack", from: "app", tone: "done" }),
        ...fmtRow([
          { text: "Literal \"%s\"", tone: "done" },
          { text: "No %x leak", tone: "done" },
          { text: "No %n write", tone: "done" },
        ]),
      ],
    }),
  },
];

const STACK_SLOTS = ["0x7ffe12a0", "0x55a10840", "0xdeadbeef", "0x601048"];

export const build: BuildSteps = (values) => {
  const fmt = (values.fmt ?? "").trim();
  if (!fmt) return { error: "Enter a format string such as %p.%p.%4$n or hello." };
  if (fmt.length > 32) return { error: "Keep the format string at 32 characters or fewer." };
  const mode = (values.mode ?? "").trim().toLowerCase();
  if (mode !== "unsafe" && mode !== "safe") {
    return { error: "Mode must be unsafe or safe." };
  }

  if (mode === "safe") {
    return {
      steps: [
        {
          title: "Safe call treats input as %s data",
          text: `printf("%s", msg) treats "${fmt}" strictly as characters to print. No stack slots are popped and %n never executes.`,
          scene: draw({
            green: ["app", "stack", "os"],
            props: [
              note("bs0", [-6.0, 4.7], fmt, { host: "app", from: "attacker", tone: "base" }),
              ...fmtRow([
                { text: "fmt: \"%s\"", tone: "done" },
                { text: `out: "${fmt}"`, tone: "done" },
                { text: "0 leaks / 0 writes", tone: "done" },
              ]),
            ],
          }),
          counters: counters({ Mode: "safe", Leaked: 0, Writes: 0 }),
          lines: [4],
        },
        {
          title: "Stack and GOT remain untouched",
          text: "Because the literal \"%s\" controls argument parsing, stack pointers, return addresses, and GOT entries stay completely isolated.",
          scene: draw({
            green: ["app", "stack", "os"],
            props: [
              note("bs1", [2.0, 4.5], "No stack access", { host: "stack", from: "app", tone: "done" }),
              ...fmtRow(STACK_SLOTS.map((s) => ({ text: s, tone: "done" as const }))),
            ],
          }),
          counters: counters({ Stack: "Intact", GOT: "Protected" }),
          lines: [4, 5],
        },
      ],
    };
  }

  const tokens = fmt.match(/%(?:\d+\$)?[0-9]*[xpnsduc]/gi) ?? [];
  if (tokens.length === 0) {
    return {
      steps: [
        {
          title: "Plain text without % specifiers",
          text: `In printf(msg), "${fmt}" happens to contain no % specifiers, so it prints normally—though the code bug remains open for another input.`,
          scene: draw({
            props: [
              note("bp0", [-6.0, 4.7], fmt, { host: "app", from: "attacker", tone: "base" }),
              ...fmtRow([{ text: `out: "${fmt}"`, tone: "base" }, { text: "Bug still present", tone: "active" }]),
            ],
          }),
          counters: counters({ Specifiers: 0, Risk: "Unpatched" }),
          lines: [1],
        },
        {
          title: "Adding %x or %n triggers the bug",
          text: "Try an input with %x, %p, or %n (such as %p.%p.%4$n) to see printf leak stack values and write memory.",
          scene: draw({
            props: [
              note("bp1", [2.0, 4.5], "Awaiting %...", { host: "stack", from: "app", tone: "base" }),
              ...fmtRow(STACK_SLOTS.map((s) => ({ text: s, tone: "muted" as const }))),
            ],
          }),
          lines: [1, 2, 3],
        },
      ],
    };
  }

  let printedLen = 0;
  let seqIdx = 0;
  return {
    steps: tokens.slice(0, 4).map((spec, idx): Step => {
      const posMatch = /^%(\d+)\$/.exec(spec);
      const slotIdx = posMatch ? (Number(posMatch[1]) - 1) % STACK_SLOTS.length : seqIdx++ % STACK_SLOTS.length;
      const slotVal = STACK_SLOTS[slotIdx];
      const lower = spec.toLowerCase();
      const isWrite = lower.endsWith("n");
      const isRead = lower.endsWith("x") || lower.endsWith("p") || lower.endsWith("s");
      if (!isWrite) printedLen += isRead ? 10 : 4;

      return {
        title: `Token ${idx + 1}: ${spec} ${isWrite ? "writes memory" : "reads stack"}`.slice(0, 48),
        text: isWrite
          ? `${spec} writes the printed byte count (${printedLen}) as an integer into *(${slotVal}) on the stack!`
          : `${spec} pops stack slot ${slotIdx + 1} (${slotVal}) and prints it, leaking runtime memory.`,
        scene: draw({
          red: isWrite ? ["app", "stack"] : ["app"],
          pulse: [isWrite ? "stack" : "app"],
          props: [
            note(`bu-${idx}`, [2.0, 4.5], isWrite ? `*${slotVal}=${printedLen}` : `leak ${slotVal}`, {
              host: "stack",
              from: "app",
              tone: "active",
            }),
            ...fmtRow(
              STACK_SLOTS.map((s, j) => ({
                text: j === slotIdx && isWrite ? `*${s}=${printedLen}` : s,
                tone: j === slotIdx ? ("active" as const) : ("base" as const),
              })),
            ),
          ],
        }),
        counters: counters({ Specifier: spec, Slot: slotIdx + 1, "Bytes printed": printedLen }),
        lines: [1, isWrite ? 3 : 2],
      };
    }),
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "format-string-vulnerabilities",
  title: "Format String Bugs (%x and %n)",
  seoTitle: "Format String Vulnerabilities: %x Leaks & %n Writes",
  description:
    "Learn how passing user input directly to printf lets attackers leak stack pointers and ASLR bases with %x/%p and overwrite memory using %n.",
  intro:
    "Format string vulnerabilities happen when a program passes untrusted user text directly as the format argument to printf, fprintf, or syslog. Because printf interprets % specifiers as commands, attackers can leak stack pointers with %x/%p and write arbitrary memory with %n.",
  code: [
    "char msg[64]; fgets(msg, 64, stdin);",
    "printf(msg);        // BUG: user fmt string",
    "// %p / %x reads stack regs & args blindly",
    "// %n writes printed byte count to *ptr",
    "printf(\"%s\", msg);  // FIX: constant fmt",
    "// -D_FORTIFY_SOURCE=2 blocks %n writes",
  ],
  steps,
  input: [
    { name: "fmt", label: "Format string input", value: "%p.%p.%4$n" },
    { name: "mode", label: "Call mode: unsafe or safe", value: "unsafe" },
  ],
  questions: [
    {
      after: "Leaking stack data with %x and %p",
      ask: "How do %p and %x inside printf(user_input) help defeat ASLR?",
      options: [
        "They disable memory randomization in the kernel",
        "They print unpassed register and stack pointers, revealing runtime addresses",
        "They overwrite the stack canary with zeros",
      ],
      answer: 1,
      why: "Without matching arguments, %p and %x read raw stack words and registers—exposing libc and binary base addresses.",
    },
    {
      after: "Writing arbitrary memory with %n",
      ask: "What does the %n format specifier do when printf processes it?",
      options: [
        "Prints a newline character",
        "Writes the number of bytes printed so far into the pointer popped from the stack",
        "Counts how many % specifiers appear in the string",
      ],
      answer: 1,
      why: "%n expects an int * pointer argument and stores the current output character count at that memory address.",
    },
    {
      after: "Hijacking GOT or flags in one call",
      ask: "Which code change completely prevents format string vulnerabilities?",
      options: [
        "Truncate user input to 32 bytes",
        "Pass a literal format string like printf(\"%s\", msg)",
        "Replace %n with %s before calling printf(msg)",
      ],
      answer: 1,
      why: "Passing a constant literal format string guarantees user bytes are treated strictly as data for %s, never parsed for specifiers.",
    },
  ],
  notes: [
    {
      title: "Other vulnerable printf-family functions",
      list: [
        "snprintf(buf, n, user_input) and sprintf(buf, user_input) — format bugs plus buffer overflows.",
        "fprintf(fp, user_input) and dprintf(fd, user_input) — file/socket leaks and writes.",
        "syslog(LOG_INFO, user_input) — classic remote format string bug in system daemons.",
        "Python str.format(user_input) — allows reading object attributes via {obj.__init__.__globals__}.",
      ],
    },
    {
      title: "Half-word writes with %hn and %hhn",
      paragraphs: [
        "Writing a 64-bit address in one %n would require printing billions of padding spaces. Instead, attackers use %hn (2-byte write) or %hhn (1-byte write) to build a target pointer byte-by-byte across a few short specifiers.",
      ],
    },
    {
      title: "Compiler and libc mitigations",
      code: [
        {
          language: "Shell",
          source: "gcc -Wall -Werror=format-security -D_FORTIFY_SOURCE=2 -O2 \\\n    -Wl,-z,relro,-z,now server.c",
        },
      ],
    },
  ],
  keywords: [
    "format string vulnerability",
    "printf bug",
    "%x stack leak",
    "%n memory write",
    "FORTIFY_SOURCE",
    "Wformat-security",
    "GOT overwrite",
  ],
  related: [
    { path: "/security/aslr-dep-and-stack-canaries", why: "Why ASLR and canaries break down when %p leaks stack contents." },
    { path: "/security/return-oriented-programming", why: "How leaked addresses from %p feed into ROP gadget chains." },
    { path: "/security/stack-buffer-overflow", why: "Compare direct stack overwrites with pointer-based %n writes." },
  ],
};
