import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Scene, Tone } from "@/lib/scene";
import { count, counters, readNumber, readNumbers, spot } from "../kit";
import { table, wordRow } from "../security";

type Message = { who: string; text: string; tokens: number };

/**
 * The real choice: which messages are sent. The rules come first and always stay. Then the newest messages,
 * going backwards, until one does not fit beside the room for the answer. Nothing if not even the rules fit.
 */
export function fit(sizes: number[], limit: number, answer: number): number[] | undefined {
  let left = limit - answer - sizes[0];
  if (left < 0) return undefined;
  const kept = [0];
  for (let i = sizes.length - 1; i > 0 && sizes[i] <= left; i--) {
    left -= sizes[i];
    kept.push(i);
  }
  return kept.sort((a, b) => a - b);
}

const sumOf = (messages: Message[]) => messages.reduce((sum, { tokens }) => sum + tokens, 0);

/** The conversation from top to bottom. Green is sent to the LLM, grey is not. */
function draw(messages: Message[], tone: (message: Message, i: number) => Tone | undefined = () => "done", extra: { cells: string[]; tone: Tone }[] = []): Scene {
  return {
    entities: table("message", spot(0, 0), [
      ...messages.map((message, i) => ({ id: message.text, cells: [message.who, message.text, String(message.tokens)], tone: tone(message, i) })),
      ...extra.map(({ cells, tone }) => ({ id: cells[1], cells, tone })),
    ]),
  };
}

const LIMIT = 100;
const ANSWER = 30;
/** The sizes are rounded, and smaller than in real life. */
const talk: Message[] = [
  { who: "rules", text: "Be short and kind.", tokens: 10 },
  { who: "Ana", text: "I can't eat nuts.", tokens: 15 },
  { who: "LLM", text: "Good to know!", tokens: 5 },
  { who: "Ana", text: "Ideas for dinner?", tokens: 10 },
  { who: "LLM", text: "Curry. Here is how ...", tokens: 30 },
  { who: "Ana", text: "And a dessert?", tokens: 10 },
];
const early = talk.slice(0, 4);
const kept = fit(talk.map(({ tokens }) => tokens), LIMIT, ANSWER)!;
const sent = talk.filter((_, i) => kept.includes(i));
const isSent = (_: Message, i: number): Tone => (kept.includes(i) ? "done" : "muted");
const summary: Message = { who: "note", text: "Ana: no nuts.", tokens: 5 };
const better = [talk[0], summary, ...talk.slice(3)];
const room = { cells: ["LLM", "room for the answer", String(ANSWER)], tone: "base" as const };

