import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, line, listing, readNumber } from "../kit";
import { machine, message, traffic, type Place } from "../machines";

const SAVE_MS = 50;
const EMAIL_MS = 1500;
const QUEUE_MS = 5;
const PER_WORKER = 2;

/** How many orders the workers do in a minute. */
const doneIn = (waiting: number, arriving: number, workers: number) => Math.min(waiting + arriving, workers * PER_WORKER);

/** Orders that arrive, get done and are left waiting, minute by minute. */
export function simulate(arriving: number, workers: number, minutes: number) {
  let waiting = 0;
  return Array.from({ length: minutes }, () => {
    const done = doneIn(waiting, arriving, workers);
    waiting += arriving - done;
    return { done, waiting };
  });
}

// Everything stands along one line of the floor, which runs down to the right.
const onLine = (x: number, y = 0): Place => [x - y, x + y];
const phone = onLine(-8);
const shop = onLine(-4.8);
const worker = (i: number) => onLine(6.6, [0, -3.6, 3.6][i]);
const SLOTS = 6; // in a row
const ROWS = 6;
const STEP = 0.98;
const TRAY = 0.2;
/** 0 is the front, next to the workers. A long line folds, so that everybody only ever moves up one place. */
function slot(i: number) {
  const [row, place] = [Math.floor(i / SLOTS), i % SLOTS];
  return onLine(2.6 - (row % 2 ? SLOTS - 1 - place : place) * STEP, -row * STEP);
}
const hands = (i: number) => onLine(4.9, [0, -3.6, 3.6][i]);

type Job = { n: number; tone?: Tone; from?: string };
type Picture = {
  /** Everything in the queue, from the front. What does not fit in the picture is written below it. */
  waiting?: Job[];
  /** What each worker has in its hands. The list is as long as there are workers. */
  workers: (Job | null)[];
  down?: number[];
  noQueue?: boolean;
  names?: string[];
  messages?: Entity[];
  /** A steady stream: how fast orders arrive, and how fast each worker takes them. */
  busy?: { arriving: number; done: number };
};

const job = ({ n, tone, from = "shop" }: Job, host: string, place: Place, z = 0) =>
  message(`job${n}`, host, place, { text: String(n), tone, from, size: 0.76, z });

function draw({ waiting = [], workers, down, noQueue, names = [], messages = [], busy }: Picture): Scene {
  const way = (from: string, to: string, flow?: number) => (flow === undefined ? line(from, to) : traffic(from, to, flow));
  const entities: Entity[] = [
    ...machine("phone", "phone", phone, "customer"),
    ...machine("server", "shop", shop, "shop"),
    way("phone", "shop", busy?.arriving),
  ];
  if (!noQueue) {
    const [x, length] = [2.6 - (SLOTS - 1) * STEP - 0.6, (SLOTS - 1) * STEP + 1.2];
    const folds = Math.min(ROWS, Math.ceil(waiting.length / SLOTS) || 1) - 1;
    const more = waiting.length - SLOTS * ROWS;
    entities.push(
      { kind: "block", id: "queue", at: [x, -0.6 - folds * STEP], size: [length, 1.2 + folds * STEP, TRAY], tone: folds > 0 ? "active" : "muted" },
      { kind: "label", id: "queue-name", at: [x + length / 2 + 1, 1.9], text: more > 0 ? `queue, and ${more} more` : "queue" },
      way("shop", "queue", busy?.arriving),
    );
    waiting.slice(0, SLOTS * ROWS).forEach((item, i) => entities.push(job(item, "queue", slot(i), TRAY)));
  }
  workers.forEach((item, i) => {
    const name = names[i] ?? (down?.includes(i) ? "stopped" : workers.length > 1 ? `worker ${i + 1}` : "worker");
    entities.push(...machine("server", `w${i}`, worker(i), name, { down: down?.includes(i) }), way(noQueue ? "shop" : "queue", `w${i}`, down?.includes(i) ? undefined : busy?.done));
    if (item) entities.push(job(item, `w${i}`, hands(i), noQueue ? 0 : TRAY));
  });
  return { entities: [...entities, ...messages] };
}

const jobs = (...numbers: number[]): Job[] => numbers.map((n) => ({ n }));
/** So many notes in a row, from number `first`. */
const upTo = (length: number, first: number): Job[] => Array.from({ length }, (_, i) => ({ n: first + i }));
/** The last receipt each worker sent, when those who are up took these in turn. */
const lastOf = (numbers: number[], up: boolean[]) =>
  up.map((isUp, i): Job | null => {
    const turn = up.slice(0, i).filter(Boolean).length;
    const n = isUp ? numbers.filter((_, k) => k % up.filter(Boolean).length === turn).at(-1) : undefined;
    return n ? { n, tone: "done" } : null;
  });
