import { describe, expect, test } from "vitest";
import * as arrays from "@/content/algorithms/arrays";
import * as bigO from "@/content/algorithms/big-o";
import { graph } from "@/content/algorithms/breadth-first-search";
import * as dfs from "@/content/algorithms/depth-first-search";
import * as hash from "@/content/algorithms/hash-table";
import * as queue from "@/content/algorithms/queue";
import * as recursion from "@/content/algorithms/recursion";
import * as sliding from "@/content/algorithms/sliding-window";
import * as stack from "@/content/algorithms/stack";
import type { BuildSteps } from "@/lib/lesson";
import { frameScene } from "@/lib/scene";

/** Runs the JavaScript printed in a lesson and returns some of its functions. */
const published = (source: string, names: string) => new Function(`${source}; return { ${names} }`)();

let seed = 11;
const random = (below: number) => (seed = (seed * 16807) % 2147483647) % below;
const list = (length: number, below = 60) => Array.from({ length }, () => random(below));

function stepsOf(build: BuildSteps, values: Record<string, string>) {
  const result = build(values);
  if ("error" in result) throw new Error(result.error);
  for (const step of result.steps) frameScene(step.scene);
  return result.steps;
}

describe("big-o", () => {
  test("counts match programs that do the work", () => {
    for (let n = 1; n <= 300; n++) {
      let looks = 0;
      for (let left = n; left > 0; left = Math.floor(left / 2)) looks++;
      expect(bigO.work.log(n)).toBe(looks);
    }
    expect([16, 1_000_000].map(bigO.work.log)).toEqual([5, 20]);
    expect(bigO.work.linearLog(16)).toBe(64);
  });

  test("own values say what doubling does", () => {
    const texts = stepsOf(bigO.build, { n: "1000" }).map((step) => step.text);
    expect(texts[2]).toContain("1,000 items take 1,000 steps. Twice as many take 2,000.");
    expect(texts[3]).toContain("Twice as many take 4,000,000.");
    stepsOf(bigO.build, { n: "1" });
  });
});

describe("arrays", () => {
  const code = published(arrays.javascript, "insert, remove");
  const items = (values: number[]) => values.map((value, i) => ({ id: `n${i}`, value }));

  test("inserting and removing agree with splice, and move what the lesson says", () => {
    for (let run = 0; run < 300; run++) {
      const values = list(1 + random(7));
      const [at, value] = [random(values.length + 1), random(60)];
      const expected = values.toSpliced(at, 0, value);
      const last = arrays.makeRoom(items(values), at).at(-1);
      expect(last?.moves ?? 0).toBe(values.length - at);
      if (last) expect(last.items.map((item) => item?.value ?? value)).toEqual(expected);
      const own = [...values];
      code.insert(own, at, value);
      expect(own).toEqual(expected);
      code.remove(own, at);
      expect(own).toEqual(values);

      const gone = random(values.length);
      const closed = arrays.closeGap(items(values), gone).at(-1);
      if (closed) expect(closed.items.map((item) => item?.value ?? null)).toEqual([...values.toSpliced(gone, 1), null]);
      const steps = stepsOf(arrays.build, { numbers: values.join(), value: String(value), position: String(at) });
      const blocks = steps.at(-1)!.scene.entities.filter((e) => e.kind === "block").sort((a, b) => a.at[0] - b.at[0]);
      expect(blocks.map((b) => Number(b.text))).toEqual(expected);
    }
  });
});

describe("sliding window", () => {
  const { bestSum } = published(sliding.javascript, "bestSum");

  test("agrees with adding up every group", () => {
    for (let run = 0; run < 300; run++) {
      const numbers = list(2 + random(9), 30);
      const size = 1 + random(numbers.length);
      const sums = Array.from({ length: numbers.length - size + 1 }, (_, i) => numbers.slice(i, i + size).reduce((a, b) => a + b));
      const events = sliding.slide(numbers, size);
      expect(events.map((event) => event.sum)).toEqual(sums);
      expect(events.at(-1)).toMatchObject({ best: Math.max(...sums), bestStart: sums.indexOf(Math.max(...sums)) });
      expect(bestSum(numbers, size)).toBe(Math.max(...sums));
      stepsOf(sliding.build, { numbers: numbers.join(), size: String(size) });
    }
    expect(bestSum([-5, -2, -9], 2)).toBe(-7);
  });

  test("the effort in the lesson matches a count", () => {
    const [n, k] = [50, 7];
    let [again, slide] = [0, k - 1];
    for (let i = 0; i + k <= n; i++) again += k - 1;
    for (let i = k; i < n; i++) slide += 2;
    expect(sliding.effort(n, k)).toEqual({ again, sliding: slide });
  });
});

