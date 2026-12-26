import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, readNumber, spot, web, type Link, type Places } from "../kit";
import { machine } from "../machines";
import { table } from "../security";

type State = { tries: number; words: number; approved: boolean | null };
type Name = "write" | "check" | "ask" | "send";
type Next = Name | "End" | "pause";
type Event = { node: Name; state: State; next: Next };

/** The drafts of our pretend writer: each one is 15 words shorter than the last. */
export const lengthOf = (tries: number) => Math.max(5, 75 - 15 * tries);

const nodes: Record<Name, (state: State, answer: boolean) => Partial<State>> = {
  write: ({ tries }) => ({ tries: tries + 1, words: lengthOf(tries + 1) }),
  check: () => ({}),
  ask: (_, answer) => ({ approved: answer }),
  send: () => ({}),
};

/** The real graph, run step by step. Every node gets the state and returns what it changes. */
export function run(limit: number, answer: boolean): Event[] {
  const edges: Record<Name, (state: State) => Name | "End"> = {
    write: () => "check",
    check: ({ words }) => (words > limit ? "write" : "ask"),
    ask: ({ approved }) => (approved ? "send" : "End"),
    send: () => "End",
  };
  const events: Event[] = [];
  let state: State = { tries: 0, words: 0, approved: null };
  let node: Name | "End" = "write";
  while (node !== "End") {
    state = { ...state, ...nodes[node](state, answer) };
    const next = edges[node](state);
    events.push({ node, state, next });
    node = next;
  }
  return events;
}

const places: Places = {
  Start: spot(-10.4, 2),
  write: spot(-6, 2),
  check: spot(-1, 2),
  ask: spot(4, 2),
  send: spot(9, 2),
  End: spot(6.5, 8.6),
};
const links: Link[] = [
  { from: "Start", to: "write" },
  { from: "write", to: "check" },
  { from: "check", to: "ask" },
  { from: "ask", to: "send" },
  { from: "ask", to: "End" },
  { from: "send", to: "End" },
];
/** On the same line as the way there, so that line has a head at both ends until one way is taken. */
const back: Link = { from: "check", to: "write" };

type Picture = { node?: keyof typeof places; done?: string[]; taken?: Link; state?: State; stateTone?: Tone; saved?: number; savedTone?: Tone; edges?: boolean; words?: string };

function draw({ node, done = [], taken, state, stateTone, saved, savedTone, edges = true, words }: Picture = {}): Scene {
  const isTaken = ({ from, to }: Link) => from === taken?.from && to === taken.to;
  const show = (value: boolean | null) => (value === null ? "?" : value ? "yes" : "no");
  const extra: Entity[] = [
    ...(state ? table("state", spot(-7.6, 9), [["tries", String(state.tries)], ["words", String(state.words)], ["approved", show(state.approved)]].map((cells) => ({ id: cells[0], cells, tone: stateTone }))) : []),
    ...(saved === undefined ? [] : machine("database", "saver", [0.6, 13], `${count(saved, "checkpoint")} saved`, { tone: savedTone })),
  ];
  return web({
    places,
    links: edges ? [...links, back].filter(({ from, to }) => !isTaken({ from: to, to: from })) : [],
    directed: true,
    tone: (name) => (name === node ? "active" : done.includes(name) ? "done" : "base"),
    lineTone: (link) => (isTaken(link) ? "active" : "base"),
    pointer: node && words ? { name: node, text: words } : undefined,
    extra,
  });
}

const LIMIT = 50;
const events = run(LIMIT, true);
const [draft, tooLong, again, fits, asked, sent] = events;
const pausedState: State = { ...fits.state };
const jump = ({ node, next }: Event): Link => ({ from: node, to: next });