const ok = (id: string) => message(id, "phone", onLine(-6.9), { text: "ok", tone: "done", from: "shop", size: 0.76 });
const wait = (ms: number) => `${ms.toLocaleString("en")} ms`;

const steps: Step[] = [
  {
    title: "The customer waits for everything",
    text: `Somebody places an order. The shop saves it, which takes ${SAVE_MS} ms. Then it sends the receipt by email, which takes ${wait(EMAIL_MS)}. Only after that does the customer see “thank you”.`,
    scene: draw({ noQueue: true, workers: [{ n: 1, tone: "active" }], names: ["email sender"] }),
    counters: counters({ "Customer waits": wait(SAVE_MS + EMAIL_MS) }),
  },
  {
    title: "If email stops, orders stop",
    text: "One day the email sender is down. The shop waits for it, gives up, and shows an error. An order is lost because of a receipt that could easily have been sent later.",
    callout: { kind: "watch-out", text: "When one part waits for another, it also fails with it." },
    scene: draw({ noQueue: true, workers: [{ n: 1, tone: "active" }], down: [0] }),
  },
  {
    title: "Leave a note instead",
    text: `Put a queue in between. The shop saves the order, adds a note, “send receipt 1”, and answers the customer at once. Adding the note takes about ${QUEUE_MS} ms.`,
    callout: { kind: "idea", text: "Do now what the customer needs now. Write down the rest for later." },
    scene: draw({ workers: [null], waiting: jobs(1), messages: [ok("ok1")] }),
    counters: counters({ "Customer waits": wait(SAVE_MS + QUEUE_MS) }),
    lines: [0, 1, 2, 3],
  },
  {
    title: "A worker takes the front note",
    text: "A separate program, called a worker, takes the note at the front and sends the email. It still takes a second and a half, but nobody is waiting for it.",
    scene: draw({ workers: [{ n: 1, tone: "active" }] }),
    counters: counters({ "Customer waits": wait(SAVE_MS + QUEUE_MS), Waiting: 0 }),
    lines: [4, 5, 6],
  },
  {
    title: "Say done, then remove it",
    text: "The queue hides the note while the worker has it, but does not delete it yet. When the email is sent, the worker says “done”. Only then is the note removed for good.",
    scene: draw({ workers: [{ n: 1, tone: "done" }] }),
    lines: [7],
  },
  {
    title: "A rush arrives",
    text: "Six orders come in almost together. The shop answers all six customers right away, and six notes line up. Nothing is lost, and nobody sees an error.",
    scene: draw({ workers: [null], waiting: jobs(2, 3, 4, 5, 6, 7), messages: [ok("ok7")], busy: { arriving: 2, done: 0 } }),
    counters: counters({ "Customer waits": wait(SAVE_MS + QUEUE_MS), Waiting: 6 }),
    lines: [0, 1, 2, 3],
  },
  {
    title: "The worker keeps its own pace",
    text: "The worker takes one note at a time, however long the line is. The queue takes in the rush, and the worker catches up when it is quieter.",
    callout: { kind: "idea", text: "A queue turns a sudden peak into steady work." },
    scene: draw({ workers: [{ n: 2, tone: "active" }], waiting: jobs(3, 4, 5, 6, 7) }),
    counters: counters({ Waiting: 5 }),
    lines: [4, 5, 6],
  },
  {
    title: "Add workers to go faster",
    text: "Is the line too long? Start two more workers. Each takes the next note as soon as it is free. The shop does not change, and does not even know how many workers there are.",
    scene: draw({ workers: [{ n: 2, tone: "active" }, { n: 3, tone: "active" }, { n: 4, tone: "active" }], waiting: jobs(5, 6, 7) }),
    counters: counters({ Waiting: 3 }),
    lines: [4, 5],
  },
  {
    title: "A worker stops halfway",
    text: "Worker 2 crashes while it has note 3. It never says “done”. After a set time the queue puts note 3 back in line, and another worker will take it.",
    callout: { kind: "idea", text: "This is why the note is kept until the work is done." },
    scene: draw({
      workers: [{ n: 2, tone: "done" }, null, { n: 4, tone: "done" }],
      down: [1],
      waiting: [{ n: 3, tone: "active" }, ...jobs(5, 6, 7)],
    }),
    counters: counters({ Waiting: 4 }),
    lines: [7],
  },
  {
    title: "The same note can arrive twice",
    text: "What if worker 2 had sent email 3, and crashed just before saying “done”? Then worker 1 sends it again, and the customer gets two receipts. With a payment, that would be serious.",
    callout: { kind: "watch-out", text: "Make every job safe to repeat. For example, first check if receipt 3 was already sent." },
    scene: draw({ workers: [{ n: 3, tone: "active" }, null, { n: 5, tone: "active" }], down: [1], waiting: jobs(6, 7) }),
    counters: counters({ Waiting: 2 }),
    lines: [5, 6],
  },
  {
    title: "A queue cannot fix too few workers",
    text: "Suppose 10 orders arrive every minute, and the workers can do 6. The line grows by 4 each minute, for ever: here it is after four minutes. A queue helps with peaks. It does not make the work go away.",
    callout: { kind: "cost", text: "Watch how old the front note is. If that keeps rising, add workers." },
    scene: draw({ workers: jobs(8, 9, 10).map((j) => ({ ...j, tone: "active" })), waiting: upTo(16, 11), busy: { arriving: 1, done: 0.2 } }),
    counters: counters({ "Arriving each minute": 10, "Done each minute": 6, Waiting: 16 }),
  },
  {
    title: "The whole idea",
    text: "Answer first, and put the slow work in a queue. Workers take it from the front at their own pace. A note is removed only when its work is done, so a crash loses nothing. Now switch to Live, and stop the workers yourself.",
    scene: draw({ workers: [{ n: 27, tone: "done" }, { n: 28, tone: "done" }, { n: 29, tone: "done" }], waiting: jobs(30, 31), busy: { arriving: 0.9, done: 0.3 } }),
  },
];

