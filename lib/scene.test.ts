import { describe, expect, test } from "vitest";
import { project } from "./iso";
import { drawOrder, frameScene, METER, restPose, restPoses, shadow, shapes, type Block, type Pose, type Scene } from "./scene";
import { planTransition, type Frame } from "./transition";

const block = (id: string, x: number, y = 0, h = 1): Block => ({ kind: "block", id, at: [x, y], size: [1, 1, h] });
const still = (scene: Scene): Frame => ({ poses: restPoses(scene), view: frameScene(scene) });
const pose = (p: Partial<Pose>): Pose => ({ x: 0, y: 0, z: 0, w: 1, d: 1, h: 1, o: 1, off: 0, ...p });

const row: Scene = { entities: [block("a", 0), block("b", 2), block("c", 4)] };
const swapped: Scene = { entities: [block("a", 4), block("b", 2), block("c", 0)] };

test("the camera leaves room for a long name at the edge", () => {
  const edge = frameScene(row);
  const named = frameScene({ entities: [...row.entities, { kind: "label", id: "name", at: [4.5, 0.5], text: "a rather long name" }] });
  expect(named.x + named.w).toBeGreaterThan(edge.x + edge.w + 50);
  expect(named.x).toBe(edge.x);
});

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
          if (key === "host") continue;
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

describe("messages", () => {
  const letter = (x: number, y: number, host: string, from?: string): Block => ({ kind: "block", id: "m", at: [x, y], size: [0.5, 0.5, 0.4], host, from });
  const line = (from: string, to: string) => ({ kind: "arrow", id: `${from}-${to}`, from, to, plain: true }) as const;
  // a and c are joined only through b, which is off to the side.
  const machines = [block("a", 0), block("b", 5, 5), block("c", 10), line("a", "b"), line("b", "c")];
  const atA: Scene = { entities: [...machines, letter(1.5, 0.25, "a")] };
  const atC: Scene = { entities: [...machines, letter(11.5, 0.25, "c")] };
  const path = (from: Frame, to: Scene) => {
    const plan = planTransition(from, to);
    return Array.from({ length: 201 }, (_, i) => plan.at((plan.duration * i) / 200).poses.get("m")!);
  };
  const passesB = (poses: Pose[]) => poses.some((p) => Math.hypot(p.x + 0.25 - 5.5, p.y + 0.25 - 5.5) < 0.3);

  test("follow the lines in both directions, and arrive exactly", () => {
    for (const [from, to] of [[atA, atC], [atC, atA]]) {
      const poses = path(still(from), to);
      expect(passesB(poses)).toBe(true);
      expect(poses.at(-1)).toEqual(restPoses(to).get("m"));
    }
  });

  test("turn round without a jump when interrupted, and do not go on to b first", () => {
    const plan = planTransition(still(atA), atC);
    const now = plan.at(plan.duration * 0.25);
    const back = path(now, atA);
    expect(back[0]).toMatchObject({ x: now.poses.get("m")!.x, y: now.poses.get("m")!.y });
    expect(back.at(-1)).toEqual(restPoses(atA).get("m"));
  });

  test("a new one comes out of its sender", () => {
    const poses = path(still({ entities: machines }), { entities: [...machines, letter(11.5, 0.25, "c", "a")] });
    expect(poses[0]).toMatchObject({ x: 0.25, y: 0.25, o: 0 });
    expect(passesB(poses)).toBe(true);
  });
});

test("a machine that fails shakes, then stands where it was", () => {
  const stopped: Scene = { entities: [{ ...block("a", 0), down: true }, block("b", 2), block("c", 4)] };
  const plan = planTransition(still(row), stopped);
  const xs = Array.from({ length: 50 }, (_, i) => plan.at((plan.duration * i) / 49).poses.get("a")!.x);
  expect(Math.max(...xs)).toBeGreaterThan(0.03);
  expect(plan.at(plan.duration).poses.get("a")).toEqual(restPoses(stopped).get("a"));
});

test("scene mistakes are reported", () => {
  expect(() => restPoses({ entities: [block("a", 0), block("a", 1)] })).toThrow('share the id "a"');
  expect(() => restPoses({ entities: [block("a", 0), { kind: "arrow", id: "x", from: "a", to: "b" }] })).toThrow('points at "b"');
  expect(() => restPoses({ entities: [block("a", 0)], focus: ["z"] })).toThrow('focuses on "z"');
});

test("a meter fills to its value, and animates there from another", () => {
  const meter = (value: number): Scene => ({ entities: [{ kind: "meter", id: "m", at: [0, 0], value, text: "" }] });
  const widthAt = (value: number) => Number(shapes(meter(value).entities[0], restPoses(meter(value)).get("m")!, new Map())[2].width);
  expect([widthAt(0), widthAt(0.5), widthAt(1)]).toEqual([0, METER / 2, METER]);
  const plan = planTransition(still(meter(0)), meter(1));
  const half = plan.at(plan.duration / 2).poses.get("m")!.off;
  expect(half).toBeGreaterThan(0);
  expect(half).toBeLessThan(1);
});

test("a shadow falls to the right of the screen, and moves away from a block that is lifted", () => {
  const across = (z: number) => {
    const xs = shadow(pose({ z })).split(" ").map((point) => Number(point.split(",")[0]));
    return [Math.min(...xs), Math.max(...xs)];
  };
  const [[left, right], [liftedLeft, liftedRight]] = [across(0), across(2)];
  expect(left).toBeCloseTo(project(0, 1).x, 1);
  expect(right).toBeGreaterThan(project(1, 0).x);
  expect(liftedLeft).toBeGreaterThan(left);
  expect(liftedRight).toBeGreaterThan(right);
});
