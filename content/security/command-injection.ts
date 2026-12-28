import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, theatre, wordRow } from "../security";

const draw = theatre(
  {
    user: { piece: "phone", place: [-10, 2], name: "user" },
    attacker: { piece: "phone", place: [-10, 7], name: "attacker", bad: true },
    app: { piece: "server", place: [-1, 4.5], name: "web app" },
    shell: { piece: "gate", place: [5.5, 4.5], name: "/bin/sh" },
    os: { piece: "database", place: [12, 4.5], name: "OS kernel" },
  },
  [
    ["user", "app"],
    ["attacker", "app"],
    ["app", "shell"],
    ["shell", "os"],
    ["app", "os"],
  ],
);

type Token = { text: string; tone?: Tone };

/** Splits a user string on shell metacharacters to visualize command hijacking. */
export function tokenizeShellInput(raw: string): { tokens: Token[]; injected: boolean; operator?: string } {
  const parts = raw.match(/&&|\|\||[;|`]|\$\([^)]*\)|[^\s;|&`]+/g) ?? [];
  let seenMeta = false;
  let operator: string | undefined;
  const tokens: Token[] = parts.map((part) => {
    const isMeta = /^(?:&&|\|\||[;|`]|\$\(.*\))$/.test(part);
    if (isMeta && !seenMeta) {
      seenMeta = true;
      operator = part;
    }
    if (isMeta || seenMeta) return { text: part, tone: "active" };
    return { text: part, tone: "done" };
  });
  return { tokens, injected: seenMeta, operator };
}

const cmdRow = (tokens: Token[]): Entity[] => wordRow("cmd", [-6.2, 11.5], tokens, undefined, 0.48);

function sceneWithRow(
  opts: Parameters<typeof draw>[0],
  tokens: Token[],
): Scene {
  return draw({
    ...opts,
    props: [...(opts?.props ?? []), ...cmdRow(tokens)],
  });
}

const steps: Step[] = [
  {
    title: "A ping diagnostic tool",
    text: "An admin page lets you enter a host like 8.8.8.8 to check connectivity. Behind the scenes, the web app runs the system ping utility and displays its output.",
    scene: sceneWithRow(
      {
        without: ["attacker", "shell"],
        green: ["user", "app", "os"],
        props: [note("ping-ok", [-5, 3.2], "8.8.8.8", { host: "app", from: "user", tone: "done" })],
      },
      [{ text: "ping" }, { text: "-c" }, { text: "1" }, { text: "8.8.8.8", tone: "done" }],
    ),
    counters: counters({ Input: "8.8.8.8", Command: "1 process" }),
  },
  {
    title: "String exec spawns /bin/sh",
    text: "When the app calls exec('ping -c 1 ' + host), it hands one flat string to /bin/sh -c. The shell parses that string from scratch for spaces, quotes, and control operators.",
    scene: sceneWithRow(
      {
        without: ["attacker"],
        green: ["user"],
        props: [
          note("str-in", [2.2, 4.4], "sh -c string", { host: "shell", from: "app", tone: "base" }),
          note("str-os", [8.8, 4.4], "exec(ping)", { host: "os", from: "shell", tone: "done" }),
        ],
      },
      [{ text: "sh -c", tone: "base" }, { text: "ping" }, { text: "-c" }, { text: "1" }, { text: "8.8.8.8", tone: "done" }],
    ),
    counters: counters({ API: "exec(string)", Parser: "/bin/sh -c" }),
    lines: [0, 1],
  },
  {
    title: "Semicolon chains a new command",
    text: "An attacker enters 8.8.8.8; id. To /bin/sh, the semicolon ends ping and starts a second command. First ping runs, then id executes with the web server's OS privileges.",
    callout: { kind: "watch-out", text: "The shell cannot tell developer code from user input inside a single string." },
    scene: sceneWithRow(
      {
        without: ["user"],
        red: ["shell", "os"],
        pulse: ["attacker", "os"],
        props: [
          note("atk-in", [-5, 5.8], "8.8.8.8; id", { host: "app", from: "attacker", tone: "active" }),
          note("atk-os", [8.8, 4.4], "run: ping; id", { host: "os", from: "shell", tone: "active" }),
        ],
      },
      [
        { text: "sh -c", tone: "base" },
        { text: "ping" },
        { text: "-c" },
        { text: "1" },
        { text: "8.8.8.8", tone: "done" },
        { text: ";", tone: "active" },
        { text: "id", tone: "active" },
      ],
    ),
    counters: counters({ Operator: "; (sequence)", Executed: "ping + id" }),
    lines: [1, 2],
  },
  {
    title: "Pipes, &&, and subshells work too",
    text: "Even if semicolons are blocked, attackers chain commands with &&, ||, |, backticks, or $(whoami). Subshell syntax evaluates inside the string before the outer command even runs.",
    scene: sceneWithRow(
      {
        without: ["user"],
        red: ["shell", "os"],
        pulse: ["os"],
        props: [
          note("pipe-in", [2.2, 4.4], "&& cat /etc/passwd", { host: "shell", from: "app", tone: "active" }),
        ],
      },
      [
        { text: "ping" },
        { text: "-c" },
        { text: "1" },
        { text: "8.8.8.8", tone: "done" },
        { text: "&&", tone: "active" },
        { text: "cat", tone: "active" },
        { text: "/etc/passwd", tone: "active" },
      ],
    ),
    counters: counters({ Operators: ";  &&  ||  |  $()", Risk: "Remote code exec" }),
    lines: [2],
  },
  {
    title: "Why character blocklists fail",
    text: "Stripping ; and spaces is brittle: attackers swap spaces for $IFS, encode newlines, or use $(...). A shell parser has dozens of expansion rules—denylists always miss one.",
    callout: { kind: "idea", text: "Do not sanitize shell syntax. Remove the shell from the execution path." },
    scene: sceneWithRow(
      {
        without: ["user"],
        red: ["shell"],
        props: [note("ifs-in", [2.2, 4.4], "cat$IFS/etc/passwd", { host: "shell", from: "app", tone: "active" })],
      },
      [
        { text: "ping" },
        { text: "-c" },
        { text: "1" },
        { text: "|", tone: "active" },
        { text: "cat$IFS/etc/passwd", tone: "active" },
      ],
    ),
    counters: counters({ Filter: "Blocked ; and space", Bypass: "$IFS + |" }),
  },
  {
    title: "Pass an argv array instead",
    text: "Call execFile('ping', ['-c', '1', host]) or subprocess.run(args, shell=False). This bypasses /bin/sh completely and hands an explicit argv array directly to OS execve().",
    callout: { kind: "idea", text: "With argv arrays, arguments travel in separate slots—just like SQL parameters." },
    scene: sceneWithRow(
      {
        without: ["user", "shell"],
        green: ["app", "os"],
        props: [
          note("argv-ok", [5.2, 4.4], "execve(argv[])", { host: "os", from: "app", tone: "done" }),
        ],
      },
      [
        { text: "argv[0]=ping", tone: "done" },
        { text: "argv[1]=-c", tone: "done" },
        { text: "argv[2]=1", tone: "done" },
        { text: "argv[3]='8.8.8.8; id'", tone: "done" },
      ],
    ),
    counters: counters({ Shell: "Bypassed", Syscall: "execve(argv[])" }),
    lines: [3, 4],
  },
  {
    title: "Metacharacters lose all power",
    text: "Because no shell parses argv[3], the string '8.8.8.8; id' arrives verbatim inside ping as one hostname argument. Ping reports an unknown host error; id never executes.",
    scene: sceneWithRow(
      {
        without: ["user", "shell"],
        green: ["app", "os"],
        props: [
          note("safe-fail", [5.2, 4.4], "unknown host", { host: "os", from: "app", tone: "done" }),
        ],
      },
      [
        { text: "argv[0]=ping", tone: "done" },
        { text: "argv[1]=-c", tone: "done" },
        { text: "argv[2]=1", tone: "done" },
        { text: "host='8.8.8.8; id'", tone: "muted" },
      ],
    ),
    counters: counters({ Executed: "ping only", Result: "Unknown host error" }),
    lines: [4, 5],
  },
  {
    title: "Validate inputs and drop privileges",
    text: "Add defense in depth: validate host against a strict IP/hostname allowlist, watch out for flag injection like -oProxyCommand, and run the app in a least-privilege sandbox.",
    callout: { kind: "cost", text: "Even with argv[], leading dashes can act as program flags unless validated or preceded by --." },
    scene: sceneWithRow(
      {
        without: ["attacker", "shell"],
        green: ["user", "app", "os"],
        props: [note("allow-ok", [5.2, 4.4], "IP allowlist OK", { host: "os", from: "app", tone: "done" })],
      },
      [
        { text: "ping", tone: "done" },
        { text: "-c", tone: "done" },
        { text: "1", tone: "done" },
        { text: "--", tone: "done" },
        { text: "8.8.8.8", tone: "done" },
      ],
    ),
    counters: counters({ Allowlist: "IPv4/DNS regex", Flags: "Guarded by --" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Concatenating user input into a shell string lets metacharacters hijack execution. Skip /bin/sh with argv arrays, validate inputs against an allowlist, and isolate OS processes.",
    scene: sceneWithRow(
      {
        without: ["attacker", "shell"],
        green: ["user", "app", "os"],
        props: [note("final-ok", [5.2, 4.4], "argv[] safe", { host: "os", from: "app", tone: "done" })],
      },
      [
        { text: "argv[0]=ping", tone: "done" },
        { text: "argv[1]=-c", tone: "done" },
        { text: "argv[2]=1", tone: "done" },
        { text: "argv[3]=8.8.8.8", tone: "done" },
      ],
    ),
  },
];

export const build: BuildSteps = ({ host }) => {
  const trimmed = host.trim();
  if (!trimmed) return { error: "Enter a host or payload, e.g. 8.8.8.8 or 8.8.8.8; id" };
  if (trimmed.length > 32) return { error: `Use at most 32 characters (entered ${trimmed.length}).` };

  const { tokens, injected, operator } = tokenizeShellInput(trimmed);
  const safeHost = `argv[3]='${trimmed}'`;

  return {
    steps: [
      {
        title: "Careless string exec (/bin/sh)",
        text: injected
          ? `The shell sees operator "${operator}" and splits your input into an extra OS command. Everything after it runs with app privileges.`
          : "No shell operator appears here, so /bin/sh runs only ping. Any metacharacter like ; or && would still hijack it.",
        scene: sceneWithRow(
          {
            without: ["user"],
            red: injected ? ["shell", "os"] : [],
            green: injected ? [] : ["app", "os"],
            pulse: injected ? ["os"] : [],
            props: [
              note("try-sh", [8.8, 4.4], injected ? "hijacked!" : "ping only", {
                host: "os",
                from: "shell",
                tone: injected ? "active" : "done",
              }),
            ],
          },
          [{ text: "sh -c", tone: "base" }, { text: "ping" }, { text: "-c" }, { text: "1" }, ...tokens],
        ),
        counters: counters({
          API: "exec(string)",
          Hijacked: injected ? `Yes (${operator})` : "No",
        }),
        lines: [0, 1, 2],
      },
      {
        title: "Safe argv array (execFile)",
        text: "With execFile and shell=False, /bin/sh is skipped. Your entire input stays trapped inside argv[3] as one literal hostname string.",
        scene: sceneWithRow(
          {
            without: ["user", "shell"],
            green: ["app", "os"],
            props: [
              note("try-argv", [5.2, 4.4], "argv[3] literal", { host: "os", from: "app", tone: "done" }),
            ],
          },
          [
            { text: "argv[0]=ping", tone: "done" },
            { text: "argv[1]=-c", tone: "done" },
            { text: "argv[2]=1", tone: "done" },
            { text: safeHost, tone: "done" },
          ],
        ),
        counters: counters({ API: "execFile(argv)", Shell: "Bypassed", Hijacked: "No" }),
        lines: [3, 4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "command-injection",
  title: "OS Command Injection & Arg Arrays",
  seoTitle: "OS Command Injection & Arg Arrays Explained",
  description:
    "Watch shell metacharacters like ;, &&, and | hijack string exec calls, and see how argv arrays and parameterized APIs block command injection.",
  intro:
    "OS command injection happens when an application glues untrusted input into a shell command string. Shell metacharacters break out of the intended argument to execute arbitrary commands, whereas passing an explicit argv array bypasses the shell entirely.",
  code: [
    "// Careless: invokes /bin/sh -c",
    "exec(\"ping -c 1 \" + host)",
    "// ; && | $() start new commands!",
    "// Safe: bypasses shell via execve()",
    "execFile(\"ping\", [\"-c\", \"1\", \"--\", host])",
    "// Plus: allowlist host IP/DNS format",
  ],
  steps,
  input: [{ name: "host", label: "Host input (try 8.8.8.8; id)", value: "8.8.8.8; id" }],
  questions: [
    {
      after: "Semicolon chains a new command",
      ask: "When exec('ping -c 1 8.8.8.8; id') runs, what does /bin/sh treat `; id` as?",
      options: [
        "A second argument passed to ping",
        "A second OS command to execute after ping",
        "A comment ignored by the kernel",
      ],
      answer: 1,
      why: "The shell interprets ; as a command separator, spawning ping first and then executing id.",
    },
    {
      after: "Pass an argv array instead",
      ask: "Why does execFile('ping', ['-c', '1', host]) stop command injection?",
      options: [
        "It replaces semicolons with spaces",
        "It skips /bin/sh and passes argv slots directly to execve()",
        "It runs ping inside a read-only browser tab",
      ],
      answer: 1,
      why: "Without a shell parser in the middle, metacharacters inside host are passed verbatim as a single argument.",
    },
  ],
  notes: [
    {
      title: "Language-specific safe APIs",
      list: [
        "Node.js: use execFile(bin, args) or spawn(bin, args, { shell: false }), never exec().",
        "Python: use subprocess.run([bin, arg1], shell=False), never os.system() or shell=True.",
        "Go: exec.Command(bin, arg1, arg2) invokes execve directly without a shell.",
      ],
    },
    {
      title: "Watch out for argument injection",
      paragraphs: [
        "Even when /bin/sh is bypassed, user input starting with a dash (like -oProxyCommand=... in ssh or --checkpoint-action in tar) can be parsed as a flag by the target binary. Place `--` before positional user arguments and enforce an allowlist.",
      ],
    },
    {
      title: "Defense in depth",
      list: [
        "Prefer native language libraries (e.g., DNS or ZIP libraries) over spawning OS binaries.",
        "Validate inputs strictly against an allowlist (e.g., valid IPv4/IPv6 or hostname characters).",
        "Run worker processes with minimal OS privileges and seccomp/container isolation.",
      ],
    },
  ],
  keywords: [
    "command injection",
    "shell metacharacters",
    "argv array",
    "execFile",
    "subprocess shell False",
    "argument injection",
    "OS injection defense",
  ],
  related: [
    { path: "/security/sql-injection", why: "Compare separating commands from data in SQL prepared statements." },
    { path: "/security/path-traversal-and-lfi", why: "See another OS boundary bug where ../ escapes an intended root." },
    { path: "/security/sandboxing-seccomp-and-apparmor", why: "Limit what a compromised process can invoke in the kernel." },
  ],
};