const ARRIVING = 4;
type Minute = { waiting: number; /** Orders finished so far, and how many of them in this minute. */ finished: number; done: number };

function tell(waiting: number, working: number): Pick<Step, "title" | "text" | "lines"> {
  const canDo = working * PER_WORKER;
  if (working === 0) return { title: "Nobody is working", text: "The notes pile up, but none is lost, and the shop still answers every customer at once. The receipts will only come later.", lines: [0, 1, 2, 3] };
  if (canDo < ARRIVING) return { title: "The queue grows", text: "More notes arrive than one worker can take. Customers do not notice yet, but they wait longer and longer for their receipt.", lines: [4, 5, 6, 7] };
  if (canDo === ARRIVING)
    return waiting > 0
      ? { title: "The line stays as it is", text: "Two workers can do exactly what arrives, and no more. They never catch up. Start the third one.", lines: [4, 5, 6, 7] }
      : { title: "Just enough", text: "Two workers can do exactly what arrives. It works, but after a rush they could never catch up.", lines: [4, 5, 6, 7] };
  return waiting > 0
    ? { title: "They catch up", text: "Three workers can do more than arrives, so the line gets shorter, always from the front.", lines: [4, 5, 6, 7] }
    : { title: "Three workers, no line", text: `${ARRIVING} orders arrive each minute, and the workers can do ${canDo}. Stop some: press them in the picture, or use the buttons below.`, lines: [4, 5, 6, 7] };
}

export const live: Live<Minute> = {
  machines: [0, 1, 2].map((i) => ({ id: `w${i}`, name: `worker ${i + 1}` })),
  every: 2.5,
  start: { waiting: 0, finished: 0, done: 0 },
  next: ({ waiting, finished }, up) => {
    const done = doneIn(waiting, ARRIVING, up.filter(Boolean).length);
    return { waiting: waiting + ARRIVING - done, finished: finished + done, done };
  },
  show: ({ waiting, finished, done }, up) => {
    const working = up.filter(Boolean).length;
    return {
      ...tell(waiting, working),
      scene: draw({
        workers: lastOf(upTo(done, finished - done + 1).map(({ n }) => n), up),
        down: up.flatMap((isUp, i) => (isUp ? [] : [i])),
        waiting: upTo(waiting, finished + 1),
        busy: { arriving: 1, done: 0.5 },
      }),
      counters: counters({ "Arriving each minute": ARRIVING, "Can do each minute": working * PER_WORKER, Waiting: waiting }),
    };
  },
};

