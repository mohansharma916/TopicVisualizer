"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { signInPath, useUser } from "@/lib/backend";
import { categoryLabels, componentCatalog, createNode, specByKind } from "@/lib/simulator/catalog";
import { evaluateScenario, runSimulation, traceSingleRequest } from "@/lib/simulator/engine";
import { fetchDesigns, persistDesign, persistScenarioScore } from "@/lib/simulator/storage";
import type { ChaosConfig, ComponentKind, NodeCategory, Scenario, ScenarioEvaluation, SimEdge, SimNode, TraceHop } from "@/lib/simulator/types";
import styles from "./workspace.module.css";

type Props = {
  mode: "sandbox" | "challenge" | "blueprint";
  title: string;
  subtitle: string;
  initialNodes: SimNode[];
  initialEdges: SimEdge[];
  initialChaos: ChaosConfig;
  scenario?: Scenario;
  locked?: boolean;
  designId?: string;
};

type DragState =
  | { kind: "node"; id: string; startX: number; startY: number; origX: number; origY: number }
  | { kind: "pan"; startX: number; startY: number; origPanX: number; origPanY: number }
  | { kind: "wire"; fromId: string; x: number; y: number }
  | null;

const snap = (v: number) => Math.max(16, Math.round(v / 16) * 16);
const NODE_W = 168;
const NODE_H = 84;

