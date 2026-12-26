import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, FLAT, line, node, readNumber, readNumbers, spot } from "../kit";
import { layout, traverse, type TreeNode } from "./binary-tree-traversal";

type Tree = TreeNode | null;

/** The real operations. They return a new tree, so that every step of the lesson can keep its own. */
export function insert(tree: Tree, value: number): TreeNode {
  if (!tree) return { id: `v${value}`, value, left: null, right: null };
  if (value < tree.value) return { ...tree, left: insert(tree.left, value) };
  if (value > tree.value) return { ...tree, right: insert(tree.right, value) };
  return tree;
}

/** The nodes that are looked at, from the root down. The last one has the value, or is where it would hang. */
export function look(tree: Tree, value: number): TreeNode[] {
  if (!tree) return [];
  return [tree, ...(value === tree.value ? [] : look(value < tree.value ? tree.left : tree.right, value))];
}

export function remove(tree: Tree, value: number): Tree {
  if (!tree) return null;
  if (value < tree.value) return { ...tree, left: remove(tree.left, value) };
  if (value > tree.value) return { ...tree, right: remove(tree.right, value) };
  if (!tree.left) return tree.right;
  if (!tree.right) return tree.left;
  const next = smallest(tree.right);
  return { ...next, left: tree.left, right: remove(tree.right, next.value) };
}

const smallest = (tree: TreeNode): TreeNode => (tree.left ? smallest(tree.left) : tree);
const grow = (values: number[]) => values.reduce<Tree>(insert, null)!;

type Picture = { tone?: (value: number) => Tone; pointer?: { value: number; text: string }; /** Nodes looked at: the lines between them are marked. */ path?: TreeNode[] };

function draw(tree: TreeNode, { tone = () => "base", pointer, path = [] }: Picture = {}): Scene {
  const { visits, places } = layout(tree);
  const onPath = new Set(path.map((n) => n.id));
  const entities: Entity[] = visits.map(({ node: n }) => {
    const color = tone(n.value);
    return node(n.id, places.get(n.id)!, String(n.value), color, color === "muted" ? FLAT : n.value === pointer?.value ? 0.9 : 0.5);
  });
  for (const { node: parent } of visits) {
    for (const child of [parent.left, parent.right]) {
      if (child) entities.push(line(parent.id, child.id, onPath.has(parent.id) && onPath.has(child.id) ? "active" : "base"));
    }
  }
  if (pointer) {
    const [x, y] = places.get(`v${pointer.value}`)!;
    entities.push({ kind: "pointer", id: "pointer", at: [x, y, 0.9], text: pointer.text });
  }
  return { entities };
}

const WANTED = 50;
const NEW = 35;
const tree = grow([40, 20, 60, 10, 30, 50, 70]);
const sorted = traverse(tree, "in").map((visit) => visit.node.value);
const found = look(tree, WANTED);
const hanging = look(tree, NEW).at(-1)!;
const bigger = insert(tree, NEW);
const [LEAF, MIDDLE] = [10, tree.value];
const without = remove(bigger, LEAF)!;
const heir = remove(without, MIDDLE)!;
const chain = grow([20, 30, 40, 50, 60]);
const names = (path: TreeNode[]) => path.map((n) => n.value).join(", ");

