import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, letterSum, letterSums, readNames } from "../kit";

const BUCKETS = 5;

export const bucketFor = (name: string, buckets = BUCKETS) => letterSum(name) % buckets;

/** The real structure: each bucket holds a list of the names that belong there. */
export function fill(names: string[], buckets = BUCKETS): string[][] {
  const table: string[][] = Array.from({ length: buckets }, () => []);
  for (const name of names) table[bucketFor(name, buckets)].push(name);
  return table;
}

/** Looks along one bucket. Returns the names it compared, and whether the last of them was the right one. */
export function find(table: string[][], name: string) {
  const bucket = bucketFor(name, table.length);
  const compared: string[] = [];
  for (const other of table[bucket]) {
    compared.push(other);
    if (other === name) return { bucket, compared, found: true };
  }
  return { bucket, compared, found: false };
}

const WIDTH = 1.75;

type Picture = { names: string[]; buckets?: number; bucket?: number; tone?: (name: string) => Tone; pointer?: string };

function draw({ names, buckets = BUCKETS, bucket, tone = () => "base", pointer }: Picture): Scene {
  const table = fill(names, buckets);
  const entities: Entity[] = table.flatMap((held, i): Entity[] => [
    { kind: "platform", id: `lane${i}`, at: [i * WIDTH - 0.15, 1.2], size: [1.3, 4.2] },
    { kind: "block", id: `bucket${i}`, at: [i * WIDTH, 0], size: [1, 1, i === bucket ? 1.1 : 0.6], tone: i === bucket ? "active" : "muted", text: String(i) },
    ...held.map((name, k): Entity => ({
      kind: "block",
      id: name,
      at: [i * WIDTH, 1.4 + k * 1.35],
      size: [1, 1, tone(name) === "base" ? 0.4 : 0.6],
      tone: tone(name),
      text: name,
    })),
  ]);
  if (pointer && bucket !== undefined) entities.push({ kind: "pointer", id: "pointer", at: [bucket * WIDTH + 0.5, 0.5, 1.1], text: pointer });
  return { entities };
}

/** The same names in one plain row, for comparison. */
const plainRow = (names: string[], lookedAt: number): Scene => ({
  entities: names.map((name, i) => ({
    kind: "block",
    id: name,
    at: [i * 1.4, 1.4],
    size: [1, 1, i < lookedAt ? 0.9 : 0.4],
    tone: i === lookedAt - 1 ? "done" : i < lookedAt ? "active" : "base",
    text: name,
  })),
});

const names = ["Ben", "Ann", "Sam", "Eve", "Cat"];
const table = fill(names);
const lookFor = (name: string, held = names) => {
  const { bucket, compared, found } = find(fill(held), name);
  return draw({ names: held, bucket, pointer: `${name}?`, tone: (other) => (other === name && found ? "done" : compared.includes(other) ? "active" : "base") });
};
const added = (held: string[], name: string) => draw({ names: held, bucket: bucketFor(name), tone: (other) => (other === name ? "active" : "base") });

