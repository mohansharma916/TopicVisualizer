import type { BuildSteps, Lesson, Live, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, listing, readNumber } from "../kit";
import { leftOf, machine, message, traffic, type Place } from "../machines";

/** Round robin: gives each request to the next server that is up. Returns the server for each request, counted from 0. */
export function share(requests: number, isUp: boolean[], start = 0): number[] {
  const healthy = isUp.flatMap((up, server) => (up ? [server] : []));
  return Array.from({ length: requests }, (_, i) => healthy[(start + i) % healthy.length]);
}

/** The server with the fewest requests under way. */
export const leastBusy = (underWay: number[]) => underWay.indexOf(Math.min(...underWay));

const server = (i: number, of = 3): Place => [5, (of === 1 ? 6 : 0) + i * 6];

type Waiting = { id: string; text: string; server: number; tone?: "active" | "done"; from?: string };
type Picture = {
  servers: ({ name?: string; tone?: "active"; down?: boolean; height?: number; load?: number } | undefined)[];
  waiting?: Waiting[];
  /** Without a balancer, phones call the servers directly. */
  direct?: boolean;
  spare?: boolean;
  /** Servers the balancer sends nothing to. */
  unused?: number[];
  /** Leaves room for long lines in front of the servers. */
  far?: boolean;
  /** How busy each server is, with traffic arriving all the time. Left out when the step is about single requests. */
  load?: number;
};

function draw({ servers, waiting = [], direct, spare, unused, far, load }: Picture): Scene {
  const [phone, balancer]: Place[] = far ? [[-12.5, 6], [-7.5, 6]] : [[-9, 6], [-4, 6]];
  const way = (from: string, to: string) => (load === undefined ? line(from, to) : traffic(from, to));
  const entry = direct ? "phone" : "balancer";
  const entities: Entity[] = [...machine("phone", "phone", phone, "customers")];
  if (!direct) entities.push(...machine("balancer", "balancer", balancer, "load balancer"), way("phone", "balancer"));
  if (spare) entities.push(...machine("balancer", "spare", [-4, 13], "spare balancer", { tone: "muted" }), line("phone", "spare", "muted"));
  servers.forEach((options, i) => {
    entities.push(...machine("server", `s${i}`, server(i, servers.length), options?.name ?? `server ${i + 1}`, { load, ...options, nameBeside: servers.length > 1 }));
    entities.push(unused?.includes(i) ? line(entry, `s${i}`, "muted") : way(entry, `s${i}`));
  });
  const queued = servers.map(() => 0);
  for (const { id, text, server: at, tone, from = "phone" } of waiting) {
    entities.push(message(id, `s${at}`, leftOf(server(at, servers.length), queued[at]++, 1.45), { text, tone, from, size: 0.66 }));
  }
  return { entities };
}

const requests = (first: number, servers: number[]): Waiting[] =>
  servers.map((server, i) => ({ id: `r${first + i}`, text: String(first + i), server }));

const three = [undefined, undefined, undefined];
const twoFailed = [undefined, { down: true, name: "stopped" }, undefined];
const ARRIVING = 250;
const EACH = 100;
const shared = ARRIVING / 3 / EACH;
const rate = (n: number) => `${n} / s`;

