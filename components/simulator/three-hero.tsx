"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
import { createNode } from "@/lib/simulator/catalog";
import { runSimulation } from "@/lib/simulator/engine";
import type { ChaosConfig, ComponentKind, SimEdge, SimNode } from "@/lib/simulator/types";
import styles from "./three-hero.module.css";

type StagePreset = {
  id: string;
  label: string;
  blueprintHref: string;
  nodes: SimNode[];
  edges: SimEdge[];
  baseRps: number;
  readSharePct: number;
};

const presets: StagePreset[] = [
  {
    id: "monolith",
    label: "Broken Monolith",
    blueprintHref: "/simulator/sandbox?blueprint=broken-no-cache-monolith",
    baseRps: 14000,
    readSharePct: 90,
    nodes: [
      createNode("client", "c1", 20, 80, { label: "Clients" }),
      createNode("api_server", "api1", 190, 80, { label: "API Rack (x1)", replicas: 1 }),
      createNode("sql_primary", "db1", 360, 80, { label: "SQL Primary", replicas: 1 }),
    ],
    edges: [
      { id: "e1", from: "c1", to: "api1" },
      { id: "e2", from: "api1", to: "db1" },
    ],
  },
  {
    id: "cached",
    label: "ALB + Redis Cache",
    blueprintHref: "/simulator/challenges/startup-monolith-melting",
    baseRps: 14000,
    readSharePct: 90,
    nodes: [
      createNode("client", "c1", 10, 80, { label: "Clients" }),
      createNode("load_balancer", "lb1", 120, 80, { label: "ALB (x2)", replicas: 2 }),
      createNode("api_server", "api1", 240, 80, { label: "API Pool (x6)", replicas: 6 }),
      createNode("cache", "rds1", 360, 20, { label: "Redis Cache", replicas: 2, cacheHitRatio: 0.9 }),
      createNode("sql_primary", "db1", 360, 140, { label: "SQL Primary", replicas: 1 }),
    ],
    edges: [
      { id: "e1", from: "c1", to: "lb1" },
      { id: "e2", from: "lb1", to: "api1" },
      { id: "e3", from: "api1", to: "rds1", route: "reads" },
      { id: "e4", from: "rds1", to: "db1", route: "reads" },
      { id: "e5", from: "api1", to: "db1", route: "writes" },
    ],
  },
  {
    id: "flash",
    label: "28K Flash Scale",
    blueprintHref: "/simulator/sandbox?blueprint=ref-ecommerce-hybrid",
    baseRps: 28000,
    readSharePct: 85,
    nodes: [
      createNode("client", "c1", 10, 80, { label: "Flash Sale" }),
      createNode("cdn", "cdn1", 115, 20, { label: "Edge CDN", replicas: 2, cacheHitRatio: 0.72 }),
      createNode("load_balancer", "lb1", 115, 140, { label: "ALB (x2)", replicas: 2 }),
      createNode("api_server", "api1", 235, 80, { label: "API Pool (x6)", replicas: 6 }),
      createNode("cache", "rds1", 355, 20, { label: "Redis (x2)", replicas: 2, cacheHitRatio: 0.88 }),
      createNode("queue", "q1", 355, 140, { label: "Order Queue", replicas: 2 }),
      createNode("read_replica", "rr1", 470, 20, { label: "Replica (x2)", replicas: 2 }),
      createNode("sql_primary", "db1", 470, 140, { label: "SQL (x2)", replicas: 2 }),
    ],
    edges: [
      { id: "e1", from: "c1", to: "cdn1", route: "reads" },
      { id: "e2", from: "c1", to: "lb1", route: "writes" },
      { id: "e3", from: "cdn1", to: "lb1" },
      { id: "e4", from: "lb1", to: "api1" },
      { id: "e5", from: "api1", to: "rds1", route: "reads" },
      { id: "e6", from: "rds1", to: "rr1", route: "reads" },
      { id: "e7", from: "api1", to: "q1", route: "writes" },
      { id: "e8", from: "q1", to: "db1" },
    ],
  },
];

const STATUS_COLOR = {
  healthy: 0x10b981,
  warning: 0xf59e0b,
  critical: 0xef4444,
  offline: 0x64748b,
  idle: 0x38bdf8,
} as const;

