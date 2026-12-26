import type { Block, ElectronicPart, Facing, Scene } from "@/lib/scene";
import styles from "./schematic.module.css";

const UNIT = 46;
const angles: Record<Facing, number> = { x: 0, y: 90, "-x": 180, "-y": 270 };

/** Symbols drawn lying down, with the current going from left to right, 64 wide. */
const symbols: Record<ElectronicPart, (block: Block) => React.ReactNode> = {
  // The long line is plus. It is on the side the battery faces.
  battery: () => <path d="M-32 0H-6 M-6 -10V10 M6 -20V20 M6 0H32" />,
  resistor: () => <path d="M-32 0H-24L-20 -10L-12 10L-4 -10L4 10L12 -10L20 10L24 0H32" />,
  led: ({ glow }) => (
    <>
      <path d="M-32 0H-12 M12 0H32 M12 -14V14" />
      <path className={glow ? styles.lit : undefined} d="M-12 -14V14L12 0Z" />
      <path d="M0 -18L8 -28 M8 -28L2 -26 M8 -28V-21 M12 -16L20 -26 M20 -26L14 -24 M20 -26V-19" />
    </>
  ),
  lamp: ({ glow }) => (
    <>
      <path d="M-32 0H-16 M16 0H32" />
      <circle className={glow ? styles.lit : undefined} r="16" />
      <path d="M-11 -11L11 11 M-11 11L11 -11" />
    </>
  ),
  switch: ({ glow }) => (
    <>
      <path d={glow ? "M-32 0H32" : "M-32 0H-20L16 -20 M20 0H32"} />
      <circle className={styles.dot} cx="-20" r="4" />
      <circle className={styles.dot} cx="20" r="4" />
    </>
  ),
  capacitor: () => <path d="M-32 0H-6 M-6 -18V18 M6 -18V18 M6 0H32" />,
  chip: () => <path d="M-32 0H-14 M14 0H32 M-14 -13H14V13H-14Z M-14 -5V5" />,
  // Current goes in at the collector on the left and out at the emitter. The base comes from below.
  transistor: () => (
    <>
      <circle r="24" />
      <path d="M-32 0H-24L-10 6 M-16 8H16 M10 6L24 0H32 M24 0L15 -1 M24 0L18 8 M0 8V32" />
    </>
  ),
};

/** The same circuit as a diagram: the scene seen from straight above, with a symbol for each part. */
export function Schematic({ scene, description }: { scene: Scene; description: string }) {
  const wires = scene.entities.filter((e) => e.kind === "wire");
  const parts = scene.entities.filter((e) => e.kind === "block");
  const text = (id: string) => scene.entities.find((e) => e.kind === "label" && e.id === `${id}-name`);
  // A wire that ends at a point is one way out of it, and one that turns there is two.
  const ends = wires.flatMap(({ points }) => [...points, ...points.slice(1, -1)]).map(([x, y]) => `${x} ${y}`);
  const joints = [...new Set(ends)].filter((end) => ends.filter((other) => other === end).length > 2);
  const xs = [...wires.flatMap(({ points }) => points.map((p) => p[0])), ...parts.map((p) => p.at[0])];
  const ys = [...wires.flatMap(({ points }) => points.map((p) => p[1])), ...parts.map((p) => p.at[1])];
  const [x, y] = [Math.min(...xs) * UNIT - 90, Math.min(...ys) * UNIT - 50];
  const size = [Math.max(...xs) * UNIT + 130 - x, Math.max(...ys) * UNIT + 70 - y];

  return (
    <svg className={styles.schematic} viewBox={[x, y, ...size].join(" ")} role="img" aria-label={`Schematic. ${description}`}>
      {wires.map(({ id, points }) => (
        <polyline key={id} points={points.map(([x, y]) => `${x * UNIT},${y * UNIT}`).join(" ")} />
      ))}
      {joints.map((end) => {
        const [cx, cy] = end.split(" ").map((n) => Number(n) * UNIT);
        return <circle key={end} className={styles.dot} cx={cx} cy={cy} r="5" />;
      })}
      {parts.map((block) => {
        const { id, piece, facing = "x", at, size = [1, 1, 1] } = block;
        if (!piece || !(piece in symbols)) return null;
        const [cx, cy] = [(at[0] + size[0] / 2) * UNIT, (at[1] + size[1] / 2) * UNIT];
        const label = text(id);
        const isFlat = facing.endsWith("x");
        const words = label?.kind === "label" ? label.text : block.text;
        return (
          <g key={id} className={styles.part} transform={`translate(${cx} ${cy})`}>
            <g transform={`rotate(${angles[facing]})`}>
              <rect x="-32" y="-10" width="64" height="20" />
              {symbols[piece as ElectronicPart](block)}
            </g>
            <text x={isFlat ? 0 : 34} y={isFlat ? 42 : 6} textAnchor={isFlat ? "middle" : "start"}>
              {words}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