const steps: Step[] = [
  {
    title: "Quick to search, and quick to change?",
    text: "A sorted array finds a number in a few looks, but adding one moves everything after it. A linked list is easy to change, but slow to search. Can one thing do both?",
    scene: { entities: sorted.map((value, i) => node(`v${value}`, spot((i - 3) * 2.2, 0), String(value))) },
  },
  {
    title: "Hang it up by its middle",
    text: `Take the middle number, ${tree.value}, and let the two halves hang below it. Hang up each half by its own middle as well. That is a binary search tree. Each number is a node, and ${tree.value} is the root.`,
    scene: draw(tree, { pointer: { value: tree.value, text: "root" } }),
  },
  {
    title: "One rule holds everywhere",
    text: `Everything below ${tree.value} on its left is smaller, and everything on its right is larger. The same is true for 20, for 60, and for every other node.`,
    callout: { kind: "watch-out", text: "It is not enough that the two children are right. Everything below them must be, too." },
    scene: draw(tree, { tone: (n) => (n === tree.value ? "active" : n < tree.value ? "done" : "base"), pointer: { value: tree.value, text: "smaller left, larger right" } }),
  },
  {
    title: `Find ${WANTED}: one look, half gone`,
    text: `Begin at the root. ${WANTED} is larger than ${tree.value}, so it can only be on the right. The whole left side is out, without looking at any of it.`,
    scene: draw(tree, { tone: (n) => (n === tree.value ? "active" : n < tree.value ? "muted" : "base"), pointer: { value: tree.value, text: `${WANTED} is larger` } }),
    counters: counters({ Looks: 1 }),
    lines: [0, 2],
  },
  {
    title: "Found at the third look",
    text: `${WANTED} is smaller than 60, so go left, and there it is. The path was ${names(found)}. A search reads only one node on each level, so ${found.length} levels mean at most ${found.length} looks.`,
    callout: { kind: "idea", text: "A full tree of a million numbers has only 20 levels." },
    scene: draw(tree, { tone: (n) => (n === WANTED ? "done" : found.some((one) => one.value === n) ? "active" : "muted"), path: found, pointer: { value: WANTED, text: "found" } }),
    counters: counters({ Looks: found.length }),
    lines: [0, 1, 2],
  },
  {
    title: `Add ${NEW}: search for it first`,
    text: `Where would ${NEW} be? Smaller than 40, larger than 20, larger than ${hanging.value}. There the way ends, and that empty place is where it goes. No other number has to move.`,
    scene: draw(bigger, { tone: (n) => (n === NEW ? "done" : "base"), path: look(bigger, NEW), pointer: { value: NEW, text: "new" } }),
    counters: counters({ Looks: 3, Moves: 0 }),
    lines: [0, 1, 2, 3],
  },
  {
    title: "Removing at the edge is easy",
    text: `${LEAF} has nothing below it, so just take it away. A node with only one child is easy too: the child moves up into its place.`,
    scene: draw(without),
    counters: counters({ Nodes: traverse(without, "in").length }),
  },
  {
    title: "Removing in the middle needs an heir",
    text: `Now take out ${MIDDLE}. Two sides hang below it, and only one number can take its place. It must be larger than the whole left side, and smaller than the rest of the right side.`,
    scene: draw(without, { tone: (n) => (n === MIDDLE ? "active" : "base"), pointer: { value: MIDDLE, text: "remove" } }),
  },
  {
    title: "The next larger one moves up",
    text: `Go right once, and then left as far as you can. That is ${heir.value}, the smallest number that is larger than ${MIDDLE}. It has nothing on its left, so it is easy to take out there. It becomes the new root, and the rule still holds.`,
    scene: draw(heir, { tone: (n) => (n === heir.value ? "done" : "base"), pointer: { value: heir.value, text: "root" } }),
    counters: counters({ Nodes: traverse(heir, "in").length }),
  },
  {
    title: "Added in order, it becomes a line",
    text: "Add 20, 30, 40, 50 and 60 in this order. Each is larger than all before it, so each hangs on the right of the last. That is a linked list, and a search reads all of it.",
    callout: { kind: "cost", text: "At worst O(n). Balanced trees turn nodes around as they grow, and always stay at O(log n)." },
    scene: draw(chain, { path: look(chain, 60) }),
    counters: counters({ Nodes: 5, Levels: look(chain, 60).length }),
  },
  {
    title: "The whole idea",
    text: "Smaller to the left, larger to the right, at every node. So each look drops one whole side. New numbers hang themselves where the search ends. It is quick as long as the tree stays wide and low.",
    scene: draw(tree, { tone: () => "done" }),
  },
];

const MAX_NUMBERS = 7;

export const build: BuildSteps = (values) => {
  const own = readNumbers(values.numbers, 1, MAX_NUMBERS);
  if (typeof own === "string") return { error: own };
  const twice = own.find((n, i) => own.indexOf(n) !== i);
  if (twice !== undefined) return { error: `${twice} is there twice. Use each number once.` };
  const wanted = readNumber(values.value, "The number to find");
  if (typeof wanted === "string") return { error: wanted };
  const mine = grow(own);
  const path = look(mine, wanted);
  const end = path.at(-1)!;
  const isThere = end.value === wanted;
  const result = insert(mine, wanted);
  return {
    steps: [
      {
        title: "Your tree",
        text: `Your ${count(own.length, "number")} went in one by one, and the first one, ${own[0]}, is the root. Now look for ${wanted}.`,
        scene: draw(mine, { pointer: { value: own[0], text: "root" } }),
        counters: counters({ Looks: 0 }),
        lines: [0],
      },
      ...path.slice(0, isThere ? -1 : undefined).map((n, i): Step => {
        const side = wanted < n.value ? "left" : "right";
        const next = n[side];
        return {
          title: `${wanted} is ${side === "left" ? "smaller" : "larger"} than ${n.value}`,
          text: `So go ${side}.${next ? "" : " Nothing is there, so the number is not in the tree."}`,
          scene: draw(mine, { tone: (v) => (v === n.value ? "active" : "base"), path: path.slice(0, i + 1), pointer: { value: n.value, text: `go ${side}` } }),
          counters: counters({ Looks: i + 1 }),
          lines: [0, 2],
        };
      }),
      {
        title: isThere ? `Found ${wanted}` : `${wanted} hangs below ${end.value}`,
        text: isThere ? `That took ${count(path.length, "look")}. The tree holds ${count(own.length, "number")}.` : "The place where the search ended is the place for the new number. Nothing else moves.",
        scene: draw(result, { tone: (v) => (v === wanted ? "done" : "base"), path: look(result, wanted), pointer: { value: wanted, text: isThere ? "found" : "new" } }),
        counters: counters({ Looks: path.length }),
        lines: isThere ? [1] : [3],
      },
    ],
  };
};

