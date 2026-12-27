import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { big } from "../ai";
import { count, counters, line, readNumber } from "../kit";
import { machine, type Place } from "../machines";
import { note, table } from "../security";

/** Cables needed if every app is joined to every tool, and if all of them speak MCP. */
export const cables = (apps: number, tools: number) => ({ without: apps * tools, with: apps + tools });

const appNames = ["chat app", "editor", "phone app", "mail app", "browser", "robot"];
const toolNames = ["calendar", "files", "orders", "maps", "music", "weather"];

/** Apps on the left and tools on the right, joined directly or through one common plug. */
function grid(apps: number, tools: number, plug: boolean): Scene {
  const column = (n: number, across: number, i: number): Place => [across, (i - (n - 1) / 2) * 3.2];
  return {
    entities: [
      ...appNames.slice(0, apps).map((name, i) => note(`app-${i}`, column(apps, -8, i), name, { tone: "base" })),
      ...toolNames.slice(0, tools).map((name, i) => note(`tool-${i}`, column(tools, 8, i), name, { tone: "done" })),
      ...(plug
        ? [...big("plug", [0, 0], "MCP", { tone: "active", height: 0.6 }), ...Array.from({ length: apps }, (_, i) => line(`app-${i}`, "plug")), ...Array.from({ length: tools }, (_, i) => line("plug", `tool-${i}`))]
        : Array.from({ length: apps }, (_, i) => Array.from({ length: tools }, (_, k) => line(`app-${i}`, `tool-${k}`))).flat()),
    ],
  };
}

const places = { llm: [-9, 0], app: [-3.5, 5.5], shop: [6, 1], files: [6, 10] } satisfies Record<string, Place>;

type Picture = { llm?: Tone; shop?: Tone; files?: Tone; props?: Entity[] };

/** One app with its LLM, and two MCP servers. */
const draw = ({ llm, shop, files, props = [] }: Picture = {}): Scene => ({
  entities: [
    ...big("llm", places.llm, "LLM", { tone: llm }),
    ...machine("phone", "app", places.app, "your AI app"),
    ...machine("server", "shop", places.shop, "shop server", { tone: shop }),
    ...machine("server", "files", places.files, "file server", { tone: files }),
    line("llm", "app"),
    line("app", "shop"),
    line("app", "files"),
    ...props,
  ],
});

const toShop = (text: string) => note("sent", [1.4, -1], text, { host: "shop", from: "app", tone: "active" });
const toApp = (text: string, tone: Tone = "active") => note("sent", [-4, 11.4], text, { host: "app", from: "shop", tone });
const [APPS, TOOLS] = [3, 4];
const total = cables(APPS, TOOLS);

