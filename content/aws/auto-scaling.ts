import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { machine, traffic, type Place } from "../machines";

const [MIN, MAX, TARGET] = [2, 6, 50];

/** Target tracking: as many servers as it takes to bring the average back to the target, inside the limits of the group. */
export const wanted = (servers: number, cpu: number, target = TARGET, min = MIN, max = MAX) => Math.min(max, Math.max(min, Math.ceil((servers * cpu) / target)));

/** How busy each server is when the same work is shared by another number of servers. */
export const shareOf = (servers: number, cpu: number, after: number) => Math.min(100, Math.round((servers * cpu) / after));

type Server = { state?: "new" | "down" | "leaving" };
type Picture = { servers: Server[]; cpu?: number; from?: string; balancer?: boolean };

const place = (i: number, of: number): Place => [6, (i - (of - 1) / 2) * 4.8];

function draw({ servers, cpu, balancer = true }: Picture): Scene {
  const entry = balancer ? "balancer" : "phone";
  const entities: Entity[] = [...machine("phone", "phone", [-11, 0], "customers")];
  if (balancer) entities.push(...machine("balancer", "balancer", [-4.5, 0], "load balancer"), line("phone", "balancer"));
  servers.forEach(({ state }, i) => {
    const id = `server${i}`;
    const name = state === "new" ? "starting" : state === "down" ? "failed" : state === "leaving" ? "leaving" : `server ${i + 1}`;
    entities.push(...machine("server", id, place(i, servers.length), name, { height: 1.1, nameBeside: true, down: state === "down", tone: state === "new" ? "done" : state === "leaving" ? "muted" : cpu !== undefined && cpu > 80 ? "active" : undefined, load: state || cpu === undefined ? undefined : cpu / 100 }));
    entities.push(state || cpu === undefined ? line(entry, id, state ? "muted" : "base") : traffic(entry, id, 0.4 + cpu / 100));
  });
  return { entities };
}

const some = (n: number, state?: Server["state"]): Server[] => Array.from({ length: n }, () => (state ? { state } : {}));
const NOON = 90;
const noon = wanted(2, NOON);
const calm = shareOf(2, NOON, noon);

