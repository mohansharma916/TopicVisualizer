import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, ringStack, theatre } from "../security";

const draw = theatre(
  {
    client: { piece: "phone", place: [-10.5, 2], name: "Normal User" },
    attacker: { piece: "phone", place: [-10.5, 6], name: "Attacker", bad: true },
    api: { piece: "server", place: [-0.5, 4], name: "Node.js API" },
    guard: { piece: "gate", place: [9.5, 4], name: "Admin Guard" },
  },
  [
    ["client", "api"],
    ["attacker", "api"],
    ["api", "guard"],
  ],
);

const chain = (items: { label: string; tone?: Tone; pulse?: boolean }[]): Entity[] =>
  ringStack("proto", [-5.8, 11.5], items);

const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function testPollution(keyPath: string, guard: "none" | "proto-only" | "strict") {
  const parts = keyPath.split(".").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return { polluted: false, blockedAt: null as string | null, parts };
  for (const key of parts) {
    if (guard === "proto-only" && key === "__proto__") {
      return { polluted: false, blockedAt: key, parts };
    }
    if (guard === "strict" && BLOCKED_KEYS.has(key)) {
      return { polluted: false, blockedAt: key, parts };
    }
  }
  const touchesProto =
    parts[0] === "__proto__" ||
    (parts[0] === "constructor" && parts[1] === "prototype");
  return { polluted: touchesProto, blockedAt: null as string | null, parts };
}

