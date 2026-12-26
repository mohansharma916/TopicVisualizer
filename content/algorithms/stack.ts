import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters } from "../kit";

const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
type Open = { bracket: string; position: number };
type Event = { position: number; kind: "push" | "pop" | "mismatch" | "nothing-open"; stack: Open[]; removed?: Open };

/** The real algorithm: do the brackets match? It records what happens for each one. */
export function check(text: string): { events: Event[]; ok: boolean; left: Open[] } {
  const events: Event[] = [];
  const stack: Open[] = [];
  for (const [position, bracket] of [...text].entries()) {
    if (bracket in pairs) {
      stack.push({ bracket, position });
      events.push({ position, kind: "push", stack: [...stack] });
      continue;
    }
    const top = stack.at(-1);
    if (!top || pairs[top.bracket] !== bracket) {
      events.push({ position, kind: top ? "mismatch" : "nothing-open", stack: [...stack] });
      return { events, ok: false, left: stack };
    }
    stack.pop();
    events.push({ position, kind: "pop", stack: [...stack], removed: top });
  }
  return { events, ok: stack.length === 0, left: stack };
}

const LAYER = 0.68;
type Layer = { id: string; text: string };

/** A pile of blocks. Only the top one can be read, so the others have their names beside them. */
function pile(layers: Layer[], tone: Tone = "base", topTone: Tone = "active"): Entity[] {
  return [
    { kind: "platform", id: "base", at: [-0.3, -0.3], size: [2, 2] },
    ...layers.flatMap(({ id, text }, i): Entity[] => {
      const isTop = i === layers.length - 1;
      return [
        { kind: "block", id, at: [0, 0, i * LAYER], size: [1.4, 1.4, LAYER - 0.05], tone: isTop ? topTone : tone },
        { kind: "label", id: `${id}-name`, at: [2.3, -0.9, i * LAYER], text },
      ];
    }),
    ...(layers.length > 0 ? [{ kind: "pointer", id: "top", at: [0.7, 0.7, layers.length * LAYER], text: "top" } satisfies Entity] : []),
  ];
}

const history = (names: string[], topTone?: Tone): Scene => ({
  entities: [
    ...pile(names.map((text) => ({ id: text.replaceAll(" ", "-"), text })), "base", topTone),
    // Keeps the camera still while the pile grows.
    { kind: "label", id: "caption", at: [2.9, 2.9], text: "changes you made" },
    { kind: "label", id: "space", at: [0.7, 0.7, 3.8], text: "" },
  ],
});

const X = 1.3;

function brackets(text: string, position: number | null, stack: Open[], tone: Tone = "active", matched: number[] = []): Scene {
  return {
    entities: [
      ...pile(stack.map(({ bracket, position: at }) => ({ id: `open${at}`, text: bracket }))),
      { kind: "label", id: "space", at: [0.7, 0.7, 3.8], text: "" },
      ...[...text].map((bracket, i): Entity => {
        const isHere = i === position;
        return {
          kind: "block",
          id: `char${i}`,
          at: [i * X - 2.4, 3.4],
          size: [1, 1, isHere ? 0.9 : 0.4],
          tone: isHere ? tone : matched.includes(i) ? "done" : "base",
          text: bracket,
        };
      }),
    ],
  };
}

function record(text: string): Step[] {
  const matched: number[] = [];
  return check(text).events.map(({ position, kind, stack, removed }): Step => {
    const bracket = text[position];
    if (removed) matched.push(removed.position, position);
    const base = {
      scene: brackets(text, position, stack, kind === "pop" ? "done" : "active", [...matched]),
      counters: counters({ "Still open": stack.length }),
    };
    switch (kind) {
      case "push":
        return { ...base, title: `${position + 1}. ${bracket} opens, so push it`, text: `${bracket} is waiting for its partner ${pairs[bracket]}. It goes on top of the stack.`, lines: [1] };
      case "pop":
        return {
          ...base,
          title: `${position + 1}. ${bracket} closes the top one`,
          text: `The top of the stack is ${removed!.bracket}, and ${bracket} is its partner. They match, so pop it. ${stack.length === 0 ? "The stack is empty now." : `Now ${stack.at(-1)!.bracket} is on top again.`}`,
          lines: [3],
        };
      case "mismatch":
        return {
          ...base,
          title: `${position + 1}. ${bracket} does not match`,
          text: `The top of the stack is ${stack.at(-1)!.bracket}, which waits for ${pairs[stack.at(-1)!.bracket]}. ${bracket} came instead, so the brackets are wrong. There is no need to look further.`,
          lines: [2],
        };
      case "nothing-open":
        return { ...base, title: `${position + 1}. ${bracket} has nothing to close`, text: `The stack is empty, so no bracket is waiting for ${bracket}. The brackets are wrong.`, lines: [2] };
    }
  });
}

const EXAMPLE = "([])";

