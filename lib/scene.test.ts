import { describe, expect, test } from "vitest";
import { drawOrder, frameScene, restPose, restPoses, shapes, type Block, type Pose, type Scene } from "./scene";
import { planTransition, type Frame } from "./transition";

const block = (id: string, x: number, y = 0, h = 1): Block => ({ kind: "block", id, at: [x, y], size: [1, 1, h] });
const still = (scene: Scene): Frame => ({ poses: restPoses(scene), view: frameScene(scene) });
const pose = (p: Partial<Pose>): Pose => ({ x: 0, y: 0, z: 0, w: 1, d: 1, h: 1, o: 1, ...p });

const row: Scene = { entities: [block("a", 0), block("b", 2), block("c", 4)] };
const swapped: Scene = { entities: [block("a", 4), block("b", 2), block("c", 0)] };

describe("draw order", () => {
  test("nearer blocks come last", () => {
    const poses = new Map([["near", pose({ x: 2 })], ["far", pose({})], ["above", pose({ z: 1 })]]);
    expect(drawOrder(["near", "above", "far"], poses)).toEqual(["far", "above", "near"]);
  });

  test("a long block behind a small one is drawn first, even though its centre is nearer", () => {
    const poses = new Map([["small", pose({ x: 0, y: 1 })], ["long", pose({ x: 0, y: 0, w: 8 })]]);
    expect(drawOrder(["small", "long"], poses)).toEqual(["long", "small"]);
  });
});

test("an arrow stops before the block it points at hides it", () => {
  const arrow = { kind: "arrow", id: "x", from: "a", to: "b" } as const;
  const tipHeight = (target: Block) => {
    const poses = restPoses({ entities: [block("a", 0), target, arrow] });
    return Number(shapes(arrow, restPose(arrow), poses)[0].points.split(" ")[3].split(",")[1]);
  };
  expect(tipHeight(block("b", 0, 6, 2))).toBeLessThan(tipHeight(block("b", 0, 6, 0.1)));
});

describe("transitions", () => {
  test("start exactly at the current picture and end exactly at the new one", () => {
    const next: Scene = { entities: [block("a", 3, 2, 1.7), block("new", 1)] };
    const plan = planTransition(still(row), next);
    for (const [id, p] of restPoses(row)) expect(plan.at(0).poses.get(id)).toEqual(p);
    const last = plan.at(plan.duration);
    for (const [id, p] of restPoses(next)) expect(last.poses.get(id)).toEqual(p);
    expect(last.poses.get("b")!.o).toBe(0);
    expect(last.view).toEqual(frameScene(next));
  });

  test("interrupting never jumps, at any moment", () => {
    const first = planTransition(still(row), swapped);
    for (let t = 0; t <= first.duration; t += 0.05) {
      const now = first.at(t);
      const second = planTransition(now, row);
      for (const [id, p] of now.poses) {
        for (const key of Object.keys(p) as (keyof Pose)[]) {
          expect(second.at(0).poses.get(id)![key]).toBeCloseTo(p[key], 9);
        }
      }
      for (const [id, p] of restPoses(row)) expect(second.at(second.duration).poses.get(id)).toEqual(p);
    }
  });

  test("swapping blocks never pass through each other", () => {
    const plan = planTransition(still(row), swapped);
    const hits = (a: number, as: number, b: number, bs: number) => a + as > b + 1e-3 && b + bs > a + 1e-3;
    for (let t = 0; t <= plan.duration; t += 0.01) {
      const [a, b, c] = ["a", "b", "c"].map((id) => plan.at(t).poses.get(id)!);
      for (const [p, q] of [[a, b], [a, c], [b, c]]) {
        expect(hits(p.x, p.w, q.x, q.w) && hits(p.y, p.d, q.y, q.d) && hits(p.z, p.h, q.z, q.h), `at ${t.toFixed(2)}s`).toBe(false);
      }
    }
  });

  test("lifted blocks stay in view after tall ones", () => {
    const tall = (scene: Scene): Scene => ({ entities: scene.entities.map((e) => ({ ...e, size: [1, 1, 4] }) as Block) });
    const plan = planTransition(still(tall(row)), swapped);
    const highest = Math.max(...Array.from({ length: 100 }, (_, i) => plan.at((plan.duration * i) / 99).poses.get("a")!.z));
    expect(highest).toBeLessThan(3);
  });

  test("a row shifting together slides without lifting", () => {
    const shifted: Scene = { entities: [block("a", 2), block("b", 4), block("c", 6)] };
    const plan = planTransition(still(row), shifted);
    expect([...plan.at(plan.duration / 2).poses.values()].map((p) => p.z)).toEqual([0, 0, 0]);
  });

  test("the same scene takes no time", () => {
    expect(planTransition(still(row), row).duration).toBe(0);
  });
});

test("scene mistakes are reported", () => {
  expect(() => restPoses({ entities: [block("a", 0), block("a", 1)] })).toThrow('share the id "a"');
  expect(() => restPoses({ entities: [block("a", 0), { kind: "arrow", id: "x", from: "a", to: "b" }] })).toThrow('points at "b"');
  expect(() => restPoses({ entities: [block("a", 0)], focus: ["z"] })).toThrow('focuses on "z"');
});
