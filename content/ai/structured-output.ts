import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { table, wordRow } from "../security";

type Kind = "{" | "item" | "text" | "," | "count" | "number" | "}";
/** The form of an order, one place after another. */
const form: Kind[] = ["{", "item", "text", ",", "count", "number", "}"];

/** Whether a token may stand at this place. This is what the program checks, not the LLM. */
export function fits(kind: Kind, token: string): boolean {
  if (kind === "text") return /^"[^"]*"$/.test(token);
  if (kind === "number") return /^\d+$/.test(token);
  if (kind === "item" || kind === "count") return token === `"${kind}":`;
  return token === kind;
}

/** What our pretend LLM would like to write at each place, with its chances in percent. */
const wishes: [string, number][][] = [
  [["Sure!", 60], ["{", 30], ["Here", 10]],
  [['"item":', 70], ['"product":', 20], ['"count":', 10]],
  [['"bike"', 80], ['"bicycle"', 15], ["bike", 5]],
  [[",", 90], ["}", 10]],
  [['"count":', 75], ['"number":', 25]],
  [["two", 55], ["2", 40], ["a pair", 5]],
  [["}", 85], [",", 15]],
];

/** Cross out what does not fit, and share the chances among the rest. */
export function allow(place: number) {
  const left = wishes[place].filter(([token]) => fits(form[place], token));
  const sum = left.reduce((all, [, chance]) => all + chance, 0);
  return wishes[place].map(([token, chance]) => ({ token, chance, now: fits(form[place], token) ? Math.round((100 * chance) / sum) : 0 }));
}
/** The likeliest token that fits, at each place. */
export const written = form.map((_, place) => allow(place).reduce((a, b) => (b.now > a.now ? b : a)).token);