const steps: Step[] = [
  {
    title: "JavaScript prototype lookup chain",
    text: "Every plain object {} inherits from Object.prototype. When code checks user.isAdmin and user lacks that own property, JavaScript walks up the prototype chain to Object.prototype before returning undefined.",
    scene: draw({
      green: ["client", "api", "guard"],
      props: [
        note("u0", [-5.5, 3], "{ name: 'ann' }", { host: "api", from: "client", tone: "done" }),
        ...chain([
          { label: "user { name:'ann' }", tone: "done" },
          { label: "Object.prototype {}", tone: "base" },
          { label: "null -> undefined", tone: "muted" },
        ]),
      ],
    }),
    counters: counters({ "user.isAdmin": "undefined", "Admin check": "Denied" }),
  },
  {
    title: "Recursive merge copies user JSON blindly",
    text: "Profile or settings endpoints often run a deep merge(target, req.body). The loop walks nested JSON keys and writes target[key] = src[key] without checking whether key is an own data property.",
    scene: draw({
      props: [
        note("m0", [-5.5, 3], "PATCH /prefs", { host: "api", from: "client", tone: "base" }),
        ...chain([
          { label: "req.body JSON", tone: "base" },
          { label: "merge(target, src)", tone: "base" },
          { label: "target[k] = src[k]", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Endpoint: "PATCH /prefs", Validation: "None" }),
    lines: [0, 1, 2],
  },
  {
    title: "Attacker sends __proto__ inside JSON",
    text: 'An attacker sends {"__proto__":{"isAdmin":true}}. JSON.parse treats "__proto__" as an ordinary own string key on the parsed payload object—the dangerous step happens inside merge.',
    scene: draw({
      pulse: ["attacker"],
      props: [
        note("p1", [-5.5, 5], "__proto__.isAdmin", { host: "api", from: "attacker", tone: "active" }),
        ...chain([
          { label: "JSON.parse payload", tone: "active" },
          { label: 'key = "__proto__"', tone: "active", pulse: true },
          { label: "val = {isAdmin:true}", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Key: "__proto__", Value: "{ isAdmin: true }" }),
    lines: [1],
  },
  {
    title: "target['__proto__'] resolves to Object.prototype",
    text: "When merge looks up target['__proto__'], JavaScript's getter returns the global Object.prototype! The recursive step then sets Object.prototype.isAdmin = true across the entire Node.js process.",
    callout: { kind: "watch-out", text: "One request mutates Object.prototype in shared server memory for every concurrent user." },
    scene: draw({
      red: ["api"],
      pulse: ["api"],
      props: [
        note("p2", [4.5, 4], "Object.prototype!", { host: "guard", from: "api", tone: "active" }),
        ...chain([
          { label: "target['__proto__']", tone: "active" },
          { label: "-> Object.prototype", tone: "active", pulse: true },
          { label: "isAdmin = true (ALL)", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ Target: "Object.prototype", Scope: "Global process" }),
    lines: [2, 3, 4],
  },
  {
    title: "Every object on the server becomes admin",
    text: "Now a normal user's empty session {} inherits isAdmin === true through the prototype chain. The Admin Guard checks if (user.isAdmin) and opens admin routes to everyone!",
    scene: draw({
      red: ["api", "guard"],
      pulse: ["guard"],
      props: [
        note("u2", [4.5, 4], "isAdmin: true!", { host: "guard", from: "api", tone: "active" }),
        ...chain([
          { label: "guest {}", tone: "base" },
          { label: "Object.prototype {isAdmin}", tone: "active", pulse: true },
          { label: "Guard: ALLOW!", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "guest.isAdmin": "true (inherited)", Impact: "Auth bypass" }),
  },
  {
    title: "Gadgets turn pollution into RCE",
    text: "Even without an isAdmin check, libraries inspect optional properties like options.shell or env.NODE_OPTIONS on spawned child processes or template compilers. Polluting those gadgets escalates straight to RCE.",
    scene: draw({
      red: ["api"],
      pulse: ["api", "attacker"],
      props: [
        note("rce", [-5.5, 5], "shell: /bin/sh", { host: "api", from: "attacker", tone: "active" }),
        ...chain([
          { label: "Object.prototype.shell", tone: "active" },
          { label: "spawn() reads opts", tone: "active" },
          { label: "Code Execution!", tone: "active", pulse: true },
        ]),
      ],
    }),
    counters: counters({ Gadget: "child_process / EJS", Risk: "Server RCE" }),
  },
  {
    title: "Blocking only __proto__ misses constructor",
    text: "A quick fix that only blocks '__proto__' fails against {\"constructor\":{\"prototype\":{\"isAdmin\":true}}}. Because target.constructor is Object, walking .constructor.prototype reaches Object.prototype too!",
    callout: { kind: "watch-out", text: "Always block __proto__, constructor, AND prototype together—never just __proto__." },
    scene: draw({
      red: ["api"],
      pulse: ["attacker"],
      props: [
        note("con", [-5.5, 5], "constructor.prototype", { host: "api", from: "attacker", tone: "active" }),
        ...chain([
          { label: "target['constructor']", tone: "active" },
          { label: "['prototype']", tone: "active" },
          { label: "Object.prototype!", tone: "active", pulse: true },
        ]),
      ],
    }),
    counters: counters({ Bypass: "constructor.prototype", Reason: "Incomplete denylist" }),
  },
  {
    title: "Fix: Key filter, Object.hasOwn, Map & freeze",
    text: "Reject __proto__, constructor, and prototype keys and iterate only Object.keys / Object.hasOwn. Store untrusted dictionaries in Map or Object.create(null), and validate JSON with strict schemas (Zod/AJV).",
    callout: { kind: "idea", text: "Node's --disable-proto=delete flag removes Object.prototype.__proto__ entirely at startup." },
    scene: draw({
      green: ["api", "guard", "client"],
      props: [
        note("ok", [4.5, 4], "Safe merge", { host: "guard", from: "api", tone: "done" }),
        ...chain([
          { label: "Block 3 proto keys", tone: "done" },
          { label: "Object.hasOwn check", tone: "done" },
          { label: "Map / Schema / Freeze", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Guard: "3-key filter + hasOwn", Storage: "Map / null-proto" }),
    lines: [0, 5, 6, 7],
  },
  {
    title: "The whole idea",
    text: "Recursive merges let attackers write to Object.prototype via __proto__ or constructor.prototype, poisoning every object in memory. Block all three prototype keys, validate schemas, and use Map for user keys.",
    scene: draw({
      green: ["client", "api", "guard"],
      props: [
        ...chain([
          { label: "Schema Validation", tone: "done" },
          { label: "Block __proto__/ctor", tone: "done" },
          { label: "Prototype Clean", tone: "done" },
        ]),
      ],
    }),
    lines: [5, 6, 7],
  },
];

export const build: BuildSteps = (values) => {
  const path = values.path?.trim() ?? "";
  const guard = values.guard?.trim().toLowerCase() ?? "";
  if (!path) return { error: "Enter a JSON key path such as __proto__.isAdmin or theme.dark." };
  if (guard !== "none" && guard !== "proto-only" && guard !== "strict") {
    return { error: "Type none, proto-only, or strict for the guard mode." };
  }

  const res = testPollution(path, guard);
  if (res.parts.length === 0) return { error: "Enter at least one key name." };

  return {
    steps: [
      {
        title: `Parse key path: ${res.parts.join(".").slice(0, 28)}`,
        text: `JSON.parse reads keys [${res.parts.join(", ")}] as plain strings and passes them into recursive merge() under guard=${guard}.`,
        scene: draw({
          props: [
            note("b0", [-5.5, 5], res.parts.join("."), { host: "api", from: "attacker", tone: res.polluted ? "active" : "base" }),
            ...chain(res.parts.map((p) => ({ label: `key: ${p}`, tone: BLOCKED_KEYS.has(p) ? ("active" as const) : ("base" as const) }))),
          ],
        }),
        counters: counters({ Path: res.parts.join("."), Guard: guard }),
        lines: [0, 1],
      },
      {
        title: res.blockedAt ? `Blocked key "${res.blockedAt}"` : "Keys pass merge filter",
        text: res.blockedAt
          ? `Guard (${guard}) detects "${res.blockedAt}" and aborts the copy before touching prototype links.`
          : `Guard (${guard}) allows every key in [${res.parts.join(", ")}] to walk target[key].`,
        scene: draw({
          green: res.blockedAt ? ["api", "guard"] : [],
          red: res.polluted ? ["api"] : [],
          props: [
            note("b1", [4.5, 4], res.blockedAt ? "Blocked" : "Copied", {
              host: "guard",
              from: "api",
              tone: res.blockedAt ? "done" : res.polluted ? "active" : "done",
              ...(res.blockedAt ? { height: 0.12 } : {}),
            }),
            ...chain([
              { label: `guard: ${guard}`, tone: res.blockedAt ? "done" : "base" },
              { label: res.blockedAt ? `Stopped at ${res.blockedAt}` : "All keys traversed", tone: res.blockedAt ? "done" : res.polluted ? "active" : "done" },
            ]),
          ],
        }),
        counters: counters({ Blocked: res.blockedAt ?? "None", Target: res.polluted ? "Object.prototype" : "Own object" }),
        lines: guard === "strict" ? [5, 6] : [2, 3],
      },
      {
        title: res.polluted ? "Object.prototype polluted!" : "Prototype chain stays untouched",
        text: res.polluted
          ? `target[${res.parts.slice(0, -1).join("][")}] resolved to Object.prototype, injecting "${res.parts.at(-1)}" globally across all objects!`
          : `Object.prototype remains clean. Unrelated user and config objects cannot inherit injected properties.`,
        scene: draw({
          green: res.polluted ? [] : ["client", "api", "guard"],
          red: res.polluted ? ["api", "guard"] : [],
          pulse: res.polluted ? ["guard"] : [],
          props: [
            ...chain([
              { label: "guest {}", tone: "base" },
              { label: res.polluted ? "Object.prototype MUTATED" : "Object.prototype CLEAN", tone: res.polluted ? "active" : "done", pulse: res.polluted },
              { label: res.polluted ? "Global Bypass!" : "Guard Safe", tone: res.polluted ? "active" : "done" },
            ]),
          ],
        }),
        counters: counters({ Prototype: res.polluted ? "Polluted!" : "Clean", Guard: guard }),
        lines: res.polluted ? [4] : [7],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "prototype-pollution",
  title: "JS Prototype Pollution (__proto__)",
  seoTitle: "JavaScript Prototype Pollution (__proto__) Explained",
  description:
    "Watch recursive merge overwrite Object.prototype.isAdmin globally, see constructor.prototype bypasses, and learn safe Map and schema defenses.",
  intro:
    "Prototype pollution occurs when an attacker injects special keys like __proto__ or constructor into a recursive JavaScript object merge. Because those properties resolve to Object.prototype, one request can alter properties across every object in the server process.",
  code: [
    "function merge(dst, src) {",
    "  for (const k of Object.keys(src)) {",
    "    if (isObj(src[k]))",
    "      merge(dst[k] ??= {}, src[k]);",
    "    else dst[k] = src[k];",
    "  }",
    "  // Fix: skip __proto__, constructor,",
    "  // prototype, or use Map / Zod schema",
    "}",
  ],
  steps,
  input: [
    { name: "path", label: "JSON key path (e.g. __proto__.isAdmin)", value: "__proto__.isAdmin" },
    { name: "guard", label: "Guard: none, proto-only, or strict", value: "none" },
  ],
  questions: [
    {
      after: "Every object on the server becomes admin",
      ask: "Why does setting Object.prototype.isAdmin = true affect unrelated users?",
      options: [
        "Because Node.js copies every object into a shared SQL table",
        "Because plain objects without an own isAdmin key fall back to Object.prototype",
        "Because JSON.parse automatically grants admin rights",
      ],
      answer: 1,
      why: "JavaScript resolves missing properties by walking the prototype chain up to Object.prototype.",
    },
    {
      after: "Blocking only __proto__ misses constructor",
      ask: "Your merge function blocks the key '__proto__'. Which payload still pollutes Object.prototype?",
      options: [
        '{"theme":{"dark":true}}',
        '{"constructor":{"prototype":{"isAdmin":true}}}',
        '{"__proto__":{"role":"user"}}',
      ],
      answer: 1,
      why: "Every plain object's .constructor is Object, and Object.prototype is the same shared prototype.",
    },
  ],
  notes: [
    {
      title: "Defense-in-depth checklist",
      list: [
        "Validate request JSON against a strict schema (Zod, AJV with additionalProperties: false).",
        "Block '__proto__', 'constructor', and 'prototype' in any recursive merge, clone, or path-setter.",
        "Use Map or Object.create(null) for dynamic user-keyed lookups.",
        "Use Node.js flag --disable-proto=delete or Object.freeze(Object.prototype) when dependencies allow.",
      ],
    },
    {
      title: "Safe merge guard in TypeScript",
      paragraphs: [
        "Always check key names before indexing dst[k], and verify Object.hasOwn(src, k) before copying.",
      ],
      code: [
        {
          language: "TypeScript",
          source: `const BAD = new Set(["__proto__", "constructor", "prototype"]);\nif (BAD.has(k) || !Object.hasOwn(src, k)) continue;`,
        },
      ],
    },
    {
      title: "Client-side DOM XSS via prototype pollution",
      paragraphs: [
        "Prototype pollution also occurs in browser JavaScript when query-string parsers merge ?__proto__[src]=... into Object.prototype, feeding script gadgets like analytics loaders or DOMPurify config options.",
      ],
    },
  ],
  keywords: [
    "prototype pollution",
    "__proto__",
    "constructor.prototype",
    "object.prototype",
    "javascript security",
    "recursive merge",
    "rce gadget",
  ],
  related: [
    { path: "/security/insecure-deserialization", why: "How untrusted object structures trigger dangerous code paths." },
    { path: "/security/ssti-template-injection", why: "How template engine gadgets turn data into RCE." },
    { path: "/security/access-control", why: "Why authorization checks must never rely on loosely defaulted flags." },
  ],
};
