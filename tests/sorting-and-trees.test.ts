import { describe, expect, test } from "vitest";
import * as bst from "@/content/algorithms/binary-search-tree";
import { traverse } from "@/content/algorithms/binary-tree-traversal";
import * as heap from "@/content/algorithms/heap";
import * as heapSort from "@/content/algorithms/heap-sort";
import * as insertion from "@/content/algorithms/insertion-sort";
import * as prefix from "@/content/algorithms/prefix-sums";
import * as quick from "@/content/algorithms/quick-sort";
import { toItems, type Item } from "@/content/kit";
import type { BuildSteps } from "@/lib/lesson";
import { frameScene, type Scene } from "@/lib/scene";

/** Runs the JavaScript printed in a lesson and returns some of its functions. */
const published = (source: string, names: string) => new Function(`${source}; return { ${names} }`)();

let seed = 23;
const random = (below: number) => (seed = (seed * 16807) % 2147483647) % below;
const list = (length: number, below = 40) => Array.from({ length }, () => random(below));
const ascending = (numbers: number[]) => [...numbers].sort((a, b) => a - b);
const values = (items: Item[]) => items.map((item) => item.value);

function stepsOf(build: BuildSteps, input: Record<string, string>) {
  const result = build(input);
  if ("error" in result) throw new Error(result.error);
  for (const step of result.steps) frameScene(step.scene);
  return result.steps;
}

/** The numbers of a picture whose id begins like this, from left to right on the screen. */
const shown = (scene: Scene, id: string) =>
  scene.entities
    .flatMap((e) => (e.kind === "block" && e.id.startsWith(id) ? [e] : []))
    .sort((a, b) => a.at[0] - a.at[1] - (b.at[0] - b.at[1]))
    .map((block) => Number(block.text));

test("prefix sums agree with adding up, for every run", () => {
  const code = published(prefix.javascript, "makeTotals, sumBetween");
  for (let run = 0; run < 50; run++) {
    const numbers = list(1 + random(7), 1000);
    const totals = prefix.totalsOf(numbers);
    expect(code.makeTotals(numbers)).toEqual(totals);
    for (let from = 0; from < numbers.length; from++) {
      for (let to = from; to < numbers.length; to++) {
        const sum = numbers.slice(from, to + 1).reduce((a, b) => a + b);
        expect(prefix.sumBetween(totals, from, to)).toBe(sum);
        expect(code.sumBetween(totals, from, to)).toBe(sum);
      }
    }
    expect(stepsOf(prefix.build, { numbers: numbers.join(), from: "0", to: String(numbers.length - 1) }).at(-1)!.title).toContain(`= ${totals.at(-1)}`);
  }
});

