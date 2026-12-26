import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { bars, count, counters, letterSum, letterSums, line, listing, readNames, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, traffic, type Place } from "../machines";

export const shardFor = (name: string, shards: number) => letterSum(name) % shards;

const people = ["Ann", "Ben", "Cat", "Dan", "Eve", "Jan", "Sam", "Zoe"];
export const byLetter = (name: string) => (name < "J" ? 0 : name < "S" ? 1 : 2);

const app: Place = [-8.5, 8.7];
const shard = (i: number): Place => [-1.5, i * 5.8];
const SIZE = 0.9;
const STEP = 1.95;

type Picture = {
  users: string[];
  shards: number;
  where: (name: string) => number;
  tone?: (name: string) => Tone | undefined;
  hot?: number;
  messages?: Entity[];
  /** Everybody is using the app, so a shard with more users gets more traffic. */
  busy?: boolean;
};

function draw({ users, shards, where, tone = () => undefined, hot, messages = [], busy }: Picture): Scene {
  const entities: Entity[] = [...machine("server", "app", app, "web server")];
  const used = Array(shards).fill(0);
  for (let i = 0; i < shards; i++) {
    entities.push(...machine("database", `shard${i}`, shard(i), "", { text: String(i), tone: i === hot ? "active" : undefined }));
    const share = users.filter((name) => where(name) === i).length / (users.length / shards);
    entities.push(busy ? traffic("app", `shard${i}`, share) : line("app", `shard${i}`));
  }
  for (const name of users) {
    const i = where(name);
    entities.push(message(name, `shard${i}`, rightOf(shard(i), used[i]++, STEP), { text: name, tone: tone(name), from: "app", size: SIZE }));
  }
  return { entities: [...entities, ...messages] };
}

/** All users in one database, in two rows. */
const crowded = (): Scene => {
  const place: Place = [-1.5, 8.7];
  return {
    entities: [
      ...machine("server", "app", app, "web server"),
      ...machine("database", "shard0", place, "database", { tone: "active" }),
      traffic("app", "shard0", 2),
      ...people.map((name, i) => {
        const [across, down] = rightOf(place, i % 4, STEP);
        return message(name, "shard0", [across, down + (i < 4 ? -2 : 2)], { text: name, from: "app", size: SIZE });
      }),
    ],
  };
};

const moving = (users: string[], from: number, to: number) => users.filter((name) => shardFor(name, from) !== shardFor(name, to));
const moved = moving(people, 3, 4);
const by = (shards: number) => (name: string) => shardFor(name, shards);
const placed = { users: people, shards: 3, where: by(3) };
const sizes = (users: string[], shards: number, where: (name: string) => number) =>
  Array.from({ length: shards }, (_, i) => ({ label: `Shard ${i}`, value: String(users.filter((name) => where(name) === i).length) }));

