"use client";

import { animate } from "motion";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  drawOrder,
  frameScene,
  restPose,
  restPoses,
  shapes,
  viewBox,
  type Entity,
  type Poses,
  type Scene,
} from "@/lib/scene";
import { planTransition, type Frame } from "@/lib/transition";
import styles from "./stage.module.css";

function EntityShape({ entity, poses }: { entity: Entity; poses: Poses }) {
  const attributes = shapes(entity, restPose(entity), poses);
  switch (entity.kind) {
    case "block":
      return (
        <g data-id={entity.id} data-tone={entity.tone ?? "base"} className={styles.block}>
          <polygon className={styles.left} {...attributes[0]} />
          <polygon className={styles.right} {...attributes[1]} />
          <polygon className={styles.top} {...attributes[2]} />
          <text {...attributes[3]} data-long={(entity.text?.length ?? 0) > 2 || undefined}>
            {entity.text}
          </text>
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

/** Skips unchanged values, so the browser only redraws what moved. */
function setAttribute(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** Writes one animation frame straight to the SVG, so React does not re-render while things move. */
function paint(svg: SVGSVGElement, groups: Map<string, SVGGElement>, entities: Entity[], { poses, view }: Frame) {
  setAttribute(svg, "viewBox", viewBox(view));
  for (const entity of entities) {
    const group = groups.get(entity.id)!;
    const pose = poses.get(entity.id)!;
    setAttribute(group, "opacity", String(Math.round(pose.o * 1000) / 1000));
    shapes(entity, pose, poses).forEach((attributes, i) => {
      for (const name in attributes) setAttribute(group.children[i], name, attributes[name]);
    });
  }
  const layer = svg.querySelector("[data-layer=blocks]")!;
  const order = drawOrder(entities.filter((e) => e.kind === "block").map((e) => e.id), poses);
  order.forEach((id, i) => {
    const group = groups.get(id)!;
    if (layer.children[i] !== group) layer.insertBefore(group, layer.children[i]);
  });
}

const restFrame = (scene: Scene): Frame => ({ poses: restPoses(scene), view: frameScene(scene) });

const withLeaving = (scene: Scene, before: Entity[]) => {
  const ids = new Set(scene.entities.map((e) => e.id));
  return [...scene.entities, ...before.filter((e) => !ids.has(e.id))];
};

type StageProps = {
  scene: Scene;
  description: string;
  /** Scene to animate from when the stage first appears. */
  from?: Scene;
  speed?: number;
};

/** Draws a scene and animates to the next one whenever the scene prop changes. */
export function Stage({ scene, description, from, speed = 1 }: StageProps) {
  const svg = useRef<SVGSVGElement>(null);
  const rest = useMemo(() => restFrame(scene), [scene]);
  const [start] = useState(() => (from ? restFrame(from) : rest));
  const frame = useRef(start);

  // Entities that have left the scene stay on screen until their exit has played.
  const [shownScene, setShownScene] = useState(scene);
  const [entities, setEntities] = useState(() => (from ? withLeaving(scene, from.entities) : scene.entities));
  if (scene !== shownScene) {
    setShownScene(scene);
    setEntities(withLeaving(scene, entities));
  }

  useLayoutEffect(() => {
    const plan = planTransition(frame.current, scene);
    const groups = new Map(
      Array.from(svg.current!.querySelectorAll<SVGGElement>("[data-id]"), (g) => [g.dataset.id!, g]),
    );
    const show = (time: number) => {
      frame.current = plan.at(time);
      paint(svg.current!, groups, entities, frame.current);
    };
    const finish = () => {
      show(plan.duration);
      frame.current = rest;
      if (entities !== scene.entities) setEntities(scene.entities);
    };
    if (plan.duration === 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    show(0);
    const clock = animate(0, plan.duration, {
      duration: plan.duration / speed,
      ease: "linear",
      onUpdate: show,
      onComplete: finish,
    });
    return () => clock.stop();
  }, [scene, entities, rest, speed]);

  const poses = new Map(entities.map((e) => [e.id, restPose(e)]));
  const byId = new Map(entities.map((e) => [e.id, e]));
  const draw = (entity: Entity) => <EntityShape key={entity.id} entity={entity} poses={poses} />;
  const blocks = drawOrder(entities.filter((e) => e.kind === "block").map((e) => e.id), poses);

  return (
    <svg ref={svg} className={styles.stage} viewBox={viewBox(rest.view)} role="img" aria-label={description}>
      <g>{entities.filter((e) => e.kind === "platform").map(draw)}</g>
      <g>{entities.filter((e) => e.kind === "arrow").map(draw)}</g>
      <g data-layer="blocks">{blocks.map((id) => draw(byId.get(id)!))}</g>
      <g>{entities.filter((e) => e.kind === "label" || e.kind === "pointer").map(draw)}</g>
    </svg>
  );
}
