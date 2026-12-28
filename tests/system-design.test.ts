import { expect, test } from "vitest";
import { graphqlPayloadBytes, grpcPayloadBytes, restPayloadBytes } from "@/content/system-design/api-styles";
import { backpressureStep } from "@/content/system-design/backpressure";
import { bloomCheck, buildFilter } from "@/content/system-design/bloom-filters";
import { averageTime, run } from "@/content/system-design/caching";
import { simulateCap } from "@/content/system-design/cap-theorem";
import { estimateCapacity } from "@/content/system-design/capacity-estimates";
import { averageWait } from "@/content/system-design/cdn";
import { pollRequestsPerMin } from "@/content/system-design/chat-system";
import { canElectLeader, quorumOf } from "@/content/system-design/consensus-and-leader-election";
import { movedKeys, ringOwner, ringSlot, type RingNode } from "@/content/system-design/consistent-hashing";
import { processWithDlq } from "@/content/system-design/dead-letter-queues";
import { leaseExpiredDuringPause } from "@/content/system-design/distributed-locks";
import { traceSummary } from "@/content/system-design/distributed-tracing";
import { allowedDowntimeMinutes } from "@/content/system-design/failover-and-high-availability";
import { journey } from "@/content/system-design/how-a-request-travels";
import { chargesMade } from "@/content/system-design/idempotency";
import { indexReads, scanReads, writeOps } from "@/content/system-design/indexes";
import { throughput } from "@/content/system-design/latency-and-throughput";
import { build as buildBalancing, leastBusy, live as balancing, nextSecond, share } from "@/content/system-design/load-balancing";
import { build as buildQueue, live as queue, simulate } from "@/content/system-design/message-queues";
import { feedStrategy } from "@/content/system-design/news-feed";
import { notificationPlan } from "@/content/system-design/notification-system";
import { live as pubsub, stepPubSub } from "@/content/system-design/pub-sub";
import { hasOverlap } from "@/content/system-design/quorums";
import { build as buildReplication } from "@/content/system-design/replication";
import { live as breaker, nextBreaker } from "@/content/system-design/retries-and-circuit-breakers";
import { topMatches } from "@/content/system-design/search-autocomplete";
import { byLetter, shardFor } from "@/content/system-design/sharding";
import { pickDatabase } from "@/content/system-design/sql-vs-nosql";
import { encodeBase62 } from "@/content/system-design/url-shortener";
import { crawlDurationSec } from "@/content/system-design/web-crawler";
import { walSurviving } from "@/content/system-design/write-ahead-log";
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

test("cdn average wait reflects hit rate and ocean distance", () => {
  expect(Math.round(averageWait(0.9, 180, 15))).toBe(33);
  expect(averageWait(1, 180, 15)).toBe(15);
  expect(averageWait(0, 180, 15)).toBe(195);
});

test("consistent hashing wraps clockwise and moves only keys in the new slice", () => {
  const three: RingNode[] = [
    { id: "s0", pos: 15, label: "S0" },
    { id: "s1", pos: 50, label: "S1" },
    { id: "s2", pos: 82, label: "S2" },
  ];
  expect(ringOwner(29, three).id).toBe("s1");
  expect(ringOwner(91, three).id).toBe("s0");
  const four = [...three, { id: "s3", pos: 65, label: "S3" }];
  const keys = ["Ann", "Ben", "Cat", "Dan", "Eve", "Jan", "Sam", "Zoe"];
  const moved = movedKeys(keys, three, four);
  for (const key of moved) {
    expect(ringOwner(ringSlot(key), four).id).toBe("s3");
  }
  expect(moved.length).toBeLessThan(keys.length);
});

test("live pub/sub isolates stopped subscribers and catches up on restart", () => {
  let state = pubsub.start;
  for (let t = 0; t < 5; t++) state = stepPubSub(state, [true, false, true]);
  expect(state.published).toBe(10);
  expect(state.delivered[0]).toBe(10);
  expect(state.delivered[1]).toBe(0);
  expect(state.pending[1]).toBe(10);
  for (let t = 0; t < 10; t++) state = stepPubSub(state, [true, true, true]);
  expect(state.pending).toEqual([0, 0, 0]);
  expect(state.delivered).toEqual([30, 30, 30]);
});

