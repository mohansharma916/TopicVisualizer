import { expect, test } from "vitest";
import { floorPlane, project, UNIT } from "./iso";

test("each axis moves the right way on screen", () => {
  expect(project(0, 0)).toEqual({ x: 0, y: 0 });
  expect(project(1, 0).x).toBeGreaterThan(0);
  expect(project(0, 1).x).toBeLessThan(0);
  expect(project(1, 0).y).toBe(project(0, 1).y);
  expect(project(0, 0, 1)).toEqual({ x: 0, y: -UNIT });
});

test("the floor plane agrees with project", () => {
  const [a, b, c, d] = floorPlane;
  const [x, y] = [3, 2];
  const point = project(x, y);
  expect((a * x + c * y) * UNIT).toBeCloseTo(point.x);
  expect((b * x + d * y) * UNIT).toBeCloseTo(point.y);
});