const steps: Step[] = [
  {
    title: "Undo the last thing",
    text: "You write a note, make a word bold, then delete a line. Oops. You press undo. The line must come back first, because it was the last change. How does the program know the order?",
    scene: history([]),
  },
  {
    title: "Put each change on top",
    text: "The program keeps a pile, called a stack. The first change goes at the bottom. Adding something to a stack is called a push.",
    scene: history(["write"]),
    counters: counters({ "On the stack": 1 }),
  },
  {
    title: "The newest is always on top",
    text: "Two more changes, two more pushes. The order of the pile is the order in which things happened, with the latest at the top.",
    scene: history(["write", "bold", "delete"]),
    counters: counters({ "On the stack": 3 }),
  },
  {
    title: "Undo takes from the top",
    text: "Press undo. The program takes the top change, delete, and reverses it. This is called a pop. Press again, and bold is next.",
    callout: { kind: "idea", text: "Last in, first out. You only ever touch the top, so push and pop are both O(1)." },
    scene: history(["write", "bold"]),
    counters: counters({ "On the stack": 2 }),
  },
  {
    title: "Do these brackets match?",
    text: `Code editors check this all the time: ${EXAMPLE}. Each bracket that closes must match the latest one still open. “The latest one” is exactly what the top of a stack gives you.`,
    scene: brackets(EXAMPLE, null, []),
    counters: counters({ "Still open": 0 }),
    lines: [0],
  },
  ...record(EXAMPLE),
  {
    title: "Counting is not enough",
    text: "In ([)] there are two of each kind, and all of them are closed. But ) arrives while [ is still open. Counting misses this. The stack sees it, because it remembers the order.",
    callout: { kind: "watch-out", text: "At the end, check that the stack is empty. In (( nothing is wrong until then." },
    scene: brackets("([)]", 2, check("([)]").left),
    counters: counters({ "Still open": 2 }),
    lines: [2, 4],
  },
  {
    title: "The whole idea",
    text: "Push puts something on top. Pop takes the top one off. The last thing in is the first thing out, so a stack always knows what you were in the middle of.",
    scene: history(["write", "bold", "delete"]),
  },
];

const MAX = 8;

export const build: BuildSteps = (values) => {
  const text = values.brackets.replace(/\s/g, "");
  if (text.length < 1 || text.length > MAX) return { error: `Enter between 1 and ${MAX} brackets. You entered ${text.length}.` };
  const wrong = [...text].find((c) => !"()[]{}".includes(c));
  if (wrong) return { error: `"${wrong}" can't be used. Use only ( ) [ ] { and }.` };
  const { ok, left, events } = check(text);
  const failed = events.at(-1)!.kind === "mismatch" || events.at(-1)!.kind === "nothing-open";
  return {
    steps: [
      { title: `Does ${text} match?`, text: "Read the brackets from left to right. Push each one that opens, and compare each one that closes with the top.", scene: brackets(text, null, []), lines: [0] },
      ...record(text),
      {
        title: ok ? "Yes, they all match" : "No, they do not match",
        text: ok
          ? "Every bracket found its partner, and nothing is left on the stack."
          : failed
            ? "The first bracket that does not fit settles it."
            : `The text is over, but ${count(left.length, "bracket")} ${left.length === 1 ? "is" : "are"} still open: ${left.map(({ bracket }) => bracket).join(" ")}.`,
        scene: brackets(text, null, left, "active", ok ? [...text].map((_, i) => i) : []),
        counters: counters({ "Still open": left.length }),
        lines: failed ? [2] : [4],
      },
    ],
  };
};

export const python = `def brackets_match(text):
    partner = {"(": ")", "[": "]", "{": "}"}
    stack = []
    for character in text:
        if character in partner:
            stack.append(character)
        elif character in partner.values():
            if not stack or partner[stack.pop()] != character:
                return False
    return not stack`;

export const javascript = `function bracketsMatch(text) {
  const partner = { "(": ")", "[": "]", "{": "}" };
  const stack = [];
  for (const character of text) {
    if (character in partner) {
      stack.push(character);
    } else if (")]}".includes(character)) {
      if (partner[stack.pop()] !== character) return false;
    }
  }
  return stack.length === 0;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "stack",
  title: "Stack",
  seoTitle: "Stack Data Structure Visualization: Push and Pop",
  description:
    "See how a stack works: push on top, pop from the top. Watch it power undo and check matching brackets, then try your own brackets.",
  intro:
    "A stack is a pile where you can only add to the top and take from the top. The last thing in is the first thing out, which is what undo, matching brackets and function calls all need.",
  code: [
    "for each character:",
    "  if it opens: push it",
    "  else if the top is no match: return no",
    "  else: pop the top",
    "return yes if the stack is empty",
  ],
  steps,
  input: [{ name: "brackets", label: `Brackets, up to ${MAX}`, value: "{[]()}" }],
  questions: [
    {
      after: "The newest is always on top",
      ask: "You press undo. Which change is undone first?",
      options: ["The first one", "The latest one", "You can choose"],
      answer: 1,
      why: "The latest change lies on top, and you can only take from the top.",
    },
    {
      after: "2. [ opens, so push it",
      ask: "Now ] arrives. What must be on top of the stack?",
      options: ["(", "Nothing", "["],
      answer: 2,
      why: "A bracket that closes must match the latest one still open.",
    },
  ],
  notes: [
    {
      title: "Matching brackets in code",
      paragraphs: ["A Python list and a JavaScript array both work as a stack. Use append or push to add, and pop to take. Other characters in the text are ignored."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Where stacks are used",
      list: [
        "Undo in editors, and the Back button in a browser.",
        "Function calls. When a function calls another, the computer pushes its place on the call stack, and pops it when the other returns.",
        "Depth-first search, which goes back to the latest place with something left to explore.",
        "Reading formulas and code, where the innermost part must be finished first.",
      ],
    },
    {
      title: "How fast is it?",
      list: ["Push, pop and looking at the top: O(1).", "Finding something further down: O(n), and a sign that a stack is the wrong choice."],
    },
    {
      title: "Common mistakes",
      list: [
        "Popping an empty stack. Check first.",
        "Forgetting to look at what is left at the end.",
        "Taking from the bottom. If you need the oldest thing first, use a queue.",
      ],
    },
  ],
  keywords: ["push", "pop", "lifo", "last in first out", "valid parentheses", "brackets", "undo", "call stack"],
  related: [
    { path: "/algorithms/queue", why: "The opposite rule: first in, first out." },
    { path: "/algorithms/recursion", why: "The computer keeps its unfinished calls on a stack." },
  ],
};
