import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { through } from "../ai";
import { bars, count, counters, readNumber } from "../kit";
import { table } from "../security";

/** Questions to the bike shop, a word that must be in the answer, and what two versions of the prompt answered. */
export const cases = [
  { ask: "return?", must: "30 days", first: "within 30 days", second: "30 days, with receipt" },
  { ask: "express?", must: "1 day", first: "about 3 days", second: "in 1 day" },
  { ask: "gift card?", must: "3 years", first: "for 3 years", second: "for 1 year" },
  { ask: "open Sunday?", must: "closed", first: "yes, until 18", second: "closed on Sunday" },
  { ask: "repairs?", must: "free", first: "free for 2 years", second: "free for 2 years" },
  { ask: "do you sell skis?", must: "don't know", first: "yes, from $99", second: "I don't know" },
];
type Version = "first" | "second";
export const isRight = (answer: string, must: string) => answer.toLowerCase().includes(must.toLowerCase());
export const score = (version: Version) => cases.filter((one) => isRight(one[version], one.must)).length;

/** Between which shares the true one probably lies (95 of 100 times), after so many right answers. Wilson's formula. */
export function range(right: number, total: number): [number, number] {
  const z = 1.96;
  const share = right / total;
  const middle = share + (z * z) / (2 * total);
  const reach = z * Math.sqrt((share * (1 - share)) / total + (z * z) / (4 * total * total));
  const whole = 1 + (z * z) / total;
  // Rounding errors must not lead below 0 or above 100.
  return [Math.max(0, (middle - reach) / whole), Math.min(1, (middle + reach) / whole)].map((n) => Math.round(100 * n)) as [number, number];
}

type Row = { cells: string[]; tone?: Tone; tones?: (Tone | undefined)[] };
const rows = (list: Row[]): Scene => ({ entities: table("row", [0, 0], list.map((row, i) => ({ id: String(i), ...row }))) });
const mark = (version: Version, one: (typeof cases)[number]): Tone => (isRight(one[version], one.must) ? "done" : "active");
const results = (version: Version): Scene => rows(cases.map((one) => ({ cells: [one.ask, one.must, one[version]], tones: [undefined, "muted", mark(version, one)] })));
const both: Scene = rows([
  { cells: ["question", "before", "after"], tone: "muted" },
  ...cases.map((one) => ({ cells: [one.ask, ...(["first", "second"] as const).map((version) => (isRight(one[version], one.must) ? "right" : "wrong"))], tones: [undefined, mark("first", one), mark("second", one)] })),
]);

const total = cases.length;
const [before, after] = [score("first"), score("second")];
const broken = cases.find((one) => isRight(one.first, one.must) && !isRight(one.second, one.must))!;
const fixed = cases.filter((one) => !isRight(one.first, one.must) && isRight(one.second, one.must)).length;
const tries = [10, 100, 1000].map((n) => ({ n, range: range(n * 0.8, n) }));
const wide = ({ range: [low, high] }: (typeof tries)[number]) => high - low;

