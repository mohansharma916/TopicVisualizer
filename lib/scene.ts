import { floorPlane, project } from "./iso";

export type Point = [x: number, y: number, z?: number];
export type Tone = "base" | "active" | "done" | "muted";

export type Block = {
  kind: "block";
  id: string;
  at: Point;
  size?: [width: number, depth: number, height: number];
  tone?: Tone;
  text?: string;
  /** Drawn as a cylinder, for the nodes of trees and graphs. */
  round?: boolean;
};
export type Platform = { kind: "platform"; id: string; at: Point; size: [width: number, depth: number] };
export type Label = { kind: "label"; id: string; at: Point; text: string };
export type Pointer = { kind: "pointer"; id: string; at: Point; text?: string };
/** Connects two blocks. With `plain`, a line without a head, as between the nodes of a graph. */
export type Arrow = { kind: "arrow"; id: string; from: string; to: string; plain?: boolean; tone?: Tone };
export type Entity = Block | Platform | Label | Pointer | Arrow;

/** One complete picture. Entities that keep their id between scenes move instead of being replaced. */
export type Scene = {
  entities: Entity[];
  /** Ids the camera frames. Everything, if left out. */
  focus?: string[];
};

/** Where one entity is right now: position, size and opacity. */
export type Pose = { x: number; y: number; z: number; w: number; d: number; h: number; o: number };
export type Poses = Map<string, Pose>;
export type View = { x: number; y: number; w: number; h: number };

export function restPose(entity: Entity): Pose {
  if (entity.kind === "arrow") return { x: 0, y: 0, z: 0, w: 0, d: 0, h: 0, o: 1 };
  const [x, y, z = 0] = entity.at;
  const size = entity.kind === "block" ? (entity.size ?? [1, 1, 0.9]) : entity.kind === "platform" ? entity.size : [0, 0];
  const [w, d, h = 0] = size;
  return { x, y, z, w, d, h, o: 1 };
}

/** Rest poses for a whole scene. Throws on mistakes that would otherwise draw a wrong picture. */
export function restPoses(scene: Scene): Poses {
  const poses: Poses = new Map();
  for (const entity of scene.entities) {
    if (poses.has(entity.id)) throw new Error(`Two entities share the id "${entity.id}"`);
    poses.set(entity.id, restPose(entity));
  }
  const solid = new Set(scene.entities.filter((e) => e.kind === "block").map((e) => e.id));
  for (const entity of scene.entities) {
    if (entity.kind !== "arrow") continue;
    for (const end of [entity.from, entity.to]) {
      if (!solid.has(end)) throw new Error(`Arrow "${entity.id}" points at "${end}", which is not a block in this scene`);
    }
  }
  for (const id of scene.focus ?? []) {
    if (!poses.has(id)) throw new Error(`The camera focuses on "${id}", which is not in this scene`);
  }
  return poses;
}

const round = (n: number) => Math.round(n * 100) / 100;

function points(...corners: [number, number, number][]) {
  return corners
    .map((corner) => {
      const { x, y } = project(...corner);
      return `${round(x)},${round(y)}`;
    })
    .join(" ");
}

const middle = (p: Pose) => ({ x: p.x + p.w / 2, y: p.y + p.d / 2 });

/** Whether a block hides a point on the floor behind it. */
function hides(p: Pose, x: number, y: number) {
  const margin = 0.2; // room for the arrowhead's width
  return Math.max(p.x - margin - x, p.y - margin - y, 0) <= Math.min(p.x + p.w + margin - x, p.y + p.d + margin - y, p.h);
}

const ARC = 14; // straight pieces per arc

/** Corners of an arc around a round block, by angle on the floor in degrees. */
function arc(p: Pose, z: number, from: number, to: number) {
  return Array.from({ length: ARC + 1 }, (_, i): [number, number, number] => {
    const angle = ((from + ((to - from) * i) / ARC) * Math.PI) / 180;
    return [p.x + (p.w / 2) * (1 + Math.cos(angle)), p.y + (p.d / 2) * (1 + Math.sin(angle)), z];
  });
}

/** Left side, right side and lid of a cylinder. On screen its edge runs from 135 degrees, past the front at 45, to -45. */
function roundSides(p: Pose) {
  const top = p.z + p.h;
  const side = (from: number, to: number) => ({ points: points(...arc(p, p.z, from, to), ...arc(p, top, to, from)) });
  return [side(135, 20), side(20, -45), { points: points(...arc(p, top, 0, 180), ...arc(p, top, 180, 360)) }];
}

