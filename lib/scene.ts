import { floorPlane, project } from "./iso";

export type Machine = "server" | "database" | "cache" | "balancer" | "phone" | "router" | "gate";
export type ElectronicPart = "battery" | "resistor" | "led" | "lamp" | "switch" | "capacitor" | "transistor";
export type Facing = "x" | "-x" | "y" | "-y";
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
  /** Drawn as a machine. */
  piece?: Machine | ElectronicPart;
  /** For electronic parts: the way current goes through it, or for a battery, where its plus side is. */
  facing?: Facing;
  /** How bright a lamp is, how full a capacitor is or how far a switch is closed, from 0 to 1. */
  glow?: number;
  /** A machine that has stopped: it shakes as it fails, and its lights go out. */
  down?: boolean;
  /** Makes this a message, resting at the block with this id. It travels between blocks along the lines that join them. */
  host?: string;
  /** The block a new message sets out from. */
  from?: string;
};
export type Platform = { kind: "platform"; id: string; at: Point; size: [width: number, depth: number] };
export type Label = { kind: "label"; id: string; at: Point; text: string };
export type Pointer = { kind: "pointer"; id: string; at: Point; text?: string };
/** Connects two blocks. With `plain`, a line without a head, as between the nodes of a graph. With `flow`, traffic runs along it, as in a wire. */
export type Arrow = { kind: "arrow"; id: string; from: string; to: string; plain?: boolean; tone?: Tone; flow?: number };
/** A wire on the floor. Its dots move at the speed `flow`: 1 is normal, 0 stands still, and less than 0 goes backwards. */
export type Wire = { kind: "wire"; id: string; points: [x: number, y: number][]; flow?: number };
/** A small bar that shows how full or busy something is, from 0 to 1. */
export type Meter = { kind: "meter"; id: string; at: Point; value: number; text: string };
export type Entity = Block | Platform | Label | Pointer | Arrow | Wire | Meter;

/** One complete picture. Entities that keep their id between scenes move instead of being replaced. */
export type Scene = {
  entities: Entity[];
  /** Ids the camera frames. Everything, if left out. */
  focus?: string[];
};

/** Where one entity is right now: position, size, opacity, how far it is switched off, and its host if it is a message. */
export type Pose = { x: number; y: number; z: number; w: number; d: number; h: number; o: number; off: number; host?: string };
export type Poses = Map<string, Pose>;
export type View = { x: number; y: number; w: number; h: number };

export function restPose(entity: Entity): Pose {
  if (entity.kind === "arrow") return { x: 0, y: 0, z: 0, w: 0, d: 0, h: 0, o: 1, off: 0 };
  if (entity.kind === "wire") {
    const [xs, ys] = [entity.points.map((p) => p[0]), entity.points.map((p) => p[1])];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, z: 0, w: Math.max(...xs) - x, d: Math.max(...ys) - y, h: 0, o: 1, off: 0 };
  }
  const [x, y, z = 0] = entity.at;
  const size = entity.kind === "block" ? (entity.size ?? [1, 1, 0.9]) : entity.kind === "platform" ? entity.size : [0, 0];
  const [w, d, h = 0] = size;
  const pose = { x, y, z, w, d, h, o: 1, off: 0 };
  if (entity.kind === "meter") return { ...pose, off: 1 - entity.value };
  return entity.kind === "block" ? { ...pose, off: entity.down ? 1 : 1 - (entity.glow ?? 1), host: entity.host } : pose;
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
    if (entity.kind === "block") {
      for (const end of [entity.host, entity.from]) {
        if (end && !solid.has(end)) throw new Error(`Message "${entity.id}" uses "${end}", which is not a block in this scene`);
      }
    }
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

const SHADE = 0.32; // how far a shadow reaches for each unit of height

/** The shadow of a block on the floor. The light comes from the left of the screen, so it falls straight to the right. */
export function shadow({ x, y, z, w, d, h }: Pose, round?: boolean) {
  const [near, far] = [z * SHADE, (z + h) * SHADE];
  if (round) {
    const at = (shift: number, from: number, to: number) => arc({ x: x + shift, y: y - shift, w, d } as Pose, 0, from, to);
    return points(...at(near, 45, 225), ...at(far, 225, 405));
  }
  const at = (shift: number, px: number, py: number): [number, number, number] => [px + shift, py - shift, 0];
  return points(at(near, x, y), at(far, x, y), at(far, x + w, y), at(far, x + w, y + d), at(near, x + w, y + d), at(near, x, y + d));
}

type Corner = [u: number, v: number];

