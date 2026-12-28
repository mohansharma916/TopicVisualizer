import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { big } from "../ai";
import { bucket } from "../aws";
import { count, counters, line, readNumber, thousands } from "../kit";
import { machine, type Place } from "../machines";
import { note } from "../security";

/** What an account may use in one Region before it asks for more. New accounts start with less. */
export const LIMIT = 1000;
const PER_SECOND = 10 * LIMIT;

/** How many environments are busy at the same time, on average. */
export const atOnce = (perSecond: number, ms: number) => Math.ceil((perSecond * ms) / 1000);

/** Gives each request a free environment, or makes a new one. Requests are the times they arrive, and all take equally long. */
export function serve(arrivals: number[], ms: number) {
  const freeAt: number[] = [];
  return arrivals.map((time) => {
    const free = freeAt.findIndex((until) => until <= time);
    const environment = free < 0 ? freeAt.length : free;
    freeAt[environment] = time + ms;
    return { environment, isCold: free < 0 };
  });
}

type Environment = { text: string; tone?: Tone; name?: string };
type Sent = { id: string; text: string; to: number | "lambda"; tone?: Tone };
type Picture = { environments?: Environment[]; sent?: Sent[]; source?: "phone" | "bucket"; name?: string; red?: boolean; extra?: Entity[] };

const place = (i: number, of: number): Place => [8, (i - (of - 1) / 2) * 5.4];

function draw({ environments = [], sent = [], source = "phone", name, red, extra = [] }: Picture): Scene {
  return {
    entities: [
      ...(source === "phone" ? machine("phone", "source", [-11, 0], name ?? "customers") : bucket("source", [-11, 0], name ?? "bucket")),
      ...big("lambda", [-2.5, 0], "Lambda", { tone: red ? "active" : undefined }),
      line("source", "lambda"),
      ...environments.flatMap(({ text, tone, name: below }, i) => {
        const [across, down] = place(i, environments.length);
        return [...big(`env${i}`, [across, down], text, { tone, height: 0.8 }), line("lambda", `env${i}`), ...(below ? [{ kind: "label", id: `env${i}-name`, at: [(across + 3.6 + down) / 2, (down - across - 3.6) / 2], text: below } satisfies Entity] : [])];
      }),
      ...sent.map(({ id, text, to, tone }) => {
        const [across, down] = to === "lambda" ? [-6.4, 1.8] : place(to, environments.length);
        return note(id, to === "lambda" ? [across, down] : [across - 3.6, down + 0.9], text, { host: to === "lambda" ? "lambda" : `env${to}`, from: "source", tone });
      }),
      ...extra,
    ],
  };
}

const [first, second, third] = serve([0, 1000, 1200], 500);