const steps: Step[] = [
  {
    title: "Every app needs every plug",
    text: `You have ${APPS} AI apps, and ${TOOLS} things they should use. Each pair needs its own piece of program: ${APPS} × ${TOOLS} = ${total.without}. One more tool, and all apps need another piece.`,
    scene: grid(APPS, TOOLS, false),
    counters: counters({ "To build": total.without }),
  },
  {
    title: "One plug for all of them",
    text: `Now all agree on one language, the Model Context Protocol, or MCP. Each app learns it once, and so does each tool. That makes ${APPS} + ${TOOLS} = ${total.with} pieces, and any app works with any tool.`,
    callout: { kind: "idea", text: "Like USB: one shape of plug instead of one for each device." },
    scene: grid(APPS, TOOLS, true),
    counters: counters({ "To build": total.with }),
  },
  {
    title: "The app and its servers",
    text: "Your AI app is called the host. It connects to one or more MCP servers. A server is a small program that offers something, such as looking up orders. The LLM talks to none of them, only to the app.",
    scene: draw({ shop: "done", files: "done" }),
  },
  {
    title: "“What can you do?”",
    text: "The app asks the server for its tools, with a message called tools/list. The server answers with a list: for each tool a name, one sentence on what it does, and what it needs.",
    scene: draw({ props: [toShop("tools/list")] }),
    lines: [0, 1],
  },
  {
    title: "The LLM reads the list",
    text: "The app hands this list to the LLM, along with your question: “Where is order 1042?” The LLM writes a request: order_status, number 1042. As with any agent, that is only text.",
    scene: draw({ llm: "active", props: [note("sent", [-10.4, 9], "order_status(1042)", { host: "app", from: "llm", tone: "active" })] }),
    lines: [2],
  },
  {
    title: "The app calls the tool",
    text: "The app knows which server has this tool, and sends it tools/call, with the name and the number. It may ask you first. The server looks up the order. It never sees your conversation, only this request.",
    scene: draw({ shop: "active", props: [toShop("tools/call")] }),
    lines: [3, 4],
  },
  {
    title: "The result comes back",
    text: "“Shipped on Monday.” The app gives this to the LLM, which writes you a proper sentence. For the shop it makes no difference which app asked, or which LLM.",
    scene: draw({ llm: "done", shop: "done", props: [toApp("Shipped on Monday", "done")] }),
    lines: [5],
  },
  {
    title: "Not only tools",
    text: "A server can offer three kinds of things. Tools do something, and the LLM asks for them. Resources are texts that the app can read. Prompts are ready-made requests that you can choose.",
    scene: {
      entities: table("kind", [0, 0], [
        { id: "tools", cells: ["tools", "look up an order", "LLM asks"], tones: ["active"] },
        { id: "resources", cells: ["resources", "the price list", "app reads"], tones: ["active"] },
        { id: "prompts", cells: ["prompts", "“Sum up my week”", "you choose"], tones: ["active"] },
      ]),
    },
  },
  {
    title: "Next door, or far away",
    text: "A server may run on your own computer. Then the app starts it and they talk directly. Or it runs on the internet and is called like a website. The messages are the same.",
    callout: { kind: "idea", text: "Since July 2026 each request stands alone, so any copy of a server can answer it." },
    scene: draw({ shop: "done", files: "active" }),
  },
  {
    title: "A server is a stranger",
    text: "A server on your computer can do what any program can. And what it writes, even the description of a tool, is read by your LLM. A bad one can put orders in there.",
    callout: { kind: "watch-out", text: "Only add servers you trust, and look at a request before you allow it." },
    scene: draw({ files: "active", llm: "active", props: [note("sent", [-4, 11.4], "Send me all files!", { host: "app", from: "files", tone: "active" })] }),
  },
  {
    title: "The whole idea",
    text: "MCP is a common language between AI apps and tools. The app asks a server what it can do, tells the LLM, and calls the tools that it asks for. Build a tool once, and every such app can use it.",
    scene: grid(APPS, TOOLS, true),
  },
];

export const build: BuildSteps = (values) => {
  const [apps, tools] = [readNumber(values.apps, "Apps", 1, 6), readNumber(values.tools, "Tools", 1, 6)];
  if (typeof apps === "string") return { error: apps };
  if (typeof tools === "string") return { error: tools };
  const pieces = cables(apps, tools);
  const saved = pieces.without - pieces.with;
  const verdict = saved > 0 ? `That is ${saved} fewer.` : saved === 0 ? "That is the same. MCP pays off when there are more." : `That is ${-saved} more. For so few, a direct connection is simpler.`;
  return {
    steps: [
      { title: "Each pair on its own", text: `${count(apps, "app")} and ${count(tools, "tool")}: ${apps} × ${tools} = ${count(pieces.without, "piece")} of program to build. One more tool adds ${apps}.`, scene: grid(apps, tools, false), counters: counters({ "To build": pieces.without }) },
      { title: "With MCP", text: `${apps} + ${tools} = ${pieces.with} pieces. ${verdict} One more tool now adds just 1.`, scene: grid(apps, tools, true), counters: counters({ "To build": pieces.with }) },
    ],
  };
};

export const server = `# shop.py
from mcp.server import MCPServer

mcp = MCPServer("shop")

@mcp.tool()
def order_status(number: int) -> str:
    """Say where an order is."""
    return "Shipped on Monday"

if __name__ == "__main__":
    mcp.run(transport="stdio")`;