const steps: Step[] = [
  {
    title: "“Looks good to me”",
    text: "You change the prompt of your shop assistant, ask it one question, and the answer is fine. So you publish it. The next day, customers are told that you sell skis. One question says nothing about the hundred others.",
    scene: { entities: through({ text: "return?" }, { text: "within 30 days", tone: "done" }) },
  },
  {
    title: "Collect real questions",
    text: `Write down what customers really ask, and what must be in the answer. Add the hard ones: questions that went wrong before, and some that it can't answer. We start with ${total}. Fifty is a good first goal.`,
    scene: rows([{ cells: ["question", "must contain"], tone: "muted" }, ...cases.map(({ ask, must }) => ({ cells: [ask, must] }))]),
    counters: counters({ Questions: total }),
    lines: [0],
  },
  {
    title: "Ask them all, and check by program",
    text: "Now a program asks every question and looks whether the answer has the right words in it. That takes seconds, and you can repeat it after every change. For a number, a date or a form, such a simple check is best.",
    scene: results("first"),
    counters: counters({ Right: `${before} of ${total}` }),
    lines: [1, 2, 3],
  },
  {
    title: "Change one thing, and compare",
    text: `Add a line to the prompt: “If it is not in the handbook, say that you don't know.” Ask everything again. It was ${before} of ${total}, and now it is ${after}. That is better. Or is it?`,
    scene: results("second"),
    counters: counters({ Right: `${after} of ${total}` }),
    lines: [1, 2, 3, 4],
  },
  {
    title: "Look at what got worse",
    text: `${count(fixed, "answer")} got better, but “${broken.ask}” was right before and is wrong now. The total hides that. So always look at the single cases, above all at those that broke.`,
    callout: { kind: "idea", text: "Read the wrong answers yourself. An hour of that teaches more than any number." },
    scene: both,
    counters: counters({ Better: fixed, Worse: cases.filter((one) => isRight(one.first, one.must) && !isRight(one.second, one.must)).length }),
    lines: [4],
  },
  {
    title: "Is it polite? Let an LLM judge",
    text: "No program can count whether an answer is friendly or clear. Another LLM can judge that. Don't ask “How good is it, 1 to 10?” Ask something with yes or no: “Does it name the price?” “Does it blame the customer?”",
    scene: { entities: through({ text: "answer + yes-or-no question" }, { text: "blame: no", tone: "done" }, "active", "judge") },
    lines: [2],
  },
  {
    title: "Judge the judge",
    text: "The judge makes mistakes, too. Some prefer long answers, or the one they read first. So rate thirty answers yourself, and compare. If you agree on most, you can trust it with the rest. If not, make its question clearer.",
    scene: rows([{ cells: ["answer", "you", "judge"], tone: "muted" }, { cells: ["short and right", "good", "bad"], tones: [undefined, "done", "active"] }, { cells: ["long and wrong", "bad", "good"], tones: [undefined, "done", "active"] }, { cells: ["friendly", "good", "good"], tones: [undefined, "done", "done"] }]),
  },
  {
    title: "8 of 10 is not much of a proof",
    text: `With ${tries[0].n} questions, 8 right ones mean: the true share is probably between ${tries[0].range[0]}% and ${tries[0].range[1]}%. With 800 of 1,000, it is between ${tries[2].range[0]}% and ${tries[2].range[1]}%. So one more right answer out of ten may be mere luck.`,
    scene: { entities: bars([...tries].reverse().map((one) => ({ name: String(one.n), value: wide(one), label: `${one.range[0]} to ${one.range[1]}%` }))) },
    counters: counters({ "Right of 10": 8 }),
    lines: [4],
  },
  {
    title: "The same question, five times",
    text: "An LLM rolls dice. A question it answers correctly today may go wrong tomorrow. Ask the important ones several times. Four of five right is a different thing from five of five, if it is about money.",
    scene: rows([{ cells: ["return?", "right", "right", "right", "right", "right"], tones: [undefined, "done", "done", "done", "done", "done"] }, { cells: ["refund?", "right", "right", "wrong", "right", "right"], tones: [undefined, "done", "done", "active", "done", "done"] }]),
    lines: [1],
  },
  {
    title: "Find the part that fails",
    text: "The answer is wrong. Did the search bring the wrong page, or did the LLM misread the right one? Test each part by itself. Otherwise you polish the prompt for a week, while the search is to blame.",
    scene: rows([{ cells: ["part", "right"], tone: "muted" }, { cells: ["finds the right page", "6 of 10"], tones: [undefined, "active"] }, { cells: ["answers from that page", "10 of 10"], tones: [undefined, "done"] }]),
  },
  {
    title: "It never ends",
    text: "Real customers ask what you did not think of. Look at some of the real talks every week, and add each new kind of mistake to your questions. So nothing goes wrong twice without your noticing.",
    callout: { kind: "watch-out", text: "Take names and other private things out before you save a talk." },
    scene: rows([...cases.slice(0, 3).map(({ ask, must }) => ({ cells: [ask, must] })), { cells: ["a bike for a dog?", "don't know"], tone: "active" }]),
    lines: [0],
  },
  {
    title: "The whole idea",
    text: "Collect real questions with what must be in the answer. Ask them all after each change. Check by program what you can, let an LLM judge the rest, and look at what broke. Then you know, instead of hoping.",
    scene: both,
  },
];

export const build: BuildSteps = (values) => {
  const all = readNumber(values.total, "Questions", 1, 10_000);
  if (typeof all === "string") return { error: all };
  const right = readNumber(values.right, "Right answers", 0, all);
  if (typeof right === "string") return { error: right };
  const share = Math.round((100 * right) / all);
  const [low, high] = range(right, all);
  const width = high - low;
  return {
    steps: [
      { title: `${right} of ${all} is ${share}%`, text: "That is what you saw with these questions. With others, it would have been a little different. By how much?", scene: rows([{ cells: ["questions", String(all)] }, { cells: ["right", `${share}%`], tones: [undefined, "done"] }]), counters: counters({ Right: `${share}%` }), lines: [2, 3] },
      { title: `Probably between ${low}% and ${high}%`, text: width > 20 ? "That is a wide range. A second version would have to be much better before you could be sure. Add more questions." : width > 6 ? "Large differences will show, small ones won't. More questions make it clearer." : "That is quite exact. Now it matters more whether your questions are like those of real customers.", scene: rows([{ cells: ["questions", String(all)] }, { cells: ["right", `${share}%`], tones: [undefined, "done"] }, { cells: ["at least", `${low}%`], tones: [undefined, width > 20 ? "active" : "base"] }, { cells: ["at most", `${high}%`], tones: [undefined, width > 20 ? "active" : "base"] }]), counters: counters({ From: `${low}%`, To: `${high}%` }), lines: [4] },
    ],
  };
};

