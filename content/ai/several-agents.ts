import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { big } from "../ai";
import { bars, count, counters, line, readNumber, spot, thousands } from "../kit";
import type { Place } from "../machines";
import { note, table } from "../security";

/** Tokens that one topic brings in while it is read, and what is left of it in a short report. */
const READ = 40_000;
const REPORT = 500;
/** Minutes to plan the work, and to put the reports together. */
const LEAD = 2;

/** One agent does everything in a row. Several do it at the same time, each with an empty window. */
export function compare(topics: number, minutes: number) {
  return {
    alone: { minutes: topics * minutes, window: topics * READ },
    team: { minutes: minutes + LEAD, window: topics * REPORT },
  };
}

const WINDOW = 200_000;
const lead: Place = [0, -1];
const helpers = { north: [-9, 7], south: [0, 11], west: [9, 7] } satisfies Record<string, Place>;
type Helper = keyof typeof helpers;
const names = Object.keys(helpers) as Helper[];
const topics: Record<Helper, string> = { north: "prices", south: "reviews", west: "delivery" };

/** How full a window is, shown above its owner. */
const fill = (id: string, [across, down]: Place, tokens: number): Entity => ({ kind: "meter", id, at: [...(spot(across, down) as [number, number]), 1.9], value: Math.min(1, tokens / WINDOW), text: `${Math.round((100 * tokens) / WINDOW)}%` });

type Picture = { team?: Helper[]; tone?: (name: Helper) => Tone | undefined; leadTone?: Tone; windows?: Partial<Record<Helper | "lead", number>>; props?: Entity[]; links?: boolean };
function draw({ team = names, tone = () => undefined, leadTone, windows = {}, props = [], links = true }: Picture = {}): Scene {
  return {
    entities: [
      ...big("lead", lead, team.length ? "lead" : "agent", { tone: leadTone }),
      ...team.flatMap((name) => [...big(name, helpers[name], topics[name], { tone: tone(name), height: 0.7 }), ...(links ? [line("lead", name)] : [])]),
      ...(windows.lead === undefined ? [] : [fill("window-lead", lead, windows.lead)]),
      ...team.flatMap((name) => (windows[name] === undefined ? [] : [fill(`window-${name}`, helpers[name], windows[name])])),
      ...props,
    ],
  };
}
const beside: Record<Helper, Place> = { north: [-4.4, 7.4], south: [4.4, 11.4], west: [13.4, 7.4] };
const orders = (tone: Tone = "active") => names.map((name) => note(`order-${name}`, beside[name], "order", { host: name, from: "lead", tone }));
const reports: Place[] = [[-5, -4.4], [0.2, -9], [5.4, -4.4]];
const report = (n = names.length) => names.slice(0, n).map((name, i) => note(`report-${name}`, reports[i], "report", { host: "lead", from: name, tone: "done" }));
const rows = (list: [string, string, Tone?][]): Scene => ({ entities: table("row", [0, 0], list.map(([left, right, tone], i) => ({ id: String(i), cells: [left, right], tones: [undefined, tone] }))) });

const MINUTES = 6;
const { alone, team } = compare(names.length, MINUTES);
const all = (tokens: number) => Object.fromEntries(names.map((name) => [name, tokens]));

