import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import { count, counters, readNumbers, shelf, toItems, type Item, type LookName } from "../kit";

type Insertion = {
  item: Item;
  /** The place it comes to. */
  to: number;
  moves: number;
  compared: number;
  /** While the item is lifted out: the others have moved, and its place is free. */
  open: (Item | null)[];
  items: Item[];
};

/** The real algorithm. It records how each number after the first is put among those before it. */
export function insertionSort(start: Item[]): Insertion[] {
  const places: (Item | null)[] = [...start];
  return start.slice(1).map((item, i) => {
    const from = i + 1;
    let to = from;
    places[from] = null;
    while (to > 0 && places[to - 1]!.value > item.value) {
      places[to] = places[to - 1];
      places[to - 1] = null;
      to--;
    }
    const open = [...places];
    places[to] = item;
    const moves = from - to;
    return { item, to, moves, compared: moves + (to > 0 ? 1 : 0), open, items: places.map((other) => other!) };
  });
}

const draw = (items: (Item | null)[], look: (item: Item, place: number) => LookName, waiting?: { item: Item; at: number }) =>
  shelf({ items, places: items.length, look, waiting });
/** The first places are in order already. */
const upTo = (sorted: number) => (_: Item, place: number): LookName => (place < sorted ? "done" : "waiting");
const totalOf = (insertions: Insertion[], key: "moves" | "compared") => insertions.reduce((sum, one) => sum + one[key], 0);

const lifted = ({ item, to, open }: Insertion, place: number) => draw(open, upTo(place + 1), { item, at: to });
const placed = ({ item, items }: Insertion, place: number) => draw(items, (other, at) => (other === item ? "active" : upTo(place + 1)(other, at)));

const items = toItems([29, 10, 38, 14, 5, 21]);
const [ten, thirtyEight, fourteen, five, twentyOne] = insertionSort(items);
const result = twentyOne.items;
const again = insertionSort(result);
const backwards = [...result].reverse();
const worst = insertionSort(backwards);
const moved = (until: number) => totalOf([ten, thirtyEight, fourteen, five, twentyOne].slice(0, until), "moves");

const steps: Step[] = [
  {
    title: "Sort a hand of cards",
    text: "You hold six cards in no order. Most people sort them without thinking: take one card, look where it belongs among those already sorted, and push it in there. That is insertion sort.",
    scene: draw(items, () => "waiting"),
  },
  {
    title: "One card is always in order",
    text: `Begin with only the first card, ${items[0].value}. A single card cannot be in the wrong order. So the row has a sorted part, in green, and the rest.`,
    scene: draw(items, upTo(1)),
    counters: counters({ Sorted: 1, Moves: 0 }),
    lines: [0],
  },
  {
    title: `Lift out the next one: ${ten.item.value}`,
    text: `Compare it with the sorted cards, from right to left. ${items[0].value} is larger than ${ten.item.value}, so it moves one place to the right. That leaves a free place where ${ten.item.value} belongs.`,
    scene: lifted(ten, 1),
    counters: counters({ Sorted: 1, Moves: moved(1) }),
    lines: [1, 2, 3],
  },
  {
    title: "Put it into the free place",
    text: `${ten.item.value} goes in, and the sorted part has two cards. They are in order among themselves, but not yet at their final places. Smaller cards may still come.`,
    callout: { kind: "idea", text: "The sorted part grows by one card each time, until nothing else is left." },
    scene: placed(ten, 1),
    counters: counters({ Sorted: 2, Moves: moved(1) }),
    lines: [4],
  },
  {
    title: `${thirtyEight.item.value} can stay where it is`,
    text: `Compare ${thirtyEight.item.value} with ${items[0].value}, the last card of the sorted part. It is larger, so it is larger than all the others too. One look, and no move.`,
    scene: placed(thirtyEight, 2),
    counters: counters({ Sorted: 3, Moves: moved(2) }),
    lines: [1, 2, 4],
  },
  {
    title: `${fourteen.item.value} passes two cards`,
    text: "38 is larger and moves right. 29 is larger and moves right. 10 is smaller, so stop there: everything further left is smaller still. The free place is just after 10.",
    scene: lifted(fourteen, 3),
    counters: counters({ Sorted: 3, Moves: moved(3) }),
    lines: [1, 2, 3],
  },
  {
    title: `${five.item.value} goes all the way to the front`,
    text: `It is smaller than every card so far, so all ${five.moves} must move to make room. This is the expensive case.`,
    scene: placed(five, 4),
    counters: counters({ Sorted: 5, Moves: moved(4) }),
    lines: [2, 3, 4],
  },
  {
    title: `${twentyOne.item.value} is the last one`,
    text: `It passes ${twentyOne.moves} cards and stops after 14. Nothing is left to insert, so the whole row is in order, after ${moved(5)} moves. No second row was needed.`,
    scene: placed(twentyOne, 5),
    counters: counters({ Sorted: 6, Moves: moved(5) }),
    lines: [2, 3, 4],
  },
  {
    title: "Already in order? Then it is quick",
    text: `Run it on the sorted row. Each card is compared once, with its neighbour, and stays. That is ${totalOf(again, "compared")} looks and no moves. A row that is nearly in order is almost as quick.`,
    scene: draw(result, () => "done"),
    counters: counters({ Compared: totalOf(again, "compared"), Moves: totalOf(again, "moves") }),
    lines: [1, 2, 4],
  },
  {
    title: "Backwards is the worst",
    text: `Now every card must pass all the sorted ones: 1 + 2 + 3 + 4 + 5 = ${totalOf(worst, "moves")} moves. For 1,000 cards it is about half a million, where merge sort needs about 10,000 comparisons.`,
    callout: { kind: "cost", text: "Twice as many numbers take four times as long: O(n²)." },
    scene: draw(backwards, () => "waiting"),
    counters: counters({ Moves: totalOf(worst, "moves") }),
  },
  {
    title: "The whole idea",
    text: "Keep a sorted part at the left. Take the next number, move the larger ones one place to the right, and put it into the gap. It is slow for long lists, but hard to beat for short or nearly sorted ones.",
    scene: draw(result, () => "done"),
  },
];

