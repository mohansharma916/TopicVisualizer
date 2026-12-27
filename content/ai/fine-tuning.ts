import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { through } from "../ai";
import { bars, counters, readNumber, thousands } from "../kit";
import { table } from "../security";

/** Weights of one square table, and of the two thin ones that LoRA adds beside it. */
export const sizes = (side: number, rank: number) => ({ full: side * side, small: 2 * side * rank });
/** The two thin tables multiplied: a correction for every weight. */
export const spread = (column: number[], row: number[]) => column.map((a) => row.map((b) => a * b));

const frozen = [[4, 1, 7, 2], [0, 5, 3, 6], [8, 2, 1, 9], [3, 7, 4, 5]];
const column = [1, 2, 0, 3];
const row = [2, 0, 1, 1];
const change = spread(column, row);
const added = frozen.map((line, i) => line.map((weight, j) => weight + change[i][j]));

const STEP = 1.2;
const grid = (id: string, [x, y]: [number, number], numbers: number[][], tone: (value: number) => Tone): Entity[] =>
  numbers.flatMap((line, i) => line.map((value, j): Entity => ({ kind: "block", id: `${id}-${i}-${j}`, at: [x + j * STEP, y + i * STEP], size: [1, 1, 0.35], tone: tone(value), text: String(value) })));
const name = (id: string, x: number, y: number, text: string): Entity => ({ kind: "label", id, at: [x, y], text });

type Picture = { weights?: number[][]; tone?: Tone; thin?: boolean; product?: boolean };
/** The table of weights on the left. On the right the two thin tables, and what they make together. */
function draw({ weights = frozen, tone = "muted", thin, product }: Picture = {}): Scene {
  return {
    entities: [
      ...grid("weight", [0, 0], weights, () => tone),
      name("weights", 2.4, 6.6, tone === "muted" ? "frozen" : "weights"),
      ...(thin ? [...grid("column", [7.4, 0], column.map((n) => [n]), () => "active"), ...grid("row", [9.2, -1.8], [row], () => "active")] : []),
      ...(product ? [...grid("change", [9.2, 0], change, (value) => (value === 0 ? "muted" : "done")), name("changes", 11.6, 6.6, "change")] : []),
    ],
  };
}
const list = (rows: [string, string, Tone?][]): Scene => ({ entities: table("row", [0, 0], rows.map(([left, right, tone], i) => ({ id: String(i), cells: [left, right], tones: [undefined, tone] }))) });

const SIDE = 4096;
const RANK = 16;
const real = sizes(SIDE, RANK);
const share = ({ full, small }: { full: number; small: number }) => `${Number(((100 * small) / full).toPrecision(2))}%`;

