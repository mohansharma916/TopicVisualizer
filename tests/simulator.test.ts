import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { activePillar } from "@/components/shell/tabs";
import { createNode } from "@/lib/simulator/catalog";
import { evaluateScenario, runSimulation, traceSingleRequest } from "@/lib/simulator/engine";
import { blueprints, scenarios } from "@/lib/simulator/scenarios";
import type { ChaosConfig, SimEdge } from "@/lib/simulator/types";

const baseChaos: ChaosConfig = {
  incomingRps: 10000,
  readSharePct: 80,
  trafficMultiplier: 1,
  killedNodeIds: [],
  cacheStampede: false,
  dbSlowMs: 0,
  hotKeySkew: false,
};

describe("top bar pillar routing", () => {
  test("maps routes to the 3 top-level workspace headings", () => {
    expect(activePillar("/")).toBe("topics");
    expect(activePillar("/networking/tcp")).toBe("topics");
    expect(activePillar("/practice/aws")).toBe("topics");
    expect(activePillar("/simulator")).toBe("simulator");
    expect(activePillar("/simulator/challenges/startup-monolith-melting")).toBe("simulator");
    expect(activePillar("/labs")).toBe("labs");
  });
});

describe("system design simulator engine", () => {
  test("ignores unwired components (no phantom credit)", () => {
    const nodes = [
      createNode("client", "c1", 0, 0),
      createNode("api_server", "api1", 200, 0, { replicas: 1 }),
      createNode("cache", "orphan-cache", 400, 200, { replicas: 2 }),
      createNode("sql_primary", "db1", 500, 0, { replicas: 1 }),
    ];
    const edges: SimEdge[] = [
      { id: "e1", from: "c1", to: "api1" },
      { id: "e2", from: "api1", to: "db1" },
    ];
    const tick = runSimulation(nodes, edges, baseChaos);
    expect(tick.unreachableNodeIds).toContain("orphan-cache");
    expect(tick.nodeMetrics["orphan-cache"].incomingRps).toBe(0);
    expect(tick.nodeMetrics["db1"].incomingRps).toBeGreaterThan(900);
  });

  test("cache hit ratio protects primary DB until cache stampede triggers", () => {
    const nodes = [
      createNode("client", "c1", 0, 0),
      createNode("api_server", "api1", 200, 0, { replicas: 4 }),
      createNode("cache", "rds1", 400, 0, { replicas: 1, cacheHitRatio: 0.9 }),
      createNode("sql_primary", "db1", 600, 0, { replicas: 1 }),
    ];
    const edges: SimEdge[] = [
      { id: "e1", from: "c1", to: "api1" },
      { id: "e2", from: "api1", to: "rds1" },
      { id: "e3", from: "rds1", to: "db1" },
    ];
    const normal = runSimulation(nodes, edges, { ...baseChaos, incomingRps: 10000, readSharePct: 90 });
    const stampede = runSimulation(nodes, edges, { ...baseChaos, incomingRps: 10000, readSharePct: 90, cacheStampede: true });
    expect(normal.nodeMetrics["db1"].incomingRps).toBeLessThan(2500);
    expect(stampede.nodeMetrics["db1"].incomingRps).toBeGreaterThan(8000);
    expect(stampede.p99Ms).toBeGreaterThan(normal.p99Ms);
  });

  test("single-request trace walks wired topology and detects cache hit short-circuits", () => {
    const bp = blueprints[0];
    const readHops = traceSingleRequest(bp.nodes, bp.edges, bp.defaultChaos, "read");
    const writeHops = traceSingleRequest(bp.nodes, bp.edges, bp.defaultChaos, "write");
    expect(readHops.some((h) => h.cacheOutcome === "HIT")).toBe(true);
    expect(writeHops.some((h) => h.kind === "queue" || h.kind === "sql_primary")).toBe(true);
  });

  test("all 10 starter scenarios start failing SLA and become fixable", () => {
    expect(scenarios).toHaveLength(10);
    const seen = new Set<string>();
    for (const scenario of scenarios) {
      expect(seen.has(scenario.slug)).toBe(false);
      seen.add(scenario.slug);
      const initialEval = evaluateScenario(scenario.initialNodes, scenario.initialEdges, scenario);
      expect(initialEval.passed, `${scenario.slug} should start failing SLA`).toBe(false);
    }

    // Verify fixing starter scenario #1 passes full SLA evaluation.
    const s1 = scenarios[0];
    const fixedNodes = [
      createNode("client", "c1", 40, 180),
      createNode("load_balancer", "lb1", 220, 180, { replicas: 2 }),
      createNode("api_server", "api1", 420, 180, { replicas: 5 }),
      createNode("cache", "rds1", 620, 100, { replicas: 1, cacheHitRatio: 0.9 }),
      createNode("read_replica", "rr1", 820, 100, { replicas: 1 }),
      createNode("sql_primary", "db1", 820, 260, { replicas: 1 }),
    ];
    const fixedEdges: SimEdge[] = [
      { id: "f1", from: "c1", to: "lb1" },
      { id: "f2", from: "lb1", to: "api1" },
      { id: "f3", from: "api1", to: "rds1", route: "reads" },
      { id: "f4", from: "rds1", to: "rr1", route: "reads" },
      { id: "f5", from: "api1", to: "db1", route: "writes" },
    ];
    const fixedEval = evaluateScenario(fixedNodes, fixedEdges, s1);
    expect(fixedEval.passed, JSON.stringify(fixedEval.checks)).toBe(true);
  });

  test("blueprints cover both healthy references and broken demos", () => {
    expect(blueprints.some((b) => !b.isBroken)).toBe(true);
    expect(blueprints.some((b) => b.isBroken)).toBe(true);
    for (const bp of blueprints) {
      const tick = runSimulation(bp.nodes, bp.edges, bp.defaultChaos);
      if (bp.isBroken) expect(tick.errorRatePct + tick.p99Ms).toBeGreaterThan(200);
      else expect(tick.errorRatePct).toBeLessThan(2);
    }
  });

  test("simulator Postgres migration configures RLS policies cleanly", () => {
    const sql = readFileSync(resolve(process.cwd(), "migrations/20261229150000_simulator.sql"), "utf8");
    expect(sql).toContain("create table if not exists public.simulator_designs");
    expect(sql).toContain("create table if not exists public.simulator_progress");
    expect(sql).toContain("enable row level security");
  });
});
