import { specByKind } from "./catalog";
import type { ChaosConfig, EdgeFlow, NodeHealth, NodeMetrics, Scenario, ScenarioEvaluation, SimEdge, SimNode, SimTickResult, SlaCheck, TraceHop } from "./types";

const round = (n: number) => Math.round(n * 10) / 10;

function queueingMultiplier(utilization: number): number {
  if (utilization <= 0) return 1;
  if (utilization < 0.7) return 1 + 0.35 * utilization;
  if (utilization < 1) return 1.25 + ((utilization - 0.7) / 0.3) * 4.2;
  return 5.45 + Math.min(8, (utilization - 1) * 7.5);
}

/** BFS reachability from active client sources across wired, online nodes. */
export function reachableNodeIds(nodes: SimNode[], edges: SimEdge[], killed: Set<string>): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    const list = adj.get(e.from) ?? [];
    list.push(e.to);
    adj.set(e.from, list);
  }
  const seen = new Set<string>();
  const queue: string[] = [];
  for (const n of nodes) {
    if (n.kind === "client" && !killed.has(n.id)) {
      seen.add(n.id);
      queue.push(n.id);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const curr = queue[i];
    if (killed.has(curr)) continue;
    for (const next of adj.get(curr) ?? []) {
      if (!killed.has(next) && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

/** Evaluates one discrete-event flow tick across the wired topology under given traffic & chaos. */
export function runSimulation(
  nodes: SimNode[],
  edges: SimEdge[],
  chaos: ChaosConfig,
  prevQueueDepths: Record<string, number> = {},
): SimTickResult {
  const killed = new Set(chaos.killedNodeIds);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const outEdges = new Map<string, SimEdge[]>();
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    const list = outEdges.get(e.from) ?? [];
    list.push(e);
    outEdges.set(e.from, list);
  }

  const reachable = reachableNodeIds(nodes, edges, killed);
  const unreachableNodeIds = nodes.filter((n) => !reachable.has(n.id) && !killed.has(n.id)).map((n) => n.id);

  // Topological order seeded from clients (broken cycles via seen limit).
  const inDegree = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  for (const e of edges) {
    if (reachable.has(e.from) && reachable.has(e.to)) inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }
  const order: string[] = [];
  const bfs: string[] = nodes.filter((n) => n.kind === "client" && reachable.has(n.id)).map((n) => n.id);
  const visitedOrder = new Set<string>(bfs);
  for (let i = 0; i < bfs.length; i++) {
    const u = bfs[i];
    order.push(u);
    for (const e of outEdges.get(u) ?? []) {
      if (!reachable.has(e.to) || visitedOrder.has(e.to)) continue;
      const nextDeg = (inDegree.get(e.to) ?? 1) - 1;
      inDegree.set(e.to, nextDeg);
      if (nextDeg <= 0) {
        visitedOrder.add(e.to);
        bfs.push(e.to);
      }
    }
  }
  for (const id of reachable) if (!visitedOrder.has(id)) order.push(id);

  const clientCount = Math.max(1, nodes.filter((n) => n.kind === "client" && !killed.has(n.id)).length);
  const totalIncomingRps = Math.max(0, chaos.incomingRps * chaos.trafficMultiplier);
  const readFrac = Math.min(1, Math.max(0, chaos.readSharePct / 100));

  const readArr = new Map<string, number>();
  const writeArr = new Map<string, number>();
  for (const n of nodes) {
    if (n.kind === "client" && !killed.has(n.id)) {
      const share = totalIncomingRps / clientCount;
      readArr.set(n.id, share * readFrac);
      writeArr.set(n.id, share * (1 - readFrac));
    } else {
      readArr.set(n.id, 0);
      writeArr.set(n.id, 0);
    }
  }

  const nodeMetrics: Record<string, NodeMetrics> = {};
  const edgeFlows: Record<string, EdgeFlow> = {};
  const nextQueueDepths: Record<string, number> = {};
  for (const e of edges) edgeFlows[e.id] = { id: e.id, rps: 0, active: false, saturated: false };

  let totalTerminalServed = 0;
  let totalDroppedRps = 0;
  let maxCriticalP99 = 0;
  let totalPathP50 = 0;
  let activePathsCount = 0;

  const hasBreakerUpstream = (nodeId: string) =>
    edges.some((e) => e.to === nodeId && byId.get(e.from)?.kind === "circuit_breaker" && !killed.has(e.from));

  for (const nodeId of order) {
    const node = byId.get(nodeId)!;
    const rIn = readArr.get(nodeId) ?? 0;
    const wIn = writeArr.get(nodeId) ?? 0;
    const inRps = rIn + wIn;
    const skewFactor = chaos.hotKeySkew && (node.kind === "sharded_db" || node.kind === "sql_primary") ? 1.85 : 1;
    const effectiveMaxCap = Math.max(1, (node.capacityRps * Math.max(1, node.replicas)) / skewFactor);

    let servedRps = Math.min(inRps, effectiveMaxCap);
    let droppedRps = Math.max(0, inRps - servedRps);
    let queuedCount = 0;

    // Rate Limiter intentionally sheds above rateLimitRps without collapsing.
    if (node.kind === "rate_limiter" && node.rateLimitRps > 0) {
      const cap = Math.min(effectiveMaxCap, node.rateLimitRps * Math.max(1, node.replicas));
      servedRps = Math.min(inRps, cap);
      droppedRps = Math.max(0, inRps - servedRps);
    }

    // Queue absorbs excess write/compute bursts up to maxQueueDepth, overflowing to DLQ or dropping.
    if (node.kind === "queue") {
      const outgoingWorkers = (outEdges.get(nodeId) ?? []).filter((e) => reachable.has(e.to));
      const drainCap =
        outgoingWorkers.reduce((sum, e) => {
          const target = byId.get(e.to)!;
          return target.kind === "dlq" ? sum : sum + target.capacityRps * Math.max(1, target.replicas);
        }, 0) || effectiveMaxCap;
      const backlog = (prevQueueDepths[nodeId] ?? 0) + inRps;
      const drained = Math.min(backlog, effectiveMaxCap, drainCap);
      const remaining = Math.max(0, backlog - drained);
      const capDepth = Math.max(1000, node.maxQueueDepth);
      const overflow = Math.max(0, remaining - capDepth);
      queuedCount = Math.min(remaining, capDepth);
      nextQueueDepths[nodeId] = queuedCount;
      servedRps = drained;
      droppedRps = overflow;
      // Requests durably buffered inside an un-overflowed queue count as accepted (not dropped).
      if (overflow === 0 && remaining > 0) totalTerminalServed += Math.min(inRps, remaining);
      // Route overflow or poison drops to DLQ if wired cleanly.
      const dlqEdge = outgoingWorkers.find((e) => byId.get(e.to)?.kind === "dlq");
      if (dlqEdge && overflow > 0) {
        writeArr.set(dlqEdge.to, (writeArr.get(dlqEdge.to) ?? 0) + overflow);
        edgeFlows[dlqEdge.id] = { id: dlqEdge.id, rps: round(overflow), active: true, saturated: overflow > 500 };
        droppedRps = 0;
      }
    }

    // Retry amplification: upstream retries add back pressure onto saturated nodes unless breaker trips.
    if (droppedRps > 0 && node.retryCount > 0 && !hasBreakerUpstream(nodeId)) {
      const retryPenalty = Math.min(2.5, node.retryCount * 0.65);
      droppedRps = Math.min(inRps * (1 + retryPenalty), droppedRps * (1 + retryPenalty));
    }

    const util = inRps / effectiveMaxCap;
    const extraLatency = node.kind === "sql_primary" || node.kind === "read_replica" || node.kind === "sharded_db" ? chaos.dbSlowMs : 0;
    const mult = node.kind === "client" ? 1 : queueingMultiplier(util);
    const p50Ms = round(node.baseLatencyMs * mult + extraLatency * 0.5);
    const p95Ms = round(p50Ms * (util > 0.7 ? 2.1 : 1.35));
    const p99Ms = round(p50Ms * (util > 0.7 ? 3.4 : 1.75) + extraLatency);

    let status: NodeHealth = "healthy";
    if (killed.has(nodeId)) status = "offline";
    else if (inRps <= 0.1) status = "idle";
    else if (util >= 0.95 || droppedRps > Math.max(10, inRps * 0.02)) status = "critical";
    else if (util >= 0.7 || p99Ms > 180) status = "warning";

    // Circuit Breaker opens cleanly on downstream failure instead of amplifying errors.
    const ratioServed = inRps > 0 ? servedRps / inRps : 1;
    let forwardReads = rIn * ratioServed;
    const forwardWrites = wIn * ratioServed;

    // Cache / CDN intercept reads!
    if ((node.kind === "cdn" || node.kind === "cache") && forwardReads > 0) {
      const hitRate = chaos.cacheStampede ? 0.04 : Math.min(0.98, Math.max(0, node.cacheHitRatio));
      const absorbedReads = forwardReads * hitRate;
      forwardReads -= absorbedReads;
      totalTerminalServed += absorbedReads;
    }

    const nextEdges = (outEdges.get(nodeId) ?? []).filter((e) => reachable.has(e.to) && byId.get(e.to)?.kind !== "dlq");
    if (nextEdges.length === 0) {
      // Terminal storage / endpoint answers surviving flow (excluding already dropped requests).
      if (node.kind !== "client" && node.kind !== "dlq") {
        totalTerminalServed += Math.max(0, servedRps);
      }
      if (node.kind === "client" && inRps > 0) droppedRps += inRps;
    } else {
      const readTargets = nextEdges.filter((e) => {
        const target = byId.get(e.to)!;
        if (e.route === "writes") return false;
        if (e.route === "reads") return true;
        // Prefer Read Replica / Cache / S3 for reads if present alongside SQL primary.
        const hasReplicaSibling = nextEdges.some((sib) => byId.get(sib.to)?.kind === "read_replica");
        if (hasReplicaSibling && target.kind === "sql_primary") return false;
        return target.kind !== "queue";
      });
      const writeTargets = nextEdges.filter((e) => {
        const target = byId.get(e.to)!;
        if (e.route === "reads") return false;
        return target.kind !== "read_replica" && target.kind !== "cache";
      });

      const activeReadTargets = readTargets.length > 0 ? readTargets : nextEdges;
      const activeWriteTargets = writeTargets.length > 0 ? writeTargets : nextEdges;

      const splitWeight = (targets: SimEdge[], amount: number, map: Map<string, number>) => {
        if (amount <= 0 || targets.length === 0) return;
        const weights = targets.map((e) => Math.max(1, byId.get(e.to)?.replicas ?? 1));
        const sumW = weights.reduce((a, b) => a + b, 0);
        targets.forEach((e, idx) => {
          const slice = (amount * weights[idx]) / sumW;
          map.set(e.to, (map.get(e.to) ?? 0) + slice);
          edgeFlows[e.id] = {
            id: e.id,
            rps: round((edgeFlows[e.id]?.rps ?? 0) + slice),
            active: true,
            saturated: slice > byId.get(e.to)!.capacityRps * Math.max(1, byId.get(e.to)!.replicas) * 0.9,
          };
        });
      };

      splitWeight(activeReadTargets, forwardReads, readArr);
      splitWeight(activeWriteTargets, forwardWrites, writeArr);
    }

    totalDroppedRps += droppedRps;
    if (inRps > 0 && node.kind !== "client") {
      maxCriticalP99 = Math.max(maxCriticalP99, p99Ms);
      totalPathP50 += p50Ms;
      activePathsCount += 1;
    }

    nodeMetrics[nodeId] = {
      id: nodeId,
      incomingRps: round(inRps),
      servedRps: round(servedRps),
      droppedRps: round(droppedRps),
      queuedCount: round(queuedCount),
      utilization: round(util),
      p50Ms,
      p95Ms,
      p99Ms,
      status,
      monthlyCostUsd: specByKind[node.kind].costPerReplicaUsd * Math.max(1, node.replicas),
      isSpof: false,
    };
  }

  // Fill offline or unreachable nodes cleanly.
  for (const node of nodes) {
    if (!nodeMetrics[node.id]) {
      const offline = killed.has(node.id);
      nodeMetrics[node.id] = {
        id: node.id,
        incomingRps: 0,
        servedRps: 0,
        droppedRps: 0,
        queuedCount: 0,
        utilization: 0,
        p50Ms: 0,
        p95Ms: 0,
        p99Ms: 0,
        status: offline ? "offline" : "idle",
        monthlyCostUsd: specByKind[node.kind].costPerReplicaUsd * Math.max(1, node.replicas),
        isSpof: false,
      };
    }
  }

  // SPOF analysis: non-client, non-DNS reachable nodes on active path with replicas === 1 and no sibling redundancy.
  const spofNodeIds: string[] = [];
  for (const node of nodes) {
    if (!reachable.has(node.id) || node.kind === "client" || node.kind === "dns" || node.kind === "dlq" || node.kind === "object_store") continue;
    const m = nodeMetrics[node.id];
    if (!m || m.incomingRps < 1) continue;
    if (node.replicas > 1) continue;
    const withoutNode = reachableNodeIds(nodes, edges, new Set([...killed, node.id]));
    const hadStorageBefore = nodes.some((s) => (s.kind === "sql_primary" || s.kind === "sharded_db" || s.kind === "api_server") && reachable.has(s.id));
    const hasStorageAfter = nodes.some((s) => s.id !== node.id && (s.kind === "sql_primary" || s.kind === "sharded_db" || s.kind === "api_server") && withoutNode.has(s.id));
    if (hadStorageBefore && !hasStorageAfter) {
      spofNodeIds.push(node.id);
      nodeMetrics[node.id].isSpof = true;
    } else if (node.kind === "sql_primary" && node.replicas === 1) {
      spofNodeIds.push(node.id);
      nodeMetrics[node.id].isSpof = true;
    }
  }

  const totalMonthlyCostUsd = Object.values(nodeMetrics).reduce((sum, m) => sum + m.monthlyCostUsd, 0);
  const clampedServed = Math.min(totalIncomingRps, Math.max(0, totalTerminalServed));
  const effectiveDrops = Math.min(totalIncomingRps, Math.max(totalDroppedRps, totalIncomingRps - clampedServed));
  const errorRatePct = totalIncomingRps > 0 ? round((effectiveDrops / totalIncomingRps) * 100) : 0;

  const activeNonClients = Object.values(nodeMetrics).filter((m) => byId.get(m.id)?.kind !== "client" && m.incomingRps > 0);
  const worst = [...activeNonClients].sort((a, b) => b.utilization - a.utilization)[0];
  const bottleneckNodeId = worst && worst.utilization >= 0.7 ? worst.id : null;
  const bottleneckReason = bottleneckNodeId
    ? `${byId.get(bottleneckNodeId)!.label} at ${Math.round(worst.utilization * 100)}% capacity (${Math.round(worst.incomingRps).toLocaleString()} / ${Math.round(byId.get(bottleneckNodeId)!.capacityRps * byId.get(bottleneckNodeId)!.replicas).toLocaleString()} RPS)`
    : null;

  const p50Ms = round(activePathsCount > 0 ? totalPathP50 * 0.8 : 0);
  const p99Ms = round(maxCriticalP99 + p50Ms * 0.45);
  const p95Ms = round((p50Ms + p99Ms) / 2);

  return {
    totalIncomingRps: round(totalIncomingRps),
    totalServedRps: round(Math.max(0, totalIncomingRps - effectiveDrops)),
    totalDroppedRps: round(effectiveDrops),
    errorRatePct,
    p50Ms,
    p95Ms,
    p99Ms,
    totalMonthlyCostUsd,
    spofNodeIds,
    unreachableNodeIds,
    nodeMetrics,
    edgeFlows,
    nextQueueDepths,
    bottleneckNodeId,
    bottleneckReason,
  };
}

/** Walks a representative single request hop-by-hop across the currently active topology. */
export function traceSingleRequest(nodes: SimNode[], edges: SimEdge[], chaos: ChaosConfig, mode: "read" | "write"): TraceHop[] {
  const tick = runSimulation(nodes, edges, chaos);
  const killed = new Set(chaos.killedNodeIds);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const hops: TraceHop[] = [];
  let current = nodes.find((n) => n.kind === "client" && !killed.has(n.id));
  const visited = new Set<string>();

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    const m = tick.nodeMetrics[current.id];
    const isFailed = m.status === "offline" || m.droppedRps > m.incomingRps * 0.35;
    if ((current.kind === "cdn" || current.kind === "cache") && mode === "read" && !chaos.cacheStampede && current.cacheHitRatio >= 0.5) {
      hops.push({
        nodeId: current.id,
        label: current.label,
        kind: current.kind,
        latencyMs: Math.max(1, m.p50Ms),
        note: `Cache HIT (${Math.round(current.cacheHitRatio * 100)}% hit rate) returned directly`,
        cacheOutcome: "HIT",
        failed: isFailed,
      });
      break;
    }

    hops.push({
      nodeId: current.id,
      label: current.label,
      kind: current.kind,
      latencyMs: current.kind === "client" ? 2 : Math.max(1, m.p50Ms),
      note:
        current.kind === "queue"
          ? "Enqueued durably for async workers"
          : isFailed
            ? "Overloaded (503 / Timeout)"
            : `Processed (${Math.round(m.utilization * 100)}% load)`,
      cacheOutcome: (current.kind === "cdn" || current.kind === "cache") && mode === "read" ? "MISS" : undefined,
      failed: isFailed,
    });
    if (isFailed) break;

    const candidates = edges
      .filter((e) => e.from === current!.id && !killed.has(e.to) && byId.get(e.to)?.kind !== "dlq")
      .map((e) => byId.get(e.to)!)
      .filter(Boolean);
    if (candidates.length === 0) break;
    current =
      mode === "read"
        ? (candidates.find((c) => c.kind === "read_replica" || c.kind === "cache" || c.kind === "cdn") ?? candidates[0])
        : (candidates.find((c) => c.kind === "queue" || c.kind === "sql_primary" || c.kind === "sharded_db") ?? candidates[0]);
  }
  return hops;
}

/** Runs an automated SLA verification check against a challenge's targets. */
export function evaluateScenario(nodes: SimNode[], edges: SimEdge[], scenario: Scenario): ScenarioEvaluation {
  const normalTick = runSimulation(nodes, edges, scenario.defaultChaos);
  const spikeTick = runSimulation(nodes, edges, {
    ...scenario.defaultChaos,
    trafficMultiplier: Math.max(1.25, scenario.defaultChaos.trafficMultiplier),
  });
  const tick = spikeTick.errorRatePct >= normalTick.errorRatePct ? spikeTick : normalTick;

  const checks: SlaCheck[] = [
    {
      label: "Throughput Served",
      actual: `${Math.round(tick.totalServedRps).toLocaleString()} RPS`,
      target: `>= ${scenario.sla.minRps.toLocaleString()} RPS`,
      passed: tick.totalServedRps >= scenario.sla.minRps,
    },
    {
      label: "Tail Latency (p99)",
      actual: `${Math.round(tick.p99Ms)} ms`,
      target: `<= ${scenario.sla.maxP99Ms} ms`,
      passed: tick.p99Ms > 0 && tick.p99Ms <= scenario.sla.maxP99Ms,
    },
    {
      label: "Error / Drop Rate",
      actual: `${tick.errorRatePct}%`,
      target: `<= ${scenario.sla.maxErrorPct}%`,
      passed: tick.errorRatePct <= scenario.sla.maxErrorPct,
    },
    {
      label: "Monthly Budget",
      actual: `$${tick.totalMonthlyCostUsd}/mo`,
      target: `<= $${scenario.sla.maxCostUsd}/mo`,
      passed: tick.totalMonthlyCostUsd <= scenario.sla.maxCostUsd,
    },
  ];
  if (scenario.sla.forbidSpof) {
    checks.push({
      label: "High Availability (No SPOF)",
      actual: tick.spofNodeIds.length === 0 ? "Redundant" : `${tick.spofNodeIds.length} SPOF`,
      target: "0 SPOFs",
      passed: tick.spofNodeIds.length === 0,
    });
  }

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    passed: passedCount === checks.length,
    score: Math.round((passedCount / checks.length) * 100),
    checks,
    tick,
  };
}
