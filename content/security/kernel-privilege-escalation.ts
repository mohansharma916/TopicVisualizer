import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { note, ringStack, theatre } from "../security";

const draw = theatre(
  {
    user: { piece: "phone", place: [-10.5, 5], name: "Ring 3 Process" },
    gate: { piece: "gate", place: [-2, 4.5], name: "Syscall / ioctl" },
    kernel: { piece: "server", place: [5.5, 4.5], name: "Ring 0 Kernel" },
    cred: { piece: "database", place: [12.5, 4.5], name: "task_struct cred" },
  },
  [
    ["user", "gate"],
    ["gate", "kernel"],
    ["kernel", "cred"],
  ],
);

const rings = (items: { label: string; tone?: Tone; pulse?: boolean }[]): Entity[] =>
  ringStack("rings", [-5.8, 11.5], items);

const steps: Step[] = [
  {
    title: "CPU rings separate user from kernel",
    text: "x86 CPUs enforce hardware privilege rings. Ordinary apps run in Ring 3 (unprivileged) and cannot touch kernel memory or hardware registers; only the OS kernel runs in Ring 0 with full hardware control.",
    scene: draw({
      green: ["user", "gate", "kernel", "cred"],
      props: [
        ...rings([
          { label: "Ring 3: User (uid=1000)", tone: "base" },
          { label: "Syscall Gate", tone: "done" },
          { label: "Ring 0: Kernel", tone: "done" },
          { label: "Creds & Hardware", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "Process Ring": "Ring 3", uid: 1000 }),
    lines: [0],
  },
  {
    title: "System calls cross into Ring 0 safely",
    text: "To read files or open devices, Ring 3 invokes a syscall or ioctl. The CPU switches to Ring 0 at a fixed kernel entry point, and the kernel must validate pointers with copy_from_user() before reading them.",
    scene: draw({
      green: ["gate", "kernel"],
      props: [
        note("k1", [-6.0, 4.7], "ioctl(fd, cmd)", { host: "gate", from: "user", tone: "base" }),
        note("k1b", [1.7, 4.5], "copy_from_user()", { host: "kernel", from: "gate", tone: "done" }),
        ...rings([
          { label: "Ring 3: ioctl()", tone: "base" },
          { label: "Syscall Entry", tone: "done" },
          { label: "Ring 0: Validate Ptr", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Entry: "SYS_IOCTL", Validation: "copy_from_user" }),
    lines: [1],
  },
  {
    title: "A vulnerable driver or syscall bug",
    text: "Device drivers and complex kernel subsystems run inside Ring 0 with total authority. A missing bounds check, use-after-free, or race inside a driver lets an unprivileged Ring 3 caller corrupt Ring 0 memory.",
    callout: { kind: "watch-out", text: "Every kernel driver shares Ring 0—one driver bug compromises the entire OS." },
    scene: draw({
      red: ["user", "kernel"],
      pulse: ["kernel"],
      props: [
        note("k2", [-6.0, 4.7], "crafted ioctl", { host: "gate", from: "user", tone: "active" }),
        note("k2b", [1.7, 4.5], "driver UAF / OOB", { host: "kernel", from: "gate", tone: "active" }),
        ...rings([
          { label: "Ring 3: Crafted Arg", tone: "active" },
          { label: "ioctl Gate", tone: "base" },
          { label: "Ring 0: Driver Bug!", tone: "active", pulse: true },
        ]),
      ],
    }),
    counters: counters({ Flaw: "Driver UAF / OOB", Privilege: "Ring 0 write" }),
    lines: [1, 2],
  },
  {
    title: "Overwriting the process cred token",
    text: "Every Linux process has a task_struct pointing to a cred struct with uid, gid, and capabilities (Windows uses an EPROCESS Token). The Ring 0 payload runs commit_creds(prepare_kernel_cred(0)) or zeroes uid directly.",
    scene: draw({
      red: ["kernel", "cred"],
      pulse: ["cred"],
      props: [
        note("k3", [9.0, 4.5], "uid = 0 (root)", { host: "cred", from: "kernel", tone: "active" }),
        ...rings([
          { label: "Ring 3: uid=1000", tone: "base" },
          { label: "Ring 0: Exploit", tone: "active" },
          { label: "cred->uid = 0", tone: "active", pulse: true },
        ]),
      ],
    }),
    counters: counters({ Target: "task_struct->cred", "New uid": "0 (root)" }),
    lines: [3],
  },
  {
    title: "Returning to Ring 3 as uid=0 root",
    text: "When the syscall executes sysret back to Ring 3, the CPU lowers privilege—but the kernel cred record now says uid=0. Spawning /bin/sh gives an unrestricted root shell across the entire machine.",
    scene: draw({
      red: ["user", "kernel", "cred"],
      pulse: ["user"],
      props: [
        note("k4", [1.7, 4.5], "sysret -> uid=0", { host: "user", from: "kernel", tone: "active" }),
        ...rings([
          { label: "Ring 3: /bin/sh", tone: "active", pulse: true },
          { label: "cred: uid=0", tone: "active" },
          { label: "Host Compromised", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "Process uid": "0 (root)", Impact: "Full host LPE" }),
    lines: [4],
  },
  {
    title: "Why naive ret2usr fails: SMEP and SMAP",
    text: "Early exploits pointed a Ring 0 function pointer straight at Ring 3 shellcode (ret2usr). Hardware SMEP faults if Ring 0 executes user pages, and SMAP faults if Ring 0 dereferences user pages without copy_from_user().",
    callout: { kind: "idea", text: "SMEP stops Ring 0 execution of user code; SMAP stops Ring 0 reading user data directly." },
    scene: draw({
      green: ["gate", "kernel", "cred"],
      pulse: ["kernel"],
      props: [
        note("k5", [1.7, 4.5], "SMEP / SMAP fault", { host: "kernel", from: "gate", tone: "done" }),
        ...rings([
          { label: "Ring 3: User Page", tone: "active" },
          { label: "SMAP: No Read", tone: "done" },
          { label: "SMEP: No Exec", tone: "done" },
          { label: "Kernel Panic / Kill", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ SMEP: "Blocks user exec", SMAP: "Blocks user deref" }),
    lines: [5],
  },
  {
    title: "KASLR, KPTI, and shrinking attack surface",
    text: "KASLR randomizes kernel addresses, KPTI separates user and kernel page tables, and CFI/KCFI protects kernel indirect calls. Blocking risky syscalls via seccomp and restricting unprivileged user namespaces stops exploits from reaching buggy code.",
    callout: { kind: "cost", text: "KPTI and retpolines add syscall overhead, but removing unused drivers costs nothing." },
    scene: draw({
      green: ["user", "gate", "kernel", "cred"],
      props: [
        note("k6", [1.7, 4.5], "seccomp + KASLR", { host: "kernel", from: "gate", tone: "done" }),
        ...rings([
          { label: "seccomp Filter", tone: "done" },
          { label: "KASLR + KPTI", tone: "done" },
          { label: "SMEP + SMAP + CFI", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Kernel: "KASLR + KPTI + CFI", Surface: "Reduced" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Kernel privilege escalation exploits a Ring 0 syscall or driver bug to overwrite a Ring 3 process's cred (uid=0) or token. Hardware SMEP/SMAP, KASLR, KPTI, CFI, and minimal syscall exposure contain and defeat kernel exploits.",
    scene: draw({
      green: ["user", "gate", "kernel", "cred"],
      props: [
        note("k7", [9.0, 4.5], "uid=1000 locked", { host: "cred", from: "kernel", tone: "done" }),
        ...rings([
          { label: "Ring 3: Unpriv", tone: "base" },
          { label: "Syscall Filter", tone: "done" },
          { label: "Ring 0 Hardened", tone: "done" },
        ]),
      ],
    }),
  },
];

type Guard = "none" | "smep" | "smap";

export const build: BuildSteps = (values) => {
  const uid = readNumber(values.uid ?? "", "Starting UID", 1, 65_534);
  if (typeof uid === "string") return { error: uid };
  const guard = (values.guard ?? "").trim().toLowerCase() as Guard;
  if (!["none", "smep", "smap"].includes(guard)) {
    return { error: "Guard must be one of: none, smep, smap." };
  }

  const builtSteps: Step[] = [
    {
      title: `Ring 3 (uid=${uid}) triggers driver bug`,
      text: `An unprivileged process running with uid=${uid} sends a crafted ioctl into Ring 0, corrupting a kernel driver pointer toward a user-space address.`,
      scene: draw({
        red: ["user"],
        props: [
          note("bk0", [-6.0, 4.7], `uid=${uid} ioctl`, { host: "gate", from: "user", tone: "active" }),
          ...rings([
            { label: `Ring 3: uid=${uid}`, tone: "base" },
            { label: "ioctl Gate", tone: "base" },
            { label: "Ring 0: Driver Bug", tone: "active" },
          ]),
        ],
      }),
      counters: counters({ "Start uid": uid, Guard: guard }),
      lines: [0, 1, 2],
    },
  ];

  if (guard === "none") {
    builtSteps.push(
      {
        title: "ret2usr runs in Ring 0 and sets uid=0",
        text: "Without SMEP or SMAP, Ring 0 jumps into the Ring 3 payload, calls commit_creds(prepare_kernel_cred(0)), and overwrites uid to 0.",
        scene: draw({
          red: ["kernel", "cred"],
          pulse: ["cred"],
          props: [
            note("bk1", [9.0, 4.5], "cred->uid = 0", { host: "cred", from: "kernel", tone: "active" }),
            ...rings([
              { label: "Ring 3 Payload", tone: "active" },
              { label: "Ring 0 Execs User!", tone: "active" },
              { label: "cred->uid = 0", tone: "active", pulse: true },
            ]),
          ],
        }),
        counters: counters({ "Old uid": uid, "New uid": 0 }),
        lines: [3],
      },
      {
        title: "Process returns to Ring 3 as root",
        text: "sysret returns to Ring 3 with cred->uid=0. The once-unprivileged process now has full root privileges over the host.",
        scene: draw({
          red: ["user", "kernel", "cred"],
          pulse: ["user"],
          props: [
            note("bk2", [1.7, 4.5], "sysret root!", { host: "user", from: "kernel", tone: "active" }),
            ...rings([
              { label: "Ring 3: uid=0!", tone: "active", pulse: true },
              { label: "Root Shell", tone: "active" },
            ]),
          ],
        }),
        counters: counters({ "Final uid": "0 (root)", Outcome: "Escalated!" }),
        lines: [4],
      },
    );
  } else if (guard === "smep") {
    builtSteps.push({
      title: "SMEP blocks Ring 0 executing user page",
      text: `When Ring 0 tries to execute instructions on a Ring 3 page, hardware SMEP raises a page fault. The process is killed and uid remains ${uid}.`,
      scene: draw({
        green: ["gate", "kernel", "cred"],
        pulse: ["kernel"],
        props: [
          note("bks", [1.7, 4.5], "SMEP Fault!", { host: "kernel", from: "gate", tone: "done" }),
          ...rings([
            { label: `Ring 3: uid=${uid}`, tone: "base" },
            { label: "SMEP: Exec Blocked", tone: "done", pulse: true },
            { label: "uid=0 Prevented", tone: "done" },
          ]),
        ],
      }),
      counters: counters({ "Final uid": uid, Outcome: "Blocked by SMEP" }),
      lines: [5],
    });
  } else {
    builtSteps.push({
      title: "SMAP blocks Ring 0 reading user page",
      text: `When Ring 0 tries to dereference a Ring 3 struct without copy_from_user(), hardware SMAP faults immediately. Exploitation fails and uid stays ${uid}.`,
      scene: draw({
        green: ["gate", "kernel", "cred"],
        pulse: ["kernel"],
        props: [
          note("bkm", [1.7, 4.5], "SMAP Fault!", { host: "kernel", from: "gate", tone: "done" }),
          ...rings([
            { label: `Ring 3: uid=${uid}`, tone: "base" },
            { label: "SMAP: Deref Blocked", tone: "done", pulse: true },
            { label: "uid=0 Prevented", tone: "done" },
          ]),
        ],
      }),
      counters: counters({ "Final uid": uid, Outcome: "Blocked by SMAP" }),
      lines: [5],
    });
  }

  return { steps: builtSteps };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "kernel-privilege-escalation",
  title: "Kernel Privilege Escalation Rings",
  seoTitle: "Kernel Privilege Escalation & CPU Rings",
  description:
    "Explore Ring 3 vs Ring 0 isolation, how a buggy syscall or driver lets unprivileged code overwrite cred uid=0, and kernel hardening like SMEP/SMAP.",
  intro:
    "CPU privilege rings separate unprivileged Ring 3 applications from the Ring 0 kernel that controls all memory and hardware. When a kernel driver or system call contains a bug, attackers in Ring 3 can exploit Ring 0 execution to overwrite their process credential (uid=0) and take over the machine.",
  code: [
    "// Ring 3 (User): uid=1000, cannot touch RAM",
    "syscall(SYS_IOCTL, fd, user_buf); // -> Ring0",
    "// Ring 0 driver lacks bounds/null check",
    "commit_creds(prepare_kernel_cred(0)); // uid0",
    "iret / sysret -> back to Ring 3 as root!",
    "// SMEP/SMAP + KPTI + KASLR block exploit",
  ],
  steps,
  input: [
    { name: "uid", label: "Starting process UID (1-65534)", value: "1000" },
    { name: "guard", label: "Hardware guard: none, smep, smap", value: "none" },
  ],
  questions: [
    {
      after: "System calls cross into Ring 0 safely",
      ask: "Why must the kernel use copy_from_user() instead of dereferencing a Ring 3 pointer directly?",
      options: [
        "Ring 3 pointers are encrypted",
        "Unchecked user pointers could point to kernel memory or trigger faults/TOCTOU races inside Ring 0",
        "copy_from_user() automatically elevates the caller to uid=0",
      ],
      answer: 1,
      why: "copy_from_user() verifies the address lies within user space and handles page faults safely instead of leaking or corrupting kernel memory.",
    },
    {
      after: "Returning to Ring 3 as uid=0 root",
      ask: "What does calling commit_creds(prepare_kernel_cred(0)) inside a Ring 0 exploit accomplish?",
      options: [
        "It disables CPU Ring 0 permanently",
        "It assigns root credentials (uid=0, full capabilities) to the attacking Ring 3 process",
        "It encrypts the kernel's page tables",
      ],
      answer: 1,
      why: "prepare_kernel_cred(0) creates a fresh root credential struct and commit_creds() attaches it to the current task.",
    },
    {
      after: "Why naive ret2usr fails: SMEP and SMAP",
      ask: "How does hardware SMEP stop a classic ret2usr kernel exploit?",
      options: [
        "It blocks Ring 0 from executing code stored on user-mode (Ring 3) memory pages",
        "It prevents user programs from calling ioctl()",
        "It randomizes kernel stack locations on every syscall",
      ],
      answer: 0,
      why: "Supervisor Mode Execution Prevention (SMEP) makes the CPU fault whenever Ring 0 tries to execute instructions from a user-accessible page.",
    },
  ],
  notes: [
    {
      title: "Why Ring 1 and Ring 2 are mostly unused",
      paragraphs: [
        "Classic x86 defined four rings (0 through 3), with Rings 1 and 2 intended for device drivers. Modern operating systems like Linux and Windows only use Ring 0 (kernel) and Ring 3 (user) because paging permissions only distinguish supervisor vs user mode.",
      ],
    },
    {
      title: "Modern kernel exploit defenses",
      list: [
        "SMEP / SMAP (ARM PXN / PAN): hardware isolation blocking Ring 0 execution or direct access of Ring 3 pages.",
        "KASLR & FG-KASLR: randomizes kernel base and function layouts at boot.",
        "KPTI: removes kernel mappings from user-mode page tables to stop Meltdown and side-channel leaks.",
        "eBPF & io_uring restrictions: disables unprivileged eBPF/userns to cut off common Ring 0 bug paths.",
      ],
    },
    {
      title: "Checking kernel mitigations on Linux",
      code: [
        {
          language: "Shell",
          source: "grep -oE 'smep|smap|pti' /proc/cpuinfo | sort -u\ncat /proc/sys/kernel/unprivileged_bpf_disabled",
        },
      ],
    },
  ],
  keywords: [
    "kernel privilege escalation",
    "Ring 0",
    "Ring 3",
    "commit_creds",
    "SMEP",
    "SMAP",
    "KASLR",
    "ioctl exploit",
  ],
  related: [
    { path: "/security/sandboxing-seccomp-and-apparmor", why: "How seccomp blocks dangerous syscalls before they ever reach buggy kernel paths." },
    { path: "/security/sandboxing-seccomp-and-apparmor", why: "How a kernel exploit inside a container breaks out to the host." },
    { path: "/security/aslr-dep-and-stack-canaries", why: "Compare user-space ASLR/NX with kernel-space KASLR/SMEP." },
  ],
};
