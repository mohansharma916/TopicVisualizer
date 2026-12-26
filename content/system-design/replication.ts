import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, line, readNumber, thousands } from "../kit";
import { machine, message, leftOf, rightOf, traffic, type Place } from "../machines";

const names = ["primary", "one", "two"] as const;
type Name = (typeof names)[number];
const places: Record<Name | "app", Place> = { app: [-8, 6.6], primary: [-0.5, 6.6], one: [6.5, 0], two: [6.5, 13.2] };

type Lines = [Name | "app", Name][];

type Picture = {
  /** The price each database holds. Left out, it is not there yet. */
  prices: Partial<Record<Name, string>>;
  /** Databases to mark, because they hold something newer or older than the others. */
  marks?: Partial<Record<Name, Tone>>;
  lines?: Lines;
  labels?: Partial<Record<Name, string>>;
  leader?: Name;
  down?: Name;
  messages?: Entity[];
  /** Customers ask all the time, along every line. */
  busy?: boolean;
};

const copying: Lines = [["app", "primary"], ["primary", "one"], ["primary", "two"]];
const reading: Lines = [["app", "primary"], ["app", "one"], ["app", "two"]];

function draw({ prices, marks = {}, lines = copying, labels = {}, leader = "primary", down, messages = [], busy }: Picture): Scene {
  const entities: Entity[] = [...machine("server", "app", places.app, "shop")];
  for (const name of names) {
    const price = prices[name];
    if (!price) continue;
    const label = labels[name] ?? (name === leader ? "primary" : "replica");
    entities.push(...machine("database", name, places[name], label, { down: name === down }));
    entities.push(message(`${name}-${price}`, name, rightOf(places[name]), { text: price, tone: marks[name], from: name === leader ? "app" : leader }));
  }
  for (const [a, b] of lines) if (a === "app" || (prices[a] && prices[b])) entities.push(busy ? traffic(a, b) : line(a, b));
  return { entities: [...entities, ...messages] };
}

const all = (price: string) => ({ primary: price, one: price, two: price });
const ask = (id: string, at: Name) => message(id, at, leftOf(places[at]), { text: "?", from: "app" });
const answer = (id: string, text: string, from: Name, tone: Tone = "done") => message(id, "app", rightOf(places.app), { text, tone, from });
const upToDate = (n: number) => counters({ "Copies up to date": `${n} of 3` });