/** The markings that tell machines apart: dark ones, and lit ones that go out when the machine stops. */
function markings(piece: NonNullable<Block["piece"]>, p: Pose, facing: Facing = "x"): Record<string, string>[] {
  const [right, front, top] = [p.x + p.w, p.y + p.d, p.z + p.h];
  const path = (corners: [number, number, number][]) => `M${points(...corners).replaceAll(" ", "L")}Z`;
  // Places on the left side, right side and lid, from 0 to 1 each way.
  const onLeft = ([u, v]: Corner): [number, number, number] => [p.x + u * p.w, front, p.z + v * p.h];
  const onRight = ([u, v]: Corner): [number, number, number] => [right, front - u * p.d, p.z + v * p.h];
  const onLid = ([u, v]: Corner): [number, number, number] => [p.x + u * p.w, p.y + v * p.d, top];
  const box = (on: typeof onLid, u: number, v: number, w: number, h: number) =>
    path([on([u, v]), on([u + w, v]), on([u + w, v + h]), on([u, v + h])]);
  const lit = (d: string) => ({ d, opacity: String(round(1 - p.off)) });

  // For parts that lie along a wire: a slice of the part, from 0 at its near end to 1 at the end it faces.
  const isAlongX = facing.endsWith("x");
  const slice = (start: number, stop: number) => {
    const [from, to] = facing.startsWith("-") ? [1 - stop, 1 - start] : [start, stop];
    return isAlongX
      ? box(onLeft, from, 0, to - from, 1) + box(onLid, from, 0, to - from, 1)
      : box(onRight, 1 - to, 0, to - from, 1) + box(onLid, 0, from, 1, to - from);
  };

  switch (piece) {
    case "battery":
      return [{ d: slice(0, 0.07) }, { d: slice(0.8, 1) }];
    case "resistor":
      return [{ d: slice(0.16, 0.25) + slice(0.34, 0.43) + slice(0.52, 0.61) }, { d: slice(0.78, 0.86) }];
    case "led":
    case "lamp": {
      // Rays stand upright around the top: across the screen is x minus y, and up is z.
      const [cx, cy] = [p.x + p.w / 2, p.y + p.d / 2];
      const at = (angle: number, far: number): [number, number, number] => {
        const across = (Math.cos(angle) * far) / Math.sqrt(3);
        return [cx + across, cy - across, top - 0.15 + Math.sin(angle) * far];
      };
      const ray = (degrees: number) => {
        const angle = (degrees * Math.PI) / 180;
        return path([at(angle - 0.06, 0.95), at(angle + 0.06, 0.95), at(angle + 0.04, 1.4), at(angle - 0.04, 1.4)]);
      };
      return [
        { d: path([...arc(p, p.z, 135, -45), ...arc(p, p.z + 0.14 * p.h, -45, 135)]) },
        lit([0, 36, 72, 108, 144, 180].map(ray).join("") + path([...arc({ ...p, x: p.x + 0.2 * p.w, y: p.y + 0.2 * p.d, w: 0.6 * p.w, d: 0.6 * p.d }, top, 0, 360)])),
        { transform: `translate(${points([cx, cy, top]).replace(",", " ")})`, opacity: String(round(1 - p.off)) },
      ];
    }
    case "switch": {
      // The lever lies on both contacts when closed, and its end is up in the air when open.
      const end = (u: number, v: number, up: number): [number, number, number] => {
        const share = facing.startsWith("-") ? 1 - u : u;
        const [x, y] = isAlongX ? [share, v] : [v, share];
        return [p.x + x * p.w, p.y + y * p.d, top + up];
      };
      const contact = (u: number) => path([end(u, 0.3, 0), end(u + 0.14, 0.3, 0), end(u + 0.14, 0.7, 0), end(u, 0.7, 0)]);
      const up = 0.08 + p.off * 0.9;
      return [{ d: contact(0.08) + contact(0.78) }, { d: path([end(0.12, 0.38, 0.08), end(0.88, 0.38, up), end(0.88, 0.62, up), end(0.12, 0.62, 0.08)]) }];
    }
    case "capacitor": {
      const window = (from: number, to: number) => path([...arc(p, p.z + from * p.h, 70, 20), ...arc(p, p.z + to * p.h, 20, 70)]);
      return [{ d: window(0.12, 0.88) }, { d: window(0.12, 0.12 + 0.76 * (1 - p.off)) }];
    }
    case "transistor":
      return [{ d: box(onLeft, 0.12, 0.16, 0.76, 0.14) + box(onRight, 0.12, 0.16, 0.76, 0.14) }, lit(box(onLid, 0.3, 0.3, 0.4, 0.4))];
    case "server": {
      const bays = [0.14, 0.4, 0.66];
      return [
        {
          d:
            bays.map((v) => box(onLeft, 0.1, v, 0.8, 0.17) + box(onRight, 0.1, v, 0.8, 0.17)).join("") +
            [0.22, 0.38, 0.54, 0.7].map((v) => box(onLid, 0.2, v, 0.6, 0.07)).join(""),
        },
        lit(bays.map((v) => box(onLeft, 0.62, v + 0.055, 0.07, 0.06) + box(onLeft, 0.75, v + 0.055, 0.07, 0.06)).join("")),
      ];
    }
    case "database": {
      const ring = (v: number, h: number, from = 135, to = -45) =>
        path([...arc(p, p.z + v * p.h, from, to), ...arc(p, p.z + (v + h) * p.h, to, from)]);
      const inLid = (share: number) => path(arc({ ...p, x: p.x + ((1 - share) / 2) * p.w, y: p.y + ((1 - share) / 2) * p.d, w: share * p.w, d: share * p.d }, top, 0, 360));
      return [{ d: ring(0.3, 0.06) + ring(0.64, 0.06) + inLid(0.72) + inLid(0.58) }, lit([0.12, 0.46, 0.8].map((v) => ring(v, 0.08, 75, 62)).join(""))];
    }
    case "cache": {
      const pins = [0.12, 0.34, 0.56, 0.78];
      return [
        { d: box(onLid, 0.18, 0.18, 0.64, 0.64) + pins.map((u) => box(onLeft, u, 0, 0.1, 0.45) + box(onRight, u, 0, 0.1, 0.45)).join("") },
        lit(path((<Corner[]>[[0.52, 0.26], [0.3, 0.54], [0.47, 0.54], [0.46, 0.76], [0.7, 0.46], [0.52, 0.46]]).map(onLid))),
      ];
    }
    case "balancer": {
      // One way in from the left of the screen, three ways out to the right.
      const at = (across: number, down: number): Corner => [0.5 + (across + down) / 2, 0.5 + (down - across) / 2];
      const stroke = (from: number[], to: number[]) => {
        const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const [sx, sy] = [(-(to[1] - from[1]) / long) * 0.06, ((to[0] - from[0]) / long) * 0.06];
        return path([at(from[0] + sx, from[1] + sy), at(to[0] + sx, to[1] + sy), at(to[0] - sx, to[1] - sy), at(from[0] - sx, from[1] - sy)].map(onLid));
      };
      return [
        { d: stroke([-0.72, 0], [0, 0]) },
        lit(stroke([0, 0], [0.42, -0.42]) + stroke([0, 0], [0.72, 0]) + stroke([0, 0], [0.42, 0.42])),
      ];
    }
    case "router": {
      // Two arrows in and two out, along the sides of the square around the lid.
      const arrow = (from: Corner, to: Corner) => {
        const [ux, uy] = [Math.sign(to[0] - from[0]), Math.sign(to[1] - from[1])];
        const at = (back: number, side: number): Corner => [to[0] - ux * back - uy * side, to[1] - uy * back + ux * side];
        return path([at(0.26, 0.035), at(0.12, 0.035), at(0.12, 0.09), at(0, 0), at(0.12, -0.09), at(0.12, -0.035), at(0.26, -0.035)].map(onLid));
      };
      return [
        { d: arrow([0.5, 0.1], [0.5, 0.4]) + arrow([0.5, 0.9], [0.5, 0.6]) + arrow([0.6, 0.5], [0.9, 0.5]) + arrow([0.4, 0.5], [0.1, 0.5]) },
        lit([80, 62, 44].map((angle) => path([...arc(p, p.z + 0.32 * p.h, angle, angle - 10), ...arc(p, p.z + 0.62 * p.h, angle - 10, angle)])).join("")),
      ];
    }
    case "gate":
      // A barrier across the way in, and a light beside it.
      return [
        { d: [0.12, 0.36, 0.6].map((u) => box(onLid, u, 0.12, 0.14, 0.76)).join("") + box(onLeft, 0.1, 0.2, 0.55, 0.6) + box(onRight, 0.1, 0.2, 0.8, 0.6) },
        lit(box(onLeft, 0.75, 0.38, 0.12, 0.26)),
      ];
    case "phone":
      // A page on the screen: a title, two lines and a button, cut out of the light.
      return [
        { d: box(onLeft, 0.38, 0.04, 0.24, 0.04) },
        lit([[0.1, 0.13, 0.8, 0.78], [0.22, 0.74, 0.4, 0.07], [0.22, 0.61, 0.56, 0.04], [0.22, 0.52, 0.56, 0.04], [0.22, 0.24, 0.56, 0.12]].map(([u, v, w, h]) => box(onLeft, u, v, w, h)).join("")),
      ];
  }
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

/** How wide the bar of a full meter is, in pixels. */
export const METER = 38;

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
        ...(entity.piece ? markings(entity.piece, pose, entity.facing) : []),
      ];
    }
    case "wire": {
      const line = points(...entity.points.map(([x, y]): [number, number, number] => [x, y, 0]));
      return [{ points: line }, { points: line }];
    }
    case "platform":
      return [{ points: points([x, y, z], [right, y, z], [right, front, z], [x, front, z]) }];
    case "arrow": {
      const [from, to] = [poses.get(entity.from), poses.get(entity.to)];
      const line = { points: from && to ? arrowPoints(from, to, pose.o, entity.plain) : "" };
      if (entity.flow === undefined) return [line];
      const [a, b] = [middle(from ?? pose), middle(to ?? pose)];
      return [line, { points: points([a.x, a.y, 0], [a.x + (b.x - a.x) * pose.o, a.y + (b.y - a.y) * pose.o, 0]) }];
    }
    default: {
      const at = project(x, y, z);
      const transform = `translate(${round(at.x)} ${round(at.y)})`;
      if (entity.kind === "meter") return [{ transform }, { transform }, { transform, width: String(round(METER * (1 - pose.off))) }, { transform }];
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
