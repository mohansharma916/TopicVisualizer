import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { big } from "../ai";
import { count, counters, spot, thousands } from "../kit";
import { note, table } from "../security";

/** What a prompt can settle. Whatever is left open, the LLM has to guess. */
const parts = ["reader", "facts", "length", "form", "example"] as const;
type Part = (typeof parts)[number];
type Prompt = { task: string } & Partial<Record<Part, string>>;

/** Our simple count: every open question could be answered in three ways. */
export const ways = (prompt: Prompt) => 3 ** parts.filter((part) => !prompt[part]).length;

type Picture = { rows: [string, string, Tone?][]; answer?: string; tone?: Tone; llm?: Tone };
/** The LLM and its answer on the left, and what it was told on the right. */
const draw = ({ rows, answer, tone, llm }: Picture): Scene => ({
  entities: [
    ...big("llm", [-9, 1], "LLM", { tone: llm }),
    ...(answer ? [note("answer", [-9, 9], answer, { tone }), { kind: "arrow", id: "says", from: "llm", to: "answer", tone: "base" } satisfies Entity] : []),
    ...table("part", spot(5, -5), rows.map(([left, right, mark], i) => ({ id: String(i), cells: [left, right], tone: mark }))),
  ],
});
const settled = (prompt: Prompt, fresh?: Part): [string, string, Tone?][] => [
  ["task", prompt.task, "done"],
  ...parts.map((part): [string, string, Tone?] => [part, prompt[part] ?? "?", part === fresh ? "active" : prompt[part] ? "done" : "muted"]),
];

const task = "write about our sale";
const full: Prompt = { task, reader: "regular customers", facts: "20% off, until May 31", length: "3 sentences", form: "mail with a subject", example: "last year's mail" };
const upTo = (n: number): Prompt => ({ task, ...Object.fromEntries(parts.slice(0, n).map((part) => [part, full[part]])) });
const open = (n: number) => counters({ "Ways to read it": thousands(ways(upTo(n))) });

const steps: Step[] = [
  {
    title: "“Write about our sale”",
    text: `For whom? How long? What costs how much? You know, but you didn't say, so the LLM fills the gaps with what is usual. Say there are three answers to each of our five questions: then your sentence can be read in ${ways(upTo(0))} ways.`,
    scene: draw({ rows: settled(upTo(0)), answer: "Big sale! Buy now!", tone: "active" }),
    counters: open(0),
    lines: [0],
  },
  {
    title: "Say who will read it",
    text: "“For customers who know us well.” One line, and the tone changes: no more shouting, no long introduction. Two thirds of the possible texts are gone.",
    scene: draw({ rows: settled(upTo(1), "reader"), answer: "Dear friends", tone: "base" }),
    counters: open(1),
    lines: [1],
  },
  {
    title: "Give it the facts",
    text: "It can't know your prices. If you leave them out, it may make some up. So write down what must be in the text: 20% off, until May 31. What you want to see in the answer has to be in the question.",
    callout: { kind: "idea", text: "Imagine a clever new colleague on the first day. What would you have to tell them?" },
    scene: draw({ rows: settled(upTo(2), "facts"), answer: "20% off until May 31", tone: "base" }),
    counters: open(2),
    lines: [2],
  },
  {
    title: "Say how long, and in which form",
    text: "“Short” means something else to everybody. “Three sentences, as a mail with a subject” can be checked. And say what you want, rather than what you don't want.",
    scene: draw({ rows: settled(upTo(4), "form"), answer: "Subject: 20% off", tone: "base" }),
    counters: open(4),
    lines: [3],
  },
  {
    title: "Show an example",
    text: "A tone is hard to describe and easy to show. Add last year's mail, and it picks up the rest: the greeting, the length of sentences, even the full stops. Two or three different examples are better than one.",
    callout: { kind: "watch-out", text: "It copies whatever the examples have in common, wanted or not." },
    scene: draw({ rows: settled(full, "example"), answer: "Just like last year's", tone: "done", llm: "done" }),
    counters: open(5),
    lines: [4],
  },
  {
    title: "Keep orders and material apart",
    text: "Now it should sum up a mail from a customer. Where do your words end, and where does the mail begin? Put the mail between clear marks, such as <mail> and </mail>. Then an “ignore this” inside it is less likely to be taken as an order.",
    scene: draw({ rows: [["your order", "sum up the mail", "done"], ["<mail>", "Hello, my bike …", "base"], ["</mail>", "", "base"]], answer: "The brake squeaks.", tone: "done" }),
    lines: [5],
  },
  {
    title: "Leave it a way out",
    text: "Asked for an invoice number, it will find one, even if there is none. So tell it what to do then: “If there is no number, write none.” Without a way out, a guess is the only answer it can give.",
    scene: draw({ rows: [["task", "find the invoice number", "done"], ["if none", "write “none”", "active"], ["mail", "Hello, my bike …", "base"]], answer: "none", tone: "done" }),
    lines: [6],
  },
  {
    title: "One step after another",
    text: "“Read, compare, decide and answer” is a lot at once. Say in which order, or ask in several calls. Many newer models first think for themselves. Then a clear goal is enough, and you need not write down each step.",
    scene: draw({ rows: [["1", "list the complaints", "done"], ["2", "sort them by topic", "done"], ["3", "write one answer", "active"]], llm: "active" }),
  },
  {
    title: "Change one thing, then test",
    text: "One good answer proves little: the dice may have been kind. Keep ten real cases. Change one line, run all ten again, and compare. So you find out which words help and which are only decoration.",
    scene: draw({ rows: [["first version", "6 of 10 right", "active"], ["+ facts", "8 of 10 right", "base"], ["+ example", "9 of 10 right", "done"], ["+ “please, please”", "9 of 10 right", "muted"]] }),
    lines: [7],
  },
  {
    title: "The whole idea",
    text: "A prompt is not a magic formula. It is everything a stranger needs to do the job: the task, the reader, the facts, the form, an example, and what to do when something is missing.",
    scene: draw({ rows: settled(full), answer: "Just like last year's", tone: "done", llm: "done" }),
    counters: open(5),
  },
];