function bezier(x1: number, y1: number, x2: number, y2: number) {
  const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

/** Interactive 2D Drag-and-Drop System Design Simulator canvas, chaos panel, telemetry, and SLA grader. */
export function SimulatorWorkspace({
  mode,
  title,
  subtitle,
  initialNodes,
  initialEdges,
  initialChaos,
  scenario,
  locked = false,
  designId,
}: Props) {
  const user = useUser();
  const isLocked = locked && !user;

  const [nodes, setNodes] = useState<SimNode[]>(initialNodes);
  const [edges, setEdges] = useState<SimEdge[]>(initialEdges);
  const [chaos, setChaos] = useState<ChaosConfig>(initialChaos);
  const [running, setRunning] = useState(true);
  const [queueDepths, setQueueDepths] = useState<Record<string, number>>({});
  const [historyRps, setHistoryRps] = useState<number[]>([]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(initialNodes[1]?.id ?? initialNodes[0]?.id ?? null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [tab, setTab] = useState<"inspect" | "metrics" | "sla">(scenario ? "sla" : "inspect");
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [hintOpen, setHintOpen] = useState(false);

  const [traceHops, setTraceHops] = useState<TraceHop[] | null>(null);
  const [evaluation, setEvaluation] = useState<ScenarioEvaluation | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [designTitle, setDesignTitle] = useState(title);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [drag, setDrag] = useState<DragState>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const nextIdRef = useRef(1);

  // Load saved design by ?design=<id> when opened in Sandbox mode.
  useEffect(() => {
    if (!designId) return;
    let active = true;
    fetchDesigns(user?.id).then((list) => {
      if (!active) return;
      const found = list.find((d) => d.id === designId);
      if (!found) return;
      setNodes(found.nodes);
      setEdges(found.edges);
      setChaos(found.chaos);
      setDesignTitle(found.title);
    });
    return () => {
      active = false;
    };
  }, [designId, user?.id]);

  const tick = useMemo(() => runSimulation(nodes, edges, chaos, queueDepths), [nodes, edges, chaos, queueDepths]);

  useEffect(() => {
    if (!running || isLocked) return;
    const timer = setInterval(() => {
      const next = runSimulation(nodes, edges, chaos, queueDepths);
      setQueueDepths(next.nextQueueDepths);
      setHistoryRps((prev) => [...prev.slice(-29), next.totalServedRps]);
    }, 550);
    return () => clearInterval(timer);
  }, [running, isLocked, nodes, edges, chaos, queueDepths]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;

  const canvasCoords = (clientX: number, clientY: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: 180, y: 180 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const addComponent = (kind: ComponentKind, x?: number, y?: number) => {
    if (isLocked) return;
    const id = `${kind.slice(0, 4)}-${nextIdRef.current++}`;
    const idx = nodes.length;
    const created = createNode(kind, id, snap(x ?? 180 + (idx % 4) * 200), snap(y ?? 100 + Math.floor(idx / 4) * 120));
    setNodes((prev) => [...prev, created]);
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
    setTab("inspect");
  };

  const addEdge = (from: string, to: string) => {
    if (from === to || isLocked) return;
    if (edges.some((e) => e.from === from && e.to === to)) return;
    const id = `e-${from}-${to}-${nextIdRef.current++}`;
    setEdges((prev) => [...prev, { id, from, to, route: "all" }]);
    setConnectFromId(null);
  };

  const updateNode = (id: string, patch: Partial<SimNode>) => {
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  };

  const deleteNode = (id: string) => {
    setNodes((prev) => prev.filter((n) => n.id !== id));
    setEdges((prev) => prev.filter((e) => e.from !== id && e.to !== id));
    if (selectedNodeId === id) setSelectedNodeId(null);
  };

  const toggleKillNode = (id: string) => {
    setChaos((prev) => ({
      ...prev,
      killedNodeIds: prev.killedNodeIds.includes(id)
        ? prev.killedNodeIds.filter((x) => x !== id)
        : [...prev.killedNodeIds, id],
    }));
  };

  const handleVerifySla = async () => {
    if (!scenario) return;
    const result = evaluateScenario(nodes, edges, scenario);
    setEvaluation(result);
    setTab("sla");
    if (result.passed) {
      await persistScenarioScore(
        {
          slug: scenario.slug,
          score: result.score,
          bestP99Ms: result.tick.p99Ms,
          bestCostUsd: result.tick.totalMonthlyCostUsd,
          solvedAt: new Date().toISOString(),
        },
        user?.id,
      );
    }
  };

  const handleSave = async () => {
    const id = designId ?? `sim-${Date.now().toString(36)}`;
    const { synced } = await persistDesign(
      {
        id,
        title: designTitle.trim() || "Untitled Architecture",
        scenarioSlug: scenario?.slug ?? null,
        nodes,
        edges,
        chaos,
        lastScore: evaluation?.score ?? null,
        updatedAt: new Date().toISOString(),
      },
      user?.id,
    );
    setSaveNotice(synced ? "Saved to your account & browser" : "Saved in browser");
    setTimeout(() => setSaveNotice(null), 2600);
  };

  const handleReset = () => {
    setNodes(initialNodes);
    setEdges(initialEdges);
    setChaos(initialChaos);
    setQueueDepths({});
    setEvaluation(null);
    setTraceHops(null);
  };

  const sparkPoints = useMemo(() => {
    if (historyRps.length < 2) return "";
    const max = Math.max(1000, ...historyRps);
    return historyRps
      .map((val, i) => `${(i / (historyRps.length - 1)) * 240},${42 - (val / max) * 36}`)
      .join(" ");
  }, [historyRps]);

  return (
    <div className={styles.shell}>
      <div className={styles.toolbar}>
        <div className={styles.titleGroup}>
          <div className={styles.titleRow}>
            <h1>{title}</h1>
            <span className={styles.pill} data-tone={mode === "sandbox" || scenario?.isOpen ? "open" : undefined}>
              {scenario ? scenario.difficulty : mode === "blueprint" ? "Blueprint" : "Sandbox"}
            </span>
          </div>
          <span className={styles.metricLabel}>{subtitle}</span>
        </div>

        <div className={styles.controlsRow}>
          <label className={styles.sliderControl}>
            <span>Traffic: {Math.round(chaos.incomingRps * chaos.trafficMultiplier).toLocaleString()} RPS</span>
            <input
              type="range"
              min={1000}
              max={60000}
              step={1000}
              value={chaos.incomingRps}
              disabled={isLocked}
              onChange={(e) => setChaos((c) => ({ ...c, incomingRps: Number(e.target.value) }))}
            />
          </label>
          <button
            type="button"
            className={styles.btn}
            data-active={chaos.trafficMultiplier > 1}
            onClick={() => setChaos((c) => ({ ...c, trafficMultiplier: c.trafficMultiplier === 1 ? 2 : 1 }))}
            disabled={isLocked}
          >
            {chaos.trafficMultiplier > 1 ? `${chaos.trafficMultiplier}x Burst ON` : "2x Flash Spike"}
          </button>
          <button
            type="button"
            className={styles.btn}
            data-active={chaos.cacheStampede}
            onClick={() => setChaos((c) => ({ ...c, cacheStampede: !c.cacheStampede }))}
            disabled={isLocked}
          >
            Stampede
          </button>
          <button
            type="button"
            className={styles.btn}
            data-active={chaos.dbSlowMs > 0}
            onClick={() => setChaos((c) => ({ ...c, dbSlowMs: c.dbSlowMs > 0 ? 0 : 250 }))}
            disabled={isLocked}
          >
            Slow DB
          </button>
          <button type="button" className={styles.btn} onClick={() => setRunning((r) => !r)} disabled={isLocked}>
            {running ? "Pause" : "Run"}
          </button>
          <button
            type="button"
            className={styles.btn}
            onClick={() => {
              setTraceHops(traceSingleRequest(nodes, edges, chaos, "read"));
              setTab("metrics");
            }}
            disabled={isLocked}
          >
            Trace Read
          </button>
          {scenario && (
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={handleVerifySla} disabled={isLocked}>
              Verify SLA
            </button>
          )}
          <button type="button" className={styles.btn} onClick={handleSave} disabled={isLocked}>
            Save
          </button>
          <button type="button" className={styles.btn} onClick={handleReset} disabled={isLocked}>
            Reset
          </button>
          {saveNotice && <span role="status" className={styles.pill}>{saveNotice}</span>}
        </div>
      </div>

      <div className={styles.body}>
        <aside className={styles.palette} aria-label="Architecture components">
          {(Object.keys(categoryLabels) as NodeCategory[]).map((cat) => (
            <div key={cat}>
              <div className={styles.catTitle}>{categoryLabels[cat]}</div>
              <div className={styles.catGrid}>
                {componentCatalog
                  .filter((spec) => spec.category === cat)
                  .map((spec) => (
                    <button
                      key={spec.kind}
                      type="button"
                      className={styles.paletteItem}
                      draggable={!isLocked}
                      disabled={isLocked}
                      title={spec.description}
                      onDragStart={(e) => e.dataTransfer.setData("application/sim-kind", spec.kind)}
                      onClick={() => addComponent(spec.kind)}
                    >
                      <span>{spec.title}</span>
                      <span className={styles.paletteCost}>${spec.costPerReplicaUsd}</span>
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </aside>

        <section className={styles.canvasArea} aria-label="2D architecture canvas">
          <div
            ref={viewportRef}
            className={styles.canvasViewport}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const kind = e.dataTransfer.getData("application/sim-kind") as ComponentKind;
              if (!kind || !specByKind[kind]) return;
              const { x, y } = canvasCoords(e.clientX, e.clientY);
              addComponent(kind, x - NODE_W / 2, y - NODE_H / 2);
            }}
            onPointerDown={(e) => {
              if (e.target !== viewportRef.current) return;
              setSelectedNodeId(null);
              setSelectedEdgeId(null);
              setConnectFromId(null);
              setDrag({ kind: "pan", startX: e.clientX, startY: e.clientY, origPanX: pan.x, origPanY: pan.y });
            }}
            onPointerMove={(e) => {
              if (!drag) return;
              if (drag.kind === "pan") {
                setPan({ x: drag.origPanX + (e.clientX - drag.startX), y: drag.origPanY + (e.clientY - drag.startY) });
              } else if (drag.kind === "node") {
                const dx = (e.clientX - drag.startX) / zoom;
                const dy = (e.clientY - drag.startY) / zoom;
                updateNode(drag.id, { x: snap(drag.origX + dx), y: snap(drag.origY + dy) });
              } else if (drag.kind === "wire") {
                const pt = canvasCoords(e.clientX, e.clientY);
                setDrag({ kind: "wire", fromId: drag.fromId, x: pt.x, y: pt.y });
              }
            }}
            onPointerUp={() => setDrag(null)}
          >
            <div className={styles.stageLayer} style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
              <svg className={styles.edgeSvg} aria-hidden="true">
                <defs>
                  <marker id="sim-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 8 5 L 0 9 z" fill="currentColor" />
                  </marker>
                </defs>
                {edges.map((edge) => {
                  const a = nodes.find((n) => n.id === edge.from);
                  const b = nodes.find((n) => n.id === edge.to);
                  if (!a || !b) return null;
                  const x1 = a.x + NODE_W;
                  const y1 = a.y + NODE_H / 2;
                  const x2 = b.x;
                  const y2 = b.y + NODE_H / 2;
                  const flow = tick.edgeFlows[edge.id];
                  return (
                    <g key={edge.id}>
                      <path
                        d={bezier(x1, y1, x2, y2)}
                        className={styles.edgePath}
                        data-active={flow?.active}
                        data-saturated={flow?.saturated}
                        data-selected={selectedEdgeId === edge.id}
                        markerEnd="url(#sim-arrow)"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setSelectedEdgeId(edge.id);
                          setSelectedNodeId(null);
                          setTab("inspect");
                        }}
                      />
                      {flow && flow.rps > 0 && (
                        <text x={(x1 + x2) / 2 - 18} y={(y1 + y2) / 2 - 6} className={styles.edgeLabel}>
                          {flow.rps >= 1000 ? `${(flow.rps / 1000).toFixed(1)}k` : Math.round(flow.rps)}
                          {edge.route && edge.route !== "all" ? ` (${edge.route[0].toUpperCase()})` : ""}
                        </text>
                      )}
                    </g>
                  );
                })}
                {drag?.kind === "wire" &&
                  (() => {
                    const fromNode = nodes.find((n) => n.id === drag.fromId);
                    if (!fromNode) return null;
                    return (
                      <path
                        d={bezier(fromNode.x + NODE_W, fromNode.y + NODE_H / 2, drag.x, drag.y)}
                        className={styles.edgePath}
                        data-active="true"
                      />
                    );
                  })()}
              </svg>

              {nodes.map((node) => {
                const m = tick.nodeMetrics[node.id];
                const pct = Math.min(100, Math.round((m?.utilization ?? 0) * 100));
                return (
                  <div
                    key={node.id}
                    className={styles.nodeCard}
                    style={{ left: node.x, top: node.y }}
                    data-selected={selectedNodeId === node.id}
                    data-status={m?.status}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (connectFromId && connectFromId !== node.id) {
                        addEdge(connectFromId, node.id);
                        return;
                      }
                      setSelectedNodeId(node.id);
                      setSelectedEdgeId(null);
                      setDrag({ kind: "node", id: node.id, startX: e.clientX, startY: e.clientY, origX: node.x, origY: node.y });
                    }}
                  >
                    <button
                      type="button"
                      className={styles.portIn}
                      aria-label={`Connect into ${node.label}`}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        if (drag?.kind === "wire") addEdge(drag.fromId, node.id);
                        else if (connectFromId) addEdge(connectFromId, node.id);
                        setDrag(null);
                      }}
                    />
                    <button
                      type="button"
                      className={styles.portOut}
                      aria-label={`Wire from ${node.label}`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const pt = canvasCoords(e.clientX, e.clientY);
                        setDrag({ kind: "wire", fromId: node.id, x: pt.x, y: pt.y });
                      }}
                    />
                    <div className={styles.nodeHead}>
                      <span className={styles.nodeName}>{node.label}</span>
                      <span className={styles.pill}>x{node.replicas}</span>
                    </div>
                    <div className={styles.nodeMeta}>
                      <span>{m ? (m.incomingRps >= 1000 ? `${(m.incomingRps / 1000).toFixed(1)}k` : Math.round(m.incomingRps)) : 0} rps</span>
                      <span>{m?.status === "offline" ? "DOWN" : `${m?.p99Ms ?? 0}ms`}</span>
                    </div>
                    <div className={styles.meter}>
                      <div className={styles.meterFill} data-status={m?.status} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className={styles.canvasOverlay}>
              <button type="button" className={styles.btn} onClick={() => setZoom((z) => Math.min(1.5, z + 0.1))}>
                +
              </button>
              <button type="button" className={styles.btn} onClick={() => setZoom((z) => Math.max(0.6, z - 0.1))}>
                -
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
              >
                Fit
              </button>
              {selectedNode && (
                <button
                  type="button"
                  className={styles.btn}
                  data-active={connectFromId === selectedNode.id}
                  onClick={() => setConnectFromId((cur) => (cur === selectedNode.id ? null : selectedNode.id))}
                >
                  {connectFromId === selectedNode.id ? "Click Target Node…" : `Connect from ${selectedNode.label}`}
                </button>
              )}
            </div>

            {isLocked && (
              <div className={styles.lockOverlay}>
                <div className={styles.lockCard}>
                  <h2>Free account required for this challenge</h2>
                  <p>
                    You can explore the broken architecture metrics below. Sign in with a free account to rewire nodes, inject chaos, and verify SLAs.
                  </p>
                  <Link href={signInPath(`/simulator/challenges/${scenario?.slug ?? ""}`)} className={`${styles.btn} ${styles.btnPrimary}`}>
                    Sign in to unlock challenge
                  </Link>
                </div>
              </div>
            )}
          </div>

          <div className={styles.telemetryStrip} aria-label="Live telemetry summary">
            <div className={styles.metricBox}>
              <span className={styles.metricLabel}>Served Throughput</span>
              <span className={styles.metricVal}>{Math.round(tick.totalServedRps).toLocaleString()} rps</span>
            </div>
            <div className={styles.metricBox}>
              <span className={styles.metricLabel}>Error / Drop Rate</span>
              <span className={styles.metricVal} data-bad={tick.errorRatePct > (scenario?.sla.maxErrorPct ?? 1)}>
                {tick.errorRatePct}%
              </span>
            </div>
            <div className={styles.metricBox}>
              <span className={styles.metricLabel}>Latency p50 / p99</span>
              <span className={styles.metricVal} data-bad={scenario ? tick.p99Ms > scenario.sla.maxP99Ms : tick.p99Ms > 250}>
                {Math.round(tick.p50Ms)} / {Math.round(tick.p99Ms)} ms
              </span>
            </div>
            <div className={styles.metricBox}>
              <span className={styles.metricLabel}>SPOFs / Unwired</span>
              <span className={styles.metricVal} data-bad={tick.spofNodeIds.length > 0}>
                {tick.spofNodeIds.length} / {tick.unreachableNodeIds.length}
              </span>
            </div>
            <div className={styles.metricBox}>
              <span className={styles.metricLabel}>Est. Cloud Cost</span>
              <span className={styles.metricVal} data-bad={scenario ? tick.totalMonthlyCostUsd > scenario.sla.maxCostUsd : false}>
                ${tick.totalMonthlyCostUsd}/mo
              </span>
            </div>
          </div>
        </section>

        <aside className={styles.inspector} aria-label="Inspector and telemetry">
          <div role="tablist" className={styles.inspectorTabs}>
            <button type="button" role="tab" aria-selected={tab === "inspect"} onClick={() => setTab("inspect")}>
              Inspect
            </button>
            <button type="button" role="tab" aria-selected={tab === "metrics"} onClick={() => setTab("metrics")}>
              Trace
            </button>
            <button type="button" role="tab" aria-selected={tab === "sla"} onClick={() => setTab("sla")}>
              {scenario ? "SLA Grade" : "Summary"}
            </button>
          </div>

          <div className={styles.inspectorBody}>
            {tab === "inspect" && selectedNode && (
              <>
                <div className={styles.banner}>
                  <strong>{selectedNode.label}</strong> ({specByKind[selectedNode.kind].shortName})
                  <p className={styles.metricLabel}>{specByKind[selectedNode.kind].description}</p>
                </div>
                <label className={styles.field}>
                  Node Name
                  <input value={selectedNode.label} onChange={(e) => updateNode(selectedNode.id, { label: e.target.value })} disabled={isLocked} />
                </label>
                {specByKind[selectedNode.kind].supportsReplicas && (
                  <label className={styles.field}>
                    Replicas: {selectedNode.replicas} (${specByKind[selectedNode.kind].costPerReplicaUsd * selectedNode.replicas}/mo)
                    <input
                      type="range"
                      min={1}
                      max={16}
                      value={selectedNode.replicas}
                      disabled={isLocked}
                      onChange={(e) => updateNode(selectedNode.id, { replicas: Number(e.target.value) })}
                    />
                  </label>
                )}
                {(selectedNode.kind === "cache" || selectedNode.kind === "cdn") && (
                  <label className={styles.field}>
                    Cache Hit Ratio: {Math.round(selectedNode.cacheHitRatio * 100)}%
                    <input
                      type="range"
                      min={0.1}
                      max={0.98}
                      step={0.02}
                      value={selectedNode.cacheHitRatio}
                      disabled={isLocked}
                      onChange={(e) => updateNode(selectedNode.id, { cacheHitRatio: Number(e.target.value) })}
                    />
                  </label>
                )}
                {selectedNode.kind === "rate_limiter" && (
                  <label className={styles.field}>
                    Max Allowed RPS per Replica
                    <input
                      type="number"
                      min={500}
                      max={100000}
                      step={500}
                      value={selectedNode.rateLimitRps}
                      disabled={isLocked}
                      onChange={(e) => updateNode(selectedNode.id, { rateLimitRps: Number(e.target.value) })}
                    />
                  </label>
                )}
                {selectedNode.kind === "queue" && (
                  <label className={styles.field}>
                    Max Queue Depth
                    <input
                      type="number"
                      min={1000}
                      max={200000}
                      step={1000}
                      value={selectedNode.maxQueueDepth}
                      disabled={isLocked}
                      onChange={(e) => updateNode(selectedNode.id, { maxQueueDepth: Number(e.target.value) })}
                    />
                  </label>
                )}
                {(selectedNode.kind === "api_server" || selectedNode.kind === "api_gateway") && (
                  <label className={styles.field}>
                    Retry Count on Error: {selectedNode.retryCount}
                    <input
                      type="range"
                      min={0}
                      max={5}
                      value={selectedNode.retryCount}
                      disabled={isLocked}
                      onChange={(e) => updateNode(selectedNode.id, { retryCount: Number(e.target.value) })}
                    />
                  </label>
                )}
                <div className={styles.controlsRow}>
                  <button
                    type="button"
                    className={styles.btn}
                    data-danger={!chaos.killedNodeIds.includes(selectedNode.id)}
                    onClick={() => toggleKillNode(selectedNode.id)}
                    disabled={isLocked}
                  >
                    {chaos.killedNodeIds.includes(selectedNode.id) ? "Revive Node" : "Kill Node (Chaos)"}
                  </button>
                  <button type="button" className={styles.btn} onClick={() => deleteNode(selectedNode.id)} disabled={isLocked}>
                    Remove Node
                  </button>
                </div>
              </>
            )}

            {tab === "inspect" && !selectedNode && selectedEdge && (
              <>
                <div className={styles.banner}>
                  <strong>Selected Wire</strong>
                  <p className={styles.metricLabel}>
                    {nodes.find((n) => n.id === selectedEdge.from)?.label} {"->"} {nodes.find((n) => n.id === selectedEdge.to)?.label}
                  </p>
                </div>
                <label className={styles.field}>
                  Traffic Filter
                  <select
                    value={selectedEdge.route ?? "all"}
                    disabled={isLocked}
                    onChange={(e) =>
                      setEdges((prev) =>
                        prev.map((edge) =>
                          edge.id === selectedEdge.id ? { ...edge, route: e.target.value as "all" | "reads" | "writes" } : edge,
                        ),
                      )
                    }
                  >
                    <option value="all">All Traffic (Reads & Writes)</option>
                    <option value="reads">Reads Only</option>
                    <option value="writes">Writes Only</option>
                  </select>
                </label>
                <button
                  type="button"
                  className={styles.btn}
                  data-danger="true"
                  disabled={isLocked}
                  onClick={() => {
                    setEdges((prev) => prev.filter((e) => e.id !== selectedEdge.id));
                    setSelectedEdgeId(null);
                  }}
                >
                  Delete Connection
                </button>
              </>
            )}

            {tab === "inspect" && !selectedNode && !selectedEdge && (
              <div className={styles.banner}>
                Select any node or wire on the canvas to configure replicas, caching, rate limits, or inject a node failure. Drag from the green right port to wire nodes together.
              </div>
            )}

            {tab === "metrics" && (
              <>
                {tick.bottleneckReason ? (
                  <div className={styles.banner} data-tone="bad">
                    <strong>Active Bottleneck</strong>
                    <p>{tick.bottleneckReason}</p>
                  </div>
                ) : (
                  <div className={styles.banner} data-tone="good">
                    <strong>No Overloaded Nodes</strong>
                    <p>Every reachable component is operating within healthy headroom.</p>
                  </div>
                )}

                {sparkPoints && (
                  <div className={styles.banner}>
                    <div className={styles.metricLabel}>Served Throughput History (RPS)</div>
                    <svg viewBox="0 0 240 46" style={{ width: "100%", height: 52, marginTop: 6 }}>
                      <polyline fill="none" stroke="var(--system-design)" strokeWidth="2.2" points={sparkPoints} />
                    </svg>
                  </div>
                )}

                <div className={styles.controlsRow}>
                  <button type="button" className={styles.btn} onClick={() => setTraceHops(traceSingleRequest(nodes, edges, chaos, "read"))}>
                    Trace Read Hop
                  </button>
                  <button type="button" className={styles.btn} onClick={() => setTraceHops(traceSingleRequest(nodes, edges, chaos, "write"))}>
                    Trace Write Hop
                  </button>
                </div>

                {traceHops && (
                  <ol className={styles.traceList}>
                    {traceHops.map((hop, idx) => (
                      <li key={`${hop.nodeId}-${idx}`} className={styles.traceHop}>
                        <strong>
                          {idx + 1}. {hop.label} ({hop.latencyMs}ms)
                        </strong>
                        <div className={styles.metricLabel}>
                          {hop.note} {hop.cacheOutcome ? `[${hop.cacheOutcome}]` : ""}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}

            {tab === "sla" && (
              <>
                {scenario ? (
                  <>
                    <div className={styles.banner} data-tone={evaluation ? (evaluation.passed ? "good" : "bad") : undefined}>
                      <strong>{evaluation ? (evaluation.passed ? `SLA Passed (${evaluation.score}%)` : `SLA Failed (${evaluation.score}%)`) : "Incident Diagnostic"}</strong>
                      <p>{scenario.brokenReason}</p>
                    </div>
                    <ul className={styles.slaList}>
                      {(evaluation?.checks ?? [
                        { label: "Target Throughput", actual: `${Math.round(tick.totalServedRps).toLocaleString()} rps`, target: `>= ${scenario.sla.minRps.toLocaleString()} rps`, passed: tick.totalServedRps >= scenario.sla.minRps },
                        { label: "Max p99 Latency", actual: `${Math.round(tick.p99Ms)} ms`, target: `<= ${scenario.sla.maxP99Ms} ms`, passed: tick.p99Ms > 0 && tick.p99Ms <= scenario.sla.maxP99Ms },
                        { label: "Max Error Rate", actual: `${tick.errorRatePct}%`, target: `<= ${scenario.sla.maxErrorPct}%`, passed: tick.errorRatePct <= scenario.sla.maxErrorPct },
                        { label: "Cost Cap", actual: `$${tick.totalMonthlyCostUsd}/mo`, target: `<= $${scenario.sla.maxCostUsd}/mo`, passed: tick.totalMonthlyCostUsd <= scenario.sla.maxCostUsd },
                      ]).map((c) => (
                        <li key={c.label} className={styles.slaItem}>
                          <div className={styles.nodeHead}>
                            <strong>{c.label}</strong>
                            <span>{c.passed ? "PASS" : "FAIL"}</span>
                          </div>
                          <div className={styles.metricLabel}>
                            Now: {c.actual} · Target: {c.target}
                          </div>
                        </li>
                      ))}
                    </ul>
                    <button type="button" className={styles.btn} onClick={() => setHintOpen((h) => !h)}>
                      {hintOpen ? "Hide Architect Hint" : "Show Architect Hint"}
                    </button>
                    {hintOpen && <div className={styles.banner}>{scenario.fixHint}</div>}
                  </>
                ) : (
                  <>
                    <label className={styles.field}>
                      Design Name
                      <input value={designTitle} onChange={(e) => setDesignTitle(e.target.value)} />
                    </label>
                    <div className={styles.banner}>
                      <strong>Traffic Profile</strong>
                      <p>
                        Incoming {Math.round(tick.totalIncomingRps).toLocaleString()} RPS · {chaos.readSharePct}% Reads / {100 - chaos.readSharePct}% Writes
                      </p>
                      <label className={styles.field}>
                        Read Share ({chaos.readSharePct}%)
                        <input
                          type="range"
                          min={10}
                          max={95}
                          value={chaos.readSharePct}
                          onChange={(e) => setChaos((c) => ({ ...c, readSharePct: Number(e.target.value) }))}
                        />
                      </label>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