const steps: Step[] = [
  {
    title: "A server that mostly waits",
    text: "When a customer uploads a photo, your shop must make a small copy of it. That takes half a second, perhaps forty times a day. For these twenty seconds, you rent, update and watch a server around the clock.",
    scene: { entities: [...machine("phone", "source", [-11, 0], "customers"), ...machine("server", "server", [2, 0], "waiting", { load: 0.01 }), line("source", "server")] },
    counters: counters({ "Work each day": "20 s", "You pay for": "24 h" }),
  },
  {
    title: "Hand over only the function",
    text: "With Lambda, you give AWS a piece of code instead: a function that takes a photo and returns a small one. AWS finds a machine for it, starts it and stops it. You pay for the time it runs, and nothing while nobody needs it.",
    scene: draw({ extra: [note("code", [8, 0], "make_small(photo)", { tone: "done" })] }),
    counters: counters({ "You pay for": "20 s" }),
  },
  {
    title: "Something happens, and it runs",
    text: "A function does not run by itself. An event starts it: a new object in an S3 bucket, a request to a web address, a message in a queue, or the clock. The event tells the function what happened, here the name of the new photo.",
    scene: draw({ source: "bucket", sent: [{ id: "event", text: "new: cat.jpg", to: "lambda", tone: "active" }] }),
    lines: [0],
  },
  {
    title: "The first call starts cold",
    text: "Nothing is ready yet. Lambda makes an environment: it fetches your code, starts the language, and runs everything outside the function, such as opening a connection. Only then does your function begin. This wait is a cold start.",
    callout: { kind: "cost", text: "Usually from under 100 milliseconds to over one second, and you pay for it." },
    scene: draw({ source: "bucket", environments: [{ text: "cold", tone: "active", name: "starting" }], sent: [{ id: "event", text: "cat.jpg", to: first.environment, tone: "active" }] }),
    counters: counters({ Environments: 1, "Cold starts": 1 }),
    lines: [1, 3, 5],
  },
  {
    title: "The second one is warm",
    text: "After the answer, Lambda freezes the environment and keeps it for a while. The next photo arrives a second later and finds everything ready. What was set up outside the function is still there, so do slow things there.",
    callout: { kind: "idea", text: "In real use, usually fewer than one call in a hundred starts cold." },
    scene: draw({ source: "bucket", environments: [{ text: "warm", tone: "done", name: "ready" }], sent: [{ id: "event2", text: "dog.jpg", to: second.environment, tone: "done" }] }),
    counters: counters({ Environments: 1, "Cold starts": 1 }),
    lines: [1, 5, 6],
  },
  {
    title: "Two at the same moment",
    text: "While dog.jpg is still being made, a third photo comes. An environment works on one request at a time. So Lambda makes a second one, and this photo has to wait for a cold start of its own.",
    scene: draw({
      source: "bucket",
      environments: [{ text: "busy", tone: "done", name: "dog.jpg" }, { text: third.isCold ? "cold" : "warm", tone: "active", name: "starting" }],
      sent: [{ id: "event3", text: "owl.jpg", to: third.environment, tone: "active" }],
    }),
    counters: counters({ Environments: 2, "Cold starts": 2 }),
    lines: [2, 3],
  },
  {
    title: "How many will it be?",
    text: `Multiply the requests in a second by the seconds each one takes. 100 requests of half a second keep ${atOnce(100, 500)} environments busy. Make the function twice as fast, and ${atOnce(100, 250)} are enough. Lambda does the counting for you.`,
    scene: draw({ environments: [1, 2, 3].map((n) => ({ text: n < 3 ? `no. ${n}` : `no. ${atOnce(100, 500)}`, tone: "done" as const })), sent: [{ id: "many", text: "100 a second", to: "lambda" }] }),
    counters: counters({ "Each second": 100, "Each takes": "0.5 s", "At the same time": atOnce(100, 500) }),
    lines: [1, 2],
  },
  {
    title: "There is a limit",
    text: `At first, all your functions in a Region share ${thousands(LIMIT)} environments, and new accounts get fewer. Whatever comes on top is refused with the error 429. A photo can be tried again later. A customer who is waiting sees the error.`,
    callout: { kind: "watch-out", text: "Reserve a share for your important functions, so that another one cannot use everything up." },
    scene: draw({ red: true, environments: [1, 2, 3].map((n) => ({ text: n < 3 ? `no. ${n}` : thousands(LIMIT), tone: "done" as const })), sent: [{ id: "refused", text: "429", to: "lambda", tone: "active" }] }),
    counters: counters({ "At the same time": thousands(LIMIT), Limit: thousands(LIMIT) }),
    lines: [2, 4],
  },
  {
    title: "It forgets, and it ends",
    text: "Lambda throws environments away without asking you, and the next request may reach another one. So keep nothing important inside: write it to S3 or a database. And one call may run for at most 30 minutes.",
    scene: draw({ environments: [{ text: "gone", tone: "muted" }, { text: "warm", tone: "done", name: "empty" }], sent: [{ id: "again", text: "my basket?", to: 1, tone: "active" }] }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "You bring a function, and an event starts it. Lambda makes as many environments as are needed at once, and none when nobody comes. It fits work that comes and goes. For steady, heavy work all day, a server is often cheaper.",
    scene: draw({ environments: [{ text: "warm", tone: "done" }, { text: "warm", tone: "done" }], sent: [{ id: "event", text: "event", to: 0, tone: "done" }] }),
  },
];

const SHOWN = 4;

/** The learner sends traffic to a function, and sees how many environments it takes. */
export const build: BuildSteps = (values) => {
  const perSecond = readNumber(values.requests, "Requests in a second", 1, 20000);
  const ms = readNumber(values.ms, "Milliseconds for each", 1, 60000);
  if (typeof perSecond === "string") return { error: perSecond };
  if (typeof ms === "string") return { error: ms };
  const needed = atOnce(perSecond, ms);
  const isRefused = needed > LIMIT || perSecond > PER_SECOND;
  const running = Math.min(needed, LIMIT);
  const shown: Environment[] = Array.from({ length: Math.min(running, SHOWN) }, (_, i) => ({ text: i === SHOWN - 1 ? thousands(running) : `no. ${i + 1}`, tone: "done" }));
  const arriving: Sent = { id: "many", text: `${thousands(perSecond)} a second`, to: "lambda" };
  const facts = { "Each second": thousands(perSecond), "Each takes": `${thousands(ms)} ms` };
  const half = atOnce(perSecond, ms / 2);
  return {
    steps: [
      {
        title: "One alone",
        text: `A call takes ${thousands(ms)} ms. One environment works on one call at a time. ${perSecond * ms <= 1000 ? "On average, it can keep up alone." : "While it works, the next calls are already here, so it needs help."}`,
        scene: draw({ environments: [{ text: "no. 1", tone: "done" }], sent: [arriving] }),
        counters: counters(facts),
        lines: [0, 1],
      },
      {
        title: `${count(needed, "environment")} at the same time`,
        text: `${thousands(perSecond)} requests × ${thousands(ms)} ms ÷ 1,000 is about ${thousands(needed)}. ${needed > SHOWN ? `The picture shows ${SHOWN} of them. ` : ""}This is the average. When several arrive at once, Lambda makes a few more.`,
        scene: draw({ environments: shown, sent: [arriving] }),
        counters: counters({ ...facts, "At the same time": thousands(needed) }),
        lines: [2, 3],
      },
      {
        title: isRefused ? "Too much for the first limit" : "Inside the first limit",
        text:
          needed > LIMIT
            ? `An account starts with ${thousands(LIMIT)} or fewer. The rest is refused with the error 429. Ask AWS for more, or make the function faster: in half the time, it would need ${thousands(half)}.`
            : isRefused
              ? `${thousands(needed)} environments would do. But with a limit of ${thousands(LIMIT)}, Lambda answers at most ${thousands(PER_SECOND)} requests a second that wait for a reply. The rest gets the error 429.`
              : `An account starts with up to ${thousands(LIMIT)} for all its functions together, so there is room for ${thousands(LIMIT - needed)} more. In half the time, this function would need ${thousands(half)}.`,
        scene: draw({ red: isRefused, environments: shown, sent: [isRefused ? { id: "refused", text: "429", to: "lambda", tone: "active" } : arriving] }),
        counters: counters({ "At the same time": thousands(needed), Limit: thousands(LIMIT) }),
        lines: isRefused ? [2, 4] : [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "aws",
  slug: "lambda",
  title: "Lambda: Code Without a Server",
  seoTitle: "AWS Lambda and Cold Starts, Explained Visually",
  description: "See what happens when an event starts an AWS Lambda function: cold starts, warm starts, one environment for each request, and the limit. Try your numbers.",
  intro:
    "AWS Lambda runs a function of yours whenever something happens, and you do not manage a server for it. The first call has to wait until an environment is made, which is called a cold start. Later calls use it again, and calls at the same moment each get their own.",
  code: [
    "an event arrives",
    "  a free environment? use it (warm)",
    "  none free, and below the limit?",
    "    fetch code, start, set up (cold)",
    "  over the limit: refuse, 429",
    "  answer = handler(event)",
    "  freeze it, keep it for a while",
  ],
  steps,
  input: [
    { name: "requests", label: "Requests in a second", value: "200" },
    { name: "ms", label: "Milliseconds for each", value: "300" },
  ],
  questions: [
    {
      after: "The first call starts cold",
      ask: "A second photo arrives one second after the first was finished. What does Lambda do?",
      options: ["Makes a new environment", "Uses the same one again", "Waits for more photos"],
      answer: 1,
      why: "The environment is free and still there. Everything outside the function is already set up, so this call is quicker.",
    },
    {
      after: "Two at the same moment",
      ask: "100 requests arrive in a second, and each takes half a second. How many environments are busy at once?",
      options: ["50", "100", "200"],
      answer: 0,
      why: "In a second, one environment manages two requests, one after the other. So 50 of them manage 100.",
    },
  ],
  notes: [
    {
      title: "The function from the lesson",
      paragraphs: ["The client for S3 is made once, outside the function. Warm calls use it again. The small photo goes into another bucket. In the same one, it would be a new object, start the function again, and never stop."],
      code: [
        {
          language: "Python",
          source: `import io
from urllib.parse import unquote_plus

import boto3
from PIL import Image

s3 = boto3.client("s3")  # once, at the cold start


def handler(event, context):
    record = event["Records"][0]["s3"]
    bucket = record["bucket"]["name"]
    key = unquote_plus(record["object"]["key"])

    photo = s3.get_object(Bucket=bucket, Key=key)["Body"].read()
    image = Image.open(io.BytesIO(photo)).convert("RGB")
    image.thumbnail((200, 200))

    small = io.BytesIO()
    image.save(small, "JPEG")
    s3.put_object(Bucket="shop-small", Key=key, Body=small.getvalue())
    return {"saved": key}`,
        },
      ],
    },
    {
      title: "Getting rid of the wait",
      list: [
        "Bring less: a small package with few libraries starts faster.",
        "Give it more memory. Lambda gives more computing power with it, so the start is often quicker too.",
        "Provisioned concurrency keeps a number of environments ready. You pay for them all the time.",
        "SnapStart begins from a stored picture of an environment that is already set up. It exists for some languages only.",
        "And ask first whether it matters. Nobody notices a second when a photo is made small in the background.",
      ],
    },
    {
      title: "Limits worth knowing",
      list: [
        "One call: at most 30 minutes, and between 128 MB and 10,240 MB of memory.",
        `At the same time: ${thousands(LIMIT)} for all functions of an account in a Region, and fewer in new accounts. You can ask for more.`,
        "A request and its answer: at most 6 MB each. Larger things go through S3.",
        "This lesson is about the classic kind, which AWS now calls Event Functions. There are newer kinds as well. In Lambda Web Functions, one environment answers many requests at once.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Expecting each event exactly once. The same one can arrive twice, so doing it twice must do no harm.",
        "A function that writes into the bucket that starts it. It calls itself again and again, and so does the bill.",
        "Hundreds of environments, and each opens its own connection to a small database.",
        "Waiting for something slow inside the function. You pay while it waits.",
      ],
    },
  ],
  keywords: ["serverless", "cold start", "warm start", "concurrency", "event", "function as a service", "faas", "handler", "throttling", "429", "provisioned concurrency"],
  related: [
    { path: "/aws/s3", why: "Where the photos lie that start this function." },
    { path: "/system-design/message-queues", why: "Let work wait in a line instead of refusing it." },
  ],
};
