import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { big } from "../ai";
import { area, at, bucket } from "../aws";
import { count, counters, line, readNumber, spot } from "../kit";
import { machine, type Place } from "../machines";
import { note, table } from "../security";

/** The fewest healthy tasks and the most tasks that a service may have while it changes the version. */
export const limits = (desired: number, minimum: number, maximum: number) => ({ fewest: Math.ceil((desired * minimum) / 100), most: Math.floor((desired * maximum) / 100) });

type Move = { start: number; stop: number; /** What runs after it. */ old: number; fresh: number };

/** Replaces every old task by a new one, one move after the other. Ends early if the limits allow no move at all. */
export function deploy(desired: number, minimum: number, maximum: number) {
  const { fewest, most } = limits(desired, minimum, maximum);
  const moves: Move[] = [];
  let [old, fresh] = [desired, 0];
  while (old > 0 || fresh < desired) {
    const start = Math.min(desired - fresh, most - old - fresh);
    const stop = start > 0 ? 0 : Math.min(old, old + fresh - fewest);
    if (start <= 0 && stop <= 0) return { moves, isStuck: true };
    fresh += Math.max(0, start);
    old -= stop;
    moves.push({ start: Math.max(0, start), stop, old, fresh });
  }
  return { moves, isStuck: false };
}

/** A running copy of a task definition, standing at a place. */
function task(id: string, place: Place, text: string, tone?: Tone): Entity {
  const [x, y] = spot(...place);
  return { kind: "block", id, at: [x - 0.85, y - 0.85], size: [1.7, 1.7, 0.8], tone, text };
}

/** The task definition lies flat, like a sheet of paper. */
const recipe = (place: Place, text: string, name = "task definition") => big("recipe", place, text, { height: 0.25, name });

type Running = { text: string; tone?: Tone; id: string };
type Fleet = { tasks: Running[]; /** Tasks of the next version, in a second column. */ next?: Running[] };

const ROW = 4.8;

/** Customers, the load balancer, and the tasks of a service. The second column stands between the rows of the first, so that every line can be seen. */
function fleet({ tasks, next = [] }: Fleet): Scene {
  const middle = (Math.max(tasks.length, next.length) - 1) / 2;
  const placed = [...tasks.map((t, i) => ({ t, place: [3, (i - middle) * ROW] as Place })), ...next.map((t, i) => ({ t, place: [8.4, (i - middle + 0.5) * ROW] as Place }))];
  return {
    entities: [
      ...machine("phone", "phone", [-11, 0], "customers"),
      ...machine("balancer", "balancer", [-4.5, 0], "load balancer"),
      line("phone", "balancer"),
      ...placed.flatMap(({ t: { id, text, tone }, place }) => [task(id, place, text, tone), line("balancer", id, tone === "muted" || tone === "active" ? "muted" : "base")]),
    ],
  };
}

const some = (n: number, version: number, tone?: Tone): Running[] => Array.from({ length: n }, (_, i) => ({ id: `v${version}-${i}`, text: `shop:${version}`, tone }));

