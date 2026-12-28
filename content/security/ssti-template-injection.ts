import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { leftOf, packetAt, topology, type LinkSpec, type NodeSpec, type Place } from "../networking";
import { ringStack, wordRow } from "../security";

const NODES: Record<string, Place> = {
  attacker: [-11, 4.5],
  app: [-2.5, 4.5],
  runtime: [5.5, 1.5],
  shell: [12.5, 4],
  browser: [5.5, 7],
};

const LINKS: LinkSpec[] = [
  ["attacker", "app"],
  ["app", "runtime"],
  ["runtime", "shell"],
  ["app", "browser"],
];

type NodeId = keyof typeof NODES;
type ProbeKind = "alice" | "probe-7x7" | "globals-rce";
type ModeKind = "concat" | "parameterized" | "logicless";

type DrawOpts = {
  green?: NodeId[];
  red?: NodeId[];
  pulse?: NodeId[];
  pkt?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  pkt2?: { id: string; host: NodeId; from: NodeId; text: string; tone?: Tone; lost?: boolean };
  extra?: Entity[];
};

function draw({ green = [], red = [], pulse = [], pkt, pkt2, extra = [] }: DrawOpts = {}): Scene {
  const toneOf = (id: NodeId, bad = false): Tone | undefined =>
    bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined;

  const nodes: NodeSpec[] = [
    { id: "attacker", piece: "phone", place: NODES.attacker, name: "Attacker", tone: toneOf("attacker", true), pulse: pulse.includes("attacker") },
    { id: "app", piece: "server", place: NODES.app, name: "Template Engine", tone: toneOf("app"), pulse: pulse.includes("app") },
    { id: "runtime", piece: "cache", place: NODES.runtime, name: "Object Graph", tone: toneOf("runtime"), pulse: pulse.includes("runtime") },
    { id: "shell", piece: "database", place: NODES.shell, name: "OS Shell / Env", tone: toneOf("shell"), pulse: pulse.includes("shell") },
    { id: "browser", piece: "phone", place: NODES.browser, name: "Rendered HTML", tone: toneOf("browser"), pulse: pulse.includes("browser") },
  ];

  return topology(nodes, LINKS, [
    ...(pkt ? [packetAt(pkt.id, pkt.host, pkt.from, leftOf(NODES[pkt.host]), pkt.text, { tone: pkt.tone, lost: pkt.lost, size: 0.72 })] : []),
    ...(pkt2 ? [packetAt(pkt2.id, pkt2.host, pkt2.from, leftOf(NODES[pkt2.host], 1), pkt2.text, { tone: pkt2.tone, lost: pkt2.lost, size: 0.72 })] : []),
    ...extra,
  ]);
}

const tokens = (cells: { text: string; tone?: Tone }[]): Entity[] =>
  wordRow("ssti-tok", [-6.4, 11.5], cells);