const steps: Step[] = [
  {
    title: "One server, too many requests",
    text: `A shop has a sale. ${ARRIVING} requests arrive each second, but its server can answer ${EACH}. The rest wait in line, and the line grows every second. Soon customers give up.`,
    scene: draw({ servers: [{ tone: "active", name: "server 1" }], direct: true, waiting: requests(1, [0, 0, 0, 0]), load: ARRIVING / EACH }),
    counters: counters({ Arriving: rate(ARRIVING), "Can answer": rate(EACH) }),
  },
  {
    title: "Buy a bigger server?",
    text: "A machine twice as strong helps, but not enough. Each step up costs more, and at some point no bigger machine exists. And if this one machine stops, the whole shop stops.",
    scene: draw({ servers: [{ tone: "active", name: "bigger server", height: 3.2 }], direct: true, waiting: requests(1, [0, 0]), load: ARRIVING / (2 * EACH) }),
    counters: counters({ Arriving: rate(ARRIVING), "Can answer": rate(2 * EACH) }),
  },
  {
    title: "Use several ordinary servers",
    text: "Three servers can answer 300 requests each second between them. That is enough. But a customer's phone knows only one address, shop.example. Which server should it call?",
    scene: draw({ servers: three, direct: true }),
    counters: counters({ Arriving: rate(ARRIVING), "Can answer": rate(3 * EACH) }),
  },
  {
    title: "Put a load balancer in front",
    text: "The load balancer has the one address everybody knows. It answers no questions itself. It only passes each request to a server, and passes the reply back.",
    callout: { kind: "idea", text: "Customers see one address, so servers can be added or removed without anyone noticing." },
    scene: draw({ servers: three, load: shared }),
    counters: counters({ Arriving: rate(ARRIVING), "Can answer": rate(3 * EACH) }),
    lines: [1, 3, 4],
  },
  {
    title: "Take turns",
    text: "The simplest rule is to take turns. Request 1 goes to server 1, request 2 to server 2, request 3 to server 3. This is called round robin.",
    scene: draw({ servers: three, waiting: requests(1, share(3, [true, true, true])), load: shared }),
    counters: counters({ "Per server": rate(83), "Each can answer": rate(EACH) }),
    lines: [2, 3],
  },
  {
    title: "Then start again from the first",
    text: "Request 4 goes to server 1 again, and so on. Every server gets the same number of requests: about 83 each second, well below the 100 it can answer.",
    scene: draw({ servers: three, waiting: requests(4, share(3, [true, true, true])), load: shared }),
    counters: counters({ "Per server": rate(83), "Each can answer": rate(EACH) }),
    lines: [2, 3],
  },
  {
    title: "Server 2 stops",
    text: "Machines fail. The balancer does not know yet, so it still gives request 8 to server 2. No answer comes back. One customer in three now sees an error.",
    scene: draw({ servers: twoFailed, load: shared, waiting: requests(7, [0, 1, 2]).map((r) => (r.server === 1 ? { ...r, tone: "active" } : r)) }),
    lines: [2, 3],
  },
  {
    title: "Health checks notice",
    text: "Every few seconds the balancer asks each server, “are you well?” Servers 1 and 3 answer. Server 2 does not. After a few missed answers, the balancer takes it off the list.",
    scene: draw({
      servers: twoFailed,
      unused: [1],
      waiting: [0, 2].map((server) => ({ id: `check${server}`, text: "ok", server, tone: "done", from: "balancer" })),
    }),
    lines: [5, 6],
  },
  {
    title: "The others carry its share",
    text: "New requests go only to servers 1 and 3, and customers stop seeing errors. But each now gets 125 requests a second and can answer 100. Lines start to grow again.",
    callout: { kind: "watch-out", text: "Have enough servers to lose one. Here that means four, so three are still enough." },
    scene: draw({ servers: twoFailed, unused: [1], waiting: requests(10, share(4, [true, false, true])), load: ARRIVING / 2 / EACH }),
    counters: counters({ "Per server": rate(ARRIVING / 2), "Each can answer": rate(EACH) }),
    lines: [0, 2, 3],
  },
  {
    title: "Taking turns is not always fair",
    text: "Some requests take much longer than others. Server 1 is still busy with three slow ones, so it should not get another just because it is its turn. Request 18 goes to server 3, which is free.",
    callout: { kind: "idea", text: "This rule is called least connections: pick the server with the fewest requests under way." },
    scene: draw({
      servers: three,
      waiting: [...requests(14, [0, 0, 0, 1]), { id: "r18", text: "18", server: leastBusy([3, 1, 0]), tone: "done" }],
    }),
    lines: [2, 3],
  },
  {
    title: "What if the balancer stops?",
    text: "Now everything depends on the balancer. So real systems run at least two. The spare watches the first one, and takes over its address if it stops answering.",
    callout: { kind: "watch-out", text: "Ask of every part: what happens if this one stops?" },
    scene: draw({ servers: three, spare: true, load: shared }),
  },
  {
    title: "The whole idea",
    text: "Put one address in front of many servers. Share the requests between them, check that each server is well, and skip the ones that are not. To grow, add another server. Now switch to Live, and stop a server yourself.",
    scene: draw({ servers: three, load: shared, waiting: requests(19, share(3, [true, true, true])).map((r) => ({ ...r, tone: "done" })) }),
  },
];

const ROOM = 150; // requests that can wait at one server
const PER_BLOCK = 25;
const CHECKS = 2; // seconds until the balancer notices a change

type Second = { waiting: number[]; /** Which servers the balancer believes are well. */ listed: boolean[]; /** For how long it has been wrong about each. */ wrong: number[]; errors: number };

