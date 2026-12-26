import { drawOrder, frameScene, METER, restPose, shadow, shapes, viewBox, type Entity, type Poses, type Scene } from "@/lib/scene";
import styles from "./stage.module.css";

function EntityShape({ entity, poses, isPicked }: { entity: Entity; poses: Poses; isPicked?: boolean }) {
  const attributes = shapes(entity, restPose(entity), poses);
  switch (entity.kind) {
    case "block":
      return (
        <g data-id={entity.id} data-tone={entity.tone ?? "base"} data-piece={entity.piece} data-picked={isPicked || undefined} className={styles.block}>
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
              {attributes[6] && <circle r="78" fill="url(#glow)" pointerEvents="none" {...attributes[6]} />}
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
        <g data-id={entity.id} data-tone={entity.tone} data-flow={entity.flow} className={styles.arrow}>
          <polygon {...attributes[0]} />
          {entity.flow !== undefined && <polyline className={`${styles.dots} ${styles.traffic}`} {...attributes[1]} />}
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
    case "meter":
      return (
        <g data-id={entity.id} data-level={entity.value > 0.9 ? "high" : entity.value > 0.7 ? "raised" : "low"} className={styles.meter}>
          <rect x="-48" y="-14" width="96" height="28" rx="14" {...attributes[0]} />
          <rect className={styles.track} x="-38" y="-4" width={METER} height="8" rx="4" {...attributes[1]} />
          <rect className={styles.level} x="-38" y="-4" height="8" rx="4" {...attributes[2]} />
          <text x="22" y="6" {...attributes[3]}>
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
export function Layers({ entities, picked }: { entities: Entity[]; picked?: string | null }) {
  const poses = new Map(entities.map((e) => [e.id, restPose(e)]));
  const byId = new Map(entities.map((e) => [e.id, e]));
  const draw = (entity: Entity) => (
    <EntityShape key={entity.id} entity={entity} poses={poses} isPicked={Boolean(picked) && entity.kind === "block" && entity.piece === picked} />
  );
  const solid = entities.filter((e) => e.kind === "block");
  const blocks = drawOrder(solid.map((e) => e.id), poses);
  return (
    <>
      <g>{entities.filter((e) => e.kind === "platform").map(draw)}</g>
      <g className={styles.shadows}>
        {solid.map(({ id, round }) => (
          <polygon key={id} data-shadow={id} points={shadow(poses.get(id)!, round)} />
        ))}
      </g>
      <g>{entities.filter((e) => e.kind === "arrow" || e.kind === "wire").map(draw)}</g>
      <g data-layer="blocks">{blocks.map((id) => draw(byId.get(id)!))}</g>
      <g>{entities.filter((e) => e.kind === "label" || e.kind === "pointer" || e.kind === "meter").map(draw)}</g>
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
