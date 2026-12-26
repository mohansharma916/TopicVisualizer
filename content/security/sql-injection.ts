import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters } from "../kit";
import { table, wordRow } from "../security";

export const users = [
  { id: "ann", name: "Ann", phone: "555-0142" },
  { id: "ben", name: "Ben", phone: "555-0117" },
  { id: "eve", name: "Eve", phone: "555-0163" },
];

type Token = { text: string; /** Comes from the visitor and not from the program. */ typed: boolean };

/** The condition the careless program builds: name = '…' with the visitor's text in between. */
export const glue = (typed: string) => `name = '${typed}'`;

/** Cuts the condition into the pieces a database sees, and remembers who wrote each. */
export function tokensOf(typed: string): Token[] {
  const query = glue(typed);
  const [from, to] = ["name = '".length, query.length - 1];
  return [...query.matchAll(/'(?:[^']|'')*'|--.*|\w+|\S/g)].map(({ 0: text, index }) => {
    const own = [...text].filter((letter, i) => index + i >= from && index + i < to && letter !== "'");
    const wholly = index >= from && index + text.length <= to;
    return { text, typed: own.length > 0 || wholly };
  });
}

/** Runs the condition: the users it finds, or null if a database would report an error. Knows only =, AND, OR, quotes and comments. */
export function find(typed: string) {
  const words = tokensOf(typed).map(({ text }) => text).filter((text) => !text.startsWith("--"));
  const isValue = (text = "") => /^('.*'|\d+|name)$/i.test(text);
  const valueOf = (text: string, name: string) => (/^name$/i.test(text) ? name : text.startsWith("'") ? text.slice(1, -1).replaceAll("''", "'") : Number(text));
  // Every fourth piece joins two comparisons of three pieces each.
  const isSound = words.length % 4 === 3 && words.every((text, i) => (i % 4 === 3 ? /^(and|or)$/i.test(text) : i % 4 === 1 ? text === "=" : isValue(text)));
  if (!isSound) return null;
  return users.filter(({ name }) => {
    let [any, all] = [false, true]; // AND binds more tightly than OR
    for (let i = 0; i < words.length; i += 4) {
      if (i > 0 && /^or$/i.test(words[i - 1])) [any, all] = [any || all, true];
      all &&= valueOf(words[i], name) === valueOf(words[i + 2], name);
    }
    return any || all;
  });
}

type Picture = { query: { text: string; tone?: Tone }[]; found?: { id: string }[]; tone?: Tone; value?: string; hideTable?: boolean };

function draw({ query, found = [], tone = "done", value, hideTable }: Picture): Scene {
  const isFound = (id: string) => found.some((user) => user.id === id);
  const entities: Entity[] = [
    { kind: "label", id: "query-name", at: [-1.4, 0.4], text: "question" },
    ...wordRow("q", [0, 0], query, undefined, 0.6),
  ];
  if (value !== undefined) {
    entities.push({ kind: "label", id: "value-name", at: [-1.4, 2.6], text: "value" }, ...wordRow("v", [0, 2.2], [{ text: value, tone: "active" }], undefined, 0.6));
  }
  if (!hideTable) {
    entities.push(
      { kind: "label", id: "table-name", at: [-1.4, 6], text: "users" },
      ...table("user", [0, 4.4], users.map(({ id, name, phone }) => ({ id, cells: [name, phone], tone: isFound(id) ? tone : "muted" }))),
    );
  }
  return { entities };
}

const SELECT = "SELECT … WHERE";
const glued = (typed: string) => [{ text: SELECT }, ...tokensOf(typed).map(({ text, typed }) => ({ text, tone: typed ? ("active" as const) : undefined }))];
const separate = [{ text: SELECT }, { text: "name" }, { text: "=" }, { text: "?" }];
const rows = (found: { id: string }[] | null) => (found ? `${found.length} of ${users.length}` : "error");

const HONEST = "Ann";
const QUOTE = "Ann'";
const ATTACK = "' OR '1'='1";
const typedIs = (typed: string) => counters({ Typed: typed, "Users found": rows(find(typed)) });

