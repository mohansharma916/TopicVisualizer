import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Point, Scene, Tone } from "@/lib/scene";
import { count, counters, FLAT, line, listing, node, readNumbers, spot } from "../kit";

export type TreeNode = { id: string; value: number; left: TreeNode | null; right: TreeNode | null };
type Order = "in" | "pre" | "post";
type Visit = { node: TreeNode; /** From the root down to this node: the calls still waiting. */ path: TreeNode[] };

/** Adds the values one by one: smaller to the left, the rest to the right. */
export function buildTree(values: number[]): TreeNode {
  const make = (value: number, i: number): TreeNode => ({ id: `n${i}`, value, left: null, right: null });
  const root = make(values[0], 0);
  values.slice(1).forEach((value, i) => {
    let parent = root;
    for (;;) {
      const side = value < parent.value ? "left" : "right";
      const child = parent[side];
      if (!child) {
        parent[side] = make(value, i + 1);
        return;
      }
      parent = child;
    }
  });
  return root;
}

/** The real algorithm. It records each visit, and the lesson draws that record. */
export function traverse(node: TreeNode | null, order: Order, above: TreeNode[] = []): Visit[] {
  if (!node) return [];
  const path = [...above, node];
  const visit = { node, path };
  const left = traverse(node.left, order, path);
  const right = traverse(node.right, order, path);
  if (order === "pre") return [visit, ...left, ...right];
  if (order === "post") return [...left, ...right, visit];
  return [...left, visit, ...right];
}

const ACROSS = 2.2;
const DOWN = 4.6;

/** Every node gets its own column, in left-to-right order, so nothing overlaps whatever the tree's shape. */
export function layout(root: TreeNode) {
  const visits = traverse(root, "in");
  const middle = (visits.length - 1) / 2;
  const column = (i: number) => (i - middle) * ACROSS;
  const depth = Math.max(...visits.map((visit) => visit.path.length));
  const places = new Map<string, Point>(visits.map(({ node, path }, i) => [node.id, spot(column(i), (path.length - 1) * DOWN)]));
  const slots = visits.map((_, i) => spot(column(i), (depth - 1) * DOWN + 3.8));
  return { visits, places, slots };
}

type Picture = {
  visited?: TreeNode[];
  current?: Visit;
  tone?: (node: TreeNode) => Tone;
  pointer?: { node: TreeNode; text: string };
  slots?: boolean;
};

function draw(root: TreeNode, { visited = [], current, tone, pointer, slots = true }: Picture): Scene {
  const { visits, places, slots: spots } = layout(root);
  const isDone = new Set(visited);
  const onPath = new Set(current?.path);
  const toneOf = (n: TreeNode): Tone => (n === current?.node ? "active" : isDone.has(n) ? "done" : "base");
  const heightOf = (n: TreeNode) => (n === current?.node || n === pointer?.node ? 0.9 : 0.5);
  const entities: Entity[] = visits.map(({ node: n }) => node(n.id, places.get(n.id)!, String(n.value), (tone ?? toneOf)(n), heightOf(n)));
  for (const { node: parent } of visits) {
    for (const child of [parent.left, parent.right]) {
      if (child) entities.push(line(parent.id, child.id, onPath.has(child) ? "active" : "base"));
    }
  }
  if (slots) {
    // The row in front fills up in the order the nodes are used.
    spots.forEach((at, i) => {
      const used = visited[i];
      entities.push(node(`slot${i}`, at, used ? String(used.value) : "", used ? "done" : "muted", used ? 0.4 : FLAT));
    });
  }
  const marked = current ? { node: current.node, text: "use" } : pointer;
  if (marked) {
    const [x, y] = places.get(marked.node.id)!;
    entities.push({ kind: "pointer", id: "pointer", at: [x, y, 0.9], text: marked.text });
  }
  return { entities };
}