describe("stack", () => {
  const { bracketsMatch } = published(stack.javascript, "bracketsMatch");

  test("agrees with removing matched pairs until none are left", () => {
    for (let run = 0; run < 1000; run++) {
      const text = Array.from({ length: 1 + random(8) }, () => "()[]{}"[random(run % 2 ? 6 : 2)]).join("");
      let rest = text;
      while (/\(\)|\[\]|\{\}/.test(rest)) rest = rest.replace(/\(\)|\[\]|\{\}/, "");
      expect(stack.check(text).ok, text).toBe(rest === "");
      expect(bracketsMatch(text), text).toBe(rest === "");
      const last = stepsOf(stack.build, { brackets: text }).at(-1)!;
      expect(last.title).toBe(rest === "" ? "Yes, they all match" : "No, they do not match");
    }
  });
});

describe("queue", () => {
  const { RingQueue } = published(queue.javascript, "RingQueue");

  test("agrees with a plain list, through any mix of adding and taking", () => {
    for (let run = 0; run < 300; run++) {
      const operations = Array.from({ length: 12 }, () => (random(5) < 2 ? ("take" as const) : random(60)));
      const plain: number[] = [];
      const ring = new RingQueue(5);
      queue.run(operations, 5).forEach((event, i) => {
        const operation = operations[i];
        if (operation === "take") {
          const expected = plain.shift();
          expect(event.kind).toBe(expected === undefined ? "empty" : "take");
          if (event.kind === "take") expect(event.item.value).toBe(expected);
          if (expected === undefined) expect(() => ring.take()).toThrow("empty");
          else expect(ring.take()).toBe(expected);
        } else if (plain.length === 5) {
          expect(event.kind).toBe("full");
          expect(() => ring.add(operation)).toThrow("full");
        } else {
          plain.push(operation);
          ring.add(operation);
          expect(event.kind).toBe("add");
        }
        expect(event.size).toBe(plain.length);
        expect(plain.map((_, k) => event.places[(event.front + k) % 5]!.value)).toEqual(plain);
      });
      stepsOf(queue.build, { operations: operations.join(" ") });
    }
  });
});

describe("hash table", () => {
  test("finds exactly the names that were stored", () => {
    const names = ["Ann", "Ben", "Cat", "Dan", "Eve", "Leo", "Sam", "Zoe"];
    for (let used = 0; used <= names.length; used++) {
      const table = hash.fill(names.slice(0, used));
      expect(table.flat().sort()).toEqual(names.slice(0, used));
      for (const name of names) {
        const { found, compared, bucket } = hash.find(table, name);
        expect(found).toBe(names.indexOf(name) < used);
        expect(compared.length).toBeLessThanOrEqual(table[bucket].length);
        if (used > 0) stepsOf(hash.build, { names: names.slice(0, used).join(), wanted: name });
      }
    }
  });

  test("what the lesson says about its names is true", () => {
    expect(hash.bucketFor("Ann")).toBe(hash.bucketFor("Cat"));
    expect(hash.bucketFor("Ann", 10)).not.toBe(hash.bucketFor("Cat", 10));
    expect(hash.fill(["Ben", "Ann", "Sam", "Eve", "Cat"], 10).every((bucket) => bucket.length <= 1)).toBe(true);
    expect(hash.fill(["Ben", "Ann", "Sam", "Eve", "Cat"])[hash.bucketFor("Zoe")]).toEqual(["Ben"]);
  });

  test("asks for one name to find", () => {
    expect(hash.build({ names: "Ann", wanted: "" })).toEqual({ error: "Enter one name to find." });
  });
});

describe("recursion", () => {
  const code = published(recursion.javascript, "total, folderSize");

  test("adds up like a loop, with one call for each number and one for the end", () => {
    for (let run = 0; run < 200; run++) {
      const numbers = list(random(7));
      const expected = numbers.reduce((a, b) => a + b, 0);
      const { result, events } = recursion.sum(numbers);
      expect(result).toBe(expected);
      expect(events.filter((event) => event.kind !== "return")).toHaveLength(numbers.length + 1);
      expect(code.total(numbers)).toBe(expected);
      if (numbers.length > 0) stepsOf(recursion.build, { numbers: numbers.join() });
    }
    expect(code.folderSize({ files: [1, 2], folders: [{ files: [3], folders: [{ files: [4], folders: [] }] }] })).toBe(10);
  });
});

describe("depth-first search", () => {
  const { depthFirst } = published(dfs.javascript, "depthFirst");

  test("visits every node once, moves only along lines, and matches the published code", () => {
    for (const start of Object.keys(graph)) {
      const events = dfs.explore(graph, start);
      const visited = events.filter((event) => event.kind === "visit").map((event) => event.node);
      expect([...visited].sort()).toEqual(Object.keys(graph).sort());
      expect(depthFirst(graph, start)).toEqual(visited);
      events.slice(1).forEach((event, i) => expect(graph[events[i].node]).toContain(event.node));
      expect(events.at(-1)).toMatchObject({ node: start, next: null });
      stepsOf(dfs.build, { start });
    }
  });
});