const steps: Step[] = [
  {
    title: "One database holds everything",
    text: "A shop keeps its prices in one database. A lamp costs 10. If this machine stops, the shop stops. If its disk breaks, the prices are gone.",
    scene: draw({ prices: { primary: "10" }, lines: [["app", "primary"]], marks: { primary: "active" }, labels: { primary: "database" } }),
    counters: counters({ "Copies of the data": 1 }),
  },
  {
    title: "Keep copies on other machines",
    text: "Add two more databases, and give each a full copy of the data. They are called replicas. Now a broken disk loses nothing. But three copies must be kept the same.",
    scene: draw({ prices: all("10") }),
    counters: counters({ "Copies of the data": 3 }),
  },
  {
    title: "Send every change to one place",
    text: "The lamp now costs 12. The shop sends this change to one database only, called the primary. All changes go there, so there is one clear order of what happened first.",
    scene: draw({ prices: { ...all("10"), primary: "12" }, marks: { primary: "done" } }),
    counters: upToDate(1),
    lines: [0, 1],
  },
  {
    title: "The primary passes it on",
    text: "The primary sends the change to each replica, which makes the same change to its own copy. Changes arrive in the same order everywhere, so all copies end up the same.",
    callout: { kind: "idea", text: "Write to one, copy to the rest." },
    scene: draw({ prices: all("12"), marks: { primary: "done", one: "done", two: "done" } }),
    counters: upToDate(3),
    lines: [2],
  },
  {
    title: "Any copy can answer a question",
    text: "Most shops are read far more often than they are changed. Customers' questions can be shared between all three databases, so together they answer about three times as many.",
    scene: draw({ prices: all("12"), lines: reading, busy: true, messages: names.map((name) => ask(`ask-${name}`, name)) }),
    counters: counters({ "Databases answering": 3 }),
    lines: [4],
  },
  {
    title: "A copy can be out of date",
    text: "The price changes to 15. One replica has it, but the other is slower and still says 12. A customer who asks there gets the old price. This delay is called replication lag.",
    callout: { kind: "watch-out", text: "After changing something, read it back from the primary. Otherwise your own change may seem lost." },
    scene: draw({
      prices: { primary: "15", one: "15", two: "12" },
      marks: { primary: "done", one: "done", two: "active" },
      lines: [...copying, ["app", "two"]],
      messages: [answer("old", "12", "two", "active")],
    }),
    counters: upToDate(2),
    lines: [4],
  },
  {
    title: "Should the shop wait for the copies?",
    text: "The price changes to 18. The primary can say “ok” at once, which is fast. Or it can wait until a replica has the change too, which is slower but safer.",
    callout: { kind: "cost", text: "Waiting is called synchronous. Not waiting is called asynchronous." },
    scene: draw({ prices: { ...all("15"), primary: "18" }, marks: { primary: "done" }, messages: [answer("ok", "ok", "primary")] }),
    counters: upToDate(1),
    lines: [0, 1, 3],
  },
  {
    title: "The primary stops",
    text: "Right then, the primary fails. The replicas still have their copies, so customers can still read prices. But no price can be changed, because every change must go to the primary.",
    scene: draw({ prices: { ...all("15"), primary: "18" }, down: "primary", labels: { primary: "stopped" } }),
  },
  {
    title: "A replica takes over",
    text: "The system picks the replica with the newest data and makes it the primary. The shop sends its changes there from now on. This switch is called failover, and it takes seconds to minutes.",
    callout: { kind: "watch-out", text: "The price 18 was never copied, so it is lost. That is the risk of not waiting." },
    scene: draw({
      prices: { ...all("15"), primary: "18" },
      down: "primary",
      leader: "one",
      labels: { primary: "stopped", one: "new primary" },
      marks: { one: "done" },
      lines: [["app", "one"], ["one", "two"]],
    }),
    lines: [5],
  },
  {
    title: "The old primary must step back",
    text: "When the old machine returns, it still thinks it is the primary. Two primaries would each accept different changes. So it must become a replica, drop its own version and copy from the new primary.",
    scene: draw({
      prices: all("15"),
      leader: "one",
      labels: { primary: "replica", one: "primary" },
      marks: { one: "done" },
      lines: [["app", "one"], ["one", "two"], ["one", "primary"]],
    }),
    counters: upToDate(3),
  },
  {
    title: "The whole idea",
    text: "Keep full copies on several machines. Send changes to one, and let it pass them on. Read from any, but expect a small delay. If the primary stops, a replica takes its place.",
    scene: draw({ prices: all("15"), leader: "one", labels: { primary: "replica", one: "primary" }, lines: [["app", "one"], ["one", "two"], ["one", "primary"]] }),
  },
];

/** What a replica says when asked some time after a change. */
export const readBack = (copyTime: number, askedAfter: number) => (askedAfter < copyTime ? "old" : "new");

