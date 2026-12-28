import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { big } from "../ai";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

export type RiskAction = "read" | "refund" | "delete";

/** Decides whether an agent tool call runs automatically or pauses for human approval. */
export function approvalRule(action: RiskAction, amountUsd: number): "auto" | "pause" {
  if (action === "read") return "auto";
  if (action === "delete") return "pause";
  return amountUsd > 50 ? "pause" : "auto";
}

const places = {
  agent: [-9, 6.6],
  gate: [-1.5, 6.6],
  human: [-1.5, 12.2],
  tool: [7.5, 6.6],
} satisfies Record<string, Place>;

function draw(state: "auto" | "paused" | "approved" | "rejected", actionLabel: string): Scene {
  const entities: Entity[] = [
    ...big("agent", places.agent, "AI agent", { tone: "done" }),
    ...machine("gate", "gate", places.gate, "approval gate", {
      tone: state === "paused" ? "active" : state === "rejected" ? "active" : "done",
    }),
    ...machine("phone", "human", places.human, "human reviewer", {
      tone: state === "paused" ? "active" : state === "approved" ? "done" : undefined,
    }),
    ...machine("database", "tool", places.tool, "payments / DB", {
      tone: state === "approved" || state === "auto" ? "done" : undefined,
    }),
    line("agent", "gate"),
    line("gate", "human"),
    line("gate", "tool", state === "paused" || state === "rejected" ? "muted" : "base"),
  ];

  if (state === "paused") {
    entities.push(message("ask", "human", rightOf(places.human), { text: `${actionLabel}?`, tone: "active", from: "gate", size: 0.78 }));
  } else if (state === "approved" || state === "auto") {
    entities.push(message("run", "tool", leftOf(places.tool), { text: actionLabel, tone: "done", from: "gate", size: 0.78 }));
  } else {
    entities.push(message("deny", "agent", rightOf(places.agent), { text: "denied", tone: "active", from: "gate", size: 0.78 }));
  }

  return { entities, focus: ["agent", "gate", "human", "tool"] };
}

const steps: Step[] = [
  {
    title: "Agents should read freely, not spend freely",
    text: "A support agent looks up orders, reads policies, and checks shipping. Letting it read safely saves huge time—yet letting it fire \$5,000 refunds or delete accounts without checking is dangerous!",
    scene: draw("auto", "read #42"),
    counters: counters({ Action: "read #42", Risk: "Safe (read-only)" }),
    lines: [0, 1],
  },
  {
    title: "One mistake or trick costs real money",
    text: "A confused prompt or sneaky email could trick the agent into clicking `refund(5000)` or `delete_user()`. Once money leaves or rows vanish, there is no undo.",
    callout: { kind: "watch-out", text: "Never give an autonomous agent unsupervised permission to perform irreversible writes." },
    scene: draw("paused", "$5,000!"),
    counters: counters({ Action: "refund $5,000", "Undoable": "No!" }),
  },
  {
    title: "Pause at an approval gate for risky actions",
    text: "Put a deterministic policy check in code between the agent and its tools. Safe reads and tiny refunds run automatically; big refunds (> \$50) or deletes freeze the graph and notify a human.",
    callout: { kind: "idea", text: "Humans approve the specific action, amount and target—not the agent's vague intent." },
    scene: draw("paused", "refund $200"),
    counters: counters({ Agent: "Paused", "Waiting on": "Human" }),
    lines: [2, 3, 4],
  },
  {
    title: "Approve or edit, and resume seamlessly",
    text: "The human sees “Refund \$200 to Order #42 — Approve / Reject”. One click on Approve resumes the saved workflow state and executes the refund safely.",
    scene: draw("approved", "ok $200"),
    counters: counters({ Human: "Approved", Executed: "Refund $200" }),
    lines: [4, 5],
  },
  {
    title: "Reject stops the action cleanly",
    text: "If the human clicks Reject, the gate returns “denied by reviewer” to the agent so it can explain or pick another path—zero money moved.",
    scene: draw("rejected", "denied"),
    counters: counters({ Human: "Rejected", "Money moved": "$0" }),
    lines: [5],
  },
  {
    title: "What it costs: alert fatigue",
    text: "If an agent asks humans to approve every single read or \$2 action, people stop reading and blindly click “Approve” on everything! Keep human gates rare and high-signal.",
    callout: { kind: "cost", text: "Too many approval popups train humans to rubber-stamp dangerous actions." },
    scene: draw("paused", "too many?"),
    counters: counters({ "Good": "High-risk writes", "Bad": "Every read" }),
  },
  {
    title: "The whole idea",
    text: "Classify tools by risk: let agents read and draft freely, pause before high-impact or irreversible writes with clear previews for human approval, and keep gates sparse so reviewers actually read them.",
    scene: draw("approved", "safe"),
  },
];

