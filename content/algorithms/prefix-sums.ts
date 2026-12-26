import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { cells, count, counters, GAP, looks, pointAt, positions, readNumber, readNumbers, type LookName } from "../kit";

/** The real thing: each total is the one before it plus one number. There is one total more than there are numbers. */
export function totalsOf(numbers: number[]): number[] {
  const totals = [0];
  for (const number of numbers) totals.push(totals.at(-1)! + number);
  return totals;
}

/** The sum of the places from `from` to `to`, both included. */
export const sumBetween = (totals: number[], from: number, to: number) => totals[to + 1] - totals[from];

const FRONT = 3.6; // how far the row of totals stands in front of the numbers

type Picture = {
  numbers: number[];
  /** How many totals have been written down. None at all leaves out the second row. */
  known?: number;
  look?: (place: number) => LookName;
  lookOfTotal?: (place: number) => LookName;
  /** The first and last place somebody asks about. */
  range?: [from: number, to: number];
};

/** Two rows. Each total stands at the border between two numbers, because it counts everything to its left. */
function draw({ numbers, known = 0, look = () => "waiting", lookOfTotal = () => "waiting", range }: Picture): Scene {
  const totals = totalsOf(numbers);
  const block = (id: string, value: number, x: number, y: number, name: LookName): Entity => {
    const { tone, height } = looks[name];
    return { kind: "block", id, at: [x, y], size: [1, 1, height], tone, text: String(value) };
  };
  const x = (place: number) => (place - 0.5) * GAP;
  return {
    entities: [
      ...cells(numbers.length),
      ...positions(numbers.length),
      ...(!range ? [] : range[0] === range[1] ? [pointAt("from", range[0], "only this", look(range[0]))] : [pointAt("from", range[0], "from", look(range[0])), pointAt("to", range[1], "to", look(range[1]))]),
      ...numbers.map((value, i) => block(`n${i}`, value, i * GAP, 0, look(i))),
      ...(known === 0
        ? []
        : totals.flatMap((value, i): Entity[] => [
            { kind: "platform", id: `total-cell${i}`, at: [x(i) - 0.15, FRONT - 0.15], size: [1.3, 1.3] },
            { kind: "label", id: `total-place${i}`, at: [x(i) + 1.55, FRONT + 1.55], text: String(i) },
            ...(i < known ? [block(`t${i}`, value, x(i), FRONT, lookOfTotal(i))] : []),
          ])),
    ],
  };
}

const numbers = [5, 3, 8, 2, 6, 4, 7];
const totals = totalsOf(numbers);
const [FROM, TO] = [2, 5];
const inRange = (i: number, from = FROM, to = TO) => i >= from && i <= to;
const wanted = numbers.slice(FROM, TO + 1);
const sum = sumBetween(totals, FROM, TO);
const HALF = 3;
const EARLY = 3; // the last place of the second question, which starts at 0
const CHANGED = 2;
const after = numbers.map((n, i) => (i === CHANGED ? n + 1 : n));