const steps: Step[] = [
  {
    title: "Is Eve in the list?",
    text: "You keep a list of names with phone numbers, in no order. To find Eve you look at Ben, Ann, Sam and then Eve. With a million names, that could mean a million looks.",
    scene: plainRow(names, names.indexOf("Eve") + 1),
    counters: counters({ Looks: names.indexOf("Eve") + 1 }),
  },
  {
    title: "What if a name told you where to look?",
    text: "Take five numbered boxes, called buckets. If the name itself could tell you which bucket it is in, you would open only that one.",
    scene: draw({ names: [] }),
    counters: counters({ Buckets: BUCKETS }),
  },
  {
    title: "Turn the name into a number",
    text: `Add up the letters, where A is 1 and Z is 26. Ben is ${letterSums("Ben")} = ${letterSum("Ben")}. Divide by 5 buckets, and ${bucketFor("Ben")} is left over. So Ben goes into bucket ${bucketFor("Ben")}.`,
    callout: { kind: "idea", text: "Turning something into a number like this is called hashing." },
    scene: added(["Ben"], "Ben"),
    counters: counters({ [`${letterSum("Ben")} mod 5`]: bucketFor("Ben") }),
    lines: [0, 1, 2],
  },
  {
    title: "Store the others the same way",
    text: `Ann is ${letterSum("Ann")}, so bucket ${bucketFor("Ann")}. Sam is ${letterSum("Sam")}, bucket ${bucketFor("Sam")}. Eve is ${letterSum("Eve")}, bucket ${bucketFor("Eve")}. The same name always gives the same number, and that is what makes the next step work.`,
    scene: draw({ names: names.slice(0, 4) }),
    counters: counters({ Names: 4 }),
    lines: [0, 1, 2],
  },
  {
    title: "Finding Eve takes one look",
    text: `Do the same calculation: Eve is ${letterSum("Eve")}, so bucket ${bucketFor("Eve")}. Open it, and there she is. The other buckets are not touched, however many there are.`,
    scene: lookFor("Eve", names.slice(0, 4)),
    counters: counters({ Looks: 1 }),
    lines: [3, 4, 5],
  },
  {
    title: "Two names, one bucket",
    text: `Cat is ${letterSum("Cat")}, and ${letterSum("Cat")} mod 5 is ${bucketFor("Cat")}. But Ann is in bucket ${bucketFor("Ann")} already. This is called a collision. It is normal, and the bucket simply keeps both.`,
    scene: added(names, "Cat"),
    counters: counters({ "In this bucket": table[bucketFor("Cat")].length }),
    lines: [0, 1, 2],
  },
  {
    title: "Then look along the bucket",
    text: `To find Cat, open bucket ${bucketFor("Cat")} and compare. The first name is Ann, no. The next is Cat, yes. Two looks, and still far fewer than the whole list.`,
    callout: { kind: "watch-out", text: "Always compare the name itself. The same bucket does not mean the same name." },
    scene: lookFor("Cat"),
    counters: counters({ Looks: 2 }),
    lines: [3, 4, 5],
  },
  {
    title: "Missing names are quick as well",
    text: `Is Zoe there? Zoe is ${letterSum("Zoe")}, so bucket ${bucketFor("Zoe")}. It holds only Ben. If Zoe were anywhere, she would be here, so the answer is no.`,
    scene: lookFor("Zoe"),
    counters: counters({ Looks: 1 }),
    lines: [3, 4, 6],
  },
  {
    title: "Keep the buckets short",
    text: "With many names in five buckets, each gets long, and looking becomes slow again. So when the table fills up, it doubles the buckets and gives every name its new place. Here Ann and Cat no longer share.",
    callout: { kind: "cost", text: "Moving everything is O(n), but rare. Storing and finding stay O(1) on average." },
    scene: draw({ names, buckets: 2 * BUCKETS }),
    counters: counters({ Names: names.length, Buckets: 2 * BUCKETS }),
  },
  {
    title: "The whole idea",
    text: "Calculate a number from the name, and use it as the place. To find the name, calculate again and go straight there. If a few share a place, compare them. Add places before it gets crowded.",
    scene: draw({ names }),
  },
];

const MAX = 8;

export const build: BuildSteps = (values) => {
  const own = readNames(values.names, 1, MAX);
  if (typeof own === "string") return { error: own };
  const wanted = readNames(values.wanted, 1, 1);
  if (typeof wanted === "string") return { error: wanted.startsWith("Enter") ? "Enter one name to find." : wanted };
  const [name] = wanted;
  const { bucket, compared, found } = find(fill(own), name);
  return {
    steps: [
      ...own.map((other, i): Step => {
        const held = own.slice(0, i + 1);
        const place = bucketFor(other);
        const sharing = fill(held)[place].length - 1;
        return {
          title: `${other} goes into bucket ${place}`,
          text: `${letterSums(other)}${other.length > 1 ? ` = ${letterSum(other)}` : ""}. Divide ${letterSum(other)} by ${BUCKETS}, and ${place} is left over.${sharing > 0 ? ` The bucket already holds ${count(sharing, "name")}, so this is a collision.` : ""}`,
          scene: added(held, other),
          counters: counters({ Names: i + 1 }),
          lines: [0, 1, 2],
        };
      }),
      {
        title: `Where is ${name}?`,
        text: `${name} is ${letterSum(name)}, and ${letterSum(name)} mod ${BUCKETS} is ${bucket}. So only bucket ${bucket} can hold it.`,
        scene: draw({ names: own, bucket, pointer: `${name}?` }),
        counters: counters({ Looks: 0 }),
        lines: [3, 4],
      },
      {
        title: found ? `Found ${name} with ${count(compared.length, "look")}` : `${name} is not there`,
        text: found
          ? `Looking through the plain list from the start would have taken ${own.indexOf(name) + 1}.`
          : `${compared.length === 0 ? "The bucket is empty" : `The bucket holds only ${compared.join(" and ")}`}. A plain list would have needed all ${count(own.length, "look")} to be sure.`,
        scene: lookFor(name, own),
        counters: counters({ Looks: compared.length }),
        lines: found ? [5] : [6],
      },
    ],
  };
};