const steps: Step[] = [
  {
    title: "A search box with a hole",
    text: "A shop has a page where you type your name and see your phone number. Behind it, the program asks a database. What if somebody types something that is not a name?",
    scene: draw({ query: [{ text: SELECT }, { text: "name" }, { text: "=" }, { text: "…" }] }),
  },
  {
    title: "The program glues text together",
    text: "It writes the beginning of a question, puts in what you typed, and closes the quote. Yellow comes from the program, red from the visitor. The database finds Ann.",
    scene: draw({ query: glued(HONEST), found: find(HONEST)! }),
    counters: typedIs(HONEST),
    lines: [0, 1],
  },
  {
    title: "One quote too many",
    text: "Now somebody types Ann' with a quote at the end. For the database, that quote ends the name. Another one is left over, and it answers with an error. The visitor has just learned that there is a hole.",
    scene: draw({ query: glued(QUOTE) }),
    counters: typedIs(QUOTE),
    lines: [1],
  },
  {
    title: "The text becomes a command",
    text: "The next visitor types ' OR '1'='1. The first quote closes an empty name. Everything after it is no longer a value. It is part of the question: or if 1 equals 1.",
    callout: { kind: "watch-out", text: "The database cannot know who wrote which part. To it, all of it is one question." },
    scene: draw({ query: glued(ATTACK) }),
    counters: counters({ Typed: ATTACK }),
    lines: [1],
  },
  {
    title: "And 1 always equals 1",
    text: "So the condition is true for every user, and the page shows all of them. On other pages the same trick lets people in without a password, or changes and deletes data.",
    scene: draw({ query: glued(ATTACK), found: find(ATTACK)!, tone: "active" }),
    counters: typedIs(ATTACK),
    lines: [1, 2],
  },
  {
    title: "Just forbid quotes?",
    text: "Then Mr O'Neil cannot use the shop. And numbers need no quotes at all, so the attack works without them. Lists of forbidden words always miss something. The mistake is somewhere else.",
    callout: { kind: "idea", text: "The mistake: commands and values travel as one piece of text." },
    scene: draw({ query: glued("O'Neil") }),
    counters: typedIs("O'Neil"),
  },
  {
    title: "Send them separately",
    text: "The program sends the question with a gap in it, written as a question mark. The value goes along on its own. The database reads the question first, and only then looks at the value.",
    callout: { kind: "idea", text: "This is called a parameterised query, or a prepared statement." },
    scene: draw({ query: separate, value: HONEST, found: users.filter(({ name }) => name === HONEST) }),
    counters: counters({ Typed: HONEST, "Users found": `1 of ${users.length}` }),
    lines: [3, 4],
  },
  {
    title: "The same attack, and nothing happens",
    text: "Now ' OR '1'='1 is only a strange name. The database looks for a user who is really called that, and finds nobody. It does not matter which characters somebody types.",
    scene: draw({ query: separate, value: ATTACK }),
    counters: counters({ Typed: ATTACK, "Users found": `0 of ${users.length}` }),
    lines: [3, 4],
  },
  {
    title: "Build a second wall",
    text: "Somebody will forget it once. So give the program a database account that may do only what it needs: read this table, and not delete others. And never show database errors to visitors.",
    callout: { kind: "cost", text: "More accounts mean more to look after. It is worth it on the bad day." },
    scene: draw({ query: separate, value: HONEST, found: users.filter(({ name }) => name === HONEST) }),
  },
  {
    title: "The whole idea",
    text: "Never build a command out of text that somebody else typed. Send the command and the values separately. Then a value stays a value, whatever is in it.",
    scene: draw({ query: separate, value: ATTACK }),
  },
];

