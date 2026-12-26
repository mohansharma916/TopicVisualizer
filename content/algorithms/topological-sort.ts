import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { counters, listing, namesIn, readLinks, ring, spot, tray, web, type Link, type Places } from "../kit";

type State = { order: string[]; ready: string[]; waits: Record<string, number> };
type Event = State & { task: string; freed: string[]; closer: string[] };

/** The real algorithm. It records what each finished task changes. Tasks in a circle are never ready, so they are left over. */
export function topologicalSort(names: string[], links: Link[]) {
  const waits = Object.fromEntries(names.map((name) => [name, links.filter(({ to }) => to === name).length]));
  const ready = names.filter((name) => waits[name] === 0);
  const start: State = { order: [], ready: [...ready], waits: { ...waits } };
  const order: string[] = [];
  const events: Event[] = [];
  while (ready.length > 0) {
    const task = ready.shift()!;
    order.push(task);
    const after = links.filter(({ from }) => from === task).map(({ to }) => to);
    for (const next of after) if (--waits[next] === 0) ready.push(next);
    const freed = after.filter((name) => waits[name] === 0);
    events.push({ task, freed, closer: after.filter((name) => waits[name] > 0), order: [...order], ready: [...ready], waits: { ...waits } });
  }
  return { start, events, order, stuck: names.filter((name) => !order.includes(name)) };
}

function draw(places: Places, links: Link[], { order, ready, waits }: State, task?: string, highlight: string[] = []): Scene {
  const names = Object.keys(places);
  const tone = (name: string): Tone => (name === task || highlight.includes(name) ? "active" : order.includes(name) ? "done" : ready.includes(name) ? "base" : "muted");
  return web({
    places,
    links,
    directed: true,
    tone,
    lineTone: ({ from, to }) => (from === task || (highlight.includes(from) && highlight.includes(to)) ? "active" : order.includes(from) ? "muted" : "base"),
    below: (name) => (order.includes(name) ? undefined : waits[name] === 0 ? "ready" : `waits for ${waits[name]}`),
    pointer: task ? { name: task, text: "do it" } : undefined,
    extra: tray("order", order.map((name) => ({ id: name, text: name, tone: name === task ? "active" : "done" })), names.length, places),
  });
}

/** One step for each task that gets done. */
function record(places: Places, links: Link[]): Step[] {
  return topologicalSort(Object.keys(places), links).events.map((event, i): Step => {
    const { task, freed, closer, ready, order, waits } = event;
    const changes = [
      freed.length > 0 ? `${listing(freed)} ${freed.length === 1 ? "has" : "have"} nothing left to wait for, so ${freed.length === 1 ? "it is" : "they are"} ready now.` : "",
      closer.length > 0 ? `${listing(closer)} still ${closer.length === 1 ? `waits for ${waits[closer[0]]} more` : "wait for others"}.` : "",
    ].filter(Boolean);
    return {
      title: `Take ${task}${i === 0 ? " first" : ""}`,
      text: `${task} is ready, so do it and cross out its arrows. ${changes.join(" ") || (ready.length > 0 ? "Nothing was waiting for it." : "Nothing is left that is ready.")}`,
      scene: draw(places, links, event, task),
      counters: counters({ Done: `${order.length} of ${Object.keys(places).length}`, Ready: ready.length }),
      lines: freed.length > 0 ? [2, 3, 4, 5] : closer.length > 0 ? [2, 3, 4] : [2, 3],
    };
  });
}