const steps: Step[] = [
  {
    title: "One database is full",
    text: "Every user of a popular app is in one database. Its disk is nearly full, and it cannot keep up with all the changes. Copies would not help: each copy holds everything, and must make every change too.",
    scene: crowded(),
    counters: counters({ "Users in it": people.length }),
  },
  {
    title: "Split the users across machines",
    text: "Give each machine only a part of the users. Each part is called a shard. Three machines can store three times as much and share the changes. Here we split by first letter: A to I, J to R, S to Z.",
    callout: { kind: "idea", text: "A replica holds all of the data. A shard holds a part of it." },
    scene: draw({ ...placed, where: byLetter }),
    counters: sizes(people, 3, byLetter),
  },
  {
    title: "Splitting by letter is uneven",
    text: "Many names start with an early letter, so shard 0 has five users and shard 1 has one. The full machine is slow while the others have little to do. A machine like this is called a hot spot.",
    scene: draw({ ...placed, where: byLetter, hot: 0, busy: true }),
    counters: sizes(people, 3, byLetter),
  },
  {
    title: "Let a calculation choose",
    text: `Turn the name into a number, called a hash. We add up its letters, where A is 1 and Z is 26. Ann is ${letterSums("Ann")} = ${letterSum("Ann")}. Divide by 3 machines, and ${letterSum("Ann") % 3} is left over. So Ann lives in shard ${shardFor("Ann", 3)}.`,
    scene: draw({ ...placed, users: ["Ann"], tone: () => "done" }),
    counters: counters({ [`${letterSum("Ann")} mod 3`]: shardFor("Ann", 3) }),
    lines: [0, 1, 2],
  },
  {
    title: "Every user has one place",
    text: "Do the same for everyone. The numbers have nothing to do with how common a letter is, so the users spread out: three, three and two.",
    scene: draw({ ...placed, busy: true }),
    counters: sizes(people, 3, by(3)),
    lines: [0, 1, 2],
  },
  {
    title: "Finding one user asks one machine",
    text: `Eve logs in. The server does the same calculation: ${letterSums("Eve")} = ${letterSum("Eve")}, and ${letterSum("Eve") % 3} is left over. It goes straight to shard ${shardFor("Eve", 3)}, and the others are not disturbed.`,
    scene: draw({
      ...placed,
      tone: (name) => (name === "Eve" ? "done" : undefined),
      messages: [message("find", `shard${shardFor("Eve", 3)}`, leftOf(shard(shardFor("Eve", 3))), { text: "?", from: "app" })],
    }),
    counters: counters({ "Machines asked": "1 of 3" }),
    lines: [3],
  },
  {
    title: "Some questions ask every machine",
    text: "“Who joined this week?” No calculation can say where those users are, so all three shards must be asked and the answers put together. This is as slow as the slowest machine.",
    callout: { kind: "watch-out", text: "Split by the thing you look up most often. It is hard to change later." },
    scene: draw({
      ...placed,
      messages: [0, 1, 2].map((i) => message(`find${i}`, `shard${i}`, leftOf(shard(i)), { text: "?", from: "app" })),
    }),
    counters: counters({ "Machines asked": "3 of 3" }),
    lines: [4],
  },
  {
    title: "Add a fourth machine",
    text: "The app grows, so we add shard 3. Now the rule must divide by 4 instead of 3. What is left over changes for most names, and so does the place where they should live.",
    scene: draw({ ...placed, shards: 4, tone: (name) => (moved.includes(name) ? "active" : undefined) }),
    counters: counters({ "In the wrong place": `${moved.length} of ${people.length}` }),
    lines: [2],
  },
  {
    title: `${moved.length} of ${people.length} users must move`,
    text: `${listing(moved)} all change machines. With millions of users, this means copying most of the data while the app is running.`,
    callout: { kind: "cost", text: "Going from 3 to 4 machines this way moves about three quarters of everything." },
    scene: draw({ users: people, shards: 4, where: by(4), tone: (name) => (moved.includes(name) ? "active" : undefined) }),
    counters: sizes(people, 4, by(4)),
    lines: [2],
  },
  {
    title: "A better rule moves far fewer",
    text: "Consistent hashing gives each machine its own stretch of the numbers. A new machine takes over parts of those stretches, and everything else stays.",
    callout: { kind: "idea", text: "Move only what the new machine should hold: about 1 in 4, not 3 in 4." },
    scene: {
      entities: bars([
        { name: "ring", value: 25, label: "25%" },
        { name: "mod", value: 75, label: "75%" },
      ]),
    },
  },
  {
    title: "The whole idea",
    text: "When one machine cannot hold the data or keep up with the changes, split the data. Let a calculation decide where each item lives, so anyone can find it again. Plan for adding machines from the start.",
    scene: draw({ users: people, shards: 4, where: by(4), busy: true }),
  },
];