/** One second of the sale: requests are shared out, answered, left waiting or lost. */
export function nextSecond({ waiting, listed, wrong }: Second, up: boolean[]): Second {
  const share = ARRIVING / listed.filter(Boolean).length;
  let errors = listed.includes(true) ? 0 : ARRIVING;
  const left = waiting.map((line, i) => {
    const all = line + (listed[i] ? share : 0);
    const after = up[i] ? Math.max(0, all - EACH) : 0;
    const stays = Math.min(ROOM, after);
    errors += up[i] ? after - stays : all;
    return stays;
  });
  const wrongNow = up.map((isUp, i) => (isUp === listed[i] ? 0 : wrong[i] + 1));
  const notices = wrongNow.map((seconds) => seconds >= CHECKS);
  return { waiting: left, errors, listed: listed.map((was, i) => (notices[i] ? up[i] : was)), wrong: wrongNow.map((seconds, i) => (notices[i] ? 0 : seconds)) };
}

function tell({ waiting, listed, errors }: Second, up: boolean[]): Pick<Step, "title" | "text" | "lines"> {
  const working = up.filter((isUp, i) => isUp && listed[i]).length;
  if (!up.includes(true)) return { title: "Nobody is left to answer", text: "Every customer sees an error. A load balancer cannot help when there is no server behind it. Start one again.", lines: [0] };
  if (up.some((isUp, i) => !isUp && listed[i]))
    return { title: "The balancer does not know yet", text: "It still sends requests to a server that has stopped, and those customers see an error. The next health checks will notice.", lines: [2, 3] };
  if (up.some((isUp, i) => isUp && !listed[i])) return { title: "It is back, but not in use yet", text: "The balancer sends it nothing until it has passed its health checks.", lines: [5, 6] };
  if (working * EACH < ARRIVING && errors > 0)
    return { title: "The line is full", text: `At most ${ROOM} requests can wait at one server. The rest are turned away with an error, because there are too few servers. Start one again.`, lines: [0, 2, 3] };
  if (working * EACH < ARRIVING) return { title: "The lines grow", text: "The other servers get its share too, and that is more than they can answer. Each block in a line is 25 requests that wait.", lines: [0, 2, 3] };
  if (waiting.some((line) => line > 0)) return { title: "The lines get shorter", text: "Together the servers can answer a little more than arrives. What is left over works off the lines, but slowly.", lines: [2, 3] };
  return { title: "Three servers, room to spare", text: `${ARRIVING} requests arrive each second, and the servers can answer ${3 * EACH}. Stop one: press it in the picture, or use the buttons below.`, lines: [1, 2, 3] };
}

export const live: Live<Second> = {
  machines: three.map((_, i) => ({ id: `s${i}`, name: `server ${i + 1}` })),
  every: 1.5,
  start: { waiting: [0, 0, 0], listed: [true, true, true], wrong: [0, 0, 0], errors: 0 },
  next: nextSecond,
  show: (second, up) => {
    const share = ARRIVING / second.listed.filter(Boolean).length;
    return {
      ...tell(second, up),
      scene: draw({
        far: true,
        load: 0,
        servers: up.map((isUp, i) => ({ down: !isUp, name: isUp ? undefined : "stopped", load: second.listed[i] ? share / EACH : 0 })),
        unused: second.listed.flatMap((isListed, i) => (isListed ? [] : [i])),
        waiting: second.waiting.flatMap((line, server) => Array.from({ length: Math.ceil(line / PER_BLOCK) }, (_, k) => ({ id: `line${server}-${k}`, text: "", server, from: "balancer" }))),
      }),
      counters: counters({
        Arriving: rate(ARRIVING),
        "Can answer": rate(up.filter(Boolean).length * EACH),
        Waiting: Math.round(second.waiting.reduce((sum, line) => sum + line, 0)),
        Errors: rate(Math.round(second.errors)),
      }),
    };
  },
};