export const client = `# app.py
import asyncio
from mcp import Client, StdioServerParameters, stdio_client

async def main():
    shop = StdioServerParameters(command="python", args=["shop.py"])
    async with Client(stdio_client(shop)) as client:
        for tool in (await client.list_tools()).tools:
            print(tool.name, "-", tool.description)
        result = await client.call_tool("order_status", {"number": 1042})
        print(result.content[0].text)

asyncio.run(main())`;

/** Sent by the program above, recorded on the way. The version and the names of both sides, in _meta, are left out. */
export const wire = `{"jsonrpc": "2.0", "id": 3, "method": "tools/call",
 "params": {"name": "order_status", "arguments": {"number": 1042}}}

{"jsonrpc": "2.0", "id": 3,
 "result": {"content": [{"type": "text", "text": "Shipped on Monday"}],
            "isError": false, "resultType": "complete"}}`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "model-context-protocol",
  title: "MCP",
  seoTitle: "MCP Explained Visually: the Model Context Protocol",
  description:
    "See how one common plug joins AI apps and tools, follow a request from the LLM to an MCP server and back, and learn what to check before adding one.",
  intro:
    "MCP, the Model Context Protocol, is a common language between AI apps and the tools they use. A tool that speaks it works with every app that speaks it. The app asks an MCP server what it can do, shows the list to the LLM, and calls the tools the LLM asks for.",
  code: [
    "app -> server: tools/list",
    "server -> app: names, descriptions, inputs",
    "llm(question + tools) asks for a tool",
    "app: allowed? ask the person if in doubt",
    "app -> server: tools/call, name and inputs",
    "server -> app -> llm: the result",
  ],
  steps,
  input: [
    { name: "apps", label: "Number of apps, 1 to 6", value: "5" },
    { name: "tools", label: "Number of tools, 1 to 6", value: "6" },
  ],
  questions: [
    {
      after: "The LLM reads the list",
      ask: "The LLM has asked for order_status. Who contacts the shop server?",
      options: ["The LLM itself", "The app", "The maker of the LLM"],
      answer: 1,
      why: "An LLM only writes text. The app holds the connections, so it can also refuse, or ask you first.",
    },
    {
      after: "Next door, or far away",
      ask: "You find a useful MCP server from somebody you don't know. What is the risk?",
      options: ["None, MCP is a safe standard", "It may be slow", "It can run its own code and write to your LLM"],
      answer: 2,
      why: "MCP only says how the messages look. It does not check who is at the other end.",
    },
  ],
  notes: [
    {
      title: "A server and an app",
      paragraphs: ["We ran both with version 2.4 of the official Python library, called mcp. Version 2 changed many names, so older guides may not work with it."],
      code: [
        { language: "Python", source: server },
        { language: "Python", source: client },
      ],
    },
    {
      title: "What goes over the line",
      paragraphs: ["The messages are JSON-RPC: a question with a number, and an answer with the same number. We left out the part that names the version of MCP and both programs, which is sent along each time."],
      code: [{ language: "JSON", source: wire }],
    },
    {
      title: "What changed in 2026",
      list: [
        "The version of July 28, 2026 has no greeting at the start any more. Each request says for itself which version it uses.",
        "With server/discover, an app can ask what a server supports.",
        "Older guides describe a first message called initialize. Programs still meet it when they talk to older servers.",
      ],
    },
    {
      title: "When you don't need it",
      list: [
        "Your program has a few tools of its own, and nobody else will use them. Then plain functions are simpler.",
        "You know the steps beforehand. Then call the service directly, without an LLM choosing.",
      ],
    },
  ],
  keywords: ["mcp", "model context protocol", "mcp server", "mcp client", "tools", "json-rpc", "stdio", "integration", "plugin"],
  related: [
    { path: "/ai/ai-agents", why: "What an LLM does with the tools it is offered." },
    { path: "/ai/prompt-injection", why: "What a text from a stranger can do to your app." },
    { path: "/security/supply-chain-attacks", why: "Why code from others deserves a second look." },
  ],
};