const steps: Step[] = [
  {
    title: "Sometimes the order matters",
    text: "An LLM writes answers to customers. Each must be short, and a person must approve it before it goes out. A free agent might skip the check. You want the LLM to write, but not to decide about the steps.",
    scene: draw({ edges: false }),
  },
  {
    title: "Nodes do the work",
    text: "In LangGraph, you draw your program as a graph. Each node is a normal function. “Write” calls an LLM. “Check” counts words, and needs no LLM at all. “Ask” waits for a person, and “send” sends the mail.",
    scene: draw({ edges: false, done: ["write", "check", "ask", "send"] }),
    lines: [1, 2],
  },
  {
    title: "Edges say what comes next",
    text: "After writing always comes the check. That is a fixed edge. After the check there are two ways: a text that is too long goes back, and a short one goes on. A small function decides, by looking at the facts.",
    callout: { kind: "idea", text: "You draw which ways exist. Within them, code or an LLM may choose." },
    scene: draw(),
    lines: [3, 4],
  },
  {
    title: "The state is a shared note",
    text: "All nodes read and write the same note, called the state. Here it holds how many tries there were, how many words the text has, and whether it is approved. A node returns only what it changes.",
    scene: draw({ state: { tries: 0, words: 0, approved: null }, stateTone: "active" }),
    lines: [0],
  },
  {
    title: "Run it: the first draft",
    text: `“Write” is called, and returns a text with ${draft.state.words} words. The state is updated, and the edge leads to the check.`,
    scene: draw({ node: "write", taken: jump(draft), state: draft.state, words: "working" }),
    counters: counters({ Step: 1 }),
    lines: [1, 3],
  },
  {
    title: "Too long, so go back",
    text: `The limit is ${LIMIT} words, and ${tooLong.state.words} is more. So the way leads back to “write”. A loop like this is what a simple chain of steps can't do.`,
    scene: draw({ node: "check", taken: jump(tooLong), state: tooLong.state, words: "too long" }),
    counters: counters({ Step: 2 }),
    lines: [2, 4],
  },
  {
    title: "The second draft fits",
    text: `“Write” sees in the state that this is try ${again.state.tries}, and returns ${again.state.words} words. The check is happy, and the way leads on to “ask”.`,
    scene: draw({ node: "check", done: ["write"], taken: jump(fits), state: fits.state, words: "fits" }),
    counters: counters({ Step: 4 }),
    lines: [1, 2, 4],
  },
  {
    title: "Stop, and wait for a person",
    text: "“Ask” calls interrupt. The graph stops, and your program gets the question to show. After every step, the state was saved as a checkpoint. So the program may end now, and nothing has to stay awake.",
    scene: draw({ node: "ask", done: ["write", "check"], state: pausedState, saved: 4, savedTone: "active", words: "waiting" }),
    counters: counters({ Step: 5 }),
    lines: [5, 7],
  },
  {
    title: "Two days later: “Yes, send it”",
    text: "Call the graph with the same thread and the answer. It loads the state and goes on from there. “Ask” gets the answer, writes “approved: yes” into the state, and the mail goes out.",
    callout: { kind: "watch-out", text: "The paused node starts again from its first line. So do nothing before interrupt that must not happen twice." },
    scene: draw({ node: "send", done: ["write", "check", "ask"], taken: jump(sent), state: asked.state, saved: events.length, savedTone: "done", words: "sent" }),
    counters: counters({ Step: 6 }),
    lines: [5, 8],
  },
  {
    title: "A crash is only a pause",
    text: "The power goes out after the second draft? The last checkpoint is still there. Start with the same thread, and the graph goes on after the last finished step. The drafts are not written, or paid for, again.",
    scene: draw({ node: "ask", done: ["write", "check"], state: pausedState, saved: 4, savedTone: "done", words: "go on here" }),
    lines: [7],
  },
  {
    title: "A loop needs a way out",
    text: "What if no draft is ever short enough? The graph would go round and round, and every round costs money. The tries are in the state, so let the edge look at them: after three, ask a person anyway.",
    callout: { kind: "cost", text: "LangGraph has a limit too, but in version 1.3 it is 10,007 steps. Set your own recursion_limit." },
    scene: draw({ node: "check", taken: back, state: { tries: 9, words: 60, approved: null }, words: "again?" }),
    lines: [4],
  },
  {
    title: "The whole idea",
    text: "Nodes are functions, edges say what comes next, and the state is what they share. It is saved after each step, so a graph can loop, wait for people and survive a crash. You keep the plan, and the LLM does the writing.",
    scene: draw({ done: ["write", "check", "ask", "send"], state: sent.state, saved: events.length }),
  },
];

export const build: BuildSteps = (values) => {
  const limit = readNumber(values.limit, "The limit", 5, 100);
  if (typeof limit === "string") return { error: limit };
  const said = values.answer.trim().toLowerCase();
  if (said !== "yes" && said !== "no") return { error: "The person's answer must be yes or no." };
  const events = run(limit, said === "yes");
  const seen: string[] = [];
  return {
    steps: [
      ...events.map((event, i): Step => {
        const { node, state, next } = event;
        const [title, text, words] = {
          write: [`Draft ${state.tries} has ${state.words} words`, "“Write” changes the state, and the fixed edge leads to “check”.", "working"],
          check: next === "write" ? [`Check ${state.tries}: too long`, `${state.words} is more than ${limit}, so the way leads back.`, "too long"] : [`Check ${state.tries}: it fits`, `${state.words} is not more than ${limit}, so the way leads on.`, "fits"],
          ask: [`The person says ${said}`, next === "send" ? "The graph waited, and goes on to “send”." : "The graph waited. Nothing is sent, and the way leads to the end.", said],
          send: ["Sent", `It took ${count(events.length, "step")} and ${count(state.tries, "draft")}.`, "sent"],
        }[node];
        const picture = draw({ node, done: seen.filter((name) => name !== node), taken: jump(event), state, saved: i + 1, words });
        seen.push(node);
        return { title, text, scene: picture, counters: counters({ Step: i + 1 }), lines: { write: [1, 3], check: [2, 4], ask: [5, 8], send: [8] }[node] };
      }),
    ],
  };
};

