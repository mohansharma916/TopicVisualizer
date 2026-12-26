import { describe, expect, test } from "vitest";
import * as bfs from "@/content/algorithms/breadth-first-search";
import * as linked from "@/content/algorithms/linked-list";
import * as merge from "@/content/algorithms/merge-sort";
import * as pairs from "@/content/algorithms/two-pointers";
import * as tree from "@/content/algorithms/binary-tree-traversal";
import type { BuildSteps } from "@/lib/lesson";
import { frameScene } from "@/lib/scene";

/** Runs the JavaScript printed in a lesson and returns some of its functions. */
const published = (source: string, names: string) => new Function(`${source}; return { ${names} }`)();

// The same "random" numbers every time, so a failure can be repeated.
let seed = 7;
const random = (below: number) => (seed = (seed * 16807) % 2147483647) % below;
const list = (length: number, below = 60) => Array.from({ length }, () => random(below));
const ascending = (numbers: number[]) => [...numbers].sort((a, b) => a - b);

function stepsOf(build: BuildSteps, values: Record<string, string>) {
  const result = build(values);
  if ("error" in result) throw new Error(result.error);
  for (const step of result.steps) frameScene(step.scene);
  return result.steps;
}

describe("two pointers", () => {
  const { findPair } = published(pairs.javascript, "findPair");

  test("agrees with trying every pair", () => {
    for (let run = 0; run < 400; run++) {
      const numbers = ascending(list(2 + random(9)));
      const target = random(120);
      const exists = numbers.some((a, i) => numbers.some((b, j) => i < j && a + b === target));
      const events = pairs.findPair(numbers, target);
      const last = events.at(-1)!;
      expect(last.kind).toBe(exists ? "found" : "none");
      if (exists) expect(numbers[last.left] + numbers[last.right]).toBe(target);
      expect(last.sums).toBeLessThanOrEqual(numbers.length - 1);
      expect(findPair(numbers, target)).toEqual(exists ? [last.left, last.right] : null);
      stepsOf(pairs.build, { numbers: numbers.join(), target: String(target) });
    }
  });

  test("misses the pair in the lesson's unsorted example, as the lesson says", () => {
    const events = pairs.findPair(pairs.unsorted, 21);
    expect(events.at(-1)!.kind).toBe("none");
    expect(events.find((e) => e.kind === "small")).toMatchObject({ left: 0, sum: 18 });
  });
});

describe("linked list", () => {
  const code = published(linked.javascript, "Node, insertSorted, remove");

  test("inserting keeps the list in order, wherever the value goes", () => {
    for (let run = 0; run < 200; run++) {
      const values = ascending(list(1 + random(5)));
      const value = random(60);
      const expected = ascending([...values, value]);
      const head = linked.makeList(values);
      linked.insert(head, value);
      expect(linked.toValues(head)).toEqual(expected);

      const own = values.reduceRight((next, v) => new code.Node(v, next), null);
      const marker = new code.Node(null, own);
      code.insertSorted(marker, value);
      expect(linked.toValues(marker)).toEqual(expected);
      code.remove(marker, value);
      expect(linked.toValues(marker)).toEqual(values);

      stepsOf(linked.build, { numbers: values.join(), value: String(value) });
    }
  });
});

describe("merge sort", () => {
  const { mergeSort } = published(merge.javascript, "mergeSort");

  test("the algorithm, the code and the final picture are all sorted", () => {
    for (let run = 0; run < 200; run++) {
      const numbers = list(2 + random(7));
      const expected = ascending(numbers);
      expect(merge.mergeSort(numbers).at(-1)!.sorted).toEqual(expected);
      expect(mergeSort(numbers)).toEqual(expected);
      const { entities } = stepsOf(merge.build, { numbers: numbers.join() }).at(-1)!.scene;
      const blocks = entities.filter((e) => e.kind === "block").sort((a, b) => a.at[0] - b.at[0]);
      expect(blocks.map((b) => Number(b.text))).toEqual(expected);
    }
  });

  test("the row in front always reads in order", () => {
    for (let run = 0; run < 100; run++) {
      for (const { scene } of stepsOf(merge.build, { numbers: list(3 + random(6)).join() })) {
        const front = scene.entities.filter((e) => e.kind === "block" && e.at[1] > 0);
        const values = front.sort((a, b) => ("at" in a && "at" in b ? a.at[0] - b.at[0] : 0)).map((e) => ("text" in e ? Number(e.text) : NaN));
        expect(values).toEqual(ascending(values));
      }
    }
  });

  test("an empty list and a single number are fine", () => {
    expect(mergeSort([])).toEqual([]);
    expect(mergeSort([4])).toEqual([4]);
  });
});

describe("tree traversal", () => {
  const code = published(tree.javascript, "inOrder, preOrder, postOrder");
  const read = (visit: (node: unknown, use: (v: number) => void) => void, root: unknown) => {
    const values: number[] = [];
    visit(root, (v) => values.push(v));
    return values;
  };
  const recorded = (root: ReturnType<typeof tree.buildTree>, order: "in" | "pre" | "post") =>
    tree.traverse(root, order).map((visit) => visit.node.value);

  test("the record and the published code agree, and in-order is sorted", () => {
    for (let run = 0; run < 200; run++) {
      const values = list(1 + random(7));
      const root = tree.buildTree(values);
      expect(recorded(root, "in")).toEqual(ascending(values));
      expect(read(code.inOrder, root)).toEqual(recorded(root, "in"));
      expect(read(code.preOrder, root)).toEqual(recorded(root, "pre"));
      expect(read(code.postOrder, root)).toEqual(recorded(root, "post"));
      stepsOf(tree.build, { numbers: values.join() });
    }
  });
});

describe("breadth-first search", () => {
  const { shortestPath } = published(bfs.javascript, "shortestPath");
  const names = Object.keys(bfs.graph);

  /** Shortest distances worked out another way: relax every line until nothing changes. */
  function distances(start: string) {
    const far = new Map(names.map((name) => [name, name === start ? 0 : Infinity]));
    for (let round = 0; round < names.length; round++) {
      for (const a of names) for (const b of bfs.graph[a]) far.set(b, Math.min(far.get(b)!, far.get(a)! + 1));
    }
    return far;
  }

  test("finds a shortest path between every pair, and the queue fits its slots", () => {
    for (const start of names) {
      for (const target of names) {
        const { events, path } = bfs.search(bfs.graph, start, target);
        expect(path.length - 1).toBe(distances(start).get(target));
        path.slice(1).forEach((name, i) => expect(bfs.graph[path[i]]).toContain(name));
        expect(shortestPath(bfs.graph, start, target)).toEqual(path);
        for (const { queue } of events) expect(queue.length).toBeLessThanOrEqual(bfs.SLOTS);
        stepsOf(bfs.build, { start: start.toLowerCase(), target });
      }
    }
  });

  test("a target that cannot be reached gives no path", () => {
    expect(shortestPath({ A: [], B: [] }, "A", "B")).toBeNull();
    expect(bfs.search({ A: [], B: [] }, "A", "B").path).toEqual([]);
  });

  test("rejects letters that are not in the graph", () => {
    expect(bfs.build({ start: "A", target: "Z" })).toEqual({ error: "Use a letter from A to G for each field." });
  });
});
