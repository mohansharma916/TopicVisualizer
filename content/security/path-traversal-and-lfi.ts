import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, theatre, wordRow } from "../security";

const BASE_SEGMENTS = ["var", "app", "uploads"];
const BASE_PATH = "/var/app/uploads";

const draw = theatre(
  {
    user: { piece: "phone", place: [-10, 2], name: "user" },
    attacker: { piece: "phone", place: [-10, 7], name: "attacker", bad: true },
    app: { piece: "server", place: [-1, 4.5], name: "file handler" },
    uploads: { piece: "database", place: [7.5, 1.5], name: "/var/app/uploads" },
    system: { piece: "database", place: [7.5, 7], name: "/etc/shadow" },
  },
  [
    ["user", "app"],
    ["attacker", "app"],
    ["app", "uploads"],
    ["app", "system"],
  ],
);

type Seg = { text: string; tone?: Tone };

/** Canonicalizes a relative path joined onto /var/app/uploads. */
export function resolveAgainstUploads(input: string): {
  rawSegments: string[];
  resolvedSegments: string[];
  resolvedPath: string;
  escaped: boolean;
} {
  const normalized = input.replaceAll("\\", "/");
  const rawSegments = normalized.split("/").filter(Boolean);
  const stack = [...BASE_SEGMENTS];
  for (const seg of rawSegments) {
    if (seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0) stack.pop();
    } else {
      stack.push(seg);
    }
  }
  const resolvedPath = "/" + stack.join("/");
  const escaped = !resolvedPath.startsWith(BASE_PATH + "/");
  return { rawSegments, resolvedSegments: stack, resolvedPath, escaped };
}

const pathRow = (segs: Seg[]): Entity[] => wordRow("path", [-6.2, 11.5], segs, undefined, 0.46);

function sceneWithPath(opts: Parameters<typeof draw>[0], segs: Seg[]): Scene {
  return draw({ ...opts, props: [...(opts?.props ?? []), ...pathRow(segs)] });
}