export const python = `# pip install -U langgraph
from typing import TypedDict
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

class State(TypedDict):
    tries: int
    words: int
    approved: bool

def write(state):
    tries = state["tries"] + 1
    return {"tries": tries, "words": 75 - 15 * tries}   # call an LLM here

def check(state):
    return {}       # look at the text here

def ask(state):
    return {"approved": interrupt("May I send this?")}

def send(state):
    return {}       # send the mail here

graph = StateGraph(State)
for node in (write, check, ask, send):
    graph.add_node(node)
graph.add_edge(START, "write")
graph.add_edge("write", "check")
graph.add_conditional_edges("check", lambda s: "write" if s["words"] > 50 else "ask")
graph.add_conditional_edges("ask", lambda s: "send" if s["approved"] else END)
graph.add_edge("send", END)
app = graph.compile(checkpointer=InMemorySaver())

thread = {"configurable": {"thread_id": "mail-1"}, "recursion_limit": 20}
paused = app.invoke({"tries": 0}, thread)           # runs until interrupt
result = app.invoke(Command(resume=True), thread)   # the person said yes`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "langgraph",
  title: "LangGraph",
  seoTitle: "LangGraph Explained Visually: Nodes, Edges, State",
  description:
    "Watch a LangGraph program run: nodes, edges, shared state, a loop, a pause for a person and a restart after a crash. Change the rules yourself.",
  intro:
    "LangGraph is a library for running AI programs as a graph of steps. Nodes are functions, edges say what comes next, and all share one state. It is saved after each step, so a program can loop, wait days for a person, and go on after a crash.",
  code: [
    "state: tries, words, approved",
    "node write: a new draft, tries + 1",
    "node check: count the words",
    "edge write -> check",
    "edge check -> write if too long, else ask",
    "node ask: approved = interrupt(question)",
    "edge ask -> send if approved, else end",
    "save the state after each step",
    "go on later: Command(resume=answer)",
  ],
  steps,
  input: [
    { name: "limit", label: "Longest text allowed, in words", value: "30" },
    { name: "answer", label: "The person says yes or no", value: "no" },
  ],
  questions: [
    {
      after: "Run it: the first draft",
      ask: "The draft has 60 words, and 50 are allowed. Who decides that it goes back?",
      options: ["The LLM", "The person", "The function at the edge"],
      answer: 2,
      why: "It compares two numbers. That needs no LLM, it is free, and it always decides the same way.",
    },
    {
      after: "Stop, and wait for a person",
      ask: "The person answers two days later, and the program was restarted meanwhile. What happens?",
      options: ["It goes on where it stopped", "It starts from the beginning", "The question is lost"],
      answer: 0,
      why: "The state was saved under its thread. With a real database behind it, a restart changes nothing.",
    },
  ],
  notes: [
    {
      title: "LangGraph code",
      paragraphs: ["This is the graph of the lesson, and it runs as it is, without any LLM. InMemorySaver loses everything when the program ends, so use a saver with a database for real work."],
      code: [{ language: "Python", source: python }],
    },
    {
      title: "LangChain or LangGraph?",
      list: [
        "The LLM may choose its own steps: start with create_agent from LangChain.",
        "Some steps must always happen, or in a certain order: LangGraph.",
        "Both together: an agent from LangChain can be one node in your graph.",
        "No loop, no pause and no memory: a normal function is enough.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Sending or paying before interrupt in the same node. It happens again when the graph goes on.",
        "Expecting a list in the state to grow. A new value replaces the old one, unless you say how to combine them, with a reducer.",
        "Two edges out of one node, when you meant one or the other. Then both ways are taken.",
        "No limit for a loop.",
      ],
    },
  ],
  keywords: ["langgraph", "stategraph", "nodes", "edges", "state", "checkpointer", "interrupt", "human in the loop", "workflow", "agent", "langchain", "multi-agent"],
  related: [
    { path: "/ai/langchain", why: "The ready-made agent that runs on it." },
    { path: "/algorithms/graph-basics", why: "Nodes and edges from the beginning." },
  ],
};
