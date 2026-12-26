import type { Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { big } from "../ai";
import { counters, line, spot } from "../kit";
import { machine, type Place } from "../machines";
import { note, table } from "../security";

/** The parts of an agent, standing on one platform once they are put together. */
const parts = { model: [-9, 6], prompt: [-4.6, 2.4], tool: [-4.6, 9.6] } satisfies Record<string, Place>;
type Part = keyof typeof parts;
type Row = [role: string, text: string];

type Picture = { shown?: Part[]; lit?: Part[]; isBuilt?: boolean; modelName?: string; messages?: Row[]; hooks?: Tone; memory?: Tone; engine?: Tone; props?: Entity[] };

function draw({ shown = ["model", "prompt", "tool"], lit = [], isBuilt = true, modelName = "LLM", messages = [], hooks, memory, engine, props = [] }: Picture = {}): Scene {
  const tone = (part: Part): Tone => (lit.includes(part) ? "active" : "base");
  const [x, y] = spot(-6.2, 6);
  return {
    entities: [
      ...(isBuilt ? [{ kind: "platform", id: "agent", at: [x - 4.4, y - 4.4], size: [8.8, 8.8] } satisfies Entity, { kind: "label", id: "agent-name", at: spot(-6.2, 15.6), text: "create_agent" } satisfies Entity] : []),
      ...(shown.includes("model") ? big("model", parts.model, modelName, { tone: tone("model") }) : []),
      ...(shown.includes("prompt") ? [note("prompt", parts.prompt, "prompt", { tone: tone("prompt"), height: 0.6 })] : []),
      ...(shown.includes("tool") ? [note("tool", parts.tool, "order_status", { tone: tone("tool"), height: 0.6 })] : []),
      ...(isBuilt && shown.includes("tool") ? [line("model", "tool"), line("model", "prompt")] : []),
      ...(hooks ? [note("hook-before", [-9, 0.8], "before", { tone: hooks, height: 0.6 }), note("hook-after", [-9.6, 10.6], "after", { tone: hooks, height: 0.6 })] : []),
      ...(memory ? machine("database", "memory", [4.4, 14], "saved threads", { tone: memory }) : []),
      ...(engine ? [note("engine", [-6.2, 19.8], "LangGraph runs it", { tone: engine, height: 0.6 })] : []),
      ...(messages.length ? table("message", spot(8, 0), messages.map(([role, text], i) => ({ id: String(i), cells: [role, text], tone: i === messages.length - 1 ? "done" : "base" }))) : []),
      ...props,
    ],
  };
}

const models = ["Claude", "GPT", "Gemini"];
/** What comes back when the printed program runs. */
export const messages: Row[] = [
  ["human", "Where is order 1042?"],
  ["ai", "order_status(1042)"],
  ["tool", "Shipped on Monday"],
  ["ai", "It is on its way."],
];

const steps: Step[] = [
  {
    title: "Everybody writes the same loop",
    text: "Ask the LLM, run the tool it wants, add the result, ask again. Every agent needs this loop, and limits, retries and memory around it. LangChain is a free library for Python and JavaScript that brings them ready-made.",
    scene: draw({ isBuilt: false }),
  },
  {
    title: "One socket for every model",
    text: "Each provider has its own way to send messages and tools. LangChain hides the difference: you write the provider and the model as one text. Change that text, and the rest of your program stays as it is.",
    callout: { kind: "idea", text: "The program fits every model, like a socket fits every lamp. Your prompt may still need changes." },
    scene: {
      entities: [
        ...machine("server", "app", [-7, 6], "your program"),
        note("socket", [-0.6, 6], "LangChain", { tone: "active", height: 0.9 }),
        line("app", "socket"),
        ...models.flatMap((name, i) => [...big(`model-${name}`, [6.6, i * 6], name, { height: 0.9 }), line("socket", `model-${name}`)]),
      ],
    },
    lines: [4],
  },
  {
    title: "A function becomes a tool",
    text: "Write a normal function, with types and one sentence that says what it does. LangChain turns that into the description for the LLM. So this sentence is not a comment for colleagues: the LLM decides by it.",
    scene: draw({ isBuilt: false, shown: ["tool"], lit: ["tool"], messages: [["name", "order_status"], ["needs", "number: int"], ["does", "Say where an order is"]] }),
    lines: [0, 1, 2],
  },
  {
    title: "create_agent puts it together",
    text: "Give it a model, the tools and a system prompt, which says how to behave. What you get is a finished agent, with the loop inside. LangChain calls everything around the model the harness.",
    scene: draw({ lit: ["model", "prompt", "tool"] }),
    lines: [3, 4, 5, 6],
  },
  {
    title: "Send it a message",
    text: "Call invoke with a list of messages. A customer asks where order 1042 is. The LLM can't know, but it sees a tool that can. So it asks for the tool, and the agent runs your function.",
    scene: draw({ lit: ["model", "tool"], messages: messages.slice(0, 3), props: [note("call", [-1.2, 7.4], "1042", { host: "tool", from: "model", tone: "active" })] }),
    counters: counters({ Messages: 3 }),
    lines: [7],
  },
  {
    title: "You get the whole conversation back",
    text: "The result is not only the answer, but all four messages: the question, the request, the result and the answer. The last one is for the customer. The others show you why the agent said it.",
    scene: draw({ messages }),
    counters: counters({ Messages: messages.length }),
    lines: [7, 8],
  },
  {
    title: "Middleware: step in at the right moment",
    text: "Your own code can run before and after each call to the model, and around each tool. Many pieces are ready: shorten a long conversation, limit the calls, try again after an error, or let a person approve.",
    callout: { kind: "idea", text: "You change what happens around the loop, without rewriting the loop." },
    scene: draw({ hooks: "active" }),
  },
  {
    title: "Memory needs a place",
    text: "By itself, the agent forgets everything after each call. Give it a checkpointer, and it saves the messages under a thread, a name for this conversation. Use the same thread again, and it knows what was said.",
    callout: { kind: "watch-out", text: "InMemorySaver forgets when the program ends. For real use, choose one that writes to a database." },
    scene: draw({ memory: "active", messages: [...messages, ["human", "And when does it come?"]] }),
  },
  {
    title: "Below it is LangGraph",
    text: "The agent you get is a graph of steps, and LangGraph runs it. From there come the memory and the pauses. If you need other steps than this loop, go one floor down and draw the graph yourself.",
    scene: draw({ engine: "active" }),
  },
  {
    title: "When you don't need it",
    text: "One question to one model? The provider's own library is simpler. Every layer hides something, and when it goes wrong, you must look through it. LangChain has also changed a lot, so many older guides no longer work.",
    callout: { kind: "watch-out", text: "This lesson was tested with version 1.7. If an example uses other names, check which version it is for." },
    scene: draw({ isBuilt: false, shown: ["model"], lit: ["model"], messages: [["human", "Translate this."], ["ai", "Voilà."]] }),
  },
  {
    title: "The whole idea",
    text: "LangChain gives you one way to talk to every model, turns functions into tools, and wraps the agent loop in create_agent. Middleware changes it, a checkpointer lets it remember, and LangGraph runs it.",
    scene: draw({ messages, hooks: "base", engine: "base" }),
  },
];

export const python = `# pip install -U "langchain[anthropic]"     or [openai], [google-genai]
from langchain.agents import create_agent

def order_status(number: int) -> str:
    """Say where an order is."""
    return "Shipped on Monday"      # look it up in your database here

agent = create_agent(
    model="anthropic:claude-sonnet-5-6",    # "provider:model"
    tools=[order_status],
    system_prompt="You help the customers of a small shop.",
)

result = agent.invoke(
    {"messages": [{"role": "user", "content": "Where is order 1042?"}]}
)
for message in result["messages"]:
    print(message.type, message.text)`;

export const withMemory = `from langchain.agents.middleware import ModelCallLimitMiddleware
from langgraph.checkpoint.memory import InMemorySaver

agent = create_agent(
    model="anthropic:claude-sonnet-5-6",
    tools=[order_status],
    middleware=[ModelCallLimitMiddleware(run_limit=5)],
    checkpointer=InMemorySaver(),
)

conversation = {"configurable": {"thread_id": "customer-7"}}
agent.invoke({"messages": [("user", "Where is order 1042?")]}, conversation)
agent.invoke({"messages": [("user", "And when does it come?")]}, conversation)`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "langchain",
  title: "LangChain",
  seoTitle: "LangChain Explained Visually: Models, Tools, Agents",
  description:
    "What LangChain does, one picture at a time: one way to call every model, functions as tools, create_agent, middleware and memory. With tested code.",
  intro:
    "LangChain is a free library for building programs around LLMs, for Python and JavaScript. It gives you one way to call the models of many providers, turns your functions into tools, and brings a ready-made agent loop called create_agent.",
  code: [
    "def order_status(number: int) -> str:",
    '  """Say where an order is."""',
    "  return ...",
    "agent = create_agent(",
    '  model="provider:model",',
    "  tools=[order_status],",
    '  system_prompt="...")',
    "result = agent.invoke({messages: [...]})",
    "print the last message",
  ],
  steps,
  questions: [
    {
      after: "One socket for every model",
      ask: "How does the LLM find out what your function order_status is for?",
      options: ["It reads your source code", "From its name, its types and one sentence", "It tries it out"],
      answer: 1,
      why: "Only this description is sent. If the sentence is vague, the LLM picks the wrong tool, or none.",
    },
    {
      after: "Middleware: step in at the right moment",
      ask: "The customer asks: “And when does it come?” What does the agent need to understand “it”?",
      options: ["A larger model", "A new tool", "The messages from before"],
      answer: 2,
      why: "An LLM starts from zero each time. The earlier messages must be saved and sent along.",
    },
  ],
  notes: [
    {
      title: "LangChain code",
      paragraphs: [
        "The first program is the agent of this lesson. The second adds a limit and a memory. You need a key from your provider, and the names of models change often: take a current one from its website.",
      ],
      code: [
        { language: "Python", source: python },
        { language: "Python, with a limit and memory", source: withMemory },
      ],
    },
    {
      title: "Which one is for what?",
      list: [
        "LangChain: agents from ready-made parts, with create_agent.",
        "LangGraph: your own graph of steps, for when the order matters.",
        "Deep Agents: a larger ready-made agent on top of both, with planning, files and helpers.",
        "LangSmith: a service to watch, test and run agents.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Following a guide for an old version. Agents are made with create_agent since version 1.",
        "Leaving out the sentence that describes a tool.",
        "Forgetting the thread, and wondering why the agent has no memory.",
        "Giving two customers the same thread. Then one reads the conversation of the other.",
      ],
    },
  ],
  keywords: ["langchain", "create_agent", "middleware", "langsmith", "deep agents", "python", "framework", "llm", "agent", "chatbot"],
  related: [
    { path: "/ai/langgraph", why: "The engine below it, for when you want to draw the steps yourself." },
    { path: "/ai/ai-agents", why: "The loop inside create_agent, written by hand." },
  ],
};