export const build: BuildSteps = (values) => {
  const rawAction = values.action.trim().toLowerCase();
  if (rawAction !== "read" && rawAction !== "refund" && rawAction !== "delete") {
    return { error: "Action must be read, refund, or delete." };
  }
  const amount = readNumber(values.amount, "Amount ($)", 0, 10_000);
  if (typeof amount === "string") return { error: amount };

  const action = rawAction as RiskAction;
  const decision = approvalRule(action, amount);
  const label = action === "refund" ? `$${amount}` : action;

  return {
    steps: [
      {
        title: `Agent requests: ${action}${action === "refund" ? ` ($${amount})` : ""}`,
        text: `The policy gate inspects the tool name (“${action}”) and parameters before touching payments or the database.`,
        scene: draw(decision === "pause" ? "paused" : "auto", label),
        counters: counters({ Tool: action, Amount: `$${amount}`, Policy: "Refund > $50 = pause" }),
        lines: [0, 1, 2],
      },
      {
        title: decision === "pause" ? "Paused for human approval" : "Executed automatically",
        text:
          decision === "pause"
            ? `Because ${action}${action === "refund" ? ` ($${amount} > $50)` : " is irreversible"} is high-risk, the gate freezes execution until a human approves.`
            : `Because ${action}${action === "refund" ? ` ($${amount} <= $50)` : " is read-only"} is low-risk, it runs immediately without bothering a human.`,
        scene: draw(decision === "pause" ? "approved" : "auto", label),
        counters: counters({ Gate: decision === "pause" ? "Paused -> Human" : "Auto-allowed" }),
        lines: decision === "pause" ? [2, 3, 4] : [0, 1],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "ai",
  slug: "human-in-the-loop",
  title: "Human-in-the-Loop Approvals",
  seoTitle: "Human-in-the-Loop AI Agents Explained",
  description:
    "See how approval gates let AI agents automate safe work while pausing before high-risk or irreversible actions until a human approves.",
  intro:
    "Autonomous AI agents are great at reading and drafting, yet shouldn't send mass emails or issue big refunds unsupervised. Human-in-the-loop gates pause risky tool calls in code and resume cleanly once a person approves.",
  code: [
    "on tool_call(action, amount):",
    "  if action == 'read': return run(action)",
    "  if action == 'delete' or amount > 50:",
    "    ok = ask_human(action, amount)",
    "    if not ok: return 'denied by reviewer'",
    "  return run(action, amount)",
  ],
  steps,
  input: [
    { name: "action", label: "Tool action: read, refund, or delete", value: "refund" },
    { name: "amount", label: "Refund amount in $, 0 to 10,000", value: "120" },
  ],
  questions: [
    {
      after: "One mistake or trick costs real money",
      ask: "Where should the approval check live—inside the prompt (“ask the user first”) or in your tool-runner code?",
      options: [
        "In your tool-runner code, where the agent cannot skip or forget it",
        "Only inside the system prompt",
        "Inside the user's browser URL",
      ],
      answer: 0,
      why: "Code-enforced approval gates guarantee risky tools never execute without sign-off, even if the model gets confused or injected.",
    },
    {
      after: "Pause at an approval gate for risky actions",
      ask: "What happens if you require human approval for every single harmless read tool?",
      options: [
        "Reviewers get alert fatigue and start clicking Approve without reading",
        "The model forgets how to read JSON",
        "Latency drops to 0 ms",
      ],
      answer: 0,
      why: "Save approvals for consequential or irreversible actions so reviewers stay sharp and actually verify them.",
    },
  ],
  notes: [
    {
      title: "Show exact parameters, not summaries",
      list: [
        "Always display the exact recipient email, SQL query, or dollar amount the code will run—never let the LLM summarize what it “thinks” it is doing.",
      ],
    },
    {
      title: "Checkpointing long pauses",
      paragraphs: [
        "A human might take 3 hours to click Approve! Save the agent's conversation and graph state to a database while paused so no server RAM is tied up waiting.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Letting the agent execute first and asking forgiveness later.",
      ],
    },
  ],
  keywords: ["human in the loop", "hitl", "ai agents", "approval gate", "langgraph interrupt", "agent safety"],
  related: [
    { path: "/ai/ai-agents", why: "The tool-calling loop where approval gates sit." },
    { path: "/ai/langgraph", why: "Stateful graphs that pause cleanly for human review." },
  ],
};