const steps: Step[] = [
  {
    title: "Serving files by name",
    text: "A web app serves receipts by joining '/var/app/uploads/' with a query parameter like ?file=invoice.pdf. For normal filenames, it reads cleanly inside the uploads directory.",
    scene: sceneWithPath(
      {
        without: ["attacker", "system"],
        green: ["user", "app", "uploads"],
        props: [note("ok-file", [3.6, 3], "invoice.pdf", { host: "uploads", from: "app", tone: "done" })],
      },
      [
        { text: "/var", tone: "done" },
        { text: "app", tone: "done" },
        { text: "uploads", tone: "done" },
        { text: "invoice.pdf", tone: "done" },
      ],
    ),
    counters: counters({ Requested: "invoice.pdf", Resolved: "/var/app/uploads/invoice.pdf" }),
    lines: [0],
  },
  {
    title: "Dot-dot-slash climbs out of root",
    text: "An attacker requests ?file=../../../etc/shadow. Every '..' pops one directory upward toward '/', escaping /var/app/uploads and walking straight into the host's root filesystem.",
    callout: { kind: "watch-out", text: "String joining trusts '..' segments as legitimate navigation." },
    scene: sceneWithPath(
      {
        without: ["user"],
        red: ["app", "system"],
        pulse: ["attacker", "system"],
        props: [note("trav-req", [3.6, 5.8], "../../../etc/shadow", { host: "system", from: "app", tone: "active" })],
      },
      [
        { text: "/var", tone: "muted" },
        { text: "app", tone: "muted" },
        { text: "uploads", tone: "muted" },
        { text: "..", tone: "active" },
        { text: "..", tone: "active" },
        { text: "..", tone: "active" },
        { text: "etc", tone: "active" },
        { text: "shadow", tone: "active" },
      ],
    ),
    counters: counters({ Input: "../../../etc/shadow", Resolved: "/etc/shadow" }),
    lines: [0, 1],
  },
  {
    title: "LFI turns reads into secret leaks",
    text: "Local File Inclusion (LFI) leaks /etc/shadow, cloud credentials, .env files, or source code. If the handler executes templates or PHP include(), LFI escalates to remote code execution.",
    scene: sceneWithPath(
      {
        without: ["user"],
        red: ["app", "system"],
        pulse: ["system"],
        props: [note("leak-back", [-5, 5.8], "DB_PASS & keys", { host: "attacker", from: "app", tone: "active" })],
      },
      [
        { text: "/etc", tone: "active" },
        { text: "shadow", tone: "active" },
        { text: "|", tone: "muted" },
        { text: ".env", tone: "active" },
        { text: "|", tone: "muted" },
        { text: "id_rsa", tone: "active" },
      ],
    ),
    counters: counters({ Target: "/etc/shadow, .env", Impact: "Secret leak / RCE" }),
  },
  {
    title: "Why naive replace('../', '') fails",
    text: "Stripping '../' once turns '....//....//etc/shadow' into '../../etc/shadow'. Attackers also smuggle URL-encoded %2e%2e%2f or Windows backslashes '..\\' past naive string filters.",
    scene: sceneWithPath(
      {
        without: ["user"],
        red: ["app", "system"],
        props: [note("bypass-req", [3.6, 5.8], "....// bypass!", { host: "system", from: "app", tone: "active" })],
      },
      [
        { text: "....//", tone: "active" },
        { text: "->", tone: "muted" },
        { text: "../", tone: "active" },
        { text: "%2e%2e%2f", tone: "active" },
        { text: "->", tone: "muted" },
        { text: "../", tone: "active" },
      ],
    ),
    counters: counters({ Sanitizer: "replace('../','')", Result: "Bypassed" }),
  },
  {
    title: "Zip-Slip: traversal inside archives",
    text: "A crafted .zip or .tar contains an entry named '../../etc/cron.d/backdoor'. Extracting entries blindly onto disk writes arbitrary files outside the unpack directory, overwriting code or configs.",
    callout: { kind: "watch-out", text: "Zip-Slip targets write paths during archive extraction, turning traversal into file overwrite." },
    scene: sceneWithPath(
      {
        without: ["user"],
        red: ["app", "system"],
        pulse: ["app"],
        props: [note("zip-slip", [3.6, 5.8], "write cron.d/pwn", { host: "system", from: "app", tone: "active" })],
      },
      [
        { text: "evil.zip", tone: "active" },
        { text: "->", tone: "muted" },
        { text: "..", tone: "active" },
        { text: "..", tone: "active" },
        { text: "etc", tone: "active" },
        { text: "cron.d", tone: "active" },
        { text: "pwn", tone: "active" },
      ],
    ),
    counters: counters({ Vector: "Archive entry name", Impact: "Arbitrary overwrite" }),
  },
  {
    title: "Canonicalize with realpath() first",
    text: "Before opening or extracting anything, canonicalize both the base root and target path using realpath() or path.resolve(). This collapses all '.', '..', and symlinks into one true path.",
    callout: { kind: "idea", text: "Always validate the final canonical path, never the raw input string." },
    scene: sceneWithPath(
      {
        without: ["user"],
        green: ["app"],
        props: [note("canon-step", [-5, 5.8], "canonicalize", { host: "app", from: "attacker", tone: "base" })],
      },
      [
        { text: "realpath(..)", tone: "base" },
        { text: "->", tone: "muted" },
        { text: "/etc", tone: "active" },
        { text: "shadow", tone: "active" },
      ],
    ),
    counters: counters({ Canonical: "/etc/shadow", Root: "/var/app/uploads" }),
    lines: [2, 3],
  },
  {
    title: "Enforce base prefix with separator",
    text: "Check resolved.startsWith(root + '/'). Without the trailing separator, a sibling folder named '/var/app/uploads_secret' would falsely match '/var/app/uploads'!",
    scene: sceneWithPath(
      {
        without: ["user"],
        green: ["app", "uploads"],
        props: [note("deny-403", [-5, 5.8], "403 Forbidden", { host: "attacker", from: "app", tone: "done" })],
      },
      [
        { text: "prefix:", tone: "base" },
        { text: "/var/app/uploads/", tone: "done" },
        { text: "!=", tone: "muted" },
        { text: "/etc/shadow", tone: "active" },
      ],
    ),
    counters: counters({ Check: "startsWith(root + sep)", Decision: "403 Blocked" }),
    lines: [4, 5],
  },
  {
    title: "Block symlinks and use opaque IDs",
    text: "Archives can also plant a symlink pointing outside the root before writing through it. Reject symlinks during extraction, open with O_NOFOLLOW, or store files by opaque UUID instead of user names.",
    callout: { kind: "cost", text: "Canonical checks still race if symlinks change on disk; opaque IDs eliminate filename parsing." },
    scene: sceneWithPath(
      {
        without: ["attacker", "system"],
        green: ["user", "app", "uploads"],
        props: [note("uuid-ok", [3.6, 3], "9f8c2a.bin", { host: "uploads", from: "app", tone: "done" })],
      },
      [
        { text: "/var", tone: "done" },
        { text: "app", tone: "done" },
        { text: "uploads", tone: "done" },
        { text: "9f8c2a.bin", tone: "done" },
      ],
    ),
    counters: counters({ Symlinks: "Rejected", Filename: "Server UUID" }),
  },
  {
    title: "The whole idea",
    text: "Sequences like ../ and archive entries let attackers climb out of your root directory. Canonicalize with realpath(), enforce a trailing-separator prefix check, and reject symlinks or store by UUID.",
    scene: sceneWithPath(
      {
        without: ["attacker", "system"],
        green: ["user", "app", "uploads"],
        props: [note("safe-all", [3.6, 3], "prefix verified", { host: "uploads", from: "app", tone: "done" })],
      },
      [
        { text: "/var", tone: "done" },
        { text: "app", tone: "done" },
        { text: "uploads", tone: "done" },
        { text: "invoice.pdf", tone: "done" },
      ],
    ),
  },
];