const steps: Step[] = [
  {
    title: "The same long prompt, every time",
    text: "Your shop answers thousands of mails with an LLM. The answers should sound like you, in a fixed form. So each prompt carries two pages of rules and examples. It works, but it is slow, and you pay for these pages every time.",
    scene: { entities: through({ text: "2 pages of rules + mail" }, { text: "the right tone", tone: "done" }) },
  },
  {
    title: "Train it a little further",
    text: "A finished model can go on learning. Show it many of your mails with good answers, and it takes on the pattern. Afterwards the short prompt is enough. This is called fine-tuning.",
    callout: { kind: "idea", text: "Rules in the prompt are read each time. After fine-tuning, they are in the weights." },
    scene: { entities: through({ text: "mail" }, { text: "the right tone", tone: "done" }, "done") },
  },
  {
    title: "Good examples are the real work",
    text: "Collect a few hundred pairs: a mail, and the answer you wish for. The model copies everything, also the bad habits. So better 300 good ones than 3,000 of any kind. Keep some aside for testing.",
    scene: list([["Where is my order?", "Hi Ana, it's on its way.", "done"], ["It is broken!", "Sorry, Tom. We fix it.", "done"], ["Refund?", "pls see terms", "active"], ["Open today?", "kept for the test", "muted"]]),
    lines: [0],
  },
  {
    title: "All weights at once?",
    text: "The knowledge of a model lies in large tables of weights. Training could change each number. But for each one the computer also has to keep several more in memory while it learns. For billions of weights, you need many expensive cards.",
    scene: draw({ tone: "active" }),
    lines: [1],
  },
  {
    title: "Freeze them, and add two thin tables",
    text: "LoRA is a trick to save most of that. The old weights stay as they are. Beside each table, put a thin column and a thin row, and train only these. Here that is 8 numbers instead of 16.",
    scene: draw({ thin: true }),
    counters: counters({ Trained: column.length + row.length, Frozen: 16 }),
    lines: [1, 2],
  },
  {
    title: "Column times row gives a whole table",
    text: `Multiply each number of the column by each of the row: ${column[1]} × ${row[0]} = ${change[1][0]}, for example. Few numbers, yet they make a change for every weight. It can't be just any change, but for a new habit it is usually enough.`,
    scene: draw({ thin: true, product: true }),
    counters: counters({ Trained: column.length + row.length, Changes: 16 }),
    lines: [2, 3],
  },
  {
    title: "Add the change to the weights",
    text: `The model now calculates with both: old weight plus change, so ${frozen[1][0]} becomes ${added[1][0]}. Take the thin tables away, and you have the old model back. So one model can serve many customers, each with their own thin tables.`,
    scene: draw({ weights: added, tone: "done", thin: true, product: true }),
    lines: [3],
  },
  {
    title: "For real tables, the gain is huge",
    text: `A real table may have ${thousands(SIDE)} rows and columns, so ${(real.full / 1e6).toFixed(1)} million weights. With ${RANK} thin columns and rows, you train ${thousands(real.small)}. That is ${share(real)}, and one graphics card can be enough.`,
    scene: { entities: bars([{ name: "LoRA", value: real.small, label: thousands(real.small) }, { name: "All", value: real.full, label: `${(real.full / 1e6).toFixed(1)} million` }]) },
    counters: counters({ Trained: share(real) }),
    lines: [1, 2],
  },
  {
    title: "It learns manners, not facts",
    text: "You train it on your price list, and it now talks like a price list. But it still mixes up the prices, and tomorrow they change. For facts, look them up and send them along, as RAG does.",
    callout: { kind: "watch-out", text: "Fine-tuning is for how it answers. RAG is for what it knows." },
    scene: { entities: through({ text: "price of the red bike?" }, { text: "$249? $294?", tone: "active" }, "active") },
  },
  {
    title: "Test it before and after",
    text: "Ask both models the questions you kept aside. Better at your mails? Good. But also ask something else: a model trained for too long forgets other things, or only repeats your examples.",
    scene: list([["10 tests of", "before, after", "muted"], ["your tone", "4 of 10, 9 of 10", "done"], ["your form", "6 of 10, 10 of 10", "done"], ["simple sums", "9 of 10, 5 of 10", "active"]]),
    lines: [4],
  },
  {
    title: "First try without it",
    text: "A clearer prompt with three good examples is done in an hour, and you can change it any day. After fine-tuning, each new base model means training again. So take this way only when a good prompt is not enough, or too long.",
    callout: { kind: "cost", text: "You also have to keep, test and run your own model." },
    scene: list([["1. a better prompt", "an hour", "done"], ["2. RAG, for facts", "days", "done"], ["3. fine-tuning", "weeks", "active"]]),
  },
  {
    title: "The whole idea",
    text: "Fine-tuning trains a finished model on your examples, so that it takes on a style or a form. With LoRA the old weights stay frozen, and only thin tables beside them learn. For facts, there are better ways.",
    scene: draw({ weights: added, tone: "done", thin: true, product: true }),
  },
];

export const build: BuildSteps = (values) => {
  const side = readNumber(values.side, "Rows and columns", 2, 20_000);
  if (typeof side === "string") return { error: side };
  const rank = readNumber(values.rank, "The rank", 1, 512);
  if (typeof rank === "string") return { error: rank };
  const { full, small } = sizes(side, rank);
  const saves = small < full;
  return {
    steps: [
      { title: `${thousands(full)} weights in one table`, text: `${thousands(side)} rows times ${thousands(side)} columns. Full training would change every one of them.`, scene: list([["rows and columns", thousands(side)], ["weights", thousands(full), "active"]]), lines: [1] },
      { title: saves ? `LoRA trains ${thousands(small)}` : "Here LoRA saves nothing", text: `${thousands(rank)} thin columns and ${thousands(rank)} thin rows, each with ${thousands(side)} numbers, make ${thousands(small)}. ${saves ? `That is ${share({ full, small })} of the table.` : "That is as many as the table has, or more. Take a lower rank."}`, scene: list([["rows and columns", thousands(side)], ["weights", thousands(full), "muted"], ["trained with LoRA", thousands(small), saves ? "done" : "active"]]), counters: counters({ Trained: share({ full, small }) }), lines: [2, 3] },
    ],
  };
};

