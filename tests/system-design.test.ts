import { expect, test } from "vitest";
import { averageTime, run } from "@/content/system-design/caching";
import { journey } from "@/content/system-design/how-a-request-travels";
import { build as buildBalancing, leastBusy, live as balancing, nextSecond, share } from "@/content/system-design/load-balancing";
import { build as buildQueue, live as queue, simulate } from "@/content/system-design/message-queues";
import { build as buildReplication } from "@/content/system-design/replication";
import { byLetter, shardFor } from "@/content/system-design/sharding";
import type { BuildSteps } from "@/lib/lesson";
import { letterSum, readNumber } from "@/content/kit";

const stepsOf = (result: ReturnType<BuildSteps>) => {
  if ("error" in result) throw new Error(result.error);
  return result.steps;
};

test("a request pays for three round trips, the lookup and the work", () => {
  expect(journey(5600)).toEqual({ roundTrip: 56, lookup: 20, work: 30, travel: 168, total: 218 });
});

test("round robin is even and never uses a server that is down", () => {
  expect(share(6, [true, true, true])).toEqual([0, 1, 2, 0, 1, 2]);
  for (let n = 1; n <= 12; n++) {
    const given = share(n, [true, false, true, true]);
    expect(given).not.toContain(1);
    const loads = [0, 2, 3].map((server) => given.filter((s) => s === server).length);
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(1);
  }
  expect(leastBusy([3, 1, 0])).toBe(2);
});

test("own values for load balancing count every request, before and after the failure", () => {
  for (const servers of ["2", "3", "4"]) {
    for (let n = 1; n <= 12; n++) {
      const steps = stepsOf(buildBalancing({ requests: String(n), servers }));
      const totals = steps.map((step) => step.counters?.reduce((sum, { value }) => sum + Number(value), 0));
      expect(totals.at(-1)).toBe(n);
      expect(steps.at(-1)!.counters![0].value).toBe("0");
    }
  }
});

test("the cache agrees with a simple least-recently-used model", () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 200; round++) {
    const size = 1 + random(4);
    const keys = Array.from({ length: 10 }, () => "ABCDEF"[random(6)]);
    run(keys, size).forEach(({ hit, slots, oldest }, i) => {
      // The last `size` different keys before this one are exactly what the cache should hold.
      const recent = (until: number) => [...new Set(keys.slice(0, until).reverse())].slice(0, size);
      expect(hit).toBe(recent(i).includes(keys[i]));
      expect(slots.filter(Boolean).sort()).toEqual([...recent(i + 1)].sort());
      expect(oldest).toBe(recent(i + 1).at(-1));
    });
  }
});

test("average times in the caching lesson", () => {
  expect([0, 0.5, 0.9].map((rate) => Math.round(averageTime(rate)))).toEqual([51, 26, 6]);
});

test("sharding: letters add up, and going from 3 to 4 machines moves about three quarters", () => {
  expect(letterSum("Ann")).toBe(29);
  expect(shardFor("Ann", 3)).toBe(2);
  expect(["Ann", "Ida", "Jan", "Ray", "Sam", "Zoe"].map(byLetter)).toEqual([0, 0, 1, 1, 2, 2]);
  const numbers = Array.from({ length: 1200 }, (_, i) => i);
  expect(numbers.filter((n) => n % 3 !== n % 4).length / 1200).toBe(0.75);
});

test("no order is lost or done twice in the queue", () => {
  for (let arriving = 1; arriving <= 9; arriving++) {
    for (let workers = 1; workers <= 3; workers++) {
      const minutes = simulate(arriving, workers, 5);
      const done = minutes.reduce((sum, minute) => sum + minute.done, 0);
      expect(done + minutes.at(-1)!.waiting).toBe(arriving * 5);
      const steps = stepsOf(buildQueue({ orders: String(arriving), workers: String(workers) }));
      expect(steps.at(-1)!.title).toBe(arriving > workers * 2 ? "The line keeps growing" : "The workers keep up");
    }
  }
});

test("a replica read before the copy arrives gives the old price", () => {
  const titles = (delay: string, wait: string) => stepsOf(buildReplication({ delay, wait })).map(({ title }) => title);
  expect(titles("200", "50")).toContain("You read the old price");
  expect(titles("200", "200")).toContain("You read the new price");
});

test("numbers outside a field's range are refused", () => {
  expect(readNumber("20000", "It", 1, 20_000)).toBe(20_000);
  for (const bad of ["0", "20001", "-5", "1.5", "", "x"]) {
    expect(readNumber(bad, "It", 1, 20_000), bad).toBe("It must be a whole number from 1 to 20,000.");
  }
});

test("live load balancing: a stopped server costs errors until it is noticed, then lines grow until they are full", () => {
  const run = (seconds: number, up: boolean[], from = balancing.start) => {
    const all = [from];
    for (let i = 0; i < seconds; i++) all.push(nextSecond(all.at(-1)!, up));
    return all;
  };
  const allUp = [true, true, true];
  expect(run(20, allUp).at(-1)).toMatchObject({ waiting: [0, 0, 0], errors: 0 });

  const failed = run(20, [true, false, true]);
  expect(failed.map(({ errors }) => Math.round(errors)).slice(0, 5)).toEqual([0, 83, 83, 0, 0]);
  expect(failed.slice(2, 6).map(({ waiting }) => waiting)).toEqual([[0, 0, 0], [25, 0, 25], [50, 0, 50], [75, 0, 75]]);
  expect(failed.at(-1)).toMatchObject({ waiting: [150, 0, 150], errors: 50, listed: [true, false, true] });

  expect(run(20, allUp, failed.at(-1)).at(-1)).toMatchObject({ waiting: [0, 0, 0], errors: 0, listed: allUp });
  expect(run(3, [false, false, false]).at(-1)!.errors).toBe(250);
});

test("live queue: every order is finished or waiting, whatever the workers do", () => {
  let state = queue.start;
  for (let minute = 1; minute <= 60; minute++) {
    state = queue.next(state, [minute % 2 > 0, minute > 40, minute > 30]);
    expect(state.finished + state.waiting).toBe(minute * 4);
  }
});