const steps: Step[] = [
  {
    title: "Templates separate layout from user data",
    text: "Server template engines like Jinja2, Twig, and Freemarker render static HTML skeletons with bound context variables. Passed as data, 'Alice' fills {{name}} safely without the parser ever treating user input as template syntax.",
    scene: draw({
      green: ["app", "browser"],
      pkt: { id: "t0", host: "browser", from: "app", text: "Hello Alice", tone: "done" },
      extra: tokens([
        { text: "Template: 'Hello {{name}}'", tone: "done" },
        { text: "Data: name='Alice'", tone: "done" },
      ]),
    }),
    counters: counters({ Binding: "Context data", Evaluated: "Layout only" }),
    lines: [4, 5],
  },
  {
    title: "How string concatenation causes SSTI",
    text: "SSTI happens when developers build the template source string by concatenating user input—such as render('Hello ' + input). Now the template compiler parses the attacker's text as live template expressions.",
    scene: draw({
      red: ["app"],
      pulse: ["app"],
      pkt: { id: "t1", host: "app", from: "attacker", text: "f'Hi {input}'", tone: "active" },
      extra: tokens([
        { text: "Source = 'Hi ' +", tone: "base" },
        { text: "user_input (CODE!)", tone: "active" },
        { text: "-> compile()", tone: "active" },
      ]),
    }),
    counters: counters({ Bug: "String concat", Parser: "Runs user input" }),
    lines: [0, 1],
  },
  {
    title: "Probing with {{7*7}} and ${7*7}",
    text: "To confirm SSTI, an attacker submits {{7*7}} or ${7*7}. If the rendered page prints '49' instead of literal '{{7*7}}', the server evaluated the expression—proving server-side execution, not browser XSS.",
    callout: { kind: "idea", text: "Polygot probes like ${{<%[%'\"}}%\\ distinguish Jinja2 ({{7*'7'}} -> 7777777) from Twig (-> 49) by engine behavior." },
    scene: draw({
      red: ["app", "browser"],
      pulse: ["browser"],
      pkt: { id: "t2", host: "browser", from: "app", text: "Hello 49!", tone: "active" },
      extra: tokens([
        { text: "Input: {{7*7}}", tone: "active" },
        { text: "Engine evals 7*7", tone: "active" },
        { text: "Output: 49", tone: "active" },
      ]),
    }),
    counters: counters({ Input: "{{7*7}}", Output: "49 (SSTI!)" }),
    lines: [1],
  },
  {
    title: "Walking the object graph to __globals__",
    text: "Inside Jinja2, expressions can inspect Python objects exposed in scope. Attackers traverse cycler.__init__.__globals__ or ''.__class__.__mro__ to reach the base object class and locate imported modules like os.",
    scene: draw({
      red: ["app", "runtime"],
      pulse: ["runtime"],
      pkt: { id: "t3", host: "runtime", from: "app", text: "__globals__", tone: "active" },
      extra: ringStack("ssti-mro", [-6.2, 11.5], [
        { label: "cycler", tone: "base" },
        { label: "__init__", tone: "active" },
        { label: "__globals__", tone: "active", pulse: true },
        { label: "os module", tone: "active" },
      ]),
    }),
    counters: counters({ Traversal: "MRO / __globals__", Reached: "os / subprocess" }),
    lines: [2],
  },
  {
    title: "Executing OS commands and stealing secrets",
    text: "Calling os.popen('id').read() or Popen inside the template executes shell commands on the server. Attackers dump environment variables, cloud keys, and source code straight into the HTTP response.",
    scene: draw({
      red: ["app", "runtime", "shell"],
      pulse: ["shell"],
      pkt: { id: "t4", host: "shell", from: "runtime", text: "os.popen('id')", tone: "active" },
      extra: ringStack("ssti-rce", [-6.2, 11.5], [
        { label: "globals['os']", tone: "active" },
        { label: "popen('env')", tone: "active" },
        { label: "AWS Keys Leaked", tone: "active", pulse: true },
      ]),
    }),
    counters: counters({ Sink: "os.popen()", Impact: "Full Server RCE" }),
    lines: [2, 3],
  },
  {
    title: "Why keyword filters and sandboxes fail",
    text: "Blocking substrings like '__globals__' or 'os' fails quickly against Jinja2 |attr filters, hex escapes ('\\x5f\\x5fglobals\\x5f\\x5f'), or alternative gadgets like lipsum. Even engine sandboxes can leak unsafe context helpers.",
    scene: draw({
      red: ["app", "runtime"],
      pkt: { id: "t5", host: "runtime", from: "app", text: "|attr('\\x5f...')", tone: "active" },
      extra: tokens([
        { text: "Denylist: '__'", tone: "done" },
        { text: "Bypass: \\x5f\\x5f", tone: "active" },
        { text: "Still reaches os!", tone: "active" },
      ]),
    }),
    counters: counters({ Filter: "Keyword denylist", Bypass: "attr + hex" }),
  },
  {
    title: "Exact fix: Pass user input as bound data",
    text: "Keep template source files static on disk and pass untrusted strings strictly as named context variables: render_template('hi.html', name=input). For user-authored templates (emails/reports), switch to a logic-less engine like Mustache.",
    callout: { kind: "cost", text: "Logic-less templates restrict formatting loops and helpers, trading convenience for a zero-expression attack surface." },
    scene: draw({
      green: ["app", "runtime", "shell", "browser"],
      pkt: { id: "t6", host: "browser", from: "app", text: "Literal {{7*7}}", tone: "done" },
      extra: ringStack("ssti-fix", [-6.2, 11.5], [
        { label: "Static Template", tone: "done" },
        { label: "Data: name=input", tone: "done" },
        { label: "Output Escaped", tone: "done" },
      ]),
    }),
    counters: counters({ Output: "Literal {{7*7}}", CodeExec: "Impossible" }),
    lines: [4, 5, 6, 7],
  },
  {
    title: "The whole idea",
    text: "SSTI occurs when untrusted input becomes part of the template source rather than a data parameter, letting {{7*7}} traverse object graphs into OS shells. Keep templates static and bind user input strictly as data.",
    scene: draw({
      green: ["app", "runtime", "shell", "browser"],
      extra: ringStack("ssti-end", [-6.2, 11.5], [
        { label: "Never Concat Source", tone: "done" },
        { label: "Context Binding", tone: "done" },
        { label: "Logic-less if User-Edited", tone: "done" },
      ]),
    }),
  },
];