test("circuit breaker trips open after 3 failures, probes half-open, and closes when healed", () => {
  let state = breaker.start;
  for (let i = 0; i < 3; i++) state = nextBreaker(state, false);
  expect(state.mode).toBe("open");
  expect(state.cooldown).toBe(3);

  for (let i = 0; i < 3; i++) state = nextBreaker(state, false);
  expect(state.mode).toBe("half-open");
  expect(state.fastFailed).toBe(30);

  state = nextBreaker(state, false);
  expect(state.mode).toBe("open");

  for (let i = 0; i < 3; i++) state = nextBreaker(state, true);
  expect(state.mode).toBe("half-open");
  state = nextBreaker(state, true);
  expect(state.mode).toBe("closed");
});

test("indexes speed up lookups logarithmically while adding per-index writes", () => {
  expect(scanReads(1_000_000)).toBe(1_000_000);
  expect(indexReads(1_000_000)).toBe(20);
  expect(writeOps(3)).toBe(4);
});

test("CAP theorem chooses between error (CP) and stale read (AP) only when partitioned", () => {
  expect(simulateCap("cp", false)).toEqual({ readStatus: "fresh", answer: "0" });
  expect(simulateCap("cp", true)).toEqual({ readStatus: "error", answer: "503" });
  expect(simulateCap("ap", true)).toEqual({ readStatus: "stale", answer: "1" });
});

test("url shortener encodes positive integers to deterministic base62 strings", () => {
  expect(encodeBase62(0)).toBe("0");
  expect(encodeBase62(62)).toBe("10");
  expect(encodeBase62(12345678)).toBe("PNFQ");
});

test("chat polling cost scales linearly with user count and frequency", () => {
  expect(pollRequestsPerMin(5000, 2)).toBe(150_000);
});

test("latency/throughput, capacity estimates, and API payload sizing models", () => {
  expect(throughput(4, 50)).toBe(80);
  expect(estimateCapacity(1_000_000, 10, 2)).toMatchObject({ dailyRequests: 10_000_000, avgQps: 116, peakQps: 348 });
  expect(grpcPayloadBytes(10, 2)).toBeLessThan(graphqlPayloadBytes(10, 2));
  expect(graphqlPayloadBytes(10, 2)).toBeLessThan(restPayloadBytes(10));
});

test("SQL vs NoSQL, consensus quorums, W+R>N quorums, bloom filters, and WAL", () => {
  expect(pickDatabase(true, 500)).toBe("SQL");
  expect(pickDatabase(false, 20_000)).toBe("NoSQL");
  expect(quorumOf(5)).toBe(3);
  expect(canElectLeader(5, 3)).toBe(true);
  expect(canElectLeader(5, 2)).toBe(false);
  expect(hasOverlap(3, 2, 1)).toBe(false);
  expect(hasOverlap(3, 2, 2)).toBe(true);
  const bits = buildFilter(["Ann", "Cat"], 10);
  expect(bloomCheck(bits, "Ann")).toBe(true);
  expect(bloomCheck(bits, "Cat")).toBe(true);
  expect(walSurviving(6, true, true)).toBe(6);
  expect(walSurviving(6, false, true)).toBe(0);
});

test("failover nines, idempotency, backpressure, DLQ, and tracing models", () => {
  expect(allowedDowntimeMinutes(99.99)).toBeCloseTo(52.6, 1);
  expect(chargesMade(4, true)).toBe(1);
  expect(chargesMade(4, false)).toBe(4);
  expect(backpressureStep(300, 100, 50)).toEqual({ processed: 100, queued: 50, rejected: 150 });
  expect(processWithDlq(25, 2, 3)).toEqual({ succeeded: 23, dlq: 2, wastedTries: 6 });
  expect(traceSummary([15, 45, 290])).toEqual({ total: 350, slowestIdx: 2, slowestMs: 290, sharePct: 83 });
});

test("news feed, notifications, distributed locks, crawler, and autocomplete models", () => {
  expect(feedStrategy(350)).toEqual({ mode: "fanout-write", writeCopies: 350 });
  expect(feedStrategy(50_000)).toEqual({ mode: "hybrid-pull", writeCopies: 0 });
  expect(notificationPlan(50_000, 20)).toEqual({ delivered: 40_000, optedOut: 10_000 });
  expect(leaseExpiredDuringPause(5000, 7000)).toBe(true);
  expect(leaseExpiredDuringPause(5000, 2000)).toBe(false);
  expect(crawlDurationSec(200, 20, 1)).toBe(10);
  expect(topMatches("sy", 3)).toEqual(["system", "sync", "syntax"]);
});