const steps: Step[] = [
  {
    title: "Quiet at night, full at noon",
    text: "Your shop needs four servers at noon, and hardly one at night. If you always run two, customers wait at noon. If you always run four, you pay all night for machines that do nothing.",
    scene: draw({ servers: some(2), cpu: 95, balancer: false }),
    counters: counters({ "CPU at noon": "95%", "CPU at night": "15%" }),
  },
  {
    title: "Rent servers when you need them",
    text: "In AWS, a virtual server is called an EC2 instance. It is ready within minutes, and you pay only for the time it runs. So the number of servers can follow the customers. But who starts and stops them at three in the morning?",
    scene: draw({ servers: [...some(2), ...some(2, "new")], cpu: 60, balancer: false }),
    lines: [0],
  },
  {
    title: "Put them into a group",
    text: `An Auto Scaling group looks after a number of equal servers. You give it a template that says how to make one, and three numbers: at least ${MIN}, at most ${MAX}, and how many it wants right now. A load balancer shares out the customers.`,
    scene: draw({ servers: some(2), cpu: 40 }),
    counters: counters({ "At least": MIN, Wanted: 2, "At most": MAX }),
    lines: [0, 1],
  },
  {
    title: "Say how busy they should be",
    text: `You could write rules such as “add one at 70%”. It is easier to name a goal: keep the average CPU at ${TARGET}%. The group then works like the thermostat of a heater. You choose the temperature, and it does the switching.`,
    callout: { kind: "idea", text: "This is called target tracking." },
    scene: draw({ servers: some(2), cpu: TARGET }),
    counters: counters({ Goal: `${TARGET}%`, CPU: `${TARGET}%` }),
    lines: [2, 3],
  },
  {
    title: "Noon: the CPU climbs to 90%",
    text: `Two servers at ${NOON}% have the work of ${(2 * NOON) / TARGET} servers at ${TARGET}%. There are no parts of a server, so the group rounds up and wants ${noon}. It starts two more, each made from the template.`,
    scene: draw({ servers: [...some(2), ...some(noon - 2, "new")], cpu: NOON }),
    counters: counters({ CPU: `${NOON}%`, Running: 2, Wanted: noon }),
    lines: [3, 4],
  },
  {
    title: "The new ones need time",
    text: "They must start, load your program, and pass the balancer's health check. That takes a few minutes, and until then the old two carry everything. This is why the goal is not 90%: you need room for the wait.",
    callout: { kind: "watch-out", text: "Auto Scaling helps with a crowd that grows. For a sudden rush, start more servers before it comes." },
    scene: draw({ servers: [...some(2), ...some(noon - 2, "new")], cpu: 98 }),
    counters: counters({ CPU: "98%", Running: 2, Wanted: noon }),
    lines: [5],
  },
  {
    title: "The work is shared again",
    text: `Now four servers share the same work, and each is ${calm}% busy. That is just below the goal, so the group is content. Nobody got up at night, and no customer noticed.`,
    scene: draw({ servers: some(noon), cpu: calm }),
    counters: counters({ CPU: `${calm}%`, Running: noon, Wanted: noon }),
    lines: [2, 3],
  },
  {
    title: "One fails, and is replaced",
    text: "Server 3 stops answering. The group wants four and sees three, so it removes the broken one and starts a new one from the template. This is worth having even if your number of customers never changes.",
    callout: { kind: "idea", text: "So keep nothing on a server that you cannot lose. It may be gone in a minute." },
    scene: draw({ servers: [{}, {}, { state: "down" }, {}, { state: "new" }], cpu: 60 }),
    counters: counters({ Running: 3, Wanted: 4 }),
    lines: [6],
  },
  {
    title: "In the evening, slowly down",
    text: "The CPU falls to 20%, and two servers would do. The group removes them more carefully than it adds them, because customers may come back. A server that leaves gets no new requests, and may finish the ones it has.",
    scene: draw({ servers: [...some(2), ...some(2, "leaving")], cpu: shareOf(4, 20, 2) }),
    counters: counters({ Running: 4, Wanted: wanted(4, 20) }),
    lines: [3, 4],
  },
  {
    title: "The whole idea",
    text: `Describe one server, set a lowest and a highest number, and name a goal. The group adds servers when they are too busy, removes them when they are idle, and replaces the ones that fail. The highest number protects your bill.`,
    scene: draw({ servers: some(noon), cpu: calm }),
    counters: counters({ "At least": MIN, "At most": MAX, Goal: `${TARGET}%` }),
  },
];