const places: Places = {
  Plan: spot(-8, 4.6),
  Buy: spot(-3.8, 0.4),
  Base: spot(-3.4, 9),
  Wall: spot(1.2, 6),
  Pipe: spot(2.4, 12.4),
  Roof: spot(6.6, 3),
};
const names = Object.keys(places);
const links: Link[] = [
  { from: "Plan", to: "Buy" },
  { from: "Plan", to: "Base" },
  { from: "Buy", to: "Wall" },
  { from: "Base", to: "Wall" },
  { from: "Base", to: "Pipe" },
  { from: "Wall", to: "Roof" },
];
const { start, events } = topologicalSort(names, links);
const recorded = record(places, links);
const last = events.at(-1)!;
/** Another right order, and the picture of a plan that cannot work. */
export const other = ["Plan", "Base", "Pipe", "Buy", "Wall", "Roof"];
const circle = [...links, { from: "Roof", to: "Buy" }];
const broken = topologicalSort(names, circle);

const steps: Step[] = [
  {
    title: "In what order do you build a house?",
    text: "An arrow means “must be done before”. You can't put up the walls before you bought bricks and laid the base. Some tasks don't care about each other. We need one list in which every arrow points forward.",
    scene: web({ places, links, directed: true }),
  },
  {
    title: "Count what each task waits for",
    text: "The walls wait for 2 tasks, because two arrows arrive there. Nothing arrives at Plan, so it can be done straight away. If a plan can work at all, there is always such a task.",
    callout: { kind: "idea", text: "Do a task that waits for nothing. Then see who is free now, and repeat." },
    scene: draw(places, links, start),
    counters: counters({ Done: `0 of ${names.length}`, Ready: start.ready.length }),
    lines: [0, 1],
  },
  ...recorded,
  {
    title: "There can be several right orders",
    text: "This one is right too: the pipes come before the shopping. Look at any arrow, and its first task still comes earlier. When two tasks are ready, take either, or do both at the same time.",
    scene: draw(places, links, { ...last, order: other }),
    lines: [2],
  },
  {
    title: "A circle can't be sorted",
    text: `Say the shop only sells to people with a finished roof. Then ${listing(broken.stuck)} wait for each other for ever. No task is ready, but some are left. That is how the algorithm finds a circle.`,
    callout: { kind: "watch-out", text: "Compare the lengths at the end. If tasks are missing, the plan contains a circle." },
    scene: draw(places, circle, broken.events.at(-1)!, undefined, broken.stuck),
    counters: counters({ Done: `${broken.order.length} of ${names.length}`, Ready: 0 }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Count the arrows that arrive at each task. Do one with none, take its arrows away, and note who becomes free. Every task and every arrow is handled once.",
    callout: { kind: "cost", text: "V tasks and E arrows take O(V + E) time." },
    scene: draw(places, links, last),
  },
];

export const build: BuildSteps = (values) => {
  const links = readLinks(values.links, "arrow");
  if (typeof links === "string") return { error: links };
  const names = namesIn(links);
  const places = ring(names);
  const { start, events, order, stuck } = topologicalSort(names, links);
  return {
    steps: [
      {
        title: "Your tasks",
        text: `${start.ready.length > 0 ? `${listing(start.ready)} ${start.ready.length === 1 ? "waits" : "wait"} for nothing.` : "Every task waits for another one."} The others show how many tasks must come before them.`,
        scene: draw(places, links, start),
        counters: counters({ Done: `0 of ${names.length}`, Ready: start.ready.length }),
        lines: [0, 1],
      },
      ...record(places, links),
      stuck.length > 0
        ? {
            title: "It can't be done",
            text: `${listing(stuck)} are left, and none of them is ready. Some of them wait for each other in a circle.`,
            scene: draw(places, links, events.at(-1) ?? start, undefined, stuck),
            counters: counters({ Done: `${order.length} of ${names.length}`, Ready: 0 }),
            lines: [6],
          }
        : {
            title: "Every arrow points forward",
            text: `A right order is ${order.join(", ")}.`,
            scene: draw(places, links, events.at(-1)!),
            counters: counters({ Done: `${order.length} of ${names.length}`, Ready: 0 }),
          },
    ],
  };
};

export const python = `from collections import deque

def topological_sort(tasks, arrows):
    waits = {task: 0 for task in tasks}
    after = {task: [] for task in tasks}
    for first, then in arrows:
        after[first].append(then)
        waits[then] += 1

    ready = deque(task for task in tasks if waits[task] == 0)
    order = []
    while ready:
        task = ready.popleft()
        order.append(task)
        for then in after[task]:
            waits[then] -= 1
            if waits[then] == 0:
                ready.append(then)
    if len(order) < len(tasks):
        raise ValueError("the tasks contain a circle")
    return order`;

export const javascript = `function topologicalSort(tasks, arrows) {
  const waits = new Map(tasks.map((task) => [task, 0]));
  const after = new Map(tasks.map((task) => [task, []]));
  for (const [first, then] of arrows) {
    after.get(first).push(then);
    waits.set(then, waits.get(then) + 1);
  }

  const order = tasks.filter((task) => waits.get(task) === 0);
  // for...of also visits tasks added during the loop
  for (const task of order) {
    for (const then of after.get(task)) {
      waits.set(then, waits.get(then) - 1);
      if (waits.get(then) === 0) order.push(then);
    }
  }
  if (order.length < tasks.length) throw new Error("the tasks contain a circle");
  return order;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "topological-sort",
  title: "Topological Sort",
  seoTitle: "Topological Sort Visualization, Step by Step",
  description:
    "Put tasks in an order that respects what must come first. Watch topological sort plan a house, find circles, and try your own tasks.",
  intro:
    "Topological sort puts tasks in an order in which nothing comes before the things it needs. It always does a task that waits for nothing, and then looks at who became free. If the tasks wait for each other in a circle, no such order exists.",
  code: [
    "count the arrows that arrive at each task",
    "ready = tasks with a count of 0",
    "while a task is ready: take it",
    "  add it to the order",
    "  for each task after it: count - 1",
    "    if the count is 0: it is ready",
    "if tasks are left: they contain a circle",
  ],
  steps,
  input: [{ name: "links", label: "First-then, with letters from A to H", value: "A-C, B-C, C-D, B-E, D-F, E-F" }],
  questions: [
    {
      after: "Take Buy",
      ask: "The bricks are bought. Can the walls go up now?",
      options: ["Yes", "No, they still wait for the base", "Only if the roof is ready"],
      answer: 1,
      why: "Two arrows arrive at Wall. Only one of them is crossed out.",
    },
    {
      after: "There can be several right orders",
      ask: "What if the shop only sells bricks to people who already have a roof?",
      options: ["Then no order works", "Then Roof comes first", "Then Buy comes last"],
      answer: 0,
      why: "The roof needs walls, the walls need bricks, and the bricks would need a roof. Nobody can start.",
    },
  ],
  notes: [
    {
      title: "Topological sort code",
      paragraphs: ["Both versions take the tasks, and pairs that say what comes first and what then. This way of doing it is known as Kahn's algorithm."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Where it is used",
      list: [
        "Build tools: compile a file after the files it depends on.",
        "Package managers: install what a package needs before the package.",
        "Spreadsheets: work out a cell after the cells in its formula.",
        "Course plans: take the basics before the advanced classes.",
      ],
    },
    {
      title: "The other way: depth-first search",
      paragraphs: ["Visit each task depth-first, and write it down when everything after it is finished. Read backwards, that list is a right order too. It takes the same time, O(V + E). Finding a circle needs an extra mark for tasks that are still open."],
    },
    {
      title: "Common mistakes",
      list: [
        "Not checking for a circle. The result is then too short, and tasks are missing without a word.",
        "Turning the arrows round. Decide whether A to B means “A before B” or “A needs B”.",
        "Expecting one right answer. A test should check the arrows, not compare with one fixed order.",
      ],
    },
  ],
  keywords: ["topological sort", "kahn", "dag", "dependencies", "order", "graph", "cycle", "build", "prerequisites"],
  related: [
    { path: "/algorithms/graph-basics", why: "Nodes, arrows and cycles from the beginning." },
    { path: "/algorithms/depth-first-search", why: "The other way to sort tasks, and to find a circle." },
  ],
};
