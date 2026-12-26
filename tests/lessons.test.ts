import { describe, expect, test } from "vitest";
import type { BuildSteps, Live, Step } from "@/lib/lesson";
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

/** Whether a message can get from one block to another along the lines of a scene. */
function isJoined(scene: Scene, from: string, to: string) {
  const reached = new Set([from]);
  for (const id of reached) {
    for (const e of scene.entities) {
      if (e.kind === "arrow" && e.from === id) reached.add(e.to);
      if (e.kind === "arrow" && e.to === id) reached.add(e.from);
    }
  }
  return reached.has(to);
}

function checkSteps(steps: Step[], code: string[]) {
  const arrows = new Map<string, string>();
  let hosts = new Map<string, string>();
  for (const step of steps) {
    frameScene(step.scene); // throws on repeated ids, loose arrows and an empty picture
    expect(hiddenTexts(step.scene), `numbers hidden in "${step.title}"`).toEqual([]);
    expect(step.text.split(/\s+/).length, `words in "${step.title}"`).toBeLessThan(60);
    expect(step.title.length, step.title).toBeLessThanOrEqual(48);
    for (const line of step.lines ?? []) expect(code[line], `line ${line} in "${step.title}"`).toBeDefined();
    const before = hosts;
    hosts = new Map();
    for (const entity of step.scene.entities) {
      if (entity.kind === "block" && entity.host) {
        const from = before.get(entity.id) ?? entity.from;
        if (from) expect(isJoined(step.scene, from, entity.host), `a line for message ${entity.id} in "${step.title}"`).toBe(true);
        hosts.set(entity.id, entity.host);
      }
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

  test("each question is asked at a step, and the next one shows the answer", () => {
    expect(lesson.questions.length).toBeGreaterThan(0);
    for (const { after, ask, options, answer } of lesson.questions) {
      const at = lesson.steps.findIndex(({ title }) => title === after);
      expect(at, `"${after}" is a step before the last`).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(lesson.steps.length - 1);
      expect(options[answer], ask).toBeDefined();
      expect(new Set(options).size, ask).toBe(options.length);
    }
    expect(new Set(lesson.questions.map(({ after }) => after)).size).toBe(lesson.questions.length);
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

  test("its live system can be drawn whatever the learner switches off", async () => {
    const { live } = (await import(`../content/${lesson.subject}/${lesson.slug}.ts`)) as { live?: Live<unknown> };
    expect(Boolean(live)).toBe(Boolean(lesson.live));
    if (!live) return;
    // Every way to switch the machines, for long enough to fill the lines, and then all on again.
    for (let which = 0; which < 2 ** live.machines.length; which++) {
      const up = live.machines.map((_, i) => ((which >> i) & 1) === 1);
      let state = live.start;
      const steps = [live.show(state, up)];
      for (let tick = 0; tick < 40; tick++) steps.push(live.show((state = live.next(state, tick < 20 ? up : up.map(() => true))), tick < 20 ? up : up.map(() => true)));
      checkSteps(steps, lesson.code);
      expect(JSON.stringify(steps)).not.toMatch(/NaN|Infinity|null/);
      for (const { id } of live.machines) expect(steps[0].scene.entities.some((e) => e.id === id), id).toBe(true);
    }
  });
});

test("no two lessons share an address, a search title or a description", () => {
  for (const key of ["seoTitle", "description"] as const) expect(new Set(lessons.map((l) => l[key])).size).toBe(lessons.length);
  expect(new Set(lessons.map((l) => `${l.subject}/${l.slug}`)).size).toBe(lessons.length);
});