export const build: BuildSteps = (values) => {
  const payload = values.payload.trim().toLowerCase() as ProbeKind;
  if (!payload) return { error: "Choose payload: alice, probe-7x7, or globals-rce." };
  if (payload !== "alice" && payload !== "probe-7x7" && payload !== "globals-rce") {
    return { error: "Payload must be alice, probe-7x7, or globals-rce." };
  }
  const mode = values.mode.trim().toLowerCase() as ModeKind;
  if (!mode) return { error: "Choose mode: concat, parameterized, or logicless." };
  if (mode !== "concat" && mode !== "parameterized" && mode !== "logicless") {
    return { error: "Mode must be concat, parameterized, or logicless." };
  }

  const isEvil = payload !== "alice";
  const exploited = isEvil && mode === "concat";
  const rce = payload === "globals-rce" && mode === "concat";
  const inputLabel = payload === "alice" ? "Alice" : payload === "probe-7x7" ? "{{7*7}}" : "__globals__.os";

  return {
    steps: [
      {
        title: `Template assembly (${mode})`,
        text:
          mode === "concat"
            ? `App concatenates '${inputLabel}' straight into the template source string before compilation.`
            : `App loads a static template and binds '${inputLabel}' strictly as a ${mode} data value.`,
        scene: draw({
          red: exploited ? ["app"] : [],
          green: exploited ? [] : ["app"],
          pkt: { id: "sb1", host: "app", from: "attacker", text: inputLabel, tone: isEvil && exploited ? "active" : "done" },
          extra: tokens([
            { text: mode === "concat" ? "Source + Input" : "Static Template", tone: mode === "concat" ? "active" : "done" },
            { text: `Val: ${inputLabel}`, tone: exploited ? "active" : "base" },
          ]),
        }),
        counters: counters({ Input: inputLabel, Mode: mode }),
        lines: mode === "concat" ? [0, 1] : [4, 5],
      },
      {
        title: rce ? "Object traversal hits OS shell" : exploited ? "Engine evaluates {{7*7}} -> 49" : "Rendered safely as plain text",
        text: rce
          ? "Template evaluates __globals__.os.popen('id') and executes commands on OS Shell."
          : exploited
            ? "Template engine evaluates 7*7 into 49 and returns it in Rendered HTML—confirming SSTI."
            : `${mode} treats '${inputLabel}' strictly as literal text, so no expression or object lookup runs.`,
        scene: draw({
          red: rce ? ["app", "runtime", "shell"] : exploited ? ["app", "browser"] : [],
          green: exploited ? [] : ["app", "runtime", "shell", "browser"],
          pulse: rce ? ["shell"] : exploited ? ["browser"] : [],
          pkt: rce
            ? { id: "sb2", host: "shell", from: "runtime", text: "os.popen('id')", tone: "active" }
            : { id: "sb2", host: "browser", from: "app", text: exploited ? "49 (Eval'd!)" : `Hi ${inputLabel}`, tone: exploited ? "active" : "done" },
        }),
        counters: counters({
          Output: rce ? "uid=0(root)" : exploited ? "49" : `Hi ${inputLabel}`,
          Safe: exploited ? "No (SSTI)" : "Yes",
        }),
        lines: rce ? [2, 3] : exploited ? [1] : [6, 7],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "ssti-template-injection",
  title: "Server-Side Template Injection",
  seoTitle: "SSTI Explained: From {{7*7}} to Remote Code Execution",
  description:
    "Watch how concatenating user input into server templates lets {{7*7}} escape into Python/JVM globals and OS shells, and how binding data fixes it.",
  intro:
    "Server-Side Template Injection (SSTI) happens when user input is concatenated into a template source string instead of being passed as a data variable. Attackers probe with expressions like {{7*7}} and walk exposed object graphs all the way to OS command execution.",
  code: [
    "# Unsafe: input becomes template code",
    "return render('Hello ' + user_input)",
    "# {{cycler.__init__.__globals__.os",
    "#   .popen('id').read()}} -> RCE!",
    "# Safe: static template + bound data",
    "return render_file('hi.html',",
    "  name=user_input # Inert text only",
    ") # Or Mustache for user templates",
  ],
  steps,
  input: [
    { name: "payload", label: "Input (alice, probe-7x7, globals-rce)", value: "globals-rce" },
    { name: "mode", label: "Engine mode (concat, parameterized, logicless)", value: "parameterized" },
  ],
  questions: [
    {
      after: "Probing with {{7*7}} and ${7*7}",
      ask: "If submitting `{{7*7}}` as your username makes the page render `49`, what does that prove?",
      options: [
        "User input was compiled and evaluated by a server-side template engine, not merely reflected as HTML",
        "The browser's JavaScript console executed an XSS script",
        "The database ran an integer multiplication SQL query",
      ],
      answer: 0,
      why: "HTML/JS does not evaluate Jinja/Twig {{7*7}} syntax to 49; seeing 49 confirms server-side template evaluation.",
    },
    {
      after: "Why keyword filters and sandboxes fail",
      ask: "What is the only reliable fix when users do not need to edit template layouts themselves?",
      options: [
        "Keep template files static and pass user input strictly as bound context data, never concatenated into template source",
        "Filter out the substring '__globals__' with a regex before rendering",
        "HTML-encode angle brackets '<' and '>' before building the template string",
      ],
      answer: 0,
      why: "HTML-encoding '<' does not stop {{...}} syntax, and keyword filters are easily bypassed; separating code from data fixes SSTI at the root.",
    },
  ],
  notes: [
    {
      title: "SSTI vs Cross-Site Scripting (XSS)",
      list: [
        "XSS runs JavaScript inside the victim's browser; SSTI runs template expressions on your backend server.",
        "HTML-encoding '<' and '>' stops XSS, but leaves {{7*7}} and ${7*7} completely intact for SSTI.",
      ],
    },
    {
      title: "Common engine probes & gadgets",
      list: [
        "Jinja2 (Python): {{7*'7'}} -> '7777777'; escalates via __class__.__mro__ or __init__.__globals__.",
        "Twig (PHP): {{7*'7'}} -> 49; escalates via _self / filter callbacks.",
        "Freemarker (Java): ${7*7} -> 49; escalates via freemarker.template.utility.Execute.",
      ],
    },
    {
      title: "Safe user-customizable templates",
      paragraphs: [
        "If customers must author custom email or invoice templates, never expose Jinja2 or Freemarker directly. Use logic-less engines like Mustache or Handlebars with zero arbitrary method invocation, paired with strict execution timeouts.",
      ],
    },
  ],
  keywords: [
    "ssti",
    "server side template injection",
    "jinja2",
    "7*7",
    "__globals__",
    "template sandbox",
    "mustache",
  ],
  related: [
    { path: "/security/cross-site-scripting", why: "Compare server-side template execution with client-side browser XSS." },
    { path: "/security/command-injection", why: "See how os.popen and shell invocations turn code access into full server compromise." },
    { path: "/security/sandboxing-seccomp-and-apparmor", why: "Understand OS-level containment when running untrusted user-authored logic." },
  ],
};