export const python = `from math import sqrt

cases = [
    ("How long can I return a bike?", "30 days"),
    ("Do you sell skis?", "don't know"),
]

def run(assistant, cases):
    """Which questions got an answer with the right words in it?"""
    return {ask: must.lower() in assistant(ask).lower() for ask, must in cases}

def broken(before, after):
    return [ask for ask in before if before[ask] and not after[ask]]

def likely_range(right, total, z=1.96):
    """Wilson's formula: where the true share lies, 95 of 100 times."""
    share = right / total
    middle = share + z * z / (2 * total)
    reach = z * sqrt(share * (1 - share) / total + z * z / (4 * total * total))
    return (middle - reach) / (1 + z * z / total), (middle + reach) / (1 + z * z / total)`;

export const judge = `# llm(prompt) stands for a call to the model you use.

def names_a_price(answer, llm):
    verdict = llm(
        "Does the text in the tags name a price? "
        "First give one sentence as a reason, then a last line with only yes or no."
        f"\\n\\n<text>\\n{answer}\\n</text>"
    )
    return verdict.strip().splitlines()[-1].strip(" .").lower() == "yes"

def agreement(yours, judged):
    """How often you and the judge say the same."""
    return sum(a == b for a, b in zip(yours, judged)) / len(yours)`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "testing-ai-answers",
  title: "Testing AI Answers",
  seoTitle: "LLM Evals Explained Visually: Testing AI Answers",
  description:
    "Find out whether a change made your AI better: a list of real questions, checks by program, an LLM as a judge, and how many questions you need.",
  intro:
    "To test AI answers, you keep a list of real questions with what a right answer must contain, and ask all of them after every change. Such tests are called evals. They show what got better, what broke, and whether the difference is more than luck.",
  code: [
    "cases = real questions + what must be in there",
    "for each case, ask the assistant",
    "  check by program, or let an LLM judge",
    "score = right answers / all cases",
    "compare: what broke? is it more than luck?",
  ],
  steps,
  input: [
    { name: "total", label: "Questions", value: "20" },
    { name: "right", label: "Right answers", value: "17" },
  ],
  questions: [
    {
      after: "Change one thing, and compare",
      ask: "The new prompt gets one more question right than the old one. Do you publish it?",
      options: ["Yes, more is better", "First look at which answers changed", "No, never change a prompt"],
      answer: 1,
      why: "Something important may have broken, while two unimportant things got better.",
    },
    {
      after: "Judge the judge",
      ask: "Version A has 8 of 10 right, version B has 9 of 10. Which one is better?",
      options: ["B, clearly", "A", "You can't tell yet"],
      answer: 2,
      why: "With ten questions, one more may be luck. The next step shows how wide the range is.",
    },
  ],
  notes: [
    {
      title: "Tests, in code",
      paragraphs: ["The first program asks, compares and calculates the likely range. The second lets an LLM judge what words alone can't show."],
      code: [
        { language: "Python", source: python },
        { language: "Python, with a judge", source: judge },
      ],
    },
    {
      title: "Which check for what?",
      list: [
        "Exact words, numbers, forms: a program. It is quick, free and always the same.",
        "Tone, clarity, “is this really in the text?”: an LLM with a yes-or-no question.",
        "New or risky things: people who know the subject.",
        "Whether it helps at all: your customers.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Only testing questions that work.",
        "Improving the prompt with the same questions until all are right. Keep some that you rarely look at.",
        "Believing a public ranking. It tests other questions than yours.",
        "Forgetting cost and time. A slightly better answer that takes a minute is not better.",
      ],
    },
  ],
  keywords: ["evals", "evaluation", "testing", "llm as a judge", "benchmark", "golden set", "regression", "accuracy", "confidence interval", "quality"],
  related: [
    { path: "/ai/writing-prompts", why: "What you will change, and test with this." },
    { path: "/ai/retrieval-augmented-generation", why: "Two parts to test: the search and the answer." },
  ],
};