describe("sorts", () => {
  const sorts = {
    insertion: published(insertion.javascript, "insertionSort").insertionSort,
    quick: published(quick.javascript, "quickSort").quickSort,
    heap: published(heapSort.javascript, "heapSort").heapSort,
  };

  test.each(Object.entries(sorts))("the published %s sort sorts everything", (_, sort) => {
    for (const numbers of [[], [4], [2, 2, 2], ...Array.from({ length: 300 }, () => list(random(30), 1 + random(40)))]) {
      const own = [...numbers];
      sort(own);
      expect(own).toEqual(ascending(numbers));
    }
  });

  test("their pictures end in order, for any numbers", () => {
    for (let run = 0; run < 200; run++) {
      const numbers = list(2 + random(5), 1 + random(30));
      const input = { numbers: numbers.join() };
      expect(shown(stepsOf(insertion.build, input).at(-1)!.scene, "n")).toEqual(ascending(numbers));
      expect(shown(stepsOf(quick.build, input).at(-1)!.scene, "n")).toEqual(ascending(numbers));
      expect(shown(stepsOf(heapSort.build, input).at(-1)!.scene, "list-")).toEqual(ascending(numbers));
    }
  });

  test("insertion sort moves once for each pair in the wrong order, and keeps equal numbers in theirs", () => {
    for (let run = 0; run < 100; run++) {
      const items = toItems(list(2 + random(7), 12));
      const record = insertion.insertionSort(items);
      const wrong = items.flatMap((a, i) => items.slice(i + 1).filter((b) => a.value > b.value)).length;
      expect(record.reduce((sum, one) => sum + one.moves, 0)).toBe(wrong);
      expect(record.at(-1)!.items).toEqual([...items].sort((a, b) => a.value - b.value));
    }
  });

  test("quick sort puts each pivot at its final place", () => {
    for (let run = 0; run < 100; run++) {
      const numbers = list(1 + random(9), 20);
      const parts = quick.quickSort(numbers);
      expect(parts.map((part) => part.at).sort()).toEqual(numbers.map((_, i) => i));
      for (const { pivot, at } of parts) expect(numbers[pivot]).toBe(ascending(numbers)[at]);
    }
  });

  test("heap sort always has the largest number left on top", () => {
    for (let run = 0; run < 100; run++) {
      const numbers = list(2 + random(6));
      const parents = heap.parentOf(numbers.length - 1) + 1;
      for (const { kind, items, size } of heapSort.heapSort(toItems(numbers)).slice(parents)) {
        expect(values(items).slice(size)).toEqual(ascending(numbers).slice(size));
        if (kind === "sink") expect(items[0].value).toBe(ascending(numbers)[size - 1]);
      }
    }
  });
});

test("a heap gives its numbers from the smallest to the largest", () => {
  const { Heap } = published(heap.javascript, "Heap");
  for (let run = 0; run < 100; run++) {
    const numbers = list(1 + random(20));
    const own = new Heap();
    let items: Item[] = [];
    for (const item of toItems(numbers)) {
      own.add(item.value);
      items = [...items, item];
      items = heap.rise(items, items.length - 1).at(-1) ?? items;
      expect(own.items).toEqual(values(items));
      items.forEach((one, i) => i > 0 && expect(items[heap.parentOf(i)].value).toBeLessThanOrEqual(one.value));
    }
    expect(numbers.map(() => own.take())).toEqual(ascending(numbers));
    expect(own.take()).toBeUndefined();
  }
  for (let run = 0; run < 100; run++) {
    const numbers = list(2 + random(6));
    const [last, before] = stepsOf(heap.build, { numbers: numbers.join() }).reverse();
    expect(before.counters![0].value).toBe(String(ascending(numbers)[0]));
    expect(last.counters![0].value).toBe(String(ascending(numbers)[1]));
  }
});

test("a search tree holds what a set holds, whatever is added and removed", () => {
  type Tree = Parameters<typeof bst.insert>[0];
  const code = published(bst.javascript, "contains, insert, remove");
  const inOrder = (tree: Tree) => traverse(tree, "in").map((visit) => visit.node.value);
  for (let run = 0; run < 100; run++) {
    const set = new Set<number>();
    let [tree, own]: [Tree, Tree] = [null, null];
    for (let i = 0; i < 40; i++) {
      const value = random(15);
      if (random(3)) {
        set.add(value);
        tree = bst.insert(tree, value);
        own = code.insert(own, value);
      } else {
        set.delete(value);
        tree = bst.remove(tree, value);
        own = code.remove(own, value);
      }
      expect(inOrder(tree)).toEqual(ascending([...set]));
      expect(inOrder(own)).toEqual(ascending([...set]));
      expect(code.contains(own, value)).toBe(set.has(value));
      expect(bst.look(tree, value).at(-1)?.value === value).toBe(set.has(value));
    }
    const numbers = [...new Set(list(1 + random(7)))];
    const wanted = random(40);
    const steps = stepsOf(bst.build, { numbers: numbers.join(), value: String(wanted) });
    expect(steps.at(-1)!.title.startsWith("Found")).toBe(numbers.includes(wanted));
  }
  expect(bst.build({ numbers: "3, 3", value: "1" })).toHaveProperty("error");
});
