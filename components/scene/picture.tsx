import { drawOrder, frameScene, restPose, shapes, viewBox, type Entity, type Poses, type Scene } from "@/lib/scene";
import styles from "./stage.module.css";

function EntityShape({ entity, poses }: { entity: Entity; poses: Poses }) {
  const attributes = shapes(entity, restPose(entity), poses);
  switch (entity.kind) {
    case "block":
      return (
        <g data-id={entity.id} data-tone={entity.tone ?? "base"} data-piece={entity.piece} className={styles.block}>
          <polygon className={styles.left} {...attributes[0]} />
          <polygon className={styles.right} {...attributes[1]} />
          <polygon className={styles.top} {...attributes[2]} />
          <text {...attributes[3]} data-long={(entity.text?.length ?? 0) > 2 || undefined}>
            {entity.text}
          </text>
          {entity.piece && (
            <>
              <path className={styles.dark} {...attributes[4]} />
              <path className={styles.lit} {...attributes[5]} />
            </>
          )}
        </g>
      );
    case "wire":
      return (
        <g data-id={entity.id} data-flow={entity.flow ?? 0} className={styles.wire}>
          <polyline {...attributes[0]} />
          <polyline className={styles.dots} {...attributes[1]} />
        </g>
      );
    case "platform":
      return (
        <g data-id={entity.id} className={styles.platform}>
          <polygon {...attributes[0]} />
        </g>
      );
    case "arrow":
      return (
        <g data-id={entity.id} data-tone={entity.tone} className={styles.arrow}>
          <polygon {...attributes[0]} />
        </g>
      );
    case "pointer":
      return (
        <g data-id={entity.id} className={styles.words}>
          <path d="M0 -28 L-9 -44 H9 Z" {...attributes[0]} />
          <text y="-52" {...attributes[1]}>
            {entity.text}
          </text>
        </g>
      );
    case "label":
      return (
        <g data-id={entity.id} className={styles.words}>
          <text {...attributes[0]}>{entity.text}</text>
        </g>
      );
  }
}

/** Everything in a scene at rest, in drawing order. */
export function Layers({ entities }: { entities: Entity[] }) {
  const poses = new Map(entities.map((e) => [e.id, restPose(e)]));
  const byId = new Map(entities.map((e) => [e.id, e]));
  const draw = (entity: Entity) => <EntityShape key={entity.id} entity={entity} poses={poses} />;
  const blocks = drawOrder(entities.filter((e) => e.kind === "block").map((e) => e.id), poses);
  return (
    <>
      <g>{entities.filter((e) => e.kind === "platform").map(draw)}</g>
      <g>{entities.filter((e) => e.kind === "arrow" || e.kind === "wire").map(draw)}</g>
      <g data-layer="blocks">{blocks.map((id) => draw(byId.get(id)!))}</g>
      <g>{entities.filter((e) => e.kind === "label" || e.kind === "pointer").map(draw)}</g>
    </>
  );
}

/** A still, decorative scene. Needs no JavaScript in the browser. */
export function Picture({ scene }: { scene: Scene }) {
  return (
    <svg className={styles.stage} viewBox={viewBox(frameScene(scene))} aria-hidden="true">
      <Layers entities={scene.entities} />
    </svg>
  );
}