const steps: Step[] = [
  {
    title: "It remembers nothing",
    text: "You chat with an LLM, and it seems to know what you said before. But between two answers it forgets everything. So the program sends the whole conversation again, each time.",
    scene: draw(early),
    counters: counters({ Tokens: sumOf(early) }),
    lines: [0],
  },
  {
    title: "The window has a size",
    text: `All that an LLM can see at once is its context window. It is measured in tokens. Ours has ${LIMIT}. Real ones have from a few thousand to a million and more.`,
    callout: { kind: "idea", text: "What is not in the window does not exist for the LLM." },
    scene: draw(early),
    counters: counters({ Window: LIMIT, Used: sumOf(early) }),
  },
  {
    title: "The answer needs room, too",
    text: `The rules, the conversation and the answer often share one window. We keep ${ANSWER} tokens free for the answer. That leaves ${LIMIT - ANSWER} for all that we send.`,
    scene: draw(early, undefined, [room]),
    counters: counters({ Window: LIMIT, Used: sumOf(early) + ANSWER }),
    lines: [1],
  },
  {
    title: "The conversation grows",
    text: `The LLM explains a curry, and Ana asks for a dessert. Now the conversation has ${sumOf(talk)} tokens, but only ${LIMIT - ANSWER} may be sent. Something has to go.`,
    scene: draw(talk, (_, i) => (i >= early.length ? "active" : "done")),
    counters: counters({ "To send": sumOf(talk), "Room for": LIMIT - ANSWER }),
    lines: [0, 1],
  },
  {
    title: "The oldest message goes",
    text: `The program keeps the rules. Then it goes back from the newest message, as long as there is room. ${count(sent.length, "message")} fit, with ${sumOf(sent)} tokens. The oldest one from Ana does not: “I can't eat nuts.”`,
    scene: draw(talk, isSent),
    counters: counters({ "To send": sumOf(sent), "Room for": LIMIT - ANSWER }),
    lines: [2, 3, 4],
  },
  {
    title: "It suggests a walnut cake",
    text: "For the LLM, the nuts were never mentioned. It can't even notice that something is missing. Its answer is friendly, sure of itself, and dangerous for Ana.",
    callout: { kind: "watch-out", text: "Nothing on the screen warns you. Ana can still see her old message." },
    scene: draw(talk, isSent, [{ cells: ["LLM", "Try a walnut cake!", "8"], tone: "active" }]),
  },
  {
    title: "Better: keep a summary",
    text: `Before old messages go, let the LLM shorten them: “${summary.text}” Now ${summary.tokens} tokens do the work of 20, and the important part is always sent along.`,
    callout: { kind: "cost", text: "That is one more call, and a summary may leave out what matters later." },
    scene: draw(better, (message) => (message === summary ? "active" : "done")),
    counters: counters({ "To send": sumOf(better), "Room for": LIMIT - ANSWER }),
  },
  {
    title: "Or look it up again",
    text: "Store all messages in a database. For each question, find those that fit, and send only them. That is RAG, with the conversation as the handbook. Many assistants build their “memory” this way.",
    scene: draw(talk, (_, i) => (i === 0 || i === 5 ? "done" : i === 1 ? "active" : "muted")),
  },
  {
    title: "A larger window is no cure",
    text: "With a huge window everything fits. But you pay for all of it with every question, and it takes longer. Models also tend to miss facts in the middle of a long text more often than at its ends.",
    callout: { kind: "watch-out", text: "Send what helps, not all you have." },
    scene: { entities: wordRow("long", [0, 0], [{ text: "start", tone: "done" }, { text: "...", tone: "base" }, { text: "the middle", tone: "active" }, { text: "...", tone: "base" }, { text: "end", tone: "done" }], [2.4, 2.4, 3, 2.4, 2.4], 0.6) },
  },
  {
    title: "The whole idea",
    text: "An LLM only knows what is in its window: rules, conversation, found texts, and its own answer. The window is full sooner than you think. So choose well what you send.",
    scene: draw(better),
  },
];

export const build: BuildSteps = (values) => {
  const sizes = readNumbers(values.sizes, 2, 8);
  if (typeof sizes === "string") return { error: sizes };
  const [limit, answer] = [readNumber(values.limit, "The window", 10, 999), readNumber(values.answer, "The answer", 0, 999)];
  if (typeof limit === "string") return { error: limit };
  if (typeof answer === "string") return { error: answer };
  const messages = sizes.map((tokens, i): Message => ({ who: i === 0 ? "rules" : i % 2 ? "you" : "LLM", text: i === 0 ? "the rules" : `message ${i}`, tokens }));
  const chosen = fit(sizes, limit, answer);
  const used = chosen?.reduce((sum, i) => sum + sizes[i], 0) ?? 0;
  const gone = sizes.length - (chosen?.length ?? 0);
  const free = Math.max(0, limit - answer);
  const text = !chosen
    ? `Only ${free} tokens are free beside the answer, and the rules alone need ${sizes[0]}. Nothing can be sent. Make the window larger, or the rules shorter.`
    : gone === 0
      ? "Everything fits. The LLM knows the whole conversation."
      : `${count(gone, "old message")} did not fit and ${gone === 1 ? "is" : "are"} grey. The LLM will answer as if you had never written ${gone === 1 ? "it" : "them"}.`;
  return {
    steps: [
      { title: "The whole conversation", text: `It has ${sumOf(messages)} tokens. The window has ${limit}, and ${answer} of them are kept for the answer. So there is room for ${free}.`, scene: draw(messages, () => "base"), counters: counters({ "To send": sumOf(messages), "Room for": free }), lines: [0, 1] },
      { title: "What the LLM gets to see", text, scene: draw(messages, (_, i) => (chosen?.includes(i) ? "done" : "muted")), counters: counters({ "To send": used, "Room for": free }), lines: [2, 3, 4] },
    ],
  };
};