export const build: BuildSteps = (values) => {
  const shards = readNumber(values.shards, "Machines", 2, 3);
  if (typeof shards === "string") return { error: shards };
  const users = readNames(values.names, 2, 8);
  if (typeof users === "string") return { error: users };
  const change = moving(users, shards, shards + 1);
  return {
    steps: [
      ...users.map((name, i): Step => {
        const place = shardFor(name, shards);
        return {
          title: `${name} goes to shard ${place}`,
          text: `${letterSums(name)}${name.length > 1 ? ` = ${letterSum(name)}` : ""}. Divide ${letterSum(name)} by ${shards}, and ${place} is left over.`,
          scene: draw({ users: users.slice(0, i + 1), shards, where: by(shards), tone: (other) => (other === name ? "done" : undefined) }),
          counters: sizes(users.slice(0, i + 1), shards, by(shards)),
          lines: [0, 1, 2],
        };
      }),
      {
        title: `Add shard ${shards}`,
        text: `Now we divide by ${shards + 1}. ${change.length === 0 ? "By luck, nobody has to move." : `${listing(change)} ${change.length === 1 ? "is" : "are"} now in the wrong place.`}`,
        scene: draw({ users, shards: shards + 1, where: by(shards), tone: (name) => (change.includes(name) ? "active" : undefined) }),
        counters: counters({ "In the wrong place": `${change.length} of ${users.length}` }),
        lines: [2],
      },
      {
        title: `${change.length} of ${count(users.length, "user")} moved`,
        text: "Everyone is where the new rule expects them. The more users you have, the closer the share that moves gets to the average for this rule.",
        scene: draw({ users, shards: shards + 1, where: by(shards + 1), tone: (name) => (change.includes(name) ? "active" : undefined) }),
        counters: sizes(users, shards + 1, by(shards + 1)),
        lines: [2],
      },
    ],
  };
};

export const python = `import hashlib

def shard_for(key, shards):
    digest = hashlib.sha256(key.encode()).digest()
    return int.from_bytes(digest[:8], "big") % shards`;

export const lesson: Lesson = {
  subject: "system-design",
  slug: "sharding",
  title: "Sharding",
  seoTitle: "Database Sharding Explained With Animations",
  description:
    "See how a database is split across machines, how a hash decides where each user lives, and why adding a machine moves most of them.",
  intro:
    "Sharding splits a database into parts and puts each part on its own machine. A calculation on each item's key says which machine holds it. This lets a system store more data and accept more changes than one machine could.",
  code: [
    "shard_for(name):",
    "  number = add up the letters, A = 1 to Z = 26",
    "  return number mod how many shards",
    "find one user: ask shard_for(name)",
    "any other question: ask every shard",
  ],
  steps,
  input: [
    { name: "names", label: "Names, up to 8, of up to 4 letters", value: "Mia, Tom, Leo, Ida, Max, Sue" },
    { name: "shards", label: "Machines, 2 or 3", value: "2" },
  ],
  questions: [
    {
      after: "Every user has one place",
      ask: "Eve logs in. How many machines must be asked for her data?",
      options: ["All three", "Two", "One"],
      answer: 2,
      why: "The same calculation as before says where she lives.",
    },
    {
      after: "Add a fourth machine",
      ask: "The rule now divides by 4 and no longer by 3. How many of the 8 users must move?",
      options: ["None", "2", "6"],
      answer: 2,
      why: "What is left over changes for most of them.",
    },
  ],
  notes: [
    {
      title: "A real hash function",
      paragraphs: [
        "Adding up letters is easy to follow, but it gives many names the same number. Real systems use a function that mixes its input well. In Python, avoid the built-in hash() for this: for text, it gives different numbers each time the program starts.",
      ],
      code: [{ language: "Python", source: python }],
    },
    {
      title: "Ways to split the data",
      list: [
        "By hash, as in this lesson. Spreads items evenly, but neighbours end up far apart.",
        "By range, such as dates or letters. Good for questions like “everything from May”, but one range can become a hot spot.",
        "By place, such as one shard for each country. Keeps data near its users.",
        "With a lookup table that says where each item lives. Flexible, but the table must never fail.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Sharding too early. A bigger machine, a cache and read replicas are simpler, so try them first.",
        "Choosing a key that puts very busy items together. One celebrity can overload a whole shard.",
        "Forgetting that a change across two shards is hard to make all at once.",
        "Having no replicas. Each shard still needs copies, or losing one machine loses that part of the data.",
      ],
    },
  ],
  keywords: ["shard", "partition", "partitioning", "hash", "consistent hashing", "shard key", "hot spot", "database", "horizontal scaling"],
  related: [
    { path: "/system-design/replication", why: "Each shard also needs copies. This is how they are kept the same." },
    { path: "/algorithms/hash-table", why: "The same calculation, inside one program." },
  ],
};
