import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, ringStack, theatre } from "../security";

const draw = theatre(
  {
    worker: { piece: "server", place: [-10, 4.5], name: "App Worker" },
    seccomp: { piece: "gate", place: [-2, 4.5], name: "seccomp-bpf" },
    apparmor: { piece: "gate", place: [5.5, 4.5], name: "AppArmor LSM" },
    kernel: { piece: "database", place: [12.5, 4.5], name: "Kernel / FS" },
  },
  [
    ["worker", "seccomp"],
    ["seccomp", "apparmor"],
    ["apparmor", "kernel"],
  ],
);

const layers = (items: { label: string; tone?: Tone; pulse?: boolean }[]): Entity[] =>
  ringStack("sandbox", [-5.8, 11.5], items);

const steps: Step[] = [
  {
    title: "When an attacker gets code execution",
    text: "Suppose an image parser worker falls to RCE through a library bug. Without sandboxing, the compromised worker inherits every syscall and file permission of its account—spawning shells or reading secrets.",
    scene: draw({
      red: ["worker", "kernel"],
      pulse: ["worker"],
      props: [
        note("s0", [1.7, 4.5], "execve(/bin/sh)", { host: "kernel", from: "worker", tone: "active" }),
        ...layers([
          { label: "Compromised Worker", tone: "active", pulse: true },
          { label: "No Syscall Filter", tone: "muted" },
          { label: "No Path MAC", tone: "muted" },
          { label: "Full User Access", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Isolation: "None", Impact: "Shell + Secrets" }),
  },
  {
    title: "DAC permissions aren't enough",
    text: "Standard Unix permissions (DAC) check only who owns a file, not which program is asking. Any process running under www-data can touch all www-data keys and invoke any of 350+ Linux kernel syscalls.",
    scene: draw({
      red: ["worker"],
      props: [
        note("s1", [1.7, 4.5], "350+ syscalls open", { host: "kernel", from: "worker", tone: "active" }),
        ...layers([
          { label: "img-worker (uid)", tone: "base" },
          { label: "350+ Syscalls Open", tone: "active" },
          { label: "All uid Files Open", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Model: "DAC (user ID)", "Exposed syscalls": "350+" }),
  },
  {
    title: "seccomp-bpf filters syscalls in kernel",
    text: "seccomp-bpf attaches a tiny BPF filter to the process before it parses untrusted input. Every syscall number and register argument is inspected inside the kernel before the syscall handler runs.",
    scene: draw({
      green: ["seccomp"],
      props: [
        note("s2", [-6.0, 4.5], "syscall(nr, args)", { host: "seccomp", from: "worker", tone: "base" }),
        ...layers([
          { label: "Worker Process", tone: "base" },
          { label: "seccomp-bpf Hook", tone: "done" },
          { label: "Allowlist Check", tone: "done" },
          { label: "Kernel Handler", tone: "base" },
        ]),
      ],
    }),
    counters: counters({ Layer: "Syscall gate", Hook: "BPF in kernel" }),
    lines: [0, 1],
  },
  {
    title: "Allowlist only needed syscalls",
    text: "An image worker only needs read, write, mmap, and exit_group. Setting default action to SCMP_ACT_ERRNO or KILL blocks execve, ptrace, bpf, and mount—stopping shells and cutting off kernel exploit vectors.",
    callout: { kind: "idea", text: "Always use a syscall allowlist with a default-deny fallback—denylists miss aliases like execveat." },
    scene: draw({
      green: ["seccomp", "kernel"],
      pulse: ["seccomp"],
      props: [
        note("s3", [-6.0, 4.5], "execve() -> EPERM", { host: "seccomp", from: "worker", tone: "done" }),
        ...layers([
          { label: "read/write -> OK", tone: "done" },
          { label: "execve -> EPERM", tone: "done", pulse: true },
          { label: "ptrace/bpf -> KILL", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Default: "SCMP_ACT_ERRNO", execve: "Blocked" }),
    lines: [0, 1, 2],
  },
  {
    title: "Syscall filters cannot see file paths",
    text: "seccomp only sees raw register numbers, not the string bytes behind openat(fd, path_ptr). Reading user-space memory in seccomp would create a TOCTOU race—so seccomp alone cannot tell /var/uploads/a.png from /etc/shadow.",
    callout: { kind: "watch-out", text: "seccomp filters syscall verbs (openat); it cannot safely inspect string path nouns." },
    scene: draw({
      green: ["seccomp"],
      red: ["kernel"],
      props: [
        note("s4", [-6.0, 4.5], "openat(0x7ff...)", { host: "seccomp", from: "worker", tone: "base" }),
        note("s4b", [1.7, 4.5], "ptr -> /etc/shadow!", { host: "kernel", from: "seccomp", tone: "active" }),
        ...layers([
          { label: "openat(ptr) -> OK", tone: "done" },
          { label: "seccomp: sees ptr", tone: "base" },
          { label: "Path Unknown!", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "openat()": "Allowed", "Path check": "Needs LSM" }),
    lines: [1, 4],
  },
  {
    title: "AppArmor confines paths per binary",
    text: "AppArmor is a Linux Security Module (LSM) enforcing Mandatory Access Control (MAC) inside the kernel after path resolution. A profile bound to /usr/bin/img-worker allows /var/uploads/** r and denies /etc/shadow and executables.",
    scene: draw({
      green: ["seccomp", "apparmor", "kernel"],
      pulse: ["apparmor"],
      props: [
        note("s5", [1.7, 4.5], "open(/etc/shadow)", { host: "apparmor", from: "seccomp", tone: "done" }),
        ...layers([
          { label: "Worker openat()", tone: "base" },
          { label: "seccomp: OK", tone: "done" },
          { label: "AppArmor: DENIED!", tone: "done", pulse: true },
          { label: "/etc/shadow Safe", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "/var/uploads/**": "Read OK", "/etc/shadow": "DENIED" }),
    lines: [3, 4, 5, 6],
  },
  {
    title: "Watch out for no-new-privileges & mounts",
    text: "Unprivileged seccomp requires PR_SET_NO_NEW_PRIVS so setuid binaries cannot bypass the filter. Pair seccomp and AppArmor with read-only rootfs and noexec,nosuid,nodev mounts on writable upload folders.",
    scene: draw({
      green: ["seccomp", "apparmor", "kernel"],
      props: [
        note("s6", [9.0, 4.5], "noexec + RO root", { host: "kernel", from: "apparmor", tone: "done" }),
        ...layers([
          { label: "NO_NEW_PRIVS=1", tone: "done" },
          { label: "seccomp-bpf", tone: "done" },
          { label: "AppArmor MAC", tone: "done" },
          { label: "noexec / nosuid", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ "no_new_privs": 1, Mounts: "noexec,nosuid" }),
    lines: [0, 6],
  },
  {
    title: "Complain mode vs enforce mode tradeoffs",
    text: "Tight allowlists can break apps when a library update invokes a new syscall or config file. Roll out AppArmor profiles in complain mode and seccomp with SCMP_ACT_LOG in staging to audit logs before enforcing.",
    callout: { kind: "cost", text: "Profile maintenance takes CI testing, or legitimate requests fail silently with EPERM." },
    scene: draw({
      green: ["seccomp", "apparmor", "kernel"],
      props: [
        note("s7", [1.7, 4.5], "complain -> enforce", { host: "apparmor", from: "seccomp", tone: "done" }),
        ...layers([
          { label: "Stage: complain/LOG", tone: "base" },
          { label: "Audit Syscalls", tone: "base" },
          { label: "Prod: Enforce", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Staging: "complain / LOG", Production: "enforce / KILL" }),
  },
  {
    title: "The whole idea",
    text: "seccomp-bpf shrinks kernel exposure by allowlisting only required syscalls; AppArmor confines exact file paths and capabilities per binary. Together they turn a memory-corruption RCE into a harmless dead end.",
    scene: draw({
      green: ["seccomp", "apparmor", "kernel"],
      props: [
        note("s8", [9.0, 4.5], "Trapped worker", { host: "kernel", from: "apparmor", tone: "done" }),
        ...layers([
          { label: "Worker RCE", tone: "active" },
          { label: "seccomp Allowlist", tone: "done" },
          { label: "AppArmor Paths", tone: "done" },
          { label: "Host Protected", tone: "done" },
        ]),
      ],
    }),
  },
];

const ALLOWED_SYSCALLS = new Set(["read", "write", "openat", "mmap", "exit_group"]);

export const build: BuildSteps = (values) => {
  const syscall = (values.syscall ?? "").trim().toLowerCase();
  if (!syscall || !/^[a-z0-9_]{1,20}$/.test(syscall)) {
    return { error: "Enter a syscall name (e.g. execve, openat, read, ptrace)." };
  }
  const path = (values.path ?? "").trim();
  if (!path || path.length > 40) {
    return { error: "Enter a file path up to 40 characters (e.g. /var/uploads/a.png or /etc/shadow)." };
  }

  const seccompOk = ALLOWED_SYSCALLS.has(syscall);
  const pathOk = path.startsWith("/var/uploads/") && !path.includes("..");

  const builtSteps: Step[] = [
    {
      title: `Worker calls syscall ${syscall}()`.slice(0, 48),
      text: `The image worker invokes ${syscall}()${syscall === "openat" ? ` on "${path}"` : ""}. First, the kernel triggers the attached seccomp-bpf filter.`,
      scene: draw({
        props: [
          note("sb0", [-6.0, 4.5], `${syscall}()`, { host: "seccomp", from: "worker", tone: "base" }),
          ...layers([
            { label: `Call: ${syscall}`, tone: "base" },
            { label: "seccomp-bpf", tone: "base" },
            { label: "AppArmor LSM", tone: "muted" },
          ]),
        ],
      }),
      counters: counters({ Syscall: syscall, Path: syscall === "openat" ? path : "N/A" }),
      lines: [0, 1],
    },
  ];

  if (!seccompOk) {
    builtSteps.push({
      title: `seccomp blocks ${syscall} with EPERM`.slice(0, 48),
      text: `${syscall} is not on the worker's allowlist (read, write, openat, mmap, exit_group). seccomp returns EPERM immediately before the kernel handler runs.`,
      scene: draw({
        green: ["seccomp", "apparmor", "kernel"],
        pulse: ["seccomp"],
        props: [
          note("sb1", [-6.0, 4.5], `${syscall} -> EPERM`, { host: "seccomp", from: "worker", tone: "done" }),
          ...layers([
            { label: syscall, tone: "active" },
            { label: "seccomp: BLOCKED!", tone: "done", pulse: true },
            { label: "Kernel Unreached", tone: "done" },
          ]),
        ],
      }),
      counters: counters({ seccomp: "EPERM (Denied)", "Kernel reached": "No" }),
      lines: [0, 2],
    });
    return { steps: builtSteps };
  }

  builtSteps.push({
    title: `seccomp allows ${syscall} -> AppArmor checks`.slice(0, 48),
    text: `${syscall} is on the syscall allowlist, so seccomp passes it along. Now the AppArmor LSM checks resolved paths and profile rules.`,
    scene: draw({
      green: ["seccomp"],
      props: [
        note("sb2", [1.7, 4.5], `${syscall} -> LSM`, { host: "apparmor", from: "seccomp", tone: "done" }),
        ...layers([
          { label: syscall, tone: "done" },
          { label: "seccomp: ALLOW", tone: "done" },
          { label: "AppArmor Check", tone: "base" },
        ]),
      ],
    }),
    counters: counters({ seccomp: "ALLOW", Next: "AppArmor MAC" }),
    lines: [1, 3],
  });

  if (syscall !== "openat") {
    builtSteps.push({
      title: `${syscall} completes inside sandbox`.slice(0, 48),
      text: `${syscall} touches no forbidden paths or privileges, so both seccomp and AppArmor permit it to execute safely.`,
      scene: draw({
        green: ["seccomp", "apparmor", "kernel"],
        props: [
          note("sb3", [9.0, 4.5], `${syscall} OK`, { host: "kernel", from: "apparmor", tone: "done" }),
          ...layers([
            { label: syscall, tone: "done" },
            { label: "seccomp: ALLOW", tone: "done" },
            { label: "AppArmor: ALLOW", tone: "done" },
          ]),
        ],
      }),
      counters: counters({ Result: "Allowed", Sandbox: "Intact" }),
      lines: [1, 3],
    });
  } else if (pathOk) {
    builtSteps.push({
      title: "AppArmor allows /var/uploads/ read",
      text: `"${path}" matches the /var/uploads/** r rule in the worker's AppArmor profile, so the kernel opens the file read-only.`,
      scene: draw({
        green: ["seccomp", "apparmor", "kernel"],
        props: [
          note("sb4", [9.0, 4.5], "open read-only", { host: "kernel", from: "apparmor", tone: "done" }),
          ...layers([
            { label: "openat", tone: "done" },
            { label: "seccomp: ALLOW", tone: "done" },
            { label: "AppArmor: ALLOW r", tone: "done" },
          ]),
        ],
      }),
      counters: counters({ Path: path, AppArmor: "ALLOW (r)" }),
      lines: [4],
    });
  } else {
    builtSteps.push({
      title: "AppArmor denies forbidden path access",
      text: `"${path}" falls outside /var/uploads/** (or matches deny rules). AppArmor returns EACCES inside the kernel, keeping host secrets safe.`,
      scene: draw({
        green: ["seccomp", "apparmor", "kernel"],
        pulse: ["apparmor"],
        props: [
          note("sb5", [1.7, 4.5], "EACCES (DENIED)", { host: "apparmor", from: "seccomp", tone: "done" }),
          ...layers([
            { label: path, tone: "active" },
            { label: "seccomp: OK", tone: "base" },
            { label: "AppArmor: EACCES!", tone: "done", pulse: true },
          ]),
        ],
      }),
      counters: counters({ Path: path, AppArmor: "DENIED (EACCES)" }),
      lines: [5, 6],
    });
  }

  return { steps: builtSteps };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "sandboxing-seccomp-and-apparmor",
  title: "Sandboxing: seccomp & AppArmor",
  seoTitle: "Sandboxing with seccomp and AppArmor Explained",
  description:
    "Learn how Linux seccomp allowlists safe syscalls via BPF and AppArmor confines file paths per process to contain exploits after code execution.",
  intro:
    "Even memory-safe or patched services can harbor bugs in third-party parsers. Sandboxing assumes compromise will happen and uses Linux seccomp-bpf to allowlist only safe system calls while AppArmor confines which exact file paths each binary may touch.",
  code: [
    "seccomp: default action = SCMP_ACT_ERRNO",
    "allow syscalls: read, write, exit_group",
    "block syscalls: execve, ptrace, bpf, mount",
    "# AppArmor profile for /usr/bin/img-worker",
    "/var/uploads/** r,        # allow job inputs",
    "deny /etc/shadow r,       # block secrets",
    "deny /usr/bin/** x,       # no shell spawn",
  ],
  steps,
  input: [
    { name: "syscall", label: "Syscall (e.g. execve, openat, read)", value: "openat" },
    { name: "path", label: "Target path (for openat)", value: "/etc/shadow" },
  ],
  questions: [
    {
      after: "Allowlist only needed syscalls",
      ask: "Why is a default-deny seccomp allowlist stronger than blocking known dangerous syscalls?",
      options: [
        "Denylists run slower in user space",
        "New or alias syscalls (like execveat or clone3) slip past denylists but are blocked automatically by an allowlist",
        "Allowlists automatically encrypt kernel memory",
      ],
      answer: 1,
      why: "Linux adds new syscalls across kernel versions; an allowlist rejects anything not explicitly required by default.",
    },
    {
      after: "Syscall filters cannot see file paths",
      ask: "Why can't seccomp-bpf safely block openat(\"/etc/shadow\") by inspecting the filename?",
      options: [
        "seccomp runs before syscalls and only sees the pointer address, not user-space string bytes (preventing TOCTOU races)",
        "seccomp only works on network sockets, not files",
        "openat does not pass through the kernel",
      ],
      answer: 0,
      why: "Another thread could swap the user-space string between seccomp's check and the kernel's copy_from_user().",
    },
    {
      after: "AppArmor confines paths per binary",
      ask: "How do seccomp and AppArmor work together in defense-in-depth?",
      options: [
        "AppArmor filters syscall numbers while seccomp encrypts files",
        "seccomp shrinks the exposed kernel syscall surface; AppArmor enforces per-binary path and capability rules after path resolution",
        "They are identical tools with different config syntax",
      ],
      answer: 1,
      why: "seccomp restricts the syscall verbs a process may invoke, while AppArmor (an LSM) governs which resolved files and capabilities that binary can access.",
    },
  ],
  notes: [
    {
      title: "AppArmor vs SELinux",
      paragraphs: [
        "Both are Linux Security Modules (LSMs) providing Mandatory Access Control inside the kernel. AppArmor binds rules to filesystem path patterns (popular on Ubuntu/Debian and container runtimes), whereas SELinux attaches security labels directly to inodes and processes (default on RHEL/Fedora/Android).",
      ],
    },
    {
      title: "Inspecting active sandboxes on Linux",
      code: [
        {
          language: "Shell",
          source: "grep Seccomp /proc/self/status\nsudo aa-status\n# Docker uses a default seccomp JSON profile (~44 blocked syscalls)",
        },
      ],
    },
    {
      title: "Real-world sandboxes",
      list: [
        "Chromium & Firefox renderers: seccomp-bpf + namespaces isolate untrusted web pages.",
        "OpenSSH privilege separation: unprivileged pre-auth child runs under strict seccomp.",
        "systemd services: SystemCallFilter=@system-service and ProtectSystem=strict wrap seccomp + mount namespaces.",
      ],
    },
  ],
  keywords: [
    "seccomp-bpf",
    "AppArmor",
    "Linux sandboxing",
    "syscall allowlist",
    "mandatory access control",
    "LSM",
    "PR_SET_NO_NEW_PRIVS",
    "container security",
  ],
  related: [
    { path: "/security/kernel-privilege-escalation", why: "Why blocking unneeded syscalls stops exploits from reaching Ring 0 driver bugs." },
    { path: "/security/container-escape-and-namespaces", why: "How namespaces, cgroups, seccomp, and AppArmor isolate containers." },
    { path: "/security/least-privilege-and-jit", why: "Applying least privilege to OS processes just like cloud identities." },
  ],
};