const steps: Step[] = [
  {
    title: "One agent, one long day",
    text: `“Compare three bike shops: prices, reviews, delivery.” One agent does it all in a row. It reads ${thousands(READ)} tokens for each topic, and all of them stay in its window. In the end it holds ${thousands(alone.window)}, and the first pages are easily overlooked.`,
    scene: draw({ team: [], leadTone: "active", windows: { lead: alone.window } }),
    counters: counters({ Minutes: alone.minutes, "Tokens in the window": thousands(alone.window) }),
  },
  {
    title: "Split the work",
    text: "The three topics have little to do with each other. So let one agent lead, and three others help. Each is the same loop as before: an LLM with tools. They may have different tools, or a cheaper model.",
    scene: draw(),
    lines: [0],
  },
  {
    title: "The lead writes the orders",
    text: "The helpers know nothing about your question, only what the lead writes to them. So an order has to say what to find, where to look, what to leave out, and how the report should look.",
    callout: { kind: "watch-out", text: "“Look into the prices” is too little. A vague order gives a vague report." },
    scene: draw({ leadTone: "active", props: orders() }),
    lines: [1, 2],
  },
  {
    title: "All of them work at once",
    text: `Each helper has a window of its own. It fills up with ${thousands(READ)} tokens about one topic, and nothing about the others. That is why helpers get less confused. And three topics take no longer than one.`,
    scene: draw({ tone: () => "active", windows: all(READ), props: orders("base") }),
    counters: counters({ Minutes: MINUTES }),
    lines: [3],
  },
  {
    title: "Only a short report comes back",
    text: `A helper does not send all it has read, but half a page: ${REPORT} tokens. The lead gets ${thousands(team.window)} tokens instead of ${thousands(alone.window)}. Its window stays almost empty, so it keeps your question in view.`,
    callout: { kind: "idea", text: "The main gain is not the speed. It is that everyone has a clear head." },
    scene: draw({ tone: () => "done", windows: { lead: team.window }, props: report() }),
    counters: counters({ "Tokens in the window": thousands(team.window) }),
    lines: [4],
  },
  {
    title: "The lead puts it together",
    text: `It reads three reports, notices what is missing, and may send a helper out again. Then it answers you. In our example that takes ${team.minutes} minutes instead of ${alone.minutes}, planning included.`,
    scene: { entities: bars([{ name: "Team", value: team.minutes, label: `${team.minutes} min` }, { name: "Alone", value: alone.minutes, label: `${alone.minutes} min` }]) },
    counters: counters({ Minutes: team.minutes }),
    lines: [5, 6],
  },
  {
    title: "It costs more",
    text: "Every helper has to be told the basics, some read the same page twice, and the lead has to plan and check. Anthropic, a maker of LLMs, saw teams use 3 to 10 times as many tokens as a single agent for the same task.",
    callout: { kind: "cost", text: "So the result must be worth it. For a quick question, it is not." },
    scene: rows([["one agent", "1 ×", "done"], ["a team, at best", "3 ×", "active"], ["a team, at worst", "10 ×", "active"]]),
  },
  {
    title: "Writing together is hard",
    text: "Two helpers change the same file at the same time, and one overwrites the other. Or each does it well, but the two parts don't fit. Reading can be split easily. Writing is better left to one.",
    scene: draw({ team: ["north", "west"], tone: () => "active", props: [note("file", [0, 7], "same file", { tone: "active" }), line("north", "file", "active"), line("west", "file", "active")] }),
  },
  {
    title: "Another way: hand it over",
    text: "In customer service, a first agent finds out what it is about, then hands the whole talk over to the one for repairs. From then on, that one speaks with the customer. Nobody leads, and only one is at work at any time.",
    scene: draw({ team: ["west"], tone: () => "done", leadTone: "muted", props: [note("talk", beside.west, "the talk", { host: "west", from: "lead", tone: "active" })] }),
  },
  {
    title: "Start with one",
    text: "One agent with good tools and a clear prompt goes further than most people think, and it is much easier to follow when something goes wrong. Split it when its window overflows, or when parts can really be done side by side.",
    scene: draw({ team: [], leadTone: "done", windows: { lead: READ } }),
  },
  {
    title: "The whole idea",
    text: "A lead splits the task and writes clear orders. Helpers work at the same time, each with an empty window, and send back short reports. That is faster and clearer for wide questions, and it costs more.",
    scene: draw({ tone: () => "done", leadTone: "done", windows: { lead: team.window }, props: report() }),
  },
];

export const build: BuildSteps = (values) => {
  const topics = readNumber(values.topics, "Topics", 1, 20);
  if (typeof topics === "string") return { error: topics };
  const minutes = readNumber(values.minutes, "Minutes", 1, 120);
  if (typeof minutes === "string") return { error: minutes };
  const { alone, team } = compare(topics, minutes);
  const isFaster = team.minutes < alone.minutes;
  return {
    steps: [
      { title: `Alone: ${count(alone.minutes, "minute")}`, text: `One agent reads ${count(topics, "topic")} in a row, ${thousands(READ)} tokens each. ${alone.window > WINDOW ? `That is more than a window of ${thousands(WINDOW)} tokens holds, so it has to forget something.` : `That fits into a window of ${thousands(WINDOW)} tokens.`}`, scene: rows([["minutes", thousands(alone.minutes)], ["tokens in its window", thousands(alone.window), alone.window > WINDOW ? "active" : "done"]]), counters: counters({ Minutes: thousands(alone.minutes) }) },
      { title: `As a team: ${count(team.minutes, "minute")}`, text: `${topics === 1 ? "One helper needs" : `All ${topics} helpers together need`} ${count(minutes, "minute")}, and the lead ${LEAD} more. ${isFaster ? "It is faster, but costs more tokens." : "That is no gain. One agent is enough here."}`, scene: rows([["minutes", thousands(team.minutes), isFaster ? "done" : "active"], ["tokens in the lead's window", thousands(team.window), "done"]]), counters: counters({ Minutes: thousands(team.minutes) }), lines: [3, 4, 5] },
    ],
  };
};

