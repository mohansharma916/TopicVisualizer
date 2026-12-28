import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { windowSlots } from "../networking";

type Slot = { text: string; tone?: Tone; height?: number; pulse?: boolean };

function heapScene(
  heap: Slot[],
  ptrSlots: Slot[],
  pointers: { id: string; slot: number; text: string }[] = [],
): Scene {
  const heapBlocks = windowSlots("heap", [-4.2, 3.2], heap);
  const ptrBlocks = windowSlots("ptr", [-4.2, 7.6], ptrSlots);
  const ptrs: Entity[] = pointers.map(({ id, slot, text }) => {
    const b = heapBlocks[slot];
    return {
      kind: "pointer",
      id,
      at: [b.at[0] + 0.575, b.at[1] + 0.525, b.size?.[2] ?? 0.42],
      text,
    };
  });
  return {
    entities: [
      { kind: "label", id: "lbl-heap", at: [-4.8, 2.2], text: "Heap Chunks" },
      { kind: "label", id: "lbl-ptr", at: [-4.8, 6.6], text: "Live References" },
      ...heapBlocks,
      ...ptrBlocks,
      ...ptrs,
    ],
  };
}

const steps: Step[] = [
  {
    title: "Dynamic objects live on the heap",
    text: "Heap allocations via `malloc()` or `new` stay alive across function calls until `free()` releases them. Neighboring chunks sit side by side inside allocator bins.",
    scene: heapScene(
      [
        { text: "Hdr #1", tone: "base", height: 0.42 },
        { text: "User Obj", tone: "done", height: 0.65 },
        { text: "Session", tone: "base", height: 0.42 },
        { text: "Free", tone: "muted", height: 0.25 },
      ],
      [
        { text: "u = #1", tone: "done", height: 0.42 },
        { text: "s = #2", tone: "base", height: 0.42 },
      ],
      [{ id: "p-alloc", slot: 1, text: "new User()" }],
    ),
    counters: counters({ Chunk: "#1 (32B)", Owner: "User* u", State: "Allocated" }),
    lines: [0],
  },
  {
    title: "A C++ object carries a vtable pointer",
    text: "Inside chunk #1, offset 0 holds `vptr`, pointing to `User::vtable` so virtual calls like `u->greet()` know which machine code function to invoke at runtime.",
    scene: heapScene(
      [
        { text: "Hdr #1", tone: "base", height: 0.42 },
        { text: "vptr->User", tone: "done", height: 0.65 },
        { text: "name[24]", tone: "done", height: 0.42 },
        { text: "Free", tone: "muted", height: 0.25 },
      ],
      [
        { text: "u -> #1", tone: "done", height: 0.42 },
        { text: "vtable OK", tone: "done", height: 0.42 },
      ],
      [{ id: "p-vptr", slot: 1, text: "u->greet()" }],
    ),
    counters: counters({ "Offset 0": "User::vptr", Target: "User::greet", Valid: "Yes" }),
    lines: [0, 1],
  },
  {
    title: "free() releases chunk, pointer remains",
    text: "Calling `free(u)` puts chunk #1 back onto the allocator's freelist. Yet the program forgets to set `u = NULL`, leaving `u` as a dangling pointer.",
    callout: { kind: "watch-out", text: "free() tells the allocator the chunk is reusable; it does not erase old pointers still held by callers." },
    scene: heapScene(
      [
        { text: "Hdr #1", tone: "base", height: 0.42 },
        { text: "FREED #1", tone: "active", height: 0.42, pulse: true },
        { text: "name[24]", tone: "muted", height: 0.25 },
        { text: "Free", tone: "muted", height: 0.25 },
      ],
      [
        { text: "u -> #1!", tone: "active", height: 0.65, pulse: true },
        { text: "Freelist: #1", tone: "base", height: 0.42 },
      ],
      [{ id: "p-free", slot: 1, text: "Dangling!" }],
    ),
    counters: counters({ Chunk: "Freed", Pointer: "u != NULL", Bug: "Use-After-Free" }),
    lines: [2],
  },
  {
    title: "Heap grooming reclaims the freed slot",
    text: "Fast allocators (like glibc tcache) reuse the most recently freed same-sized chunk first. An attacker sends a 32-byte text input that allocates right into chunk #1.",
    scene: heapScene(
      [
        { text: "Hdr #1", tone: "base", height: 0.42 },
        { text: "Attacker", tone: "active", height: 0.65, pulse: true },
        { text: "32B input", tone: "active", height: 0.42 },
        { text: "Free", tone: "muted", height: 0.25 },
      ],
      [
        { text: "u -> #1!", tone: "active", height: 0.65 },
        { text: "buf -> #1", tone: "active", height: 0.65 },
      ],
      [{ id: "p-groom", slot: 1, text: "Reclaimed!" }],
    ),
    counters: counters({ Allocator: "LIFO tcache", Slot: "#1 Reused", Aliased: "u & buf" }),
    lines: [3],
  },
  {
    title: "Attacker writes fake vptr into chunk #1",
    text: "Because the allocator now treats chunk #1 as raw string data, the attacker writes a crafted address into offset 0—the exact bytes where `u->vptr` used to sit.",
    scene: heapScene(
      [
        { text: "Hdr #1", tone: "base", height: 0.42 },
        { text: "FAKE_VPTR", tone: "active", height: 0.65, pulse: true },
        { text: "payload..", tone: "active", height: 0.42 },
        { text: "Free", tone: "muted", height: 0.25 },
      ],
      [
        { text: "u -> #1!", tone: "active", height: 0.65 },
        { text: "buf[0]=evil", tone: "active", height: 0.65 },
      ],
      [{ id: "p-fake", slot: 1, text: "Fake vptr" }],
    ),
    counters: counters({ "Offset 0": "Fake vptr", TypeConfusion: "String as Obj" }),
    lines: [3, 4],
  },
  {
    title: "Dangling call triggers arbitrary jump",
    text: "Later, the app calls `u->greet()`. It dereferences the dangling pointer, reads the attacker's fake `vptr` from chunk #1, and jumps to attacker-chosen code.",
    scene: heapScene(
      [
        { text: "Hdr #1", tone: "muted", height: 0.25 },
        { text: "RIP Hijack", tone: "active", height: 0.65, pulse: true },
        { text: "payload..", tone: "active", height: 0.42 },
        { text: "Free", tone: "muted", height: 0.25 },
      ],
      [
        { text: "u->greet()", tone: "active", height: 0.65, pulse: true },
        { text: "Code Exec", tone: "active", height: 0.65 },
      ],
      [{ id: "p-exec", slot: 1, text: "Calls fake!" }],
    ),
    counters: counters({ Call: "u->greet()", Reads: "Fake vptr", Result: "Code exec" }),
    lines: [5],
  },
  {
    title: "Heap overflow corrupts adjacent chunk",
    text: "Even without freeing, overflowing a heap buffer in chunk #0 spills into chunk #1's size header or inline function pointers, corrupting neighboring objects or allocator metadata.",
    scene: heapScene(
      [
        { text: "buf[0]++", tone: "active", height: 0.65 },
        { text: "Hdr CORRUPT", tone: "active", height: 0.65, pulse: true },
        { text: "Obj #2", tone: "active", height: 0.42 },
        { text: "Free", tone: "muted", height: 0.25 },
      ],
      [
        { text: "Overflow", tone: "active", height: 0.65 },
        { text: "Adj smashed", tone: "active", height: 0.65 },
      ],
      [{ id: "p-ovf", slot: 1, text: "Spillover!" }],
    ),
    counters: counters({ Bug: "Heap overflow", Target: "Next chunk", Defense: "Bounds + Cookies" }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Nulling pointers after `free()`, RAII smart pointers, Rust ownership, and hardened quarantine allocators prevent freed heap slots from being reclaimed and dereferenced as live objects.",
    callout: { kind: "idea", text: "Test C/C++ builds in CI with AddressSanitizer (-fsanitize=address) to catch UAF and heap overflows immediately." },
    scene: heapScene(
      [
        { text: "Hdr #1", tone: "done", height: 0.42 },
        { text: "Quarantine", tone: "done", height: 0.55 },
        { text: "Session", tone: "done", height: 0.42 },
        { text: "Free", tone: "muted", height: 0.25 },
      ],
      [
        { text: "u = NULL", tone: "done", height: 0.42 },
        { text: "ASan Active", tone: "done", height: 0.42 },
      ],
      [{ id: "p-safe", slot: 1, text: "Protected" }],
    ),
    counters: counters({ Pointer: "Nulled / Owned", Allocator: "Quarantined", Sanitizer: "ASan" }),
  },
];

export const build: BuildSteps = (values) => {
  const nullAfter = values.nullAfterFree.trim().toLowerCase();
  const size = values.payloadSize.trim();
  if (!nullAfter || !size) return { error: "Provide nullAfterFree (yes or no) and payloadSize (32 or 64)." };
  if (nullAfter !== "yes" && nullAfter !== "no") return { error: "nullAfterFree must be 'yes' or 'no'." };
  if (size !== "32" && size !== "64") return { error: "payloadSize must be '32' or '64'." };

  const reclaimed = size === "32";
  const hijacked = nullAfter === "no" && reclaimed;

  return {
    steps: [
      {
        title: "1. Free 32B User object",
        text: `free(u) returns chunk #1 (32B) to tcache. ${nullAfter === "yes" ? "Code immediately sets u = NULL." : "Pointer u is left dangling."}`,
        scene: heapScene(
          [
            { text: "Hdr #1", tone: "base", height: 0.42 },
            { text: "FREED 32B", tone: nullAfter === "yes" ? "done" : "active", height: 0.42 },
            { text: "Free 64B", tone: "muted", height: 0.25 },
            { text: "Free", tone: "muted", height: 0.25 },
          ],
          [
            { text: nullAfter === "yes" ? "u = NULL" : "u -> #1!", tone: nullAfter === "yes" ? "done" : "active", height: 0.55 },
          ],
          [{ id: "b-f", slot: 1, text: nullAfter === "yes" ? "Cleared" : "Dangling" }],
        ),
        counters: counters({ Chunk: "Freed (32B)", "u = NULL": nullAfter }),
        lines: [2],
      },
      {
        title: hijacked
          ? "2. 32B malloc reclaims slot -> UAF hijack!"
          : nullAfter === "yes"
            ? "2. u == NULL stops dangling call"
            : "2. 64B alloc misses 32B bin (no hijack)",
        text: hijacked
          ? "A 32B string reclaims chunk #1 and overwrites vptr. Calling u->greet() jumps to the fake vptr."
          : nullAfter === "yes"
            ? "Because u was set to NULL, the guard skips or traps safely instead of dereferencing reclaimed heap bytes."
            : "The 64B request lands in a different size bin, leaving chunk #1 un-reclaimed for this attempt.",
        scene: heapScene(
          [
            { text: "Hdr #1", tone: "base", height: 0.42 },
            { text: reclaimed ? "Attacker32" : "FREED 32B", tone: hijacked ? "active" : "done", height: 0.65 },
            { text: reclaimed ? "Free 64B" : "Attacker64", tone: reclaimed ? "muted" : "base", height: 0.42 },
            { text: "Free", tone: "muted", height: 0.25 },
          ],
          [
            { text: nullAfter === "yes" ? "u == NULL" : hijacked ? "HIJACKED!" : "Missed bin", tone: hijacked ? "active" : "done", height: 0.55 },
          ],
          [{ id: "b-2", slot: reclaimed ? 1 : 2, text: hijacked ? "Fake vptr!" : "No UAF" }],
        ),
        counters: counters({ Payload: `${size}B`, Reclaimed: reclaimed ? "Yes" : "No", Hijacked: hijacked ? "Yes" : "No" }),
        lines: hijacked ? [3, 4, 5] : [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "heap-overflow-and-use-after-free",
  title: "Use-After-Free & Heap Corruption",
  seoTitle: "Use-After-Free & Heap Overflow Explained",
  description:
    "See how dangling pointers let attackers reclaim freed heap chunks, overwrite C++ vtable pointers, and hijack execution.",
  intro:
    "A Use-After-Free (UAF) bug happens when a program keeps using a pointer after calling free() on its heap memory. Because fast allocators immediately recycle freed chunks for new user data, an attacker can overwrite an object's vtable pointer and hijack the next virtual method call.",
  code: [
    "User *u = new User(); // heap chunk #1 (32B)",
    "// u[0] holds vptr -> User::vtable",
    "free(u); // chunk freed, u still points to #1!",
    "char *buf = malloc(32); // reclaims chunk #1",
    "memcpy(buf, fake_vptr, 32); // clobbers vptr",
    "u->greet(); // dereferences fake vptr -> hijack!",
    "// Heap overflow: memcpy(c0, data, too_long)",
  ],
  steps,
  input: [
    { name: "nullAfterFree", label: "Null ptr after free: yes or no", value: "no" },
    { name: "payloadSize", label: "Attacker alloc bytes: 32 or 64", value: "32" },
  ],
  questions: [
    {
      after: "Heap grooming reclaims the freed slot",
      ask: "Why does a 32-byte attacker allocation often land inside the exact chunk just freed by `free(u)`?",
      options: [
        "Allocators group chunks by size and reuse recently freed bins (LIFO) for cache speed",
        "The operating system always zeroes and maps freed chunks to address 0",
        "Heap chunks grow downward from the stack pointer",
      ],
      answer: 0,
      why: "Per-thread caches like glibc tcache hand out the most recently freed same-sized chunk first.",
    },
    {
      after: "Dangling call triggers arbitrary jump",
      ask: "Which compiler/runtime tool catches Use-After-Free bugs immediately during testing?",
      options: [
        "AddressSanitizer (ASan) with shadow memory and quarantine",
        "Disabling HTTPS on the server",
        "Replacing malloc with strcpy",
      ],
      answer: 0,
      why: "ASan poisons freed chunks in shadow memory and traps immediately if any dangling pointer reads or writes them.",
    },
  ],
  notes: [
    {
      title: "Why UAF dominates browser and kernel CVEs",
      paragraphs: [
        "Modern browsers, PDF readers, and OS kernels manage millions of polymorphic C++ or C struct objects with complex lifetimes. Missing a single reference count or callback cleanup leaves a dangling pointer that attackers groom with controlled allocations.",
      ],
    },
    {
      title: "Mitigations in modern languages and allocators",
      list: [
        "Ownership & borrow checking (Rust) prevent dangling references at compile time.",
        "Smart pointers (`std::unique_ptr`, `std::shared_ptr`) and zeroing raw pointers after `free()` eliminate most manual lifetime bugs.",
        "Hardened allocators (PartitionAlloc MiraclePtr, Scudo, jemalloc quarantine) delay reuse or zero/guard pointers.",
      ],
    },
    {
      title: "Heap overflow vs Use-After-Free",
      paragraphs: [
        "A heap overflow writes out-of-bounds from an adjacent chunk into a neighbor's header or fields. A Use-After-Free keeps an old reference to a freed chunk that gets reallocated with attacker data.",
      ],
    },
  ],
  keywords: [
    "use after free",
    "heap corruption",
    "dangling pointer",
    "vtable hijack",
    "heap overflow",
    "addresssanitizer",
    "heap grooming",
  ],
  related: [
    { path: "/security/stack-buffer-overflow", why: "Compare heap lifetime bugs with contiguous stack frame overwrites." },
    { path: "/security/aslr-dep-and-stack-canaries", why: "See how ASLR and NX complicate turning UAF into code execution." },
    { path: "/security/return-oriented-programming", why: "Learn how fake vtables often pivot into ROP gadget chains." },
  ],
};