function record(root: TreeNode): Step[] {
  const visits = traverse(root, "in");
  return visits.map((visit, i): Step => {
    const { node: n, path } = visit;
    const isLast = i === visits.length - 1;
    const before = n.left ? `Everything on the left of ${n.value} is done, so now use ${n.value} itself.` : `${n.value} has nothing on its left, so use it straight away.`;
    const after = isLast
      ? "That was the last one."
      : n.right
        ? "Its right side comes next."
        : "It has no right side either, so go back up.";
    return {
      title: `Use ${n.value}`,
      text: `${before} ${after}`,
      scene: draw(root, { visited: visits.slice(0, i + 1).map((v) => v.node), current: visit }),
      counters: counters({ Used: i + 1, "Calls open": path.length }),
      lines: [3],
    };
  });
}

const root = buildTree([8, 4, 12, 2, 6, 10, 14]);
const nodesIn = (order: Order) => traverse(root, order).map((visit) => visit.node);
const valuesIn = (order: Order) => listing(nodesIn(order).map((n) => String(n.value)));
const recorded = record(root);
const leaf = traverse(root, "in")[0];

const steps: Step[] = [
  {
    title: "Visit every node once",
    text: "This is a binary tree. Each node has up to two children, one on the left and one on the right. A list has an obvious order to read it in, but a tree does not. Where do you go first?",
    scene: draw(root, { slots: false, pointer: { node: root, text: "root" } }),
  },
  {
    title: "One rule, used at every node",
    text: "In-order traversal does everything on the left first, then uses the node itself, then does everything on the right. Each side is a smaller tree, so the same rule works there too.",
    callout: { kind: "idea", text: "The function calls itself for each side. That is called recursion." },
    scene: draw(root, {
      tone: (n) => (n === root ? "active" : n.value < root.value ? "done" : "base"),
      pointer: { node: root, text: "left, node, right" },
    }),
    lines: [2, 3, 4],
    counters: counters({ Used: 0, "Calls open": 1 }),
  },
  ...recorded.slice(0, 4),
  {
    ...recorded.at(-1)!,
    title: "The right side works the same way",
    text: "After 8, the rule repeats on the right side: 10, then 12, then 14. Look at the row in front. This tree keeps smaller values on the left, so in-order gives them sorted.",
  },
  {
    title: "Pre-order: the node comes first",
    text: `Move one line and the order changes. Using each node before its children gives ${valuesIn("pre")}. Every parent comes before its children, which is what you need to copy a tree.`,
    scene: draw(root, { visited: nodesIn("pre") }),
  },
  {
    title: "Post-order: the node comes last",
    text: `Using each node after its children gives ${valuesIn("post")}. The root is last. That suits jobs where a parent needs its children's results, such as adding up folder sizes.`,
    scene: draw(root, { visited: nodesIn("post") }),
  },
  {
    title: "Each level keeps a call waiting",
    text: "Every node is used once, so the time is O(n). While 2 is being used, the calls for 4 and 8 are still open, waiting to continue. A deeper tree keeps more calls waiting.",
    callout: { kind: "watch-out", text: "In a very deep, one-sided tree, too many open calls can crash the program." },
    scene: draw(root, { current: leaf, tone: (n) => (n === leaf.node ? "active" : leaf.path.includes(n) ? "base" : "muted"), slots: false }),
    counters: counters({ "Calls open": leaf.path.length }),
  },
  {
    title: "The whole idea",
    text: "Left side, node, right side: that is in-order. Pre-order uses the node first, and post-order uses it last. All three visit every node exactly once.",
    scene: draw(root, { visited: nodesIn("in") }),
  },
];

const MAX_NUMBERS = 7;

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 1, MAX_NUMBERS);
  if (typeof own === "string") return { error: own };
  const tree = buildTree(own);
  return {
    steps: [
      {
        title: "Your tree",
        text: `Your ${count(own.length, "number")} went in one by one: smaller values to the left, the rest to the right. The first one, ${own[0]}, is the root. A different order gives a different tree.`,
        scene: draw(tree, { pointer: { node: tree, text: "root" } }),
        counters: counters({ Used: 0, "Calls open": 0 }),
      },
      ...record(tree),
    ],
  };
};