export const python = `import asyncio

# agent(prompt) stands for the loop from the lesson on AI agents.

async def research(question, topics, agent):
    orders = [
        f"Find out about: {topic}. It is for this question: {question} "
        "Leave out other topics. Report in at most ten sentences, with sources."
        for topic in topics
    ]
    reports = await asyncio.gather(*(agent(order) for order in orders))
    return await agent(
        f"Question: {question}\\n\\nReports:\\n\\n" + "\\n\\n".join(reports)
        + "\\n\\nAnswer the question from these reports. Say what is missing."
    )`;

export const withLangchain = `# pip install -U "langchain[anthropic]"     or [openai], [google-genai]
from langchain.agents import create_agent
from langchain.tools import tool

def read_prices(shop: str) -> str:
    """Read the price list of a shop."""
    return "City bike: $490"        # look it up here

helper = create_agent(model="anthropic:claude-haiku-5-5", tools=[read_prices])

@tool
def find_prices(order: str) -> str:
    """Let a helper find prices. Write down exactly what you need."""
    result = helper.invoke({"messages": [{"role": "user", "content": order}]})
    return result["messages"][-1].text      # only the report

lead = create_agent(
    model="anthropic:claude-sonnet-5-6",
    tools=[find_prices],
    system_prompt="Split the task, use your helpers, then answer.",
)`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "several-agents",
  title: "Several Agents Together",
  seoTitle: "Multi-Agent Systems Explained Visually",
  description:
    "One agent leads, others help at the same time, each with an empty window. See what a team gains, what it costs, and when one agent is the better choice.",
  intro:
    "In a multi-agent system, a lead agent splits a task and gives the parts to helpers. They work at the same time, each with its own context window, and send back short reports. This suits wide questions, but it uses many more tokens than one agent.",
  code: [
    "parts = lead splits the task",
    "for each part:",
    "  order = goal, sources, limits, form",
    "start one helper per order, all at once",
    "reports = what they send back, kept short",
    "if something is missing: send one out again",
    "answer = lead puts the reports together",
  ],
  steps,
  input: [
    { name: "topics", label: "Independent topics", value: "5" },
    { name: "minutes", label: "Minutes for each", value: "4" },
  ],
  questions: [
    {
      after: "The lead writes the orders",
      ask: "What does a helper know about your question?",
      options: ["Everything the lead knows", "Only what is in its order", "What the other helpers found"],
      answer: 1,
      why: "It starts with an empty window. If something is not in the order, the helper can't know it.",
    },
    {
      after: "Writing together is hard",
      ask: "Which task suits a team of agents best?",
      options: ["Writing one short mail", "Reading up on ten companies", "Changing one function"],
      answer: 1,
      why: "The ten parts don't depend on each other, and each needs a lot of reading.",
    },
  ],
  notes: [
    {
      title: "A team, in code",
      paragraphs: ["The first program starts all helpers itself. In the second, with LangChain, a helper is a tool like any other, and the lead decides when to call it."],
      code: [
        { language: "Python", source: python },
        { language: "Python, with LangChain", source: withLangchain },
      ],
    },
    {
      title: "Three ways to work together",
      list: [
        "Lead and helpers: one splits, the others report. For research and wide questions.",
        "Handing over: one after the other talks with the customer. For services with clear departments.",
        "Maker and checker: one writes, another looks for mistakes with fresh eyes. Often the simplest gain.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Giving agents job titles instead of clear orders. “You are the CEO” finds no prices.",
        "Letting helpers start helpers without a limit.",
        "Sending back everything that was read. Then the lead's window is full again.",
        "Keeping no record of who did what. Then nobody finds the mistake.",
      ],
    },
  ],
  keywords: ["multi-agent", "multi agent", "subagent", "subagents", "orchestrator", "supervisor", "handoff", "swarm", "parallel", "agents"],
  related: [
    { path: "/ai/ai-agents", why: "The loop that every one of them runs." },
    { path: "/ai/langgraph", why: "To fix who comes after whom." },
  ],
};
