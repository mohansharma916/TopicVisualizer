import { specByKind } from "@/lib/simulator/catalog";
import type { SimEdge, SimNode, SimTickResult } from "@/lib/simulator/types";
import styles from "./mini-graph.module.css";

type Props = {
  nodes: SimNode[];
  edges: SimEdge[];
  tick: SimTickResult;
};

/** Compact SVG topology preview showing node health and live saturated paths on challenge and blueprint cards. */
export function MiniGraph({ nodes, edges, tick }: Props) {
  if (nodes.length === 0) return null;
  const minX = Math.min(...nodes.map((n) => n.x));
  const maxX = Math.max(...nodes.map((n) => n.x + 150));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxY = Math.max(...nodes.map((n) => n.y + 70));
  const spanX = Math.max(260, maxX - minX);
  const spanY = Math.max(140, maxY - minY);

  const pos = (n: SimNode) => ({
    x: 18 + ((n.x - minX) / spanX) * 234,
    y: 16 + ((n.y - minY) / spanY) * 66,
  });

  return (
    <div className={styles.wrap} aria-hidden="true">
      <svg viewBox="0 0 320 112" className={styles.svg}>
        {edges.map((e) => {
          const fromNode = nodes.find((n) => n.id === e.from);
          const toNode = nodes.find((n) => n.id === e.to);
          if (!fromNode || !toNode) return null;
          const a = pos(fromNode);
          const b = pos(toNode);
          const x1 = a.x + 58;
          const y1 = a.y + 13;
          const x2 = b.x;
          const y2 = b.y + 13;
          const flow = tick.edgeFlows[e.id];
          const mid = (x1 + x2) / 2;
          return (
            <path
              key={e.id}
              d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
              className={styles.edge}
              data-active={flow?.active}
              data-hot={flow?.saturated}
            />
          );
        })}

        {nodes.map((n) => {
          const { x, y } = pos(n);
          const m = tick.nodeMetrics[n.id];
          const label = specByKind[n.kind].shortName;
          return (
            <g key={n.id} transform={`translate(${x}, ${y})`}>
              <rect width="58" height="26" rx="6" className={styles.nodeBox} data-status={m?.status} />
              <text x="29" y="16" textAnchor="middle" className={styles.nodeLbl}>
                {n.replicas > 1 ? `${label} x${n.replicas}` : label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