export const build: BuildSteps = ({ filename }) => {
  const trimmed = filename.trim();
  if (!trimmed) return { error: "Enter a filename or path, e.g. invoice.pdf or ../../etc/shadow" };
  if (trimmed.length > 40) return { error: `Use at most 40 characters (entered ${trimmed.length}).` };

  const { rawSegments, resolvedSegments, resolvedPath, escaped } = resolveAgainstUploads(trimmed);

  return {
    steps: [
      {
        title: "Raw joined segments",
        text: `The handler appends "${trimmed}" onto /var/app/uploads before any canonicalization.`,
        scene: sceneWithPath(
          {
            without: ["user"],
            props: [note("raw-go", [-5, 5.8], trimmed, { host: "app", from: "attacker", tone: escaped ? "active" : "base" })],
          },
          [
            ...BASE_SEGMENTS.map((s) => ({ text: s, tone: "base" as const })),
            ...rawSegments.map((s) => ({ text: s, tone: s === ".." ? ("active" as const) : undefined })),
          ],
        ),
        counters: counters({ Base: BASE_PATH, Input: trimmed }),
        lines: [0, 1],
      },
      {
        title: "Canonical realpath() resolution",
        text: escaped
          ? `Resolving '..' climbs out of ${BASE_PATH} to ${resolvedPath}.`
          : `All segments resolve cleanly to ${resolvedPath}.`,
        scene: sceneWithPath(
          {
            without: ["user"],
            red: escaped ? ["app", "system"] : [],
            green: escaped ? [] : ["app", "uploads"],
            props: [
              note("res-go", [3.6, escaped ? 5.8 : 3], resolvedPath, {
                host: escaped ? "system" : "uploads",
                from: "app",
                tone: escaped ? "active" : "done",
              }),
            ],
          },
          resolvedSegments.map((s) => ({ text: s, tone: escaped ? "active" : "done" })),
        ),
        counters: counters({ Canonical: resolvedPath, Escaped: escaped ? "Yes!" : "No" }),
        lines: [2, 3],
      },
      {
        title: escaped ? "Prefix check blocks request" : "Prefix check allows read",
        text: escaped
          ? `${resolvedPath} does not start with ${BASE_PATH}/, so the server rejects it with 403 Forbidden.`
          : `${resolvedPath} starts with ${BASE_PATH}/, so reading the file inside uploads is permitted.`,
        scene: sceneWithPath(
          {
            without: ["user"],
            green: ["app", "uploads"],
            props: [
              note("chk-go", escaped ? [-5, 5.8] : [3.6, 3], escaped ? "403 Blocked" : "200 OK", {
                host: escaped ? "attacker" : "uploads",
                from: "app",
                tone: "done",
              }),
            ],
          },
          [
            { text: `${BASE_PATH}/`, tone: "done" },
            { text: escaped ? "!=" : "matches", tone: "muted" },
            { text: resolvedPath, tone: escaped ? "active" : "done" },
          ],
        ),
        counters: counters({ Required: `${BASE_PATH}/`, Decision: escaped ? "403 Forbidden" : "Allowed" }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "path-traversal-and-lfi",
  title: "Path Traversal (../) & Zip-Slip",
  seoTitle: "Path Traversal (../) & Zip-Slip Defense",
  description:
    "See how ../../etc/shadow and malicious archive entries escape upload directories, and how canonical realpath prefix checks stop path traversal.",
  intro:
    "Path traversal lets attackers escape an application's base folder using ../ sequences or crafted archive entry names. Preventing it—and Zip-Slip during extraction—requires canonicalizing paths with realpath() and verifying a trailing-separator prefix.",
  code: [
    "// Careless: naive string join",
    "path = \"/var/app/uploads/\" + userInput",
    "// Safe: canonicalize first",
    "root = realpath(\"/var/app/uploads\")",
    "target = realpath(path.join(root, userInput))",
    "if (!target.startsWith(root + sep)) deny()",
  ],
  steps,
  input: [{ name: "filename", label: "Requested file path", value: "../../etc/shadow" }],
  questions: [
    {
      after: "Why naive replace('../', '') fails",
      ask: "What does a single pass of stripping `../` from `....//etc/passwd` leave behind?",
      options: [
        "/etc/passwd with no traversal",
        "../etc/passwd, which still traverses",
        "An error thrown by the filesystem",
      ],
      answer: 1,
      why: "Removing the inner '../' collapses the outer '..' and '/' together into a brand-new '../'.",
    },
    {
      after: "Enforce base prefix with separator",
      ask: "Why must the prefix check use `root + path.sep` instead of `root` alone?",
      options: [
        "To prevent matching sibling folders like /var/app/uploads_secret",
        "To make realpath() follow symlinks automatically",
        "Because Windows paths do not support startsWith",
      ],
      answer: 0,
      why: "Without the trailing separator, /var/app/uploads_secret shares the prefix /var/app/uploads even though it is outside the root.",
    },
  ],
  notes: [
    {
      title: "Zip-Slip checklist for archives",
      list: [
        "Canonicalize every archive entry's destination path before creating directories or writing bytes.",
        "Reject entries containing symlinks or hardlinks inside untrusted .zip/.tar uploads.",
        "Enforce max uncompressed file count and total byte size to block zip bombs.",
      ],
    },
    {
      title: "Why chroot or containers still help",
      paragraphs: [
        "Even if an application bug leaks a path check, running inside a minimal container or chroot with read-only rootfs ensures /etc/shadow, SSH keys, and neighboring tenants are unreachable.",
      ],
    },
    {
      title: "Best option: avoid user paths completely",
      list: [
        "Store uploads under generated UUIDs and keep the display filename in database metadata.",
        "Serve user uploads from isolated object storage (like S3) on a separate domain.",
      ],
    },
  ],
  keywords: [
    "path traversal",
    "directory traversal",
    "local file inclusion",
    "LFI",
    "Zip-Slip",
    "realpath",
    "canonical path check",
  ],
  related: [
    { path: "/security/command-injection", why: "Compare escaping filesystem roots with escaping shell arguments." },
    { path: "/security/sandboxing-seccomp-and-apparmor", why: "Restrict filesystem paths at the OS kernel boundary." },
    { path: "/security/access-control", why: "Pair path safety with per-user authorization checks on files." },
  ],
};
