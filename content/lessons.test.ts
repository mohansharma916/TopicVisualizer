import { describe, expect, test } from "vitest";
import { lessons } from "@/lib/lessons";
import { frameScene, restPoses } from "@/lib/scene";
import { build, javascript, search } from "./algorithms/binary-search";

describe.each(lessons)("$subject/$slug", (lesson) => {
  test("every step draws, is short, and points at real code lines", () => {
    expect(lesson.steps.length).toBeGreaterThanOrEqual(6);
    expect(lesson.steps.length).toBeLessThanOrEqual(12);
    for (const step of lesson.steps) {
      restPoses(step.scene);
      frameScene(step.scene);
      expect(step.text.split(/\s+/).length, step.title).toBeLessThan(60);
      for (const line of step.lines ?? []) expect(lesson.code[line], step.title).toBeDefined();
    }
  });

  test("search result text fits", () => {
    expect(lesson.seoTitle.length).toBeLessThanOrEqual(60);
    expect(lesson.description.length).toBeGreaterThanOrEqual(70);
    expect(lesson.description.length).toBeLessThanOrEqual(160);
  });

  test("is plain data that can be sent to the browser", () => {
    expect(JSON.parse(JSON.stringify(lesson))).toEqual(lesson);
  });
});

test("lesson addresses are unique", () => {
  expect(new Set(lessons.map((l) => `${l.subject}/${l.slug}`)).size).toBe(lessons.length);
});

describe("binary search", () => {
  const published = new Function(`${javascript}; return binarySearch`)() as (n: number[], t: number) => number;

  test("the recorded search and the published code agree with indexOf for every size and target", () => {
    for (let size = 1; size <= 40; size++) {
      const numbers = Array.from({ length: size }, (_, i) => i * 2);
      for (let target = -1; target <= size * 2; target++) {
        const end = search(numbers, target).at(-1)!;
        const expected = numbers.indexOf(target);
        expect(end.kind).toBe(expected === -1 ? "missing" : "found");
        if (expected !== -1) expect(end.middle).toBe(expected);
        expect(published(numbers, target)).toBe(expected);
        expect(end.looks).toBeLessThanOrEqual(Math.floor(Math.log2(size)) + 1);
      }
    }
  });

  test("the sizes quoted in the lesson are right", () => {
    for (const [n, looks] of [[10, 4], [1e3, 10], [1e6, 20], [1e9, 30]]) expect(Math.floor(Math.log2(n)) + 1).toBe(looks);
  });

  const run = (numbers: string, target: string) => build({ numbers, target });

  test("learners' own numbers are sorted and searched", () => {
    const result = run(" 40, 5 14,14", "14");
    if ("error" in result) throw new Error(result.error);
    expect(result.steps[0].scene.entities.filter((e) => e.kind === "block").map((e) => e.text)).toEqual(["5", "14", "14", "40"]);
    expect(result.steps.at(-1)!.title).toBe("Found 14 in 1 look");
    for (const step of result.steps) restPoses(step.scene);
  });

  test("a missing number ends with nothing left", () => {
    const result = run("1, 2, 3", "9");
    if ("error" in result) throw new Error(result.error);
    expect(result.steps.at(-1)!.title).toBe("9 is not here");
    for (const step of result.steps) restPoses(step.scene);
  });

  test.each([
    ["", "1", "between 2 and 10"],
    ["1,2,3,4,5,6,7,8,9,10,11", "1", "You entered 11"],
    ["1, two", "1", '"two"'],
    ["1, -2", "1", '"-2"'],
    ["1, 2", "", "number to find"],
    ["1, 2", "1.5", "number to find"],
  ])("rejects %j looking for %j", (numbers, target, message) => {
    const result = run(numbers, target);
    expect("error" in result && result.error).toContain(message);
  });
});