/** What is wrong with a reply, or nothing. */
export function problem(reply: string): string | undefined {
  let data: unknown;
  try {
    data = JSON.parse(reply);
  } catch {
    return "it is not JSON";
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return "it is not an object with fields";
  const { item, count, ...more } = data as Record<string, unknown>;
  if (typeof item !== "string") return "“item” must be a text in quotes";
  if (!Number.isInteger(count)) return "“count” must be a whole number";
  const extra = Object.keys(more)[0];
  return extra === undefined ? undefined : "it has a field that nobody asked for";
}

type Row = { cells: string[]; tone?: Tone; tones?: (Tone | undefined)[] };
const rowsOf = (rows: Row[]) => table("row", [0, 0], rows.map((row, i) => ({ id: String(i), ...row })));
/** What was written so far, in front of the tokens to choose from. */
const choosing = (place: number, crossed: boolean): Scene => ({
  entities: [
    ...table("choice", [0, 0], allow(place).map(({ token, chance, now }) => ({ id: token, cells: [token, `${crossed ? now : chance}%`], tone: !crossed ? "base" : now === 0 ? "muted" : token === written[place] ? "done" : "base" }))),
    ...wordRow("out", [-2, 6.4], [...written.slice(0, place).map((text) => ({ text, tone: "done" as const })), { text: "?", tone: "active" as const }]),
  ],
});
const all: Scene = { entities: wordRow("out", [0, 0], written.map((text) => ({ text, tone: "done" }))) };
const shape: Row[] = [{ cells: ["field", "kind"], tone: "muted" }, { cells: ["item", "text"] }, { cells: ["count", "whole number"] }];
const MAIL = "Two bikes, please!";

const steps: Step[] = [
  {
    title: "A program can't read a nice sentence",
    text: `A customer writes: “${MAIL}” Your program needs two things from it: which item, and how many. The LLM answers: “Sure! They would like two bikes.” Lovely for people, useless for a program.`,
    scene: { entities: rowsOf([{ cells: ["mail", MAIL] }, { cells: ["LLM", "Sure! They would like …"], tone: "active" }, { cells: ["program", "error"], tone: "active" }]) },
  },
  {
    title: "Say which form you need",
    text: "Describe the answer as a form: a field “item” with a text, and a field “count” with a whole number. Such a description is called a schema. JSON is the usual way to write the filled-in form, because every language can read it.",
    scene: { entities: rowsOf(shape) },
    lines: [0],
  },
  {
    title: "Asking for it is not enough",
    text: "“Answer only with JSON!” works most of the time. But now and then there is a “Sure!” in front, a comma is missing, or it says “two” instead of 2. With a thousand mails a day, that breaks something every day.",
    scene: { entities: rowsOf([{ cells: ['{"item": "bike", "count": 2}', "fine"], tone: "done" }, { cells: ['Sure! {"item": "bike" …', "error"], tone: "active" }, { cells: ['{"item": "bike", "count": two}', "error"], tone: "active" }]) },
  },
  {
    title: "Look at how it chooses",
    text: "An LLM writes token by token, and each possible one has a chance. For the first place, ours would like to write “Sure!” with 60%. A form has to begin with a curly bracket, though. That has only 30%.",
    scene: choosing(0, false),
    lines: [1, 2],
  },
  {
    title: "Cross out what doesn't fit",
    text: "Here is the trick. Before the dice are rolled, a program looks at the form and crosses out each token that can't stand here. Only the bracket is left, so it now has 100%. The LLM can't write “Sure!” any more.",
    callout: { kind: "idea", text: "It is not asked to keep to the form. It has no other way." },
    scene: choosing(0, true),
    lines: [2, 3, 4],
  },
  {
    title: "The same at every place",
    text: "After each token, the form says what may follow. Here a whole number is due. “two” had the best chance, but it is not a number, so it is crossed out, and 2 is written. The right meaning, in the right form.",
    scene: choosing(5, true),
    counters: counters({ Place: `6 of ${form.length}` }),
    lines: [1, 2, 3, 4],
  },
  {
    title: "Your program can read it",
    text: "The result always fits the form, so your program can rely on item and count being there. Most providers offer this under the name structured output. You send your schema along, and they do the crossing out.",
    scene: all,
    lines: [5],
  },
  {
    title: "The form is right. Is the content?",
    text: "“Two bikes” and the LLM writes 20? That is a whole number, so the form is fine, and the order is wrong. A form can't know what the customer meant. Check values where a mistake would cost you something.",
    callout: { kind: "watch-out", text: "Some rules, such as “at most 10”, are often not enforced. Check them in your own code." },
    scene: { entities: rowsOf([{ cells: ["mail", MAIL] }, { cells: ["item", '"bike"'], tones: [undefined, "done"] }, { cells: ["count", "20"], tones: [undefined, "active"] }]) },
    lines: [6],
  },
  {
    title: "Leave room for “not there”",
    text: "The next mail says: “Do you have bikes?” Nobody ordered anything, but the form wants a number. So the LLM must write one, and makes it up. Allow an empty value, null, for each field that can be missing.",
    scene: { entities: rowsOf([{ cells: ["mail", "Do you have bikes?"] }, { cells: ["item", '"bike"'], tones: [undefined, "done"] }, { cells: ["count", "null"], tones: [undefined, "done"] }]) },
    lines: [0],
  },
  {
    title: "It can still end too early",
    text: "The answer was cut off at the length limit, or the model refused to answer. Then the form is not complete. So first look at why it stopped, and only then read the answer.",
    scene: { entities: wordRow("out", [0, 0], [...written.slice(0, 5).map((text) => ({ text, tone: "done" as const })), { text: "cut off", tone: "active" as const }]) },
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Describe the answer as a form. At each place, every token that does not fit is crossed out before one is chosen. So the form is always right, and your program can go on with it. Whether the content is true, you still have to check.",
    scene: all,
  },
];

export const build: BuildSteps = (values) => {
  const reply = values.reply.trim();
  if (!reply || reply.length > 60) return { error: "Enter a reply of 1 to 60 letters." };
  const wrong = problem(reply);
  const short = reply.length > 30 ? `${reply.slice(0, 29)}…` : reply;
  return {
    steps: [
      { title: "Your reply arrives", text: "The program expects the fields item, a text, and count, a whole number. Nothing else.", scene: { entities: rowsOf(shape) }, lines: [0] },
      wrong
        ? { title: "It does not fit", text: `The program can't use this reply: ${wrong}. With structured output, the LLM could not have written it.`, scene: { entities: rowsOf([...shape, { cells: [short, "error"], tone: "active" }]) }, lines: [5] }
        : { title: "It fits", text: "Both fields are there, and each has the right kind of value. Whether the customer really wanted that, no form can tell.", scene: { entities: rowsOf([...shape, { cells: [short, "fine"], tone: "done" }]) }, lines: [5, 6] },
    ],
  };
};

export const python = `# pip install -U "langchain[anthropic]"     or [openai], [google-genai]
from langchain.chat_models import init_chat_model
from pydantic import BaseModel, Field

class Order(BaseModel):
    """What a customer orders."""
    item: str | None = Field(description="the article, in the singular")
    count: int | None = Field(description="how many, or null if not said")

model = init_chat_model("anthropic:claude-sonnet-5-6")
order = model.with_structured_output(Order).invoke("Two bikes, please!")

if order.count is None or not 1 <= order.count <= 10:   # check the content
    print("ask the customer")
else:
    print(order.item, order.count)`;

export const javascript = `// The trick itself: only tokens that fit keep their chance.
function allow(chances, fits) {
  const left = Object.entries(chances).filter(([token]) => fits(token));
  const sum = left.reduce((all, [, chance]) => all + chance, 0);
  return Object.fromEntries(left.map(([token, chance]) => [token, chance / sum]));
}

const isNumber = (token) => /^\\d+$/.test(token);
allow({ two: 0.55, 2: 0.4, "a pair": 0.05 }, isNumber); // { 2: 1 }`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "structured-output",
  title: "Structured Output",
  seoTitle: "Structured Output and JSON from LLMs, Visually",
  description:
    "How an LLM is made to answer in JSON that always fits your form: see tokens crossed out one by one. Then check your own reply against the schema.",
  intro:
    "Structured output makes an LLM answer in a fixed form, such as JSON with the fields you need. At each place, all tokens that do not fit are crossed out before one is chosen. So your program can always read the answer, though the content may still be wrong.",
  code: [
    "form = {item: text, count: whole number}",
    "repeat until the form is complete:",
    "  chances = llm(prompt + written so far)",
    "  cross out every token that doesn't fit",
    "  choose one of those that are left",
    "read the answer, if it was not cut off",
    "check the values: do they make sense?",
  ],
  steps,
  input: [{ name: "reply", label: "Play the LLM: write a reply", value: '{"item": "bike", "count": "two"}' }],
  questions: [
    {
      after: "Cross out what doesn't fit",
      ask: "Who makes sure that a number stands where a number is due?",
      options: ["The LLM, because it was asked nicely", "A program that crosses out all other tokens", "The customer"],
      answer: 1,
      why: "The LLM only gives chances. What does not fit is taken away before the choice.",
    },
    {
      after: "Your program can read it",
      ask: "The answer fits the form perfectly. What do you know for certain?",
      options: ["That the values are true", "That each field has the right kind of value", "That the customer is happy"],
      answer: 1,
      why: "A form knows kinds, not truth. The next step has an example.",
    },
  ],
  notes: [
    {
      title: "Structured output, in code",
      paragraphs: ["The first program uses LangChain, which knows how each provider wants it. The second shows the trick itself. The names of models change often: take a current one."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "A good form",
      list: [
        "Clear names, and one sentence for each field. The LLM reads them.",
        "A list of allowed values where there are only a few, such as “new”, “paid”, “sent”.",
        "Null for what can be missing.",
        "Few levels. A deep form is slower, and more goes wrong.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Trusting the values because the form is right.",
        "Asking for the result before the reason. If you want both, put the reason first, because it writes from front to back.",
        "Not looking at why the answer stopped.",
      ],
    },
  ],
  keywords: ["structured output", "json", "json schema", "json mode", "constrained decoding", "grammar", "pydantic", "zod", "extraction", "function calling"],
  related: [
    { path: "/ai/ai-agents", why: "A tool call is a form that is filled in the same way." },
    { path: "/ai/how-an-llm-writes", why: "Where the chances for each token come from." },
  ],
};