export const build: BuildSteps = (values) => {
  const orders = readNumber(values.orders, "Orders each minute", 1, 9);
  const size = readNumber(values.workers, "Workers", 1, 3);
  if (typeof orders === "string") return { error: orders };
  if (typeof size === "string") return { error: size };
  const minutes = simulate(orders, size, 5);
  const canDo = size * PER_WORKER;
  let finished = 0;
  return {
    steps: [
      {
        title: `${count(orders, "order")} a minute, ${count(size, "worker")}`,
        text: `Each worker can send ${PER_WORKER} receipts a minute, so together they can do ${canDo}. Will the line grow?`,
        scene: draw({ workers: Array(size).fill(null) }),
      },
      ...minutes.map(({ done, waiting }, i): Step => {
        const numbers = Array.from({ length: done }, (_, k) => finished + k + 1);
        finished += done;
        return {
          title: `Minute ${i + 1}`,
          text: `${count(orders, "order")} ${orders === 1 ? "arrives" : "arrive"}. The workers send ${done === 1 ? `receipt ${numbers[0]}` : `receipts ${listing(numbers.map(String))}`}. ${
            waiting === 0 ? "Nothing is left waiting." : `${count(waiting, "note")} ${waiting === 1 ? "is" : "are"} left waiting.`
          }`,
          scene: draw({
            workers: lastOf(numbers, Array(size).fill(true)),
            waiting: upTo(waiting, finished + 1),
          }),
          counters: counters({ Done: finished, Waiting: waiting }),
          lines: [4, 5, 6, 7],
        };
      }),
      {
        title: orders > canDo ? "The line keeps growing" : "The workers keep up",
        text:
          orders > canDo
            ? `Every minute, ${orders - canDo} more ${orders - canDo === 1 ? "note is" : "notes are"} added than removed. The queue hides the problem for a while, but only more workers solve it. You need ${Math.ceil(orders / PER_WORKER)}.`
            : `They can do ${canDo} a minute, and ${orders} ${orders === 1 ? "arrives" : "arrive"}. ${orders === canDo ? "But there is no room to spare: after a rush, they would never catch up." : "There is room to spare, so they can catch up after a rush."}`,
        scene: draw({ workers: Array(size).fill(null), waiting: upTo(minutes[4].waiting, finished + 1) }),
        counters: counters({ "Arriving each minute": orders, "Can do each minute": canDo }),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "message-queues",
  title: "Message Queues",
  seoTitle: "Message Queues Explained With Animations",
  description:
    "See how a message queue lets a shop answer at once, survive a rush and lose nothing when a worker crashes. Choose your own orders and workers.",
  intro:
    "A message queue holds work until someone is ready to do it. One program adds messages to the back, and other programs, called workers, take them from the front. Neither has to wait for the other.",
  code: [
    "when an order comes in:",
    "  save the order",
    "  add \"send receipt\" to the back of the queue",
    "  answer the customer",
    "each worker, again and again:",
    "  job = take the front of the queue",
    "  do the job",
    "  say done, so the queue removes it",
  ],
  steps,
  input: [
    { name: "orders", label: "Orders each minute, 1 to 9", value: "6" },
    { name: "workers", label: "Workers, 1 to 3", value: "2" },
  ],
  live: true,
  questions: [
    {
      after: "Add workers to go faster",
      ask: "A worker crashes in the middle of its work. What happens to its note?",
      options: ["It is lost", "The shop must write it again", "It goes back in line"],
      answer: 2,
      why: "The queue only hid the note. It deletes it when the worker says “done”.",
    },
    {
      after: "A worker stops halfway",
      ask: "And if the worker had sent the email, but crashed just before saying “done”?",
      options: ["The email is sent twice", "The email is never sent", "Nothing changes"],
      answer: 0,
      why: "The queue cannot know that the work was finished, so it hands out the note again.",
    },
  ],
  notes: [
    {
      title: "Words you will meet",
      list: [
        "Producer: the program that adds messages. Here, the shop.",
        "Consumer: the program that takes them. Here, the workers.",
        "Acknowledgement: the worker's “done”.",
        "Visibility timeout: how long the queue waits for “done” before it offers the message again.",
        "Dead-letter queue: where messages go after failing too many times, so that a person can look at them.",
      ],
    },
    {
      title: "How often is a message delivered?",
      list: [
        "At least once: nothing is lost, but a message may come twice. This is what most queues promise, and what this lesson shows.",
        "At most once: never twice, but a crash can lose a message.",
        "Exactly once: hard to promise in general. In practice, use at least once and make each job safe to repeat.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using a queue when the customer needs the result straight away.",
        "Expecting messages in perfect order when several workers run at once.",
        "Retrying a broken message for ever. Set a limit, and then move it aside.",
        "Not watching the length and age of the line until customers complain.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: [
        "Use a queue for work that can happen a little later: emails, invoices, resizing pictures, reports. It also helps when requests come in bursts, or when one part of a system must keep working while another is down.",
      ],
    },
  ],
  keywords: ["queue", "producer", "consumer", "worker", "background job", "kafka", "rabbitmq", "sqs", "asynchronous", "idempotent", "retry"],
  related: [
    { path: "/algorithms/queue", why: "The same first-in, first-out line, inside a single program." },
    { path: "/system-design/load-balancing", why: "Sharing work out at once, instead of letting it wait." },
  ],
};