const MAX_NUMBERS = 6;

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 2, MAX_NUMBERS);
  if (typeof own === "string") return { error: own };
  const start = toItems(own);
  const insertions = insertionSort(start);
  return {
    steps: [
      {
        title: `Begin with ${own[0]}`,
        text: `You entered ${count(own.length, "number")}. The first one alone is in order, so the sorted part begins with it.`,
        scene: draw(start, upTo(1)),
        counters: counters({ Sorted: 1, Moves: 0 }),
        lines: [0],
      },
      ...insertions.flatMap((one, i): Step[] => {
        const { item, to, moves } = one;
        const place = i + 1;
        const total = totalOf(insertions.slice(0, i + 1), "moves");
        const last = place === own.length - 1 ? " That was the last one, and the row is in order." : "";
        if (moves === 0) {
          const left = one.items[place - 1].value;
          return [
            {
              title: `${item.value} can stay`,
              text: `The last number of the sorted part is ${left}. It is not larger than ${item.value}, so nothing has to move.${last}`,
              scene: placed(one, place),
              counters: counters({ Sorted: place + 1, Moves: total }),
              lines: [1, 2, 4],
            },
          ];
        }
        return [
          {
            title: `Lift out ${item.value}`,
            text: `${moves === 1 ? "One number in the sorted part is larger, and moves" : `${moves} numbers in the sorted part are larger, and each moves`} one place to the right.`,
            scene: lifted(one, place),
            counters: counters({ Sorted: place, Moves: total }),
            lines: [1, 2, 3],
          },
          {
            title: `${item.value} goes to place ${to}`,
            text: `${to === 0 ? "It is the smallest so far." : `On its left is ${one.items[to - 1].value}, which is not larger.`}${last}`,
            scene: placed(one, place),
            counters: counters({ Sorted: place + 1, Moves: total }),
            lines: [4],
          },
        ];
      }),
    ],
  };
};

export const python = `def insertion_sort(numbers):
    for i in range(1, len(numbers)):
        number = numbers[i]
        place = i
        while place > 0 and numbers[place - 1] > number:
            numbers[place] = numbers[place - 1]
            place -= 1
        numbers[place] = number`;

export const javascript = `function insertionSort(numbers) {
  for (let i = 1; i < numbers.length; i++) {
    const number = numbers[i];
    let place = i;
    while (place > 0 && numbers[place - 1] > number) {
      numbers[place] = numbers[place - 1];
      place--;
    }
    numbers[place] = number;
  }
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "insertion-sort",
  title: "Insertion Sort",
  seoTitle: "Insertion Sort Visualization, Step by Step",
  description:
    "Watch insertion sort work the way you sort a hand of cards. See why it is quick for nearly sorted lists and slow for long ones, with code.",
  intro:
    "Insertion sort keeps a sorted part at the left and puts the next number into its place there, moving larger ones to the right. It is simple and quick for short or nearly sorted lists, and O(n²) for long ones.",
  code: [
    "for each number after the first:",
    "  lift the number out",
    "  while the one to its left is larger:",
    "    move that one a place to the right",
    "  put the number into the free place",
  ],
  steps,
  input: [{ name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "17, 4, 25, 9, 12" }],
  questions: [
    {
      after: `${thirtyEight.item.value} can stay where it is`,
      ask: "14 is next. The sorted part is 10, 29, 38. How many cards must move?",
      options: ["One", "Two", "Three"],
      answer: 1,
      why: "29 and 38 are larger than 14 and make room. 10 is smaller and stays.",
    },
    {
      after: `${twentyOne.item.value} is the last one`,
      ask: "You run it again on the row that is now sorted. How much work is it?",
      options: ["The same as before", "Twice as much", "One look for each card, and no moves"],
      answer: 2,
      why: "Each card is compared with its left neighbour, which is smaller, so it stays.",
    },
  ],
  notes: [
    {
      title: "Insertion sort code",
      paragraphs: ["Both versions sort the list itself and do not make a new one."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is insertion sort?",
      list: [
        "Best case: O(n), for a list that is already sorted.",
        "Average and worst case: O(n²). On average, each number passes half of the sorted part.",
        "Memory: O(1). It works inside the list.",
        "It is stable: equal numbers keep their order, because a number never passes an equal one.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: [
        "For a few dozen numbers it beats the clever sorts, because each of its steps is so cheap. That is why many built-in sorts switch to it for short pieces. Python's own sort does so too.",
        "It also suits a list that is always kept sorted while single values arrive.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Forgetting to stop at the front of the list, and reading place −1.",
        "Moving numbers without lifting the new one out first. It is then overwritten.",
        "Using ≥ in place of >. The result is still sorted, but equal numbers change their order.",
      ],
    },
  ],
  keywords: ["sorting", "insertion sort", "cards", "stable sort", "in place", "nearly sorted", "n squared"],
  related: [
    { path: "/algorithms/merge-sort", why: "A sort that stays quick for long lists." },
    { path: "/algorithms/arrays", why: "Why making room in a row costs so many moves." },
  ],
};