const steps: Step[] = [
  {
    title: "Two programs, one server",
    text: "Your shop and your billing program share a server. The shop needs a newer library, so you install it. Now billing breaks, because it needs the old one. And on the next server, you must install everything by hand again.",
    scene: { entities: [...machine("phone", "phone", [-11, 1], "customers"), ...machine("server", "server", [-3.5, 1], "one server"), line("phone", "server"), ...table("program", spot(4, -3), [{ id: "shop", cells: ["shop", "library 2"], tone: "done" }, { id: "bills", cells: ["billing", "library 1?"], tone: "active" }])] },
  },
  {
    title: "Pack each one into a container",
    text: "A container image is your program, packed together with everything it needs. A container is that image, running. It behaves the same on every machine and leaves its neighbours alone. ECS, the Elastic Container Service, starts containers for you and looks after them.",
    scene: { entities: [...big("image", [-8, 0], "image", { name: "program + library 2" }), ...big("one", [3, -3], "shop", { tone: "done" }), ...big("two", [3, 3], "shop", { tone: "done" }), line("image", "one"), line("image", "two")] },
  },
  {
    title: "The task definition is the recipe",
    text: "First you write down how to run it: which image, how much CPU and memory, which port. This text is the task definition. ECS numbers every version of it: shop:1, then shop:2. It is only a text.",
    scene: { entities: [...recipe([-8, 0], "shop:1"), ...table("line", spot(1, -6), [["image", "shop-web"], ["CPU", "0.25"], ["memory", "512 MB"], ["port", "8080"]].map((cells, i) => ({ id: String(i), cells })))] },
    lines: [0, 1],
  },
  {
    title: "A task is the recipe, cooked",
    text: "Tell ECS to run shop:1, and it starts a task: one running copy, with its own share of CPU and memory and its own address. Run the same definition three times, and you have three tasks. They know nothing of each other.",
    scene: { entities: [...recipe([-8, 0], "shop:1"), ...[0, 1, 2].flatMap((i): Entity[] => [task(`v1-${i}`, [3, (i - 1) * ROW], "task", "done"), line("recipe", `v1-${i}`)])] },
    counters: counters({ "Task definitions": 1, Tasks: 3 }),
    lines: [2],
  },
  {
    title: "What is inside a task",
    text: "Often a task is a single container. It can also be a few that belong together, such as the shop and a helper that sends its logs away. They start together, on the same machine, and reach each other as localhost.",
    callout: { kind: "watch-out", text: "If an essential container stops, the whole task stops." },
    scene: { entities: [...machine("phone", "phone", at(-1.5, 9), "customer"), ...area("task", [0, 0], [8, 4.6], "one task"), ...big("web", at(2, 2.3), "shop", { tone: "done" }), ...big("logs", at(6, 2.3), "logs"), line("phone", "web"), line("web", "logs")] },
    counters: counters({ Tasks: 1, Containers: 2 }),
    lines: [1, 2],
  },
  {
    title: "Where does it run?",
    text: "Tasks run in a cluster, which is a name for the place where they belong. With Fargate, AWS finds a machine for each task, and you never see it. Or you bring EC2 servers of your own, and ECS chooses which one has room.",
    callout: { kind: "cost", text: "With Fargate you pay for each task, by the second. With EC2, for whole servers." },
    scene: {
      entities: [
        ...area("fargate", [0, 0], [6, 5], "Fargate", "right"),
        task("f0", at(1.7, 2.5), "task", "done"),
        task("f1", at(4.3, 2.5), "task", "done"),
        ...area("ec2", [8, -2], [6, 5], "your EC2 servers", "right"),
        ...machine("server", "server0", at(9.6, -0.6)),
        ...machine("server", "server1", at(12.4, -0.6)),
        task("e0", at(9.6, 1.8), "task", "done"),
        task("e1", at(12.4, 1.8), "task", "done"),
      ],
    },
    lines: [2],
  },
  {
    title: "Some tasks finish",
    text: "Each night, a task writes the report of the day. It is pending while ECS gets it ready, then running, and after two minutes the program ends and the task has stopped. That is not an error: the work is done. Nobody starts it again.",
    scene: { entities: [...recipe([-9, 0], "report:1"), task("report", [-1, 0], "stopped", "muted"), ...bucket("bucket", [7, 0], "reports"), line("recipe", "report"), line("report", "bucket"), note("file", [3.6, 2], "today.pdf", { host: "bucket", from: "report", tone: "done" })] },
    counters: counters({ State: "stopped", "Ran for": "2 min" }),
    lines: [2],
  },
  {
    title: "A service keeps them running",
    text: "The shop must never end. So you create a service and tell it: always three tasks of shop:1. It starts them, and tells the load balancer their addresses. From now on it counts, all day and all night.",
    scene: fleet({ tasks: some(3, 1, "done") }),
    counters: counters({ Wanted: 3, Running: 3 }),
    lines: [3],
  },
  {
    title: "One crashes, and is replaced",
    text: "The second task runs out of memory and is stopped. The service wants three and sees two, so it starts another from the same definition. It is a new task, with a new address. What the old one had in its memory or on its disk is gone.",
    scene: fleet({ tasks: [...some(1, 1), { id: "v1-1", text: "stopped", tone: "active" }, { id: "v1-2", text: "shop:1" }, { id: "v1-3", text: "new", tone: "done" }] }),
    counters: counters({ Wanted: 3, Running: 2 }),
    lines: [4],
  },
  {
    title: "A new version, with no break",
    text: "You write shop:2 and give it to the service. It starts three new tasks beside the old ones. When the new ones are healthy, customers go there, and the old ones finish their work and stop. This is a rolling deployment.",
    scene: fleet({ tasks: some(3, 1), next: some(3, 2, "done") }),
    counters: counters({ Wanted: 3, Running: 6 }),
    lines: [5, 6],
  },
  {
    title: "The whole idea",
    text: "The task definition is the recipe. A task is one running copy of it, with one or more containers. A service keeps the right number of tasks alive and changes their version. The cluster is where they all belong.",
    scene: fleet({ tasks: some(3, 2, "done") }),
    counters: counters({ Wanted: 3, Running: 3 }),
  },
];

