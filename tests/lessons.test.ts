import { describe, expect, test } from "vitest";
import type { BuildSteps, Step } from "@/lib/lesson";
import { lessons } from "@/lib/lessons";
import { frameScene, restPoses, type Pose, type Scene } from "@/lib/scene";

/** Whether a block stands between the viewer and a point. The viewer looks along the line (1, 1, 1). */
function covers(p: Pose, [x, y, z]: number[]) {
  const enter = Math.max(p.x - x, p.y - y, p.z - z, 0.001);
  const leave = Math.min(p.x + p.w - x, p.y + p.d - y, p.z + p.h - z);
  return enter < leave;
}

/** Texts on blocks that another block hides, at the middle or either end of the text. */
function hiddenTexts(scene: Scene) {
  const poses = restPoses(scene);
  const blocks = scene.entities.filter((e) => e.kind === "block");
  return blocks
    .filter((block) => {
      if (!block.text) return false;
      const p = poses.get(block.id)!;
      const reach = block.text.length > 1 ? 0.27 : 0.12;
      return [-reach, 0, reach].some((offset) =>
        blocks.some((other) => other !== block && covers(poses.get(other.id)!, [p.x + p.w / 2 + offset, p.y + p.d / 2, p.z + p.h])),
      );
    })
    .map((block) => block.text);
}

function checkSteps(steps: Step[], code: string[]) {
  const arrows = new Map<string, string>();
  for (const step of steps) {
    frameScene(step.scene); // throws on repeated ids, loose arrows and an empty picture
    expect(hiddenTexts(step.scene), `numbers hidden in "${step.title}"`).toEqual([]);
    expect(step.text.split(/\s+/).length, `words in "${step.title}"`).toBeLessThan(60);
    expect(step.title.length, step.title).toBeLessThanOrEqual(48);
    for (const line of step.lines ?? []) expect(code[line], `line ${line} in "${step.title}"`).toBeDefined();
    for (const entity of step.scene.entities) {
      if (entity.kind !== "arrow") continue;
      // An arrow that keeps its id but changes its ends would jump instead of moving.
      const ends = `${entity.from} to ${entity.to}`;
      expect(arrows.get(entity.id) ?? ends, `arrow ${entity.id}`).toBe(ends);
      arrows.set(entity.id, ends);
    }
  }
}

describe.each(lessons)("$subject/$slug", (lesson) => {
  test("every step is a sound picture with a short text", () => {
    expect(lesson.steps.length).toBeGreaterThanOrEqual(6);
    expect(lesson.steps.length).toBeLessThanOrEqual(12);
    expect(new Set(lesson.steps.map((step) => step.title)).size, "titles repeat").toBe(lesson.steps.length);
    checkSteps(lesson.steps, lesson.code);
  });

  test("the code fits its panel", () => {
    for (const line of lesson.code) expect(line.length, line).toBeLessThanOrEqual(48);
  });

  test("has what search engines need", () => {
    expect(lesson.slug).toMatch(/^[a-z0-9-]+$/);
    expect(lesson.seoTitle.length).toBeLessThanOrEqual(60);
    expect(lesson.description.length).toBeGreaterThanOrEqual(70);
    expect(lesson.description.length).toBeLessThanOrEqual(160);
    expect(lesson.intro.split(/[.?!] /).length).toBeGreaterThanOrEqual(2);
    expect(lesson.notes.length).toBeGreaterThanOrEqual(3);
  });

  test("is plain data that can be sent to the browser", () => {
    expect(JSON.parse(JSON.stringify(lesson))).toEqual(lesson);
  });

  test("learners' own values work, starting with the suggested ones", async () => {
    const { build } = (await import(`../content/${lesson.subject}/${lesson.slug}.ts`)) as { build?: BuildSteps };
    expect(Boolean(build)).toBe(Boolean(lesson.input));
    if (!build || !lesson.input) return;
    const result = build(Object.fromEntries(lesson.input.map(({ name, value }) => [name, value])));
    if ("error" in result) throw new Error(result.error);
    expect(result.steps.length).toBeGreaterThan(1);
    checkSteps(result.steps, lesson.code);
    const empty = build(Object.fromEntries(lesson.input.map(({ name }) => [name, ""])));
    expect("error" in empty && empty.error).toBeTruthy();
  });
});

test("no two lessons share an address, a search title or a description", () => {
  for (const key of ["seoTitle", "description"] as const) expect(new Set(lessons.map((l) => l[key])).size).toBe(lessons.length);
  expect(new Set(lessons.map((l) => `${l.subject}/${l.slug}`)).size).toBe(lessons.length);
});