/** The learner says how busy a group is, and sees what it does about it. */
export const build: BuildSteps = (values) => {
  const servers = readNumber(values.servers, "Servers", MIN, MAX);
  const cpu = readNumber(values.cpu, "CPU", 0, 100);
  const target = readNumber(values.target, "The goal", 10, 90);
  if (typeof servers === "string") return { error: servers };
  if (typeof cpu === "string") return { error: cpu };
  if (typeof target === "string") return { error: target };
  const exact = (servers * cpu) / target;
  const goal = wanted(servers, cpu, target);
  const after = shareOf(servers, cpu, goal);
  const [more, less] = [goal > servers, goal < servers];
  const isCut = Math.ceil(exact) > MAX;
  const isHeld = Math.ceil(exact) < MIN;
  const shown = Number(exact.toFixed(1));
  return {
    steps: [
      {
        title: `${count(servers, "server")}, ${cpu}% busy`,
        text: `The goal is ${target}%. The group may have between ${MIN} and ${MAX} servers.`,
        scene: draw({ servers: some(servers), cpu }),
        counters: counters({ CPU: `${cpu}%`, Goal: `${target}%`, Running: servers }),
        lines: [2],
      },
      {
        title: goal === servers ? "Nothing to do" : `${goal} would be right`,
        text: `${servers} × ${cpu} ÷ ${target} is ${shown}. ${isCut ? `That is more than the ${MAX} you allow, so the group stops there.` : isHeld ? `But at least ${MIN} must always run.` : Number.isInteger(exact) ? "That is a whole number of servers." : `There are no parts of a server, so round up to ${goal}.`} ${goal === servers ? "The group keeps what it has." : ""}`.trim(),
        scene: draw({ servers: more ? [...some(servers), ...some(goal - servers, "new")] : [...some(goal), ...some(servers - goal, "leaving")], cpu }),
        counters: counters({ Running: servers, Wanted: goal }),
        lines: [3, 4],
      },
      {
        title: more ? "With more servers" : less ? "With fewer servers" : "It stays as it is",
        text: `${count(goal, "server")} share the work, and each is about ${after}% busy. ${after > target ? `That is still above the goal, but ${MAX} is the most you allow. Raise it, or make the program faster.` : cpu === 100 && more ? "Careful: at 100%, nobody knows how much work is really waiting. The group may have to add servers again." : "That is at or below the goal, with room for a few more customers."}`,
        scene: draw({ servers: some(goal), cpu: after }),
        counters: counters({ CPU: `${after}%`, Goal: `${target}%`, Running: goal }),
        lines: [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "aws",
  slug: "auto-scaling",
  title: "EC2 Auto Scaling",
  seoTitle: "AWS EC2 Auto Scaling Explained With Animations",
  description: "Watch a group of EC2 servers grow at noon, shrink at night and replace one that fails. Calculate how many servers it wants from your own numbers.",
  intro:
    "An Auto Scaling group keeps the right number of EC2 servers running. You tell it how to make a server, how many there may be, and how busy they should be. It then adds servers when there is much to do, removes them when there is little, and replaces any that fail.",
  code: [
    "template = how to make one server",
    "at least 2, at most 6",
    "every minute: cpu = average of the group",
    "  wanted = round up(servers * cpu / 50)",
    "  stay between at least and at most",
    "  a new one counts after it has warmed up",
    "a server fails its check: replace it",
  ],
  steps,
  input: [
    { name: "servers", label: `Servers now, ${MIN} to ${MAX}`, value: "2" },
    { name: "cpu", label: "How busy, in %", value: "80" },
    { name: "target", label: "Goal, in %", value: "50" },
  ],
  questions: [
    {
      after: "Say how busy they should be",
      ask: "Two servers are 90% busy, and the goal is 50%. How many servers does the group want?",
      options: ["3", "4", "9"],
      answer: 1,
      why: "2 × 90 ÷ 50 is 3.6. Three would be too few, so the group rounds up to 4.",
    },
    {
      after: "The work is shared again",
      ask: "The group wants four servers, and one of them breaks. What happens?",
      options: ["The other three go on alone", "You get a message and start one", "The group starts a new one"],
      answer: 2,
      why: "The group always compares how many it wants with how many are well. If one is missing, it makes another from the template.",
    },
  ],
  notes: [
    {
      title: "Words you will meet",
      list: [
        "Instance: one virtual server of EC2.",
        "AMI: a picture of a disk with the system and your programs, from which a server starts.",
        "Launch template: which AMI, which size of machine, which security group, which role.",
        "Desired capacity: how many servers the group wants right now.",
        "Warm-up: how long a new server is not counted in the average, because it is still getting ready.",
      ],
    },
    {
      title: "What to measure",
      list: [
        "CPU is a good start, if your program is busy calculating.",
        "Requests per server suits websites that mostly wait for a database.",
        "The length of a queue for each worker suits jobs in the background.",
        "The number must fall when servers are added. “All requests to the shop” does not, so it cannot be a goal.",
      ],
    },
    {
      title: "Other ways to scale",
      list: [
        "By the clock: ten servers from Friday at six. Good for crowds you know about.",
        "By forecast: AWS looks at the last days and starts servers before the usual crowd comes.",
        "By steps: at 60% add one, at 80% add three. More to set up, and more control.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Logins, baskets or uploads kept on the server's own disk. They go when the server goes.",
        "A template that takes ten minutes to install everything. Put it into the AMI, and it starts much faster.",
        "More servers, but the same small database behind them. Then the queue only moves.",
        "All servers in one zone. Give the group two or more, and it spreads them by itself.",
      ],
    },
  ],
  keywords: ["ec2", "auto scaling group", "asg", "instance", "target tracking", "launch template", "ami", "scale out", "scale in", "elasticity", "cloudwatch", "virtual machine"],
  related: [
    { path: "/system-design/load-balancing", why: "How requests are shared out between the servers of a group." },
    { path: "/aws/ecs", why: "The same idea for containers, which start faster than servers." },
    { path: "/aws/regions-and-zones", why: "Why the servers of a group should stand in several zones." },
  ],
};