const steps: Step[] = [
  {
    title: `How much from place ${FROM} to place ${TO}?`,
    text: "Each number is what a shop sold on one day. The owner wants to know how much came in from one day to another. And then for other days, and again for others, all day long.",
    scene: draw({ numbers, range: [FROM, TO] }),
  },
  {
    title: "Add them up, one by one",
    text: `${wanted.join(" + ")} = ${sum}. That works, and for one question it is the best way. But the next question starts from nothing again, and over ten years each one may read thousands of numbers.`,
    scene: draw({ numbers, range: [FROM, TO], look: (i) => (inRange(i) ? "active" : "waiting") }),
    counters: counters({ "Numbers read": wanted.length, Sum: sum }),
  },
  {
    title: "Write down running totals",
    text: "So prepare something before anybody asks. A second row holds totals: how much came in before each place. Before place 0 nothing had come in, so the row starts with 0.",
    scene: draw({ numbers, known: 1, lookOfTotal: () => "active" }),
    lines: [0],
  },
  {
    title: "Each total needs one addition",
    text: `Take the total so far and add the next number: ${totals[HALF - 1]} + ${numbers[HALF - 1]} = ${totals[HALF]}. There is no need to start from the beginning, because the last total already knows everything before it.`,
    scene: draw({ numbers, known: HALF + 1, look: (i) => (i === HALF - 1 ? "active" : "waiting"), lookOfTotal: (i) => (i === HALF ? "active" : "waiting") }),
    counters: counters({ Additions: HALF }),
    lines: [1, 2],
  },
  {
    title: "One pass, and the row is full",
    text: `${numbers.length} numbers took ${numbers.length} additions. The last total, ${totals.at(-1)}, is the sum of everything. This work is done only once.`,
    callout: { kind: "cost", text: "O(n) time once, and a second row as long as the first." },
    scene: draw({ numbers, known: totals.length }),
    counters: counters({ Additions: numbers.length }),
    lines: [1, 2],
  },
  {
    title: "What a total tells you",
    text: `Total ${TO + 1} is ${totals[TO + 1]}. That is everything before place ${TO + 1}, so the places 0 to ${TO}. It has all the days we want, but also a few too many at the start.`,
    scene: draw({ numbers, known: totals.length, look: (i) => (i <= TO ? "done" : "waiting"), lookOfTotal: (i) => (i === TO + 1 ? "done" : "waiting") }),
  },
  {
    title: "Take away what came before",
    text: `Too many are the places before ${FROM}, and their sum is written down as well: total ${FROM} is ${totals[FROM]}. So the answer is ${totals[TO + 1]} − ${totals[FROM]} = ${sum}. Two reads, for a week or for a hundred years.`,
    callout: { kind: "idea", text: "Everything up to the end, minus everything before the start." },
    scene: draw({ numbers, known: totals.length, range: [FROM, TO], look: (i) => (inRange(i) ? "done" : i < FROM ? "out" : "waiting"), lookOfTotal: (i) => (i === TO + 1 ? "done" : i === FROM ? "active" : "waiting") }),
    counters: counters({ "Numbers read": 2, Sum: sum }),
    lines: [3, 4],
  },
  {
    title: "Why there is a 0 at the front",
    text: `From place 0 to ${EARLY}, nothing comes before. Total 0 says exactly that: ${totals[EARLY + 1]} − ${totals[0]} = ${sumBetween(totals, 0, EARLY)}. Without the 0, every program would need a special case for the start, and people forget it.`,
    scene: draw({ numbers, known: totals.length, range: [0, EARLY], look: (i) => (inRange(i, 0, EARLY) ? "done" : "waiting"), lookOfTotal: (i) => (i === EARLY + 1 ? "done" : i === 0 ? "active" : "waiting") }),
    counters: counters({ "Numbers read": 2, Sum: sumBetween(totals, 0, EARLY) }),
    lines: [3, 4],
  },
  {
    title: "When a number changes",
    text: `Day ${CHANGED} was wrong: not ${numbers[CHANGED]}, but ${after[CHANGED]}. Every total after it counted the old number, so ${numbers.length - CHANGED} of them must be worked out again. Running totals suit numbers that stay as they are.`,
    callout: { kind: "watch-out", text: "If numbers change often, use a Fenwick tree or a segment tree. Both do each job in O(log n)." },
    scene: draw({ numbers: after, known: totals.length, look: (i) => (i === CHANGED ? "active" : "waiting"), lookOfTotal: (i) => (i > CHANGED ? "active" : "waiting") }),
    counters: counters({ "Totals to repair": numbers.length - CHANGED }),
  },
  {
    title: "The whole idea",
    text: "Go through the numbers once and write down the total before each place. After that, the sum of any run is one subtraction: the total after its end, minus the total before its start.",
    scene: draw({ numbers, known: totals.length, range: [FROM, TO], look: (i) => (inRange(i) ? "done" : "waiting"), lookOfTotal: (i) => (i === TO + 1 || i === FROM ? "done" : "waiting") }),
  },
];