/** The learner changes the version of a service, inside limits of their own. */
export const build: BuildSteps = (values) => {
  const desired = readNumber(values.tasks, "Tasks", 1, 4);
  const minimum = readNumber(values.minimum, "The lowest share", 0, 100);
  const maximum = readNumber(values.maximum, "The highest share", 100, 200);
  if (typeof desired === "string") return { error: desired };
  if (typeof minimum === "string") return { error: minimum };
  if (typeof maximum === "string") return { error: maximum };
  const { fewest, most } = limits(desired, minimum, maximum);
  const { moves, isStuck } = deploy(desired, minimum, maximum);
  const lowest = Math.min(desired, ...moves.map(({ old, fresh }) => old + fresh));
  const both = { "At least": fewest, "At most": most };
  // Old tasks leave from the top, and the others keep their places.
  const picture = (old: number, fresh: number, started = 0, stopped = 0) =>
    fleet({
      tasks: some(desired, 1).map((t, i) => (i < desired - old - stopped ? { ...t, text: "gone", tone: "muted" } : i < desired - old ? { ...t, text: "stops", tone: "active" } : t)),
      next: some(fresh, 2).map((t, i) => (i >= fresh - started ? { ...t, tone: "done" } : t)),
    });
  let turn = 0;
  return {
    steps: [
      {
        title: `${count(desired, "task")} of shop:1`,
        text: `Now you give the service shop:2. While it changes over, at least ${fewest} must be healthy (${minimum}% of ${desired}, rounded up), and at most ${most} may exist (${maximum}% of ${desired}, rounded down).`,
        scene: picture(desired, 0),
        counters: counters({ Running: desired, ...both }),
        lines: [5],
      },
      ...moves.map(({ start, stop, old, fresh }): Step => {
        turn++;
        const running = old + fresh;
        return {
          title: `Move ${turn}: ${start ? `start ${start} new` : `stop ${stop} old`}`,
          text: start
            ? `There is room for ${start} more, up to the limit of ${most}. ECS starts ${start === 1 ? "it" : "them"} from shop:2 and waits until ${start === 1 ? "it is" : "they are"} healthy.`
            : running === 0
              ? "The limits allow no task at all for a moment, so ECS stops every old one first. Until the new ones run, the shop is closed."
              : `${running} healthy ${running === 1 ? "task is" : "tasks are"} enough for the limit of ${fewest}. The load balancer sends ${stop === 1 ? "this one" : "these"} no new customers, and ${stop === 1 ? "it stops" : "they stop"}.`,
          scene: picture(old, fresh, start, stop),
          counters: counters({ Running: running, ...both }),
          lines: [start ? 5 : 6],
        };
      }),
      isStuck
        ? {
            title: "Nothing can move",
            text: `ECS may not start a task, because ${most} is the most. It may not stop one either, because ${fewest} must stay. So the deployment hangs. Allow a higher share, such as 200%, or a lower one, such as 50%.`,
            scene: picture(desired, 0),
            counters: counters({ Running: desired, ...both }),
            lines: [5, 6],
          }
        : {
            title: `Done in ${count(moves.length, "move")}`,
            text: `All ${desired === 1 ? "of it is" : `${desired} are`} shop:2 now. ${lowest === 0 ? "But for a while, nobody could buy anything. Keep the lowest share above 0%." : lowest < desired ? `For a while only ${lowest} of ${desired} worked, so each had more to do. That saves money, and is fine when it is quiet.` : "There were never fewer tasks than you wanted. You paid for a few more for some minutes."}`,
            scene: fleet({ tasks: some(desired, 2, "done") }),
            counters: counters({ Running: desired, ...both }),
            lines: [3],
          },
    ],
  };
};