export const python = `class Node:
    def __init__(self, value):
        self.value = value
        self.left = self.right = None

def contains(node, value):
    while node and node.value != value:
        node = node.left if value < node.value else node.right
    return node is not None

def insert(node, value):
    if node is None:
        return Node(value)
    if value < node.value:
        node.left = insert(node.left, value)
    elif value > node.value:
        node.right = insert(node.right, value)
    return node

def remove(node, value):
    if node is None:
        return None
    if value < node.value:
        node.left = remove(node.left, value)
    elif value > node.value:
        node.right = remove(node.right, value)
    elif node.left is None:
        return node.right
    elif node.right is None:
        return node.left
    else:
        heir = node.right               # the next larger value
        while heir.left:
            heir = heir.left
        node.value = heir.value
        node.right = remove(node.right, heir.value)
    return node`;

export const javascript = `function contains(node, value) {
  while (node && node.value !== value) {
    node = value < node.value ? node.left : node.right;
  }
  return Boolean(node);
}

function insert(node, value) {
  if (!node) return { value, left: null, right: null };
  if (value < node.value) node.left = insert(node.left, value);
  else if (value > node.value) node.right = insert(node.right, value);
  return node;
}

function remove(node, value) {
  if (!node) return null;
  if (value < node.value) {
    node.left = remove(node.left, value);
  } else if (value > node.value) {
    node.right = remove(node.right, value);
  } else if (!node.left) {
    return node.right;
  } else if (!node.right) {
    return node.left;
  } else {
    let heir = node.right; // the next larger value
    while (heir.left) heir = heir.left;
    node.value = heir.value;
    node.right = remove(node.right, heir.value);
  }
  return node;
}`;

export const lesson: Lesson = {
  subject: "algorithms",
  slug: "binary-search-tree",
  title: "Binary Search Tree",
  seoTitle: "Binary Search Tree: Search, Insert and Delete",
  description:
    "See how a binary search tree finds, adds and removes numbers without moving the others, and why it slows down when it grows into a line.",
  intro:
    "A binary search tree keeps smaller values to the left of each node and larger ones to the right. Each look drops one whole side, so searching, adding and removing take O(log n) time while the tree is well balanced.",
  code: [
    "node = root, and while there is a node:",
    "  if it has the value: found",
    "  go left if the value is smaller, else right",
    "no node here: hang the new value up here",
  ],
  steps,
  input: [
    { name: "numbers", label: `Your numbers, up to ${MAX_NUMBERS}`, value: "25, 12, 48, 6, 19, 33" },
    { name: "value", label: "Find, or add", value: "30" },
  ],
  questions: [
    {
      after: "One rule holds everywhere",
      ask: `You are looking for ${WANTED} and stand at the root, ${tree.value}. What do you know?`,
      options: ["It cannot be on the left", "It must be a child of the root", "Nothing yet"],
      answer: 0,
      why: `${WANTED} is larger than ${tree.value}, and everything on the left is smaller.`,
    },
    {
      after: "Removing in the middle needs an heir",
      ask: "Which of these can take the place of 40?",
      options: ["20", "70", "50"],
      answer: 2,
      why: "50 is larger than the whole left side, and smaller than 60 and 70. With 20 or 70 at the top, the rule would be broken.",
    },
  ],
  notes: [
    {
      title: "Binary search tree code",
      paragraphs: ["Insert and remove return the top node, because it may be a new one: tree = insert(tree, 35). Numbers that are already there are not added again."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
      ],
    },
    {
      title: "How fast is it?",
      list: [
        "Search, insert and remove: O(h), where h is the number of levels.",
        "In a balanced tree h is about log n. Numbers added in random order also give a fairly low tree.",
        "In a tree that has become a line, h is n.",
        "All values in order: O(n), with an in-order traversal.",
      ],
    },
    {
      title: "When to use it",
      paragraphs: [
        "A hash table is quicker if you only look things up. A search tree also knows the order: the smallest value, the next larger one, or everything between two dates.",
        "In real programs, use a balanced one from a library, such as TreeMap in Java or std::map in C++. Databases use B-trees, which are wide trees with many values in each node.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Checking the rule only between a node and its children. If 30 is on the left side of 40, a 45 to the right of 30 is right for 30, but wrong for 40.",
        "Adding values that are already sorted, and getting a line.",
        "Forgetting the case where the removed node has two children, or is the root.",
      ],
    },
  ],
  keywords: ["bst", "binary search tree", "tree", "search tree", "insert", "delete", "successor", "balanced tree", "treemap"],
  related: [
    { path: "/algorithms/binary-tree-traversal", why: "In-order reads this tree in sorted order." },
    { path: "/algorithms/binary-search", why: "The same halving, in a sorted array." },
  ],
};