function heightForKind(kind: ComponentKind, replicas: number): number {
  const base = kind === "sql_primary" || kind === "read_replica" ? 1.55 : kind === "api_server" ? 1.35 : kind === "cache" ? 0.95 : 1.05;
  return base + Math.min(0.65, (replicas - 1) * 0.12);
}

/** Real-time WebGL Three.js 3D server topology stage reacting to traffic, faults, and Raycaster selection. */
export function ThreeSimulatorHero() {
  const [presetIdx, setPresetIdx] = useState(0);
  const [rps, setRps] = useState(presets[0].baseRps);
  const [stampede, setStampede] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>("db1");
  const [webglFailed, setWebglFailed] = useState(false);

  const preset = presets[presetIdx];
  const chaos = useMemo<ChaosConfig>(
    () => ({
      incomingRps: rps,
      readSharePct: preset.readSharePct,
      trafficMultiplier: 1,
      killedNodeIds: [],
      cacheStampede: stampede,
      dbSlowMs: 0,
      hotKeySkew: false,
    }),
    [rps, preset.readSharePct, stampede],
  );
  const tick = useMemo(() => runSimulation(preset.nodes, preset.edges, chaos), [preset.nodes, preset.edges, chaos]);
  const isHealthy = tick.errorRatePct <= 1 && tick.p99Ms <= 200;

  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ preset, tick, selectedId });
  useEffect(() => {
    stateRef.current = { preset, tick, selectedId };
  }, [preset, tick, selectedId]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let cancelled = false;
    let renderer: THREE.WebGLRenderer | undefined;
    let cleanup = () => {};

    (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } = await import("three/addons/controls/OrbitControls.js");
        if (cancelled || !hostRef.current) return;

        const w = Math.max(320, container.clientWidth);
        const h = Math.max(280, container.clientHeight);
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(w, h);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;

        container.innerHTML = "";
        container.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
        camera.position.set(0, 7.6, 10.6);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.enableZoom = false; // Keep page scroll smooth.
        controls.maxPolarAngle = Math.PI * 0.44;
        controls.minPolarAngle = Math.PI * 0.18;
        controls.target.set(0, 0.4, 0);

        const amb = new THREE.AmbientLight(0xdbeafe, 0.7);
        const key = new THREE.DirectionalLight(0xffffff, 2.2);
        key.position.set(6, 10, 6);
        key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024);
        const rim = new THREE.DirectionalLight(0x38bdf8, 1.1);
        rim.position.set(-7, 5, -6);
        scene.add(amb, key, rim);

        // Engineering blueprint deck floor.
        const deckGeo = new THREE.BoxGeometry(11.6, 0.18, 6.2);
        const deckMat = new THREE.MeshStandardMaterial({ color: 0x111d33, roughness: 0.75, metalness: 0.25 });
        const deck = new THREE.Mesh(deckGeo, deckMat);
        deck.position.y = -0.1;
        deck.receiveShadow = true;
        const grid = new THREE.GridHelper(11, 22, 0x26416b, 0x182b4b);
        grid.position.y = 0.01;
        scene.add(deck, grid);

        const topologyGroup = new THREE.Group();
        scene.add(topologyGroup);

        let pickTargets: THREE.Mesh[] = [];
        let edgeCurves: { curve: THREE.CatmullRomCurve3; saturated: boolean; active: boolean }[] = [];
        let builtPresetId = "";

        const packetGeo = new THREE.SphereGeometry(0.11, 10, 10);
        const packetMat = new THREE.MeshBasicMaterial();
        const MAX_PACKETS = 48;
        const packets = new THREE.InstancedMesh(packetGeo, packetMat, MAX_PACKETS);
        packets.frustumCulled = false;
        topologyGroup.add(packets);

        const boxGeo = new THREE.BoxGeometry(0.95, 1, 0.95);
        const cylGeo = new THREE.CylinderGeometry(0.48, 0.52, 1, 24);
        const ringGeo = new THREE.TorusGeometry(0.62, 0.04, 10, 28);
        ringGeo.rotateX(Math.PI / 2);

        const nodeVisuals = new Map<string, { body: THREE.Mesh; ring: THREE.Mesh; baseH: number }>();
        const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];

        const makeLabelSprite = (text: string) => {
          const canvas = document.createElement("canvas");
          canvas.width = 256;
          canvas.height = 64;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = "rgba(9, 17, 31, 0.88)";
            ctx.beginPath();
            ctx.roundRect(8, 8, 240, 48, 12);
            ctx.fill();
            ctx.strokeStyle = "rgba(148, 184, 209, 0.45)";
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.fillStyle = "#f0f6fc";
            ctx.font = "700 22px system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(text, 128, 33);
          }
          const tex = new THREE.CanvasTexture(canvas);
          tex.colorSpace = THREE.SRGBColorSpace;
          const sMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
          disposables.push(tex, sMat);
          const sprite = new THREE.Sprite(sMat);
          sprite.scale.set(1.6, 0.4, 1);
          sprite.renderOrder = 2;
          return sprite;
        };

        const clearSceneChildren = () => {
          for (const d of disposables) d.dispose();
          disposables.length = 0;
          nodeVisuals.clear();
          pickTargets = [];
          edgeCurves = [];
          while (topologyGroup.children.length > 1) {
            const child = topologyGroup.children[topologyGroup.children.length - 1];
            if (child !== packets) topologyGroup.remove(child);
          }
        };

        const mapPos = (n: SimNode, all: SimNode[]) => {
          const minX = Math.min(...all.map((p) => p.x));
          const maxX = Math.max(...all.map((p) => p.x), minX + 1);
          const minY = Math.min(...all.map((p) => p.y));
          const maxY = Math.max(...all.map((p) => p.y), minY + 1);
          const nx = ((n.x - minX) / (maxX - minX) - 0.5) * 8.2;
          const nz = ((n.y - minY) / (maxY - minY) - 0.5) * 3.4;
          return new THREE.Vector3(nx, 0, nz);
        };

        const buildTopology = (currPreset: StagePreset) => {
          clearSceneChildren();
          builtPresetId = currPreset.id;
          const positions = new Map<string, THREE.Vector3>();

          for (const n of currPreset.nodes) {
            const p = mapPos(n, currPreset.nodes);
            positions.set(n.id, p);
            const isRound = n.kind === "sql_primary" || n.kind === "read_replica" || n.kind === "cache";
            const hScale = heightForKind(n.kind, n.replicas);
            const mat = new THREE.MeshStandardMaterial({
              color: 0x22385e,
              roughness: 0.35,
              metalness: 0.45,
              emissive: 0x0b162a,
              emissiveIntensity: 0.5,
            });
            disposables.push(mat);

            const body = new THREE.Mesh(isRound ? cylGeo : boxGeo, mat);
            body.scale.set(1, hScale, 1);
            body.position.set(p.x, hScale / 2, p.z);
            body.castShadow = true;
            body.receiveShadow = true;
            body.userData.nodeId = n.id;

            const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
            disposables.push(ringMat);
            const ring = new THREE.Mesh(ringGeo, ringMat);
            ring.position.set(p.x, 0.04, p.z);

            const sprite = makeLabelSprite(n.label);
            sprite.position.set(p.x, hScale + 0.55, p.z);

            topologyGroup.add(body, ring, sprite);
            pickTargets.push(body);
            nodeVisuals.set(n.id, { body, ring, baseH: hScale });
          }

          for (const e of currPreset.edges) {
            const fromP = positions.get(e.from);
            const toP = positions.get(e.to);
            if (!fromP || !toP) continue;
            const mid = fromP.clone().lerp(toP, 0.5);
            mid.y += 0.55;
            const curve = new THREE.CatmullRomCurve3([
              new THREE.Vector3(fromP.x, 0.45, fromP.z),
              mid,
              new THREE.Vector3(toP.x, 0.45, toP.z),
            ]);
            const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.035, 8, false);
            const tubeMat = new THREE.MeshBasicMaterial({ color: 0x334d79, transparent: true, opacity: 0.72 });
            disposables.push(tubeGeo, tubeMat);
            const tube = new THREE.Mesh(tubeGeo, tubeMat);
            tube.userData.edgeId = e.id;
            topologyGroup.add(tube);
            edgeCurves.push({ curve, active: true, saturated: false });
          }
        };

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        const setPointer = (ev: PointerEvent) => {
          const rect = renderer!.domElement.getBoundingClientRect();
          pointer.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
        };

        const onPointerDown = (ev: PointerEvent) => {
          setPointer(ev);
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(pickTargets, false);
          if (hits.length > 0) {
            const id = hits[0].object.userData.nodeId as string | undefined;
            if (id) setSelectedId(id);
          }
        };
        renderer.domElement.addEventListener("pointerdown", onPointerDown);

        const ro = new ResizeObserver(() => {
          if (!renderer || !container) return;
          const nw = Math.max(320, container.clientWidth);
          const nh = Math.max(280, container.clientHeight);
          camera.aspect = nw / nh;
          camera.updateProjectionMatrix();
          renderer.setSize(nw, nh);
        });
        ro.observe(container);

        const timer = new THREE.Timer();
        timer.connect(document);
        const dummy = new THREE.Object3D();
        const tmpColor = new THREE.Color();
        let elapsed = 0;

        renderer.setAnimationLoop(() => {
          timer.update();
          const dt = Math.min(0.05, timer.getDelta());
          elapsed += dt;

          const { preset: currPreset, tick: currTick, selectedId: currSel } = stateRef.current;
          if (builtPresetId !== currPreset.id) buildTopology(currPreset);

          // Update server materials & status rings live.
          currPreset.nodes.forEach((n, idx) => {
            const vis = nodeVisuals.get(n.id);
            if (!vis) return;
            const m = currTick.nodeMetrics[n.id];
            const status = m?.status ?? "healthy";
            const hex = STATUS_COLOR[status];
            const mat = vis.body.material as THREE.MeshStandardMaterial;
            const rMat = vis.ring.material as THREE.MeshBasicMaterial;
            mat.emissive.setHex(hex);
            mat.emissiveIntensity = status === "critical" ? 0.45 + 0.25 * Math.sin(elapsed * 7 + idx) : n.id === currSel ? 0.42 : 0.16;
            rMat.color.setHex(n.id === currSel ? 0xffffff : hex);
            const ringPulse = n.id === currSel ? 1.15 : status === "critical" ? 1 + 0.08 * Math.sin(elapsed * 6) : 1;
            vis.ring.scale.setScalar(ringPulse);
            vis.body.position.y = vis.baseH / 2 + (status === "critical" ? Math.sin(elapsed * 18 + idx) * 0.03 : 0);
          });

          // Animate 3D instanced packet spheres across wired fiber paths.
          const curveCount = Math.max(1, edgeCurves.length);
          for (let i = 0; i < MAX_PACKETS; i++) {
            const curveEntry = edgeCurves[i % curveCount];
            const edgeObj = currPreset.edges[i % curveCount];
            const flow = edgeObj ? currTick.edgeFlows[edgeObj.id] : undefined;
            if (!curveEntry || !flow?.active) {
              dummy.scale.setScalar(0);
              dummy.updateMatrix();
              packets.setMatrixAt(i, dummy.matrix);
              continue;
            }
            const t = ((elapsed * (flow.saturated ? 0.55 : 0.85) + i / MAX_PACKETS) % 1 + 1) % 1;
            const pt = curveEntry.curve.getPointAt(t);
            dummy.position.copy(pt);
            dummy.scale.setScalar(flow.saturated ? 1.25 : 0.9);
            dummy.updateMatrix();
            packets.setMatrixAt(i, dummy.matrix);
            tmpColor.setHex(flow.saturated ? 0xef4444 : 0x38bdf8);
            packets.setColorAt(i, tmpColor);
          }
          packets.instanceMatrix.needsUpdate = true;
          if (packets.instanceColor) packets.instanceColor.needsUpdate = true;

          controls.update();
          renderer!.render(scene, camera);
        });

        cleanup = () => {
          ro.disconnect();
          renderer?.domElement.removeEventListener("pointerdown", onPointerDown);
          timer.dispose();
          controls.dispose();
          clearSceneChildren();
          deckGeo.dispose();
          deckMat.dispose();
          packetGeo.dispose();
          packetMat.dispose();
          boxGeo.dispose();
          cylGeo.dispose();
          ringGeo.dispose();
          renderer?.setAnimationLoop(null);
          renderer?.dispose();
        };
      } catch {
        if (!cancelled) setWebglFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);

  const inspectedNode = preset.nodes.find((n) => n.id === selectedId) ?? preset.nodes[preset.nodes.length - 1];
  const inspectedMetric = inspectedNode ? tick.nodeMetrics[inspectedNode.id] : undefined;

  return (
    <div className={styles.stageShell}>
      <div className={styles.topBar}>
        <div className={styles.presetGroup} role="tablist" aria-label="Architecture topology presets">
          {presets.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={idx === presetIdx}
              data-active={idx === presetIdx}
              className={styles.presetBtn}
              onClick={() => {
                setPresetIdx(idx);
                setRps(p.baseRps);
                setStampede(false);
                setSelectedId(p.nodes[p.nodes.length - 1].id);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className={styles.controls}>
          <label className={styles.rpsControl}>
            <span>{(rps / 1000).toFixed(0)}k rps</span>
            <input type="range" min={4000} max={40000} step={2000} value={rps} onChange={(e) => setRps(Number(e.target.value))} />
          </label>
          <button type="button" className={styles.chaosBtn} data-active={stampede} onClick={() => setStampede((s) => !s)}>
            {stampede ? "Stampede Active" : "Trigger Stampede"}
          </button>
        </div>
      </div>

      <div className={styles.canvasBox}>
        {webglFailed ? (
          <div style={{ display: "grid", placeItems: "center", height: "100%", padding: 24, textAlign: "center" }}>
            <p>3D preview unavailable in this browser context. Launch the 2D drag-and-drop canvas below to edit topologies.</p>
          </div>
        ) : (
          <div ref={hostRef} className={styles.canvasHost} />
        )}

        <div className={styles.overlayTopRight}>
          <span className={styles.healthBadge} data-ok={isHealthy}>
            {isHealthy ? "SLA HEALTHY" : `${tick.errorRatePct}% DROPS`}
          </span>
        </div>

        {inspectedNode && inspectedMetric && (
          <div className={styles.inspectorCard}>
            <span className={styles.inspectorTitle}>
              {inspectedNode.label} · {inspectedMetric.status.toUpperCase()}
            </span>
            <span className={styles.inspectorStat}>
              Load: {Math.round(inspectedMetric.utilization * 100)}% ({Math.round(inspectedMetric.incomingRps).toLocaleString()} rps)
            </span>
            <span className={styles.inspectorStat}>
              Node p99: {Math.round(inspectedMetric.p99Ms)} ms · Cost: ${inspectedMetric.monthlyCostUsd}/mo
            </span>
          </div>
        )}

        <span className={styles.hintDrag}>Drag to orbit 3D cluster · Click any server</span>
      </div>

      <div className={styles.hud}>
        <div className={styles.hudCell}>
          <span className={styles.hudLabel}>Served throughput</span>
          <span className={styles.hudVal}>{Math.round(tick.totalServedRps).toLocaleString()} rps</span>
        </div>
        <div className={styles.hudCell}>
          <span className={styles.hudLabel}>Error rate</span>
          <span className={styles.hudVal} data-bad={tick.errorRatePct > 1}>
            {tick.errorRatePct}%
          </span>
        </div>
        <div className={styles.hudCell}>
          <span className={styles.hudLabel}>End-to-end p99</span>
          <span className={styles.hudVal} data-bad={tick.p99Ms > 200}>
            {Math.round(tick.p99Ms)} ms
          </span>
        </div>
        <div className={styles.hudCell}>
          <span className={styles.hudLabel}>Est. infra cost</span>
          <span className={styles.hudVal}>${tick.totalMonthlyCostUsd}/mo</span>
        </div>
        <div className={styles.hudAction}>
          <Link href={preset.blueprintHref} className={styles.launchBtn}>
            Edit in 2D Canvas
          </Link>
        </div>
      </div>
    </div>
  );
}