export const build: BuildSteps = (values) => {
  const requestCount = readNumber(values.requests, "Requests", 1, 12);
  const serverCount = readNumber(values.servers, "Servers", 2, 4);
  for (const value of [requestCount, serverCount]) if (typeof value === "string") return { error: value };
  const [total, size] = [requestCount as number, serverCount as number];
  const all = Array.from({ length: size }, () => undefined);
  const tally = (given: number[]) => all.map((_, server) => given.filter((s) => s === server).length);

  const rounds = (first: number, isUp: boolean[], picture: Pick<Picture, "servers" | "unused">): Step[] => {
    const given = share(total, isUp);
    const perRound = isUp.filter(Boolean).length;
    return Array.from({ length: Math.ceil(total / perRound) }, (_, round) => {
      const from = round * perRound;
      const now = given.slice(from, from + perRound);
      const numbers = now.map((_, i) => first + from + i);
      return {
        title: numbers.length === 1 ? `Request ${numbers[0]}` : `Requests ${numbers[0]} to ${numbers.at(-1)}`,
        text: `${now.map((server, i) => `${i === 0 ? "Request" : "request"} ${numbers[i]} goes to server ${server + 1}`).join(", ")}.`,
        scene: draw({ ...picture, waiting: requests(numbers[0], now) }),
        counters: tally(given.slice(0, from + now.length)).map((n, i) => ({ label: `Server ${i + 1}`, value: String(n) })),
        lines: [2, 3],
      };
    });
  };

  const isUp = all.map((_, i) => i !== 0);
  const failed = all.map((_, i) => (i === 0 ? { down: true, name: "stopped" } : undefined));
  const left = share(total, isUp);
  const most = Math.max(...tally(left));
  return {
    steps: [
      {
        title: `${count(total, "request")}, ${size} servers`,
        text: "The balancer takes turns. Watch where each request goes, then see what changes when a server stops.",
        scene: draw({ servers: all }),
      },
      ...rounds(1, all.map(() => true), { servers: all }),
      {
        title: "Server 1 stops",
        text: `Health checks fail, so the balancer takes server 1 off the list. The same number of requests now goes to ${listing(isUp.flatMap((up, i) => (up ? [`server ${i + 1}`] : [])))}.`,
        scene: draw({ servers: failed, unused: [0] }),
        lines: [5, 6],
      },
      ...rounds(total + 1, isUp, { servers: failed, unused: [0] }),
      {
        title: "Fewer servers, more work each",
        text: `Before, the busiest server got ${count(Math.ceil(total / size), "request")}. With server 1 gone, it gets ${most}. That is why you need room to lose one.`,
        scene: draw({ servers: failed, unused: [0] }),
        counters: tally(left).map((n, i) => ({ label: `Server ${i + 1}`, value: String(n) })),
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "load-balancing",
  title: "Load Balancing",
  seoTitle: "Load Balancing Explained With Animations",
  description:
    "Watch a load balancer share requests between servers, notice a failed one and send traffic around it. Choose your own requests and servers.",
  intro:
    "A load balancer stands in front of several servers and gives each new request to one of them. Together the servers handle more than one machine could, and if one stops, the others carry on.",
  code: [
    "healthy = every server that passed its check",
    "for each request:",
    "  server = whose turn it is in healthy",
    "  send the request to server",
    "  pass the reply back",
    "every few seconds:",
    "  ask each server if it is well, update healthy",
  ],
  steps,
  input: [
    { name: "requests", label: "Requests, 1 to 12", value: "8" },
    { name: "servers", label: "Servers, 2 to 4", value: "4" },
  ],
  live: true,
  questions: [
    {
      after: "Take turns",
      ask: "There are three servers. Where does request 4 go?",
      options: ["Server 3", "Server 1", "It has to wait"],
      answer: 1,
      why: "After the last server, the turn goes back to the first.",
    },
    {
      after: "Health checks notice",
      ask: "250 requests a second are left for two servers that can answer 100 each. What happens?",
      options: ["Lines grow again", "All is well", "The balancer answers the rest"],
      answer: 0,
      why: "Each gets 125 and can answer 100, so 25 more are waiting every second.",
    },
  ],
  notes: [
    {
      title: "Ways to choose a server",
      list: [
        "Round robin: take turns. Simple, and good when requests are alike.",
        "Weighted round robin: stronger servers get more turns.",
        "Least connections: pick the server with the fewest requests under way. Good when some requests are slow.",
        "Hash: calculate the server from the customer's address, so the same customer usually reaches the same server.",
      ],
    },
    {
      title: "Bigger or more?",
      paragraphs: [
        "A bigger machine is called scaling up, or vertical scaling. It needs no changes to your program, but it has a limit, and one machine is still one thing that can fail.",
        "More machines is called scaling out, or horizontal scaling. It has no such limit, but it only works if any server can answer any request.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Keeping a customer's login or basket in one server's memory. The next request may reach a different server. Keep it in a shared store instead.",
        "A health check that only proves the machine is on. Check that it can really answer, for example that it reaches its database.",
        "Running just enough servers for a normal day, with no room to lose one.",
        "Having only one load balancer.",
      ],
    },
  ],
  keywords: ["round robin", "least connections", "health check", "horizontal scaling", "vertical scaling", "failover", "servers", "traffic"],
  related: [
    { path: "/system-design/caching", why: "Answer some requests without reaching the servers' slow parts at all." },
    { path: "/system-design/replication", why: "The same idea for databases, where every copy must agree." },
  ],
};
