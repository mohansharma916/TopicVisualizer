import { describe, expect, test } from "vitest";
import { shareOf, wanted } from "@/content/aws/auto-scaling";
import { deploy, limits } from "@/content/aws/ecs";
import { decide, fits } from "@/content/aws/iam";
import { LIMIT, atOnce, serve } from "@/content/aws/lambda";
import { spread, toSurvive } from "@/content/aws/regions-and-zones";
import { apply, read, type Command, type Version } from "@/content/aws/s3";
import { addresses, connect, usable } from "@/content/aws/vpc";

test("servers are shared out evenly, and enough are left when the fullest zone fails", () => {
  expect(spread(7, 3)).toEqual([3, 2, 2]);
  expect([toSurvive(6, 1), toSurvive(6, 2), toSurvive(6, 3), toSurvive(5, 3)]).toEqual([undefined, 12, 9, 9]);
  for (const zones of [2, 3]) {
    for (let needed = 1; needed <= 20; needed++) {
      const total = toSurvive(needed, zones)!;
      expect(total - Math.max(...spread(total, zones))).toBeGreaterThanOrEqual(needed);
      const fewer = total - zones; // one less in each zone would not do
      expect(fewer - Math.max(...spread(fewer, zones))).toBeLessThan(needed);
    }
  }
});

describe("IAM", () => {
  test("a star stands for any text, and nothing else is special", () => {
    expect(fits("photos/*", "photos/a/b.jpg")).toBe(true);
    expect(fits("photos/*", "bills/7.pdf")).toBe(false);
    expect(fits("a.c", "abc")).toBe(false);
    expect(fits("s3:*", "s3:GetObject")).toBe(true);
  });

  test("no rule means no, an Allow means yes, and a Deny always wins", () => {
    expect(decide("s3:GetObject", "bills/7.pdf")).toMatchObject({ allow: 0, isAllowed: true });
    expect(decide("s3:PutObject", "photos/cat.jpg")).toMatchObject({ allow: 1, isAllowed: true });
    expect(decide("s3:PutObject", "bills/7.pdf")).toMatchObject({ allow: -1, deny: -1, isAllowed: false });
    expect(decide("s3:DeleteObject", "photos/cat.jpg")).toMatchObject({ allow: 1, deny: 2, isAllowed: false });
    expect(decide("s3:GetObject", "photos/cat.jpg", []).isAllowed).toBe(false);
  });
});

test("the network lets through only what a route and a security group allow", () => {
  expect(connect("internet", "web", 443).pass).toBe(true);
  expect(connect("internet", "web", 22)).toEqual({ pass: false, by: "guard" });
  for (const port of [22, 443, 5432]) expect(connect("internet", "database", port)).toEqual({ pass: false, by: "route" });
  expect(connect("web", "database", 5432).pass).toBe(true);
  expect(connect("web", "database", 22).pass).toBe(false);
  expect(connect("database", "internet", 443)).toEqual({ pass: true, by: "nat" });
  expect([addresses(16), addresses(24), usable(24), usable(28)]).toEqual([65_536, 256, 251, 11]);
});

test("a bucket with versioning loses nothing, and hides what is deleted", () => {
  const after = (...commands: Command[]) => commands.reduce<Version[]>(apply, []);
  expect(read(after())).toBeUndefined();
  expect(read(after("put", "put"))?.id).toBe("v2");
  expect(read(after("put", "delete"))).toBeUndefined();
  expect(after("put", "put", "delete")).toHaveLength(3);
  expect(read(after("put", "put", "delete", "undo"))?.id).toBe("v2");
  expect(after("put", "undo")).toHaveLength(1);
  const all = after("put", "delete", "undo", "put", "delete", "put");
  expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
});

test("a group wants enough servers for its goal, inside its limits", () => {
  expect([wanted(2, 90), wanted(4, 45), wanted(4, 20), wanted(2, 0), wanted(6, 100)]).toEqual([4, 4, 2, 2, 6]);
  expect(shareOf(2, 90, 4)).toBe(45);
  for (let cpu = 0; cpu <= 100; cpu++) {
    const goal = wanted(3, cpu);
    if (goal < 6) expect(shareOf(3, cpu, goal)).toBeLessThanOrEqual(50);
  }
});

test("Lambda uses a free environment again, and makes one for each request at the same time", () => {
  expect(serve([0, 1000, 1200], 500)).toEqual([
    { environment: 0, isCold: true },
    { environment: 0, isCold: false },
    { environment: 1, isCold: true },
  ]);
  expect([atOnce(100, 500), atOnce(100, 1000), atOnce(5000, 200), atOnce(1, 1)]).toEqual([50, 100, LIMIT, 1]);
  // Requests that arrive evenly need as many environments as the formula says.
  const evenly = serve(Array.from({ length: 1000 }, (_, i) => i * 10), 500);
  expect(new Set(evenly.map(({ environment }) => environment)).size).toBe(atOnce(100, 500));
});

test("a rolling deployment stays inside its limits, and ends or says that it cannot", () => {
  // The examples of the AWS documentation.
  expect([limits(4, 50, 200), limits(2, 75, 200), limits(3, 100, 125)]).toEqual([{ fewest: 2, most: 8 }, { fewest: 2, most: 4 }, { fewest: 3, most: 3 }]);
  expect(deploy(3, 100, 125)).toEqual({ moves: [], isStuck: true });
  expect(deploy(3, 100, 200).moves).toEqual([{ start: 3, stop: 0, old: 3, fresh: 3 }, { start: 0, stop: 3, old: 0, fresh: 3 }]);
  for (let tasks = 1; tasks <= 4; tasks++) {
    for (let minimum = 0; minimum <= 100; minimum += 5) {
      for (let maximum = 100; maximum <= 200; maximum += 5) {
        const { fewest, most } = limits(tasks, minimum, maximum);
        const { moves, isStuck } = deploy(tasks, minimum, maximum);
        expect(isStuck).toBe(fewest === tasks && most === tasks);
        for (const { old, fresh } of moves) expect(old + fresh >= fewest && old + fresh <= most).toBe(true);
        if (!isStuck) expect(moves.at(-1)).toMatchObject({ old: 0, fresh: tasks });
      }
    }
  }
});