export const python = `class HashTable:
    def __init__(self, buckets=8):
        self.buckets = [[] for _ in range(buckets)]
        self.size = 0

    def _bucket(self, key):
        return self.buckets[hash(key) % len(self.buckets)]

    def put(self, key, value):
        bucket = self._bucket(key)
        for i, (other, _) in enumerate(bucket):
            if other == key:
                bucket[i] = (key, value)    # replace the old value
                return
        bucket.append((key, value))
        self.size += 1
        if self.size > len(self.buckets):
            self._grow()

    def get(self, key):
        for other, value in self._bucket(key):
            if other == key:
                return value
        return None

    def _grow(self):
        pairs = [pair for bucket in self.buckets for pair in bucket]
        self.buckets = [[] for _ in range(2 * len(self.buckets))]
        for key, value in pairs:
            self._bucket(key).append((key, value))`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "hash-table",
  title: "Hash Table",
  seoTitle: "Hash Table Visualization: Hashing and Collisions",
  description:
    "See how a hash table finds a name in one look, what a collision is and why the table grows. Store your own names, then read the code.",
  intro:
    "A hash table turns each key into a number and uses that number as the place to store it. To find the key again, it does the same calculation and goes straight there, instead of searching through everything.",
  code: [
    "put(name, phone):",
    "  bucket = hash(name) mod buckets",
    "  add it to that bucket, or replace it",
    "get(name):",
    "  bucket = hash(name) mod buckets",
    "  if name is in that bucket: return its phone",
    '  return "not found"',
  ],
  steps,
  input: [
    { name: "names", label: `Names, up to ${MAX}, of up to 4 letters`, value: "Leo, Mia, Tom, Ida, Max, Sue" },
    { name: "wanted", label: "Name to find", value: "Max" },
  ],
  questions: [
    {
      after: "Turn the name into a number",
      ask: "Ann is 1 + 14 + 14 = 29. Which of the five buckets is that?",
      options: ["Bucket 4", "Bucket 5", "Bucket 2"],
      answer: 0,
      why: "29 divided by 5 leaves 4 over.",
    },
    {
      after: "Finding Eve takes one look",
      ask: "Cat is 24, which also gives bucket 4. But Ann is in there. What now?",
      options: ["Cat replaces Ann", "Cat cannot be stored", "The bucket keeps both"],
      answer: 2,
      why: "Names can share a bucket, and you compare them when you look. Some tables use the next free bucket instead.",
    },
  ],
  notes: [
    {
      title: "A hash table in code",
      paragraphs: ["You will rarely write one yourself: it is dict and set in Python, and Map and Set in JavaScript. This version shows what they do in principle. The real ones are far more refined."],
      code: [{ language: "Python", source: python }],
    },
    {
      title: "How fast is it?",
      list: [
        "Store, find and remove: O(1) on average.",
        "Worst case: O(n), if every key lands in the same bucket.",
        "Memory: O(n), with some places kept empty on purpose.",
      ],
    },
    {
      title: "What makes a good hash?",
      list: [
        "The same key always gives the same number.",
        "Different keys spread evenly over the buckets. Adding up letters is poor at this: Eve and Leo both give 32.",
        "It is quick to calculate.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Expecting the keys to come out sorted. Nearby keys end up far apart, so for ranges or sorting use something else.",
        "Changing a key after storing it. Its number changes, and the table looks in the wrong place.",
        "Making your own hash for passwords. That needs a special, slow kind of hash.",
      ],
    },
  ],
  keywords: ["hash map", "hashmap", "dictionary", "dict", "map", "set", "hashing", "collision", "bucket", "chaining"],
  related: [
    { path: "/algorithms/trie", why: "Finds all words with the same beginning, which a hash table can't." },
    { path: "/system-design/sharding", why: "The same calculation picks a whole machine instead of a bucket." },
    { path: "/algorithms/arrays", why: "Buckets are quick to reach because they are places in an array." },
    { path: "/security/password-hashing", why: "Hashing with another goal: storing passwords so that nobody can read them." },
  ],
};