const MAX_NUMBERS = 7;

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 1, MAX_NUMBERS);
  if (typeof own === "string") return { error: own };
  const from = readNumber(values.from, "The first place", 0, own.length - 1);
  if (typeof from === "string") return { error: from };
  const to = readNumber(values.to, "The last place", from, own.length - 1);
  if (typeof to === "string") return { error: to };
  const all = totalsOf(own);
  const answer = sumBetween(all, from, to);
  return {
    steps: [
      {
        title: `Places ${from} to ${to}: what is the sum?`,
        text: `First the totals, starting with 0. They are the same for every question about your ${count(own.length, "number")}.`,
        scene: draw({ numbers: own, known: 1, range: [from, to] }),
        lines: [0],
      },
      ...own.map(
        (number, i): Step => ({
          title: `Total ${i + 1} is ${all[i + 1]}`,
          text: `${all[i]} + ${number} = ${all[i + 1]}. That is everything before place ${i + 1}.`,
          scene: draw({ numbers: own, known: i + 2, range: [from, to], look: (at) => (at === i ? "active" : "waiting"), lookOfTotal: (at) => (at === i + 1 ? "active" : "waiting") }),
          counters: counters({ Additions: i + 1 }),
          lines: [1, 2],
        }),
      ),
      {
        title: `${all[to + 1]} − ${all[from]} = ${answer}`,
        text: `Total ${to + 1} is everything up to place ${to}. Total ${from} is everything before place ${from}. The difference is the sum you asked for. Adding the numbers themselves would have taken ${count(to - from + 1, "read")}, and this takes two.`,
        scene: draw({ numbers: own, known: all.length, range: [from, to], look: (at) => (inRange(at, from, to) ? "done" : "waiting"), lookOfTotal: (at) => (at === to + 1 ? "done" : at === from ? "active" : "waiting") }),
        counters: counters({ "Numbers read": 2, Sum: answer }),
        lines: [3, 4],
      },
    ],
  };
};

export const python = `def make_totals(numbers):
    totals = [0]
    for number in numbers:
        totals.append(totals[-1] + number)
    return totals

def sum_between(totals, first, last):
    return totals[last + 1] - totals[first]`;

export const javascript = `function makeTotals(numbers) {
  const totals = [0];
  for (const number of numbers) {
    totals.push(totals[totals.length - 1] + number);
  }
  return totals;
}

function sumBetween(totals, first, last) {
  return totals[last + 1] - totals[first];
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "prefix-sums",
  title: "Prefix Sums",
  seoTitle: "Prefix Sums Explained: Any Range Sum in Two Reads",
  description:
    "Write down running totals once, then get the sum of any part of a list with one subtraction. Animated steps, your own numbers, and the code.",
  intro:
    "Prefix sums are running totals: for each place in a list, the sum of everything before it. Once they are written down, the sum of any run of numbers is one subtraction, however long the run is.",
  code: [
    "total[0] = 0",
    "for each place i:",
    "  total[i + 1] = total[i] + number[i]",
    "sum(from, to):",
    "  return total[to + 1] - total[from]",
  ],
  steps,
  input: [
    { name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "4, 9, 1, 7, 3, 6" },
    { name: "from", label: "From place", value: "1" },
    { name: "to", label: "To place", value: "4" },
  ],
  questions: [
    {
      after: "What a total tells you",
      ask: `Total ${TO + 1} counts places 0 to ${TO}. What do you take away to get only places ${FROM} to ${TO}?`,
      options: [`Total ${FROM}`, `The number at place ${FROM}`, `Total ${TO}`],
      answer: 0,
      why: `Total ${FROM} is the sum of everything before place ${FROM}, and that is just what is too much.`,
    },
    {
      after: "Why there is a 0 at the front",
      ask: "One number near the start was wrong and is changed. Which totals are wrong now?",
      options: ["Only the next one", "None", "All that come after it"],
      answer: 2,
      why: "Each total contains every number before it, so the mistake runs through to the end.",
    },
  ],
  notes: [
    {
      title: "Prefix sums in code",
      paragraphs: ["Python can also make the totals for you: list(accumulate(numbers, initial=0)), with accumulate from itertools."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is it?",
      list: [
        "Making the totals: O(n), once.",
        "Each question: O(1), whatever the length of the run.",
        "Memory: O(n) for the totals.",
        "Changing a number: O(n), because all later totals change too.",
      ],
    },
    {
      title: "Where else it helps",
      list: [
        "Counting: write 1 for every day that was over the limit and 0 for the others. Then a sum is a count.",
        "Runs that add up to a target: keep the totals you have seen in a hash table. If the total now, minus the target, is among them, there is such a run. This also works with negative numbers, where a sliding window fails.",
        "Pictures: the same idea in two directions gives the brightness of any rectangle from four reads.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Being off by one. Total i does not contain the number at place i, only those before it.",
        "Leaving out the 0 at the front, and then needing a special case for runs that start at place 0.",
        "Forgetting that totals grow. In languages with small whole numbers, use a larger type for them.",
      ],
    },
  ],
  keywords: ["prefix sum", "running total", "cumulative sum", "range sum", "range query", "accumulate", "subarray sum"],
  related: [
    { path: "/algorithms/sliding-window", why: "Another way to stop adding the same numbers again and again." },
    { path: "/algorithms/arrays", why: "Why reading any place takes the same short time." },
  ],
};