export const python = `# pip install -U transformers peft
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM

model = AutoModelForCausalLM.from_pretrained("the-name-of-an-open-model")
config = LoraConfig(
    r=16,                                   # thin columns and rows
    lora_alpha=32,                          # how strongly they count
    target_modules=["q_proj", "v_proj"],    # which tables get them
    task_type="CAUSAL_LM",
)
model = get_peft_model(model, config)       # freezes the old weights
model.print_trainable_parameters()
# Now train it on your examples, for instance with the Trainer.
# model.save_pretrained("my-style") saves only the thin tables.`;

export const byHand = `def multiply(a, b):
    return [[sum(x * y for x, y in zip(row, column)) for column in zip(*b)] for row in a]

frozen = [[4, 1, 7, 2], [0, 5, 3, 6], [8, 2, 1, 9], [3, 7, 4, 5]]
column = [[1], [2], [0], [3]]       # trained
row = [[2, 0, 1, 1]]                # trained

change = multiply(column, row)
weights = [[w + c for w, c in zip(*rows)] for rows in zip(frozen, change)]
print(weights)`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "fine-tuning",
  title: "Fine-Tuning",
  seoTitle: "Fine-Tuning and LoRA Explained Visually",
  description:
    "Train a finished LLM on your own examples. See how LoRA freezes the weights and learns two thin tables instead, and when a prompt or RAG is better.",
  intro:
    "Fine-tuning trains a finished model further on your own examples, so that it takes on a style, a form or a task. LoRA makes it affordable: the old weights stay frozen, and only thin extra tables learn. For facts, RAG is the better way.",
  code: [
    "examples = questions with the answers you want",
    "freeze all weights of the finished model",
    "beside each table: a thin column and row",
    "weights used = frozen + column × row",
    "train the thin tables, test before and after",
  ],
  steps,
  input: [
    { name: "side", label: "Rows and columns of a table", value: "2048" },
    { name: "rank", label: "Rank: thin columns and rows", value: "8" },
  ],
  questions: [
    {
      after: "For real tables, the gain is huge",
      ask: "Your opening hours change every month. Should you fine-tune the model with them?",
      options: ["Yes, each month", "No, put them in the prompt", "Yes, once is enough"],
      answer: 1,
      why: "A changing fact belongs in the question, not in the weights. The next step shows why.",
    },
    {
      after: "Test it before and after",
      ask: "The LLM answers in the wrong form. What do you try first?",
      options: ["A clearer prompt with examples", "Fine-tuning", "A larger graphics card"],
      answer: 0,
      why: "It takes an hour, and often it is all you need.",
    },
  ],
  notes: [
    {
      title: "LoRA code",
      paragraphs: ["The first program uses the library PEFT from Hugging Face. Which tables it should work on depends on the model. The second does by hand what the pictures show."],
      code: [
        { language: "Python, with PEFT", source: python },
        { language: "Python, by hand", source: byHand },
      ],
    },
    {
      title: "Prompt, RAG or fine-tuning?",
      list: [
        "It does not know something: RAG.",
        "It knows, but answers in the wrong way: a better prompt, then fine-tuning.",
        "A small, cheap model should do one task as well as a large one: fine-tuning.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Training without a test set. Then nobody knows whether it helped.",
        "Private data in the examples. The model may repeat it to anyone.",
        "Examples that all look the same. The model then gives the same answer to everything.",
      ],
    },
  ],
  keywords: ["fine-tuning", "finetuning", "lora", "qlora", "peft", "adapter", "rank", "sft", "custom model", "training"],
  related: [
    { path: "/ai/retrieval-augmented-generation", why: "The better way to give it facts." },
    { path: "/ai/training-an-llm", why: "What happened to the model before you got it." },
  ],
};