export const build: BuildSteps = (values) => {
  const delay = readNumber(values.delay, "The copying time", 1, 60_000);
  const wait = readNumber(values.wait, "The waiting time", 0, 60_000);
  if (typeof delay === "string") return { error: delay };
  if (typeof wait === "string") return { error: wait };
  const isOld = readBack(delay, wait) === "old";
  const written = { ...all("10"), primary: "12" };
  const at = (time: number, step: Omit<Step, "counters">): Step => ({ ...step, counters: counters({ Time: `${thousands(time)} ms` }) });
  const copied = at(delay, {
    title: `The copies arrive after ${thousands(delay)} ms`,
    text: "Both replicas now hold 12 as well. From this moment, every database gives the same answer.",
    scene: draw({ prices: all("12"), marks: { primary: "done", one: "done", two: "done" } }),
    lines: [2],
  });
  const asked = at(wait, {
    title: isOld ? "You read the old price" : "You read the new price",
    text: `You ask a replica after ${thousands(wait)} ms. The copy takes ${thousands(delay)} ms, so it ${
      isOld ? "has not arrived yet, and the replica says 10. Your own change seems to be lost, although it is safe in the primary." : "is already there, and the replica says 12."
    }`,
    scene: draw({
      prices: isOld ? written : all("12"),
      marks: isOld ? { primary: "done", two: "active" } : { primary: "done", one: "done", two: "done" },
      lines: [...copying, ["app", "two"]],
      messages: [answer("answer", isOld ? "10" : "12", "two", isOld ? "active" : "done")],
    }),
    lines: [4],
  });
  return {
    steps: [
      { title: "The lamp costs 10 everywhere", text: "You are about to change the price to 12, and then read it back from a replica.", scene: draw({ prices: all("10") }) },
      at(0, {
        title: "You change the price to 12",
        text: "The primary has the new price and says ok. The change now sets out to the replicas.",
        scene: draw({ prices: written, marks: { primary: "done" }, messages: [answer("ok", "ok", "primary")] }),
        lines: [0, 1, 3],
      }),
      ...(isOld ? [asked, copied] : [copied, asked]),
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "replication",
  title: "Replication",
  seoTitle: "Database Replication Explained With Animations",
  description:
    "See how a primary database copies changes to replicas, why a replica can be out of date, and what failover does. Set your own copying delay.",
  intro:
    "Replication keeps full copies of a database on several machines. Changes go to one machine, the primary, which passes them to the others. The data survives a broken machine, and more machines can answer questions.",
  code: [
    "write(change):",
    "  primary saves the change",
    "  primary sends it to every replica",
    "  say ok, now or once a replica has it",
    "read(question): ask any copy",
    "if the primary stops: promote a replica",
  ],
  steps,
  input: [
    { name: "delay", label: "Copying to a replica takes, in ms", value: "200" },
    { name: "wait", label: "You read after, in ms", value: "50" },
  ],
  questions: [
    {
      after: "Any copy can answer a question",
      ask: "The price changes. A moment later, a customer asks a replica. What might they see?",
      options: ["An error", "The old price", "No price"],
      answer: 1,
      why: "The change needs a moment to reach every copy.",
    },
    {
      after: "Should the shop wait for the copies?",
      ask: "The primary stops. What can customers still do?",
      options: ["See prices", "Change prices", "Nothing"],
      answer: 0,
      why: "The replicas have copies to read from. But every change has to go to the primary.",
    },
  ],
  notes: [
    {
      title: "Wait for the copies or not?",
      list: [
        "Asynchronous: say ok at once. Fast, but the newest changes can be lost if the primary stops.",
        "Synchronous: wait for a replica first. Those changes survive, but each one is slower, and a slow replica slows everything.",
        "A common middle way is to wait for one replica and let the others follow.",
      ],
    },
    {
      title: "Other ways to arrange the copies",
      list: [
        "Several primaries: each region accepts changes. Two people can then change the same thing at once, and the system must settle it.",
        "No primary: write to several copies and read from several, so that the two groups always share at least one. This is called a quorum.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Treating replicas as a backup. If someone deletes a table by mistake, the replicas delete it too. Keep real backups as well.",
        "Reading from a replica straight after a change and expecting to see it.",
        "Never trying the failover until the day it is needed.",
        "Adding replicas to handle more changes. Every replica must make every change, so replicas only help with reading.",
      ],
    },
  ],
  keywords: ["database", "primary", "replica", "master slave", "failover", "replication lag", "read replica", "synchronous", "asynchronous"],
  related: [
    { path: "/system-design/sharding", why: "Replicas share the reading. Sharding shares the writing and the storage." },
    { path: "/system-design/load-balancing", why: "How questions are shared out between machines." },
  ],
};