function arrowPoints(a: Pose, b: Pose, drawn: number, plain?: boolean) {
  const [from, to] = [middle(a), middle(b)];
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance === 0) return "";
  const ux = (to.x - from.x) / distance;
  const uy = (to.y - from.y) / distance;
  const edge = (p: Pose) => Math.min(p.w / 2 / Math.abs(ux), p.d / 2 / Math.abs(uy)) + 0.12;
  const at = (along: number, side: number): [number, number, number] => [
    from.x + ux * along - uy * side,
    from.y + uy * along + ux * side,
    0,
  ];
  if (plain) {
    // Runs from centre to centre; the blocks are drawn over its ends.
    const length = distance * drawn;
    return points(at(0, 0.06), at(length, 0.06), at(length, -0.06), at(0, -0.06));
  }
  const start = edge(a);
  let stop = distance - edge(b);
  while (stop > start && hides(b, from.x + ux * stop, from.y + uy * stop)) stop -= 0.05;
  const tip = start + (stop - start) * drawn;
  if (tip <= start) return "";
  const neck = Math.max(start, tip - 0.32);
  return points(at(start, 0.05), at(neck, 0.05), at(neck, 0.18), at(tip, 0), at(neck, -0.18), at(neck, -0.05), at(start, -0.05));
}

/** SVG attributes for each child element of an entity, in drawing order. */
export function shapes(entity: Entity, pose: Pose, poses: Poses): Record<string, string>[] {
  const { x, y, z, w, d, h } = pose;
  const [right, front, top] = [x + w, y + d, z + h];
  switch (entity.kind) {
    case "block": {
      const lid = project(x + w / 2, y + d / 2, top);
      const sides = entity.round
        ? roundSides(pose)
        : [
            { points: points([x, front, z], [right, front, z], [right, front, top], [x, front, top]) },
            { points: points([right, front, z], [right, y, z], [right, y, top], [right, front, top]) },
            { points: points([x, y, top], [right, y, top], [right, front, top], [x, front, top]) },
          ];
      return [
        ...sides,
        // Text lies flat on a square lid, and stands upright on a round one, where it has no edges to follow.
        { transform: `matrix(${[...(entity.round ? [1, 0, 0, 1] : floorPlane), lid.x, lid.y].map((n) => Math.round(n * 1e4) / 1e4).join(" ")})` },
      ];
    }
    case "platform":
      return [{ points: points([x, y, z], [right, y, z], [right, front, z], [x, front, z]) }];
    case "arrow": {
      const [from, to] = [poses.get(entity.from), poses.get(entity.to)];
      return [{ points: from && to ? arrowPoints(from, to, pose.o, entity.plain) : "" }];
    }
    default: {
      const at = project(x, y, z);
      const transform = `translate(${round(at.x)} ${round(at.y)})`;
      return entity.kind === "pointer" ? [{ transform }, { transform }] : [{ transform }];
    }
  }
}

const EPSILON = 1e-6;

/** Whether a is behind b: some plane between them has a on the far side. */
function isBehind(a: Pose, b: Pose) {
  return (
    a.x + a.w <= b.x + EPSILON || a.y + a.d <= b.y + EPSILON || a.z + a.h <= b.z + EPSILON
  );
}

/** Block ids from back to front. */
export function drawOrder(ids: string[], poses: Poses): string[] {
  const near = (id: string) => {
    const p = poses.get(id)!;
    return p.x + p.w / 2 + p.y + p.d / 2 + p.z + p.h / 2;
  };
  const sorted = [...ids].sort((a, b) => near(a) - near(b));
  const done = new Set<string>();
  const order: string[] = [];
  const visit = (id: string) => {
    if (done.has(id)) return;
    done.add(id);
    const pose = poses.get(id)!;
    for (const other of sorted) {
      if (done.has(other)) continue;
      const otherPose = poses.get(other)!;
      // If each is "behind" the other they cannot overlap on screen, so their order is free.
      if (isBehind(otherPose, pose) && !isBehind(pose, otherPose)) visit(other);
    }
    order.push(id);
  };
  sorted.forEach(visit);
  return order;
}

const HEADROOM = 2.4;
const PADDING = 36;

/** The camera view for a scene. Depends on floor positions, so it stays still while blocks rise and sink. */
export function frameScene(scene: Scene): View {
  const poses = restPoses(scene);
  const framed = scene.entities.filter((e) => e.kind !== "arrow" && (!scene.focus || scene.focus.includes(e.id)));
  if (framed.length === 0) throw new Error("The camera has nothing to frame");
  const corners = framed.flatMap(({ id }) => {
    const p = poses.get(id)!;
    const top = Math.max(HEADROOM, p.z + p.h);
    return [project(p.x, p.y, top), project(p.x + p.w, p.y), project(p.x, p.y + p.d), project(p.x + p.w, p.y + p.d)];
  });
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const [x, y] = [Math.min(...xs) - PADDING, Math.min(...ys) - PADDING];
  return { x, y, w: Math.max(...xs) + PADDING - x, h: Math.max(...ys) + PADDING - y };
}

export const viewBox = (v: View) => [v.x, v.y, v.w, v.h].map(round).join(" ");