export const python = `def in_order(node, use):
    if node is None:
        return
    in_order(node.left, use)
    use(node.value)
    in_order(node.right, use)

def pre_order(node, use):
    if node is None:
        return
    use(node.value)
    pre_order(node.left, use)
    pre_order(node.right, use)

def post_order(node, use):
    if node is None:
        return
    post_order(node.left, use)
    post_order(node.right, use)
    use(node.value)`;

export const javascript = `function inOrder(node, use) {
  if (!node) return;
  inOrder(node.left, use);
  use(node.value);
  inOrder(node.right, use);
}

function preOrder(node, use) {
  if (!node) return;
  use(node.value);
  preOrder(node.left, use);
  preOrder(node.right, use);
}

function postOrder(node, use) {
  if (!node) return;
  postOrder(node.left, use);
  postOrder(node.right, use);
  use(node.value);
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "binary-tree-traversal",
  title: "Binary Tree Traversal",
  seoTitle: "Binary Tree Traversal: In-, Pre- and Post-Order",
  description:
    "Watch in-order traversal walk a binary tree node by node, then compare pre-order and post-order. Build your own tree and read the code.",
  intro:
    "Tree traversal means visiting every node of a tree exactly once. In-order visits the left side, then the node, then the right side. Pre-order uses the node first, and post-order uses it last.",
  code: [
    "function in_order(node):",
    "  if node is empty: return",
    "  in_order(node.left)",
    "  use node",
    "  in_order(node.right)",
  ],
  steps,
  input: [{ name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "20, 10, 30, 5, 25, 40" }],
  questions: [
    {
      after: "Use 2",
      ask: "The rule is: left side, node, right side. 2 is done. What comes next?",
      options: ["8", "4", "6"],
      answer: 1,
      why: "Everything to the left of 4 is finished, so it is the turn of 4 itself.",
    },
    {
      after: "The right side works the same way",
      ask: "Pre-order uses each node before its children. Which node comes first?",
      options: ["8, at the top", "2, at the far left", "14, at the far right"],
      answer: 0,
      why: "Every other node is below 8, so 8 must come before all of them.",
    },
  ],
  notes: [
    {
      title: "Tree traversal code",
      paragraphs: ["Each function takes a node and a function to run on every value. The three differ only in where the use line sits."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "Which order should you use?",
      list: [
        "In-order: to read a binary search tree in sorted order.",
        "Pre-order: to copy or save a tree, since parents come before their children.",
        "Post-order: to delete a tree or combine results from the children, since parents come last.",
        "Level by level: to find the nodes nearest the root. That is breadth-first search, which uses a queue instead.",
      ],
    },
    {
      title: "How fast is it?",
      list: [
        "Time: O(n). Every node is used once.",
        "Memory: O(h), where h is the height of the tree, for the calls that are waiting.",
        "In a balanced tree h is about log n. In a one-sided tree it is n.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Leaving out the check for an empty node.",
        "Expecting in-order to give sorted values from any tree. That only holds for a binary search tree.",
        "Using recursion on a tree that may be very deep. Keep your own stack in a loop instead.",
      ],
    },
  ],
  keywords: ["in-order", "pre-order", "post-order", "inorder", "preorder", "postorder", "recursion", "bst", "binary search tree", "dfs"],
  related: [
    { path: "/algorithms/breadth-first-search", why: "Visits level by level, with a queue instead of recursion." },
    { path: "/algorithms/merge-sort", why: "Uses the same trick: solve the left, solve the right, combine." },
    { path: "/algorithms/binary-search-tree", why: "Why this tree keeps smaller values on the left, and what that is good for." },
  ],
};
