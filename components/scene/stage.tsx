"use client";

import { animate } from "motion";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  drawOrder,
  frameScene,
  restPoses,
  shadow,
  shapes,
  viewBox,
  type Entity,
  type Scene,
} from "@/lib/scene";
import { planTransition, type Frame } from "@/lib/transition";
import { Layers } from "./picture";
import styles from "./stage.module.css";

/** Skips unchanged values, so the browser only redraws what moved. */
function setAttribute(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** Writes one animation frame straight to the SVG, so React does not re-render while things move. */
function paint(svg: SVGSVGElement, groups: Map<string, SVGGElement>, entities: Entity[], { poses, view }: Frame) {
  setAttribute(svg, "viewBox", viewBox(view));
  const rounds = new Set(entities.flatMap((e) => (e.kind === "block" && e.round ? [e.id] : [])));
  for (const entity of entities) {
    const group = groups.get(entity.id)!;
    const pose = poses.get(entity.id)!;
    setAttribute(group, "opacity", String(Math.round(pose.o * 1000) / 1000));
    shapes(entity, pose, poses).forEach((attributes, i) => {
      for (const name in attributes) setAttribute(group.children[i], name, attributes[name]);
    });
  }
  for (const element of svg.querySelectorAll<SVGPolygonElement>("[data-shadow]")) {
    const pose = poses.get(element.dataset.shadow!)!;
    setAttribute(element, "points", shadow(pose, rounds.has(element.dataset.shadow!)));
    setAttribute(element, "opacity", String(Math.round(pose.o * 1000) / 1000));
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
  /** Shows a change at once, for sliders. */
  instant?: boolean;
  /** The kind of machine or part to mark. */
  picked?: string | null;
};

/** Draws a scene and animates to the next one whenever the scene prop changes. */
export function Stage({ scene, description, from, speed = 1, instant, picked }: StageProps) {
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
    let isOver = false;
    const show = (time: number) => {
      // Stopping the clock draws once more, but by then the picture holds the next scene's elements.
      if (isOver) return;
      frame.current = plan.at(time);
      paint(svg.current!, groups, entities, frame.current);
    };
    const finish = () => {
      show(plan.duration);
      frame.current = rest;
      if (entities !== scene.entities) setEntities(scene.entities);
    };
    if (instant || plan.duration === 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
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
    return () => {
      isOver = true;
      clock.stop();
    };
  }, [scene, entities, rest, speed, instant]);

  // The dots on wires and lines never stop for a new scene: only their speed changes.
  useLayoutEffect(() => {
    for (const wire of svg.current!.querySelectorAll<SVGGElement>("[data-flow]")) {
      const flow = Number(wire.dataset.flow);
      for (const animation of wire.lastElementChild!.getAnimations()) animation.updatePlaybackRate(flow);
    }
  }, [entities, scene]);

  return (
    <svg ref={svg} className={`${styles.stage} ${styles.live}`} viewBox={viewBox(rest.view)} role="img" aria-label={description} data-held={picked === "traffic" || picked === "current" || undefined}>
      {/* The floor goes on past the picture's own edges, and moves with the camera. */}
      <rect x="-5000" y="-5000" width="10000" height="10000" fill="url(#floor)" />
      <Layers entities={entities} picked={picked} />
    </svg>
  );
}