const LONG = 24;
export const build: BuildSteps = (values) => {
  const given = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.trim().replace(/\s+/g, " ")]));
  if (!given.task) return { error: "Enter a task first. The other fields may stay empty." };
  const long = Object.entries(given).find(([, value]) => value.length > LONG);
  if (long) return { error: `Use at most ${LONG} letters for each field.` };
  const prompt: Prompt = { task: given.task, reader: given.reader || undefined, facts: given.facts || undefined, form: given.form || undefined };
  const missing = parts.filter((part) => !prompt[part]);
  return {
    steps: [
      { title: "Only the task", text: `“${given.task}” leaves ${count(parts.length, "question")} open. With three answers to each, it can be read in ${ways({ task: given.task })} ways.`, scene: draw({ rows: settled({ task: given.task }), llm: "active" }), counters: counters({ "Ways to read it": ways({ task: given.task }) }), lines: [0] },
      { title: `With the rest: ${count(ways(prompt), "way")}`, text: `Still open: ${missing.join(", ")}. The LLM will guess ${missing.length === 1 ? "it" : "them"}. If you don't mind which way it goes, that is fine. If you do, write one more line.`, scene: draw({ rows: settled(prompt) }), counters: counters({ "Ways to read it": ways(prompt) }), lines: [1, 2, 3] },
    ],
  };
};

export const python = `def sale_mail(reader, facts, example):
    return f"""Write a mail about our sale.

Reader: {reader}
Facts, use only these:
{facts}
Form: a subject line, then three sentences.

<example>
{example}
</example>

If a fact you need is missing, write "missing:" and what it is."""

print(sale_mail(
    reader="customers who have bought from us before",
    facts="- 20% off all bikes\\n- until May 31",
    example="Subject: Spring is here\\nHello! ...",
))`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "writing-prompts",
  title: "Writing Prompts",
  seoTitle: "How to Write Good Prompts, Explained Visually",
  description:
    "See how each line of a prompt closes a gap that the LLM would fill with a guess: reader, facts, form, example. Then count the gaps in your own prompt.",
  intro:
    "A good prompt tells an LLM everything a clever stranger would need: the task, who reads the result, the facts, the form and an example. Whatever you leave out, it fills with what is usual. So prompting is mostly noticing what you have not said.",
  code: [
    "the task, in one clear sentence",
    "reader: who it is for, and why",
    "facts: all that must be in the answer",
    "length and form, so that you can check them",
    "example: one to three good answers",
    "<mail> material between clear marks </mail>",
    "if something is missing: say what to do",
    "test each change with the same ten cases",
  ],
  steps,
  input: [
    { name: "task", label: "Your task", value: "invite the neighbours" },
    { name: "reader", label: "Who reads it", value: "families in our street" },
    { name: "facts", label: "Facts", value: "Saturday, 3 pm" },
    { name: "form", label: "Form", value: "" },
  ],
  questions: [
    {
      after: "Say who will read it",
      ask: "You forgot to say how much the discount is. What will the LLM do?",
      options: ["Stop and ask you", "Perhaps make one up", "Look it up in your shop"],
      answer: 1,
      why: "It continues with what is likely. A sale usually has a percentage, so it may write one.",
    },
    {
      after: "Leave it a way out",
      ask: "Which of these can you check in the answer?",
      options: ["“Make it really good”", "“Not too long”", "“At most 50 words”"],
      answer: 2,
      why: "What you can count, the LLM can aim at, and you can test it.",
    },
  ],
  notes: [
    {
      title: "A prompt as a function",
      paragraphs: ["In a program, a prompt is a text with gaps. Keep it in one place, with a version, like other code."],
      code: [{ language: "Python", source: python }],
    },
    {
      title: "A checklist",
      list: [
        "Could a new colleague do it with this text alone?",
        "Are all numbers and names in there?",
        "Can you tell from the answer whether each rule was kept?",
        "What should happen if something is missing?",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Adding rule after rule until they contradict each other. Start again from time to time.",
        "Writing everything in capital letters. If all is important, nothing is.",
        "Trusting a prompt with safety. It is a request, not a lock.",
        "Taking over a prompt for another model without testing it again.",
      ],
    },
  ],
  keywords: ["prompt", "prompting", "prompt engineering", "few-shot", "examples", "system prompt", "chain of thought", "context", "instructions"],
  related: [
    { path: "/ai/how-an-llm-writes", why: "Why it fills a gap with what is usual." },
    { path: "/ai/testing-ai-answers", why: "How to find out whether a change really helped." },
  ],
};