export const lesson: Lesson = {
  subject: "aws",
  slug: "ecs",
  title: "ECS: Tasks and Services",
  seoTitle: "AWS ECS Explained: Tasks, Services and Fargate",
  description: "What is a task in Amazon ECS? See a task definition become running containers, a service replace one that crashes, and a new version roll out. With examples.",
  intro:
    "Amazon ECS runs your containers. A task definition says how to run them, a task is one running copy of it, and a service keeps as many tasks alive as you want. They run in a cluster, on Fargate or on servers of your own.",
  code: [
    "task definition shop:1 = image, CPU, memory",
    "  one or more containers, ports, roles",
    "run a task: one copy, until it ends",
    "service: always 3 tasks of shop:1",
    "  a task stops: start a new one",
    "  new version: start tasks of shop:2",
    "  they are healthy: stop tasks of shop:1",
  ],
  steps,
  input: [
    { name: "tasks", label: "Tasks, 1 to 4", value: "4" },
    { name: "minimum", label: "At least healthy, in %", value: "50" },
    { name: "maximum", label: "At most, in %", value: "125" },
  ],
  questions: [
    {
      after: "The task definition is the recipe",
      ask: "You have saved the task definition shop:1. What is running now?",
      options: ["One task", "Nothing", "One container on Fargate"],
      answer: 1,
      why: "A definition is only a text. Something runs when you start a task from it, or create a service that does.",
    },
    {
      after: "A service keeps them running",
      ask: "One of the three tasks crashes. What does the service do?",
      options: ["It repairs that task", "It sends you a message and waits", "It starts a new task"],
      answer: 2,
      why: "Tasks are never repaired. The service sees two instead of three and starts another from the same definition.",
    },
  ],
  notes: [
    {
      title: "Words you will meet",
      list: [
        "Image: your program and all it needs, in one package. Images are stored in a registry, such as Amazon ECR.",
        "Container: an image that is running.",
        "Task definition: how to run one or more containers. Each saved version is called a revision.",
        "Task: one running copy of a task definition.",
        "Service: keeps a number of tasks running, and joins them to a load balancer.",
        "Cluster: the group that tasks and services belong to.",
        "If you know Kubernetes: a task is much like a pod, and a service like a Deployment. AWS offers Kubernetes itself as EKS.",
      ],
    },
    {
      title: "Example: a task definition",
      paragraphs: ["This is shop:1 from the lesson, for Fargate. A CPU of 256 is a quarter of a processor, and the memory is in MB. The number 111122223333 stands for your own account."],
      code: [
        {
          language: "JSON",
          source: `{
  "family": "shop",
  "requiresCompatibilities": ["FARGATE"],
  "networkMode": "awsvpc",
  "cpu": "256",
  "memory": "512",
  "executionRoleArn": "arn:aws:iam::111122223333:role/ecsTaskExecutionRole",
  "taskRoleArn": "arn:aws:iam::111122223333:role/shop",
  "containerDefinitions": [
    {
      "name": "web",
      "image": "111122223333.dkr.ecr.eu-west-1.amazonaws.com/shop-web:1.0",
      "essential": true,
      "portMappings": [{ "containerPort": 8080 }]
    }
  ]
}`,
        },
      ],
    },
    {
      title: "Example: from the file to a running shop",
      paragraphs: ["Save the text above as shop.json. The commands make a cluster, save the definition, run it once as a single task, and then as a service with three. Put in your own subnet and security group. Tasks on Fargate cost money while they run, so set the number to 0 when you are done."],
      code: [
        {
          language: "Shell",
          source: `aws ecs create-cluster --cluster-name shop
aws ecs register-task-definition --cli-input-json file://shop.json

NET='awsvpcConfiguration={subnets=[subnet-1],securityGroups=[sg-1]}'

# one task, which runs until its program ends
aws ecs run-task --cluster shop --task-definition shop:1 \\
  --launch-type FARGATE --network-configuration "$NET"

# a service, which keeps three tasks running
aws ecs create-service --cluster shop --service-name web \\
  --task-definition shop:1 --desired-count 3 \\
  --launch-type FARGATE --network-configuration "$NET"

# later: change to the next version
aws ecs update-service --cluster shop --service web \\
  --task-definition shop:2

# stop paying
aws ecs update-service --cluster shop --service web --desired-count 0`,
        },
      ],
    },
    {
      title: "A single task, or a service?",
      list: [
        "A website or an API: a service behind a load balancer. It must always be there.",
        "A worker that takes jobs from a queue: a service without a load balancer. Let the length of the queue decide how many tasks.",
        "The report of each night: a single task. EventBridge Scheduler starts it by the clock.",
        "Changing the tables of a database before a new version: a single task, which you wait for.",
      ],
    },
    {
      title: "ECS, Lambda or plain EC2?",
      list: [
        "Lambda: short work that comes and goes. You bring a function, and pay nothing while nobody calls.",
        "ECS on Fargate: programs that run for long, or come as a container. You bring an image, and look after no server.",
        "ECS on EC2: many tasks all day, or special machines. Often cheaper when the servers are well filled, but you look after them. With Managed Instances, AWS does most of that.",
        "Plain EC2: when you need the whole machine, or a program that does not fit into a container.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Mixing up the two roles. The execution role lets ECS fetch the image and write logs. The task role is what your own program may do.",
        "Keeping uploads or logins inside a task. Every new version replaces all tasks, so put them into S3 or a database.",
        "Too little memory. A container that wants more than its limit is stopped, again and again.",
        "Not listening when ECS says goodbye. A task gets a signal and then 30 seconds, unless you set another time, to finish what it is doing.",
        "An image called “latest”. Nobody can say later which version ran. Give each one its own number.",
      ],
    },
  ],
  keywords: ["ecs", "elastic container service", "task", "task definition", "service", "cluster", "fargate", "container", "docker", "ecr", "rolling deployment", "sidecar", "desired count"],
  related: [
    { path: "/aws/auto-scaling", why: "The same idea of a group that looks after itself, with whole servers." },
    { path: "/aws/lambda", why: "For short work: bring only a function, and no container." },
    { path: "/system-design/load-balancing", why: "How customers are shared out between the tasks of a service." },
  ],
};