/** The learner's own text, against the careless program and the careful one. */
export const build: BuildSteps = ({ typed }) => {
  if (typed.trim() === "") return { error: "Type something, for example Ben, or ' OR '1'='1" };
  if (typed.length > 30) return { error: `Use at most 30 characters. You typed ${typed.length}.` };
  const outside = tokensOf(typed).filter(({ text }) => !/^('.*'|--.*)$/.test(text));
  if (!outside.every(({ text }) => /^(\d+|name|and|or|=|')$/i.test(text)))
    return { error: "This small database only knows quotes, =, AND, OR, name, numbers and --. Try one of those." };

  const found = find(typed);
  const exact = users.filter(({ name }) => name === typed);
  const isSame = found !== null && found.length === exact.length;
  return {
    steps: [
      {
        title: "The careless program",
        text: "It puts your text between its quotes. Red is what came from you. Every red block outside the name is a command that you have added.",
        scene: draw({ query: glued(typed) }),
        counters: counters({ Typed: typed }),
        lines: [0, 1],
      },
      {
        title: found ? `It finds ${count(found.length, "user")}` : "The database reports an error",
        text: found
          ? isSame
            ? "That is just what the program wanted. This text does no harm."
            : "The program meant to find only a user with exactly this name. Your text has changed the question."
          : "The question makes no sense any more. An attacker now knows that the text reaches the database, and tries again.",
        scene: draw({ query: glued(typed), found: found ?? [], tone: isSame ? "done" : "active" }),
        counters: typedIs(typed),
        lines: [2],
      },
      {
        title: "The careful program",
        text: `Your text travels on its own. The database looks for exactly this name, and finds ${count(exact.length, "user")}.`,
        scene: draw({ query: separate, value: typed, found: exact }),
        counters: counters({ Typed: typed, "Users found": `${exact.length} of ${users.length}` }),
        lines: [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "sql-injection",
  title: "SQL Injection",
  seoTitle: "SQL Injection Explained, and How to Prevent It",
  description:
    "Watch typed text turn into a database command, try it on a small safe example, and see why parameterised queries stop it for good.",
  intro:
    "SQL injection happens when a program builds a database command out of text that a visitor typed. The text can then change the command. Sending the command and the values separately prevents it completely.",
  code: [
    'q = "SELECT … WHERE name = \'" + typed + "\'"',
    "careless: database.run(q)",
    "show every user it finds",
    'q = "SELECT … WHERE name = ?"',
    "careful: database.run(q, [typed])",
  ],
  steps,
  input: [{ name: "typed", label: "What the visitor types", value: "x' OR name = 'Ben" }],
  questions: [
    {
      after: "The text becomes a command",
      ask: "The question is now: is the name empty, or does 1 equal 1? Which users match?",
      options: ["None", "Only Ann", "All of them"],
      answer: 2,
      why: "1 equals 1 for every row, so it does not matter what the name is.",
    },
    {
      after: "Send them separately",
      ask: "Somebody types the same attack into the careful program. What does the database look for?",
      options: ["A user with that strange name", "All users", "Nothing, it reports an error"],
      answer: 0,
      why: "The question was fixed before the text arrived, so the text can only be a value.",
    },
  ],
  notes: [
    {
      title: "Wrong and right in code",
      paragraphs: ["The two lines look alike. The first glues text, the second sends the value separately. Every database library has a way to do this."],
      code: [
        {
          language: "Python",
          source: `# Wrong: the text becomes part of the command
db.execute(f"SELECT phone FROM users WHERE name = '{typed}'")

# Right: the value travels on its own
db.execute("SELECT phone FROM users WHERE name = ?", (typed,))`,
        },
        {
          language: "JavaScript",
          source: `// Wrong
db.query(\`SELECT phone FROM users WHERE name = '\${typed}'\`);

// Right (node-postgres)
db.query("SELECT phone FROM users WHERE name = $1", [typed]);`,
        },
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Checking the text only in the browser. An attacker does not use your page, and sends whatever they like.",
        "Trusting text because it comes from your own database. A visitor may have put it there last week.",
        "Names of tables or columns cannot be a value. Choose them from a fixed list.",
        "Using a library that writes the SQL, and then adding a piece of glued text by hand.",
      ],
    },
    {
      title: "The same mistake elsewhere",
      paragraphs: [
        "Whenever a value is glued into a command, it can become a command: in a web page (cross-site scripting), in a command line, or in a text for a language model (prompt injection). For the last one there is no complete solution yet.",
      ],
    },
    {
      title: "Only test what is yours",
      paragraphs: ["Trying this on somebody else's site without permission is a crime in most countries. Practise on your own program, or on sites made for it."],
    },
  ],
  keywords: ["sqli", "injection", "prepared statement", "parameterized query", "parameterised query", "database", "owasp", "web security"],
  related: [
    { path: "/security/cross-site-scripting", why: "The same mistake, but in the page and not in the database." },
    { path: "/system-design/replication", why: "What a database does with the changes it accepts." },
  ],
};