export const python = `def fit(messages, limit, answer, size):
    """The rules, and as many of the newest messages as there is room for."""
    rules, *talk = messages
    room = limit - answer - size(rules)
    if room < 0:
        raise ValueError("not even the rules fit")
    kept = []
    for message in reversed(talk):
        if size(message) > room:
            break
        room -= size(message)
        kept.append(message)
    return [rules] + kept[::-1]`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "context-window",
  title: "Context Window",
  seoTitle: "Context Window Explained: Why an LLM Forgets",
  description:
    "Watch a conversation outgrow the context window of an LLM, see which message is lost, and learn what helps: summaries, looking things up, sending less.",
  intro:
    "The context window is all the text that an LLM can see at once, measured in tokens. It has no other memory of your conversation. If the conversation gets too long, old messages must go, and the LLM answers as if they had never been written.",
  code: [
    "messages = rules + the whole conversation",
    "room = window - answer - rules",
    "for each message, from the newest back:",
    "  stop if it is larger than room",
    "  keep it, room = room - its size",
  ],
  steps,
  input: [
    { name: "sizes", label: "Tokens of each message, the rules first", value: "20, 50, 60, 30, 90, 10" },
    { name: "limit", label: "Size of the window", value: "250" },
    { name: "answer", label: "Kept for the answer", value: "50" },
  ],
  questions: [
    {
      after: "The conversation grows",
      ask: "Not everything fits. Which message will the program leave out?",
      options: ["The longest one", "The oldest one from Ana", "The rules"],
      answer: 1,
      why: "The newest ones matter most to go on, and the rules must always be there. That does not make the oldest one unimportant.",
    },
    {
      after: "Or look it up again",
      ask: "A new model has a window of a million tokens. Is the problem solved?",
      options: ["Yes, just send everything", "No, it costs more and finds less", "No, such windows don't exist"],
      answer: 1,
      why: "You pay for every token with every question. And a fact among a thousand pages is easily missed.",
    },
  ],
  notes: [
    {
      title: "Choosing messages, in code",
      paragraphs: ["Here size stands for a function that counts the tokens of a message with the tokenizer of your model. Don't count words instead: that can be far off, above all in other languages."],
      code: [{ language: "Python", source: python }],
    },
    {
      title: "What happens when it is too long",
      list: [
        "Many providers refuse the request with an error. Then your program must decide what to leave out.",
        "Chat programs often do this for you, by shortening or leaving out old messages. Not all of them tell you.",
        "If the answer itself runs out of room, it stops in the middle of a sentence.",
      ],
    },
    {
      title: "Good habits",
      list: [
        "Start a new conversation for a new topic.",
        "Say important things again, or put them in the rules.",
        "Put long texts first and your question last.",
        "Test it: hide a fact in the middle of a long text and ask for it.",
      ],
    },
    {
      title: "Lost in the middle",
      paragraphs: ["In 2023, researchers put the same fact in different places of a long text. The models they tested found it best at the beginning and at the end. Newer models do better, but it is still worth testing with your own texts."],
    },
  ],
  keywords: ["context window", "context length", "memory", "token limit", "conversation history", "summary", "lost in the middle", "forget"],
  related: [
    { path: "/ai/retrieval-augmented-generation", why: "How to find the few texts that are worth sending." },
    { path: "/ai/attention", why: "Why long texts take so much work." },
    { path: "/system-design/caching", why: "The same question elsewhere: what to keep when space is short." },
  ],
};
