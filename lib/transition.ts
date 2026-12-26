import { cubicBezier } from "motion";
import { motionTokens } from "./motion";
import { frameScene, restPoses, type Pose, type Poses, type Scene, type View } from "./scene";

export type Frame = { poses: Poses; view: View };

type Timing = { start: number; duration: number; ease: (p: number) => number };
type Track = { from: Pose; to: Pose; position: Timing; size: Timing; opacity: Timing; lift: number; route?: Place[] };
type Place = { x: number; y: number };

const curve = (token: { ease: [number, number, number, number] }) => cubicBezier(...token.ease);
const eases = {
  enter: curve(motionTokens.enter),
  exit: curve(motionTokens.exit),
  move: curve(motionTokens.move),
  camera: curve(motionTokens.camera),
  travel: curve(motionTokens.travel),
};

const OVERLAP = 0.7; // the next phase starts when the last one is 70% done
const STAGGER = 0.06;
const MAX_STAGGER = 0.6;
const LIFT_GAP = 0.25;
const LIFT_TIME = 1.6;
const SECONDS_PER_UNIT = 0.13; // for messages, within the limits of the travel token
const SECONDS_PER_STOP = 0.3;
const MESSAGE_GAP = 0.16;
const MAX_MESSAGE_GAP = 1.2;
const SQUASH = 0.18; // seconds a message takes to settle on arrival

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n));
const lerp = (a: number, b: number, p: number) => (p === 1 ? b : a + (b - a) * p);
const end = (t: Timing) => t.start + t.duration;
// Comparing with the end first makes it exactly 1 there, whatever the rounding.
const progress = (t: Pick<Timing, "start" | "duration">, now: number) =>
  now >= t.start + t.duration ? 1 : clamp((now - t.start) / t.duration);

function eased(t: Timing, now: number) {
  const p = progress(t, now);
  return p === 0 || p === 1 ? p : t.ease(p);
}

const moves = (a: Pose, b: Pose) => a.x !== b.x || a.y !== b.y || a.z !== b.z;
const apart = (a: number, aSize: number, b: number, bSize: number) => a + aSize <= b + 1e-6 || b + bSize <= a + 1e-6;

/** Whether two blocks would pass through each other if both slid straight to their new places. */
function collide(a: Track, b: Track) {
  for (let step = 1; step < 20; step++) {
    const p = step / 20;
    const at = (t: Track, key: "x" | "y" | "z") => lerp(t.from[key], t.to[key], p);
    if (
      !apart(at(a, "x"), a.to.w, at(b, "x"), b.to.w) &&
      !apart(at(a, "y"), a.to.d, at(b, "y"), b.to.d) &&
      !apart(at(a, "z"), a.to.h, at(b, "z"), b.to.h)
    ) {
      return true;
    }
  }
  return false;
}

const centre = (p: Pose): Place => ({ x: p.x + p.w / 2, y: p.y + p.d / 2 });
const distance = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = (route: Place[]) => route.slice(1).reduce((sum, place, i) => sum + distance(route[i], place), 0);

/** The way a message takes: along the lines of the scene, through the middle of each block it passes. */
function findRoute(from: Pose, to: Pose, blocks: Poses, lines: [string, string][]): Place[] {
  const ends = [centre(from), centre(to)];
  if (!from.host || !to.host || from.host === to.host || !blocks.has(from.host)) return ends;
  const cameFrom = new Map<string, string | null>([[from.host, null]]);
  for (const id of cameFrom.keys()) {
    for (const [a, b] of lines) {
      const next = a === id ? b : b === id ? a : null;
      if (next && !cameFrom.has(next)) cameFrom.set(next, id);
    }
  }
  if (!cameFrom.has(to.host)) return ends;
  const stops: Place[] = [];
  for (let id: string | null = to.host; id; id = cameFrom.get(id)!) stops.unshift(centre(blocks.get(id)!));
  // A message already on its way out of a block, or stopping in front of one, does not go through it.
  const skipFirst = distance(ends[0], stops[1]) < distance(stops[0], stops[1]);
  const skipLast = distance(ends[1], stops.at(-2)!) < distance(stops.at(-1)!, stops.at(-2)!);
  return [ends[0], ...stops.slice(skipFirst ? 1 : 0, skipLast ? -1 : undefined), ends[1]];
}

/** The place a share of the way along a route. */
function along(route: Place[], share: number): Place {
  let left = lengthOf(route) * share;
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [route[i - 1], route[i]];
    const long = distance(a, b);
    if (left <= long || i === route.length - 1) return { x: lerp(a.x, b.x, long && left / long), y: lerp(a.y, b.y, long && left / long) };
    left -= long;
  }
  return route[0];
}

/**
 * Works out how to get from what is on screen now to a new scene.
 * Order: old things leave, the camera and staying things move, blocks grow, new things appear, messages travel.
 */
export function planTransition(from: Frame, scene: Scene) {
  const targets = restPoses(scene);
  const view = frameScene(scene);
  const kinds = new Map(scene.entities.map((e) => [e.id, e.kind]));
  const tracks = new Map<string, Track>();

  const leaving = [...from.poses].filter(([id]) => !targets.has(id));
  const moveStart = leaving.length > 0 ? motionTokens.exit.duration * OVERLAP : 0;
  const exit: Timing = { start: 0, duration: motionTokens.exit.duration, ease: eases.exit };
  const move: Timing = { start: moveStart, duration: motionTokens.move.duration, ease: eases.move };

  for (const [id, pose] of leaving) {
    tracks.set(id, { from: pose, to: { ...pose, h: 0, o: 0 }, position: exit, size: exit, opacity: exit, lift: 0 });
  }

  const staying: [string, Track][] = [];
  for (const [id, to] of targets) {
    const pose = from.poses.get(id);
    if (pose) staying.push([id, { from: pose, to, position: move, size: move, opacity: move, lift: 0 }]);
  }

  // shortcut: two lift heights, by direction. Blocks shuffled the same way can still clip; add per-block heights if a lesson needs it.
  const blocks = staying.filter(([id, t]) => kinds.get(id) === "block" && !t.to.host).map(([, track]) => track);
  // Shrinking happens during the move and growing after it, so the smaller height is the one to clear.
  const tallest = Math.max(0, ...blocks.map((t) => Math.min(t.from.h, t.to.h)));
  for (const track of blocks) {
    const [dx, dy] = [track.to.x - track.from.x, track.to.y - track.from.y];
    if (dx === 0 && dy === 0) continue;
    if (!blocks.some((other) => other !== track && collide(track, other))) continue;
    track.lift = (tallest + LIFT_GAP) * ((dx || dy) > 0 ? 1 : 2);
    track.position = { ...move, duration: move.duration * LIFT_TIME };
  }

  const movedUntil = Math.max(moveStart, ...staying.filter(([, t]) => !t.to.host && moves(t.from, t.to)).map(([, t]) => end(t.position)));
  const afterMoves = moveStart + (movedUntil - moveStart) * OVERLAP;
  const growStart = blocks.some((t) => t.lift > 0) ? movedUntil : afterMoves;
  for (const [id, track] of staying) {
    // Growing marks a block as important, so it waits until the pointer has arrived.
    if (kinds.get(id) === "block" && track.to.h > track.from.h) track.size = { ...move, start: growStart };
    tracks.set(id, track);
  }

  const senders = new Map(scene.entities.map((e) => [e.id, e.kind === "block" ? e.from : undefined]));
  const entering = [...targets].filter(([id]) => !from.poses.has(id) && !senders.get(id));
  const gap = Math.min(STAGGER, MAX_STAGGER / Math.max(1, entering.length));
  entering.forEach(([id, to], index) => {
    const enter: Timing = { start: afterMoves + index * gap, duration: motionTokens.enter.duration, ease: eases.enter };
    // Growing past full size is a nice pop for blocks; opacity and arrows must not overshoot.
    const fade: Timing = { ...enter, ease: smooth };
    tracks.set(id, { from: { ...to, h: 0, o: 0 }, to, position: enter, size: enter, opacity: fade, lift: 0 });
  });

  const travelStart = entering.length > 0 ? afterMoves + (entering.length - 1) * gap + motionTokens.enter.duration * OVERLAP : afterMoves;
  const lines = scene.entities.flatMap((e): [string, string][] => (e.kind === "arrow" ? [[e.from, e.to]] : []));
  const messages = [...targets].filter(([id, to]) => to.host && (from.poses.has(id) ? moves(from.poses.get(id)!, to) : senders.get(id)));
  const messageGap = Math.min(MESSAGE_GAP, MAX_MESSAGE_GAP / Math.max(1, messages.length));
  messages.forEach(([id, to], index) => {
    let start = from.poses.get(id);
    if (!start) {
      const sender = senders.get(id)!;
      const { x, y } = centre(targets.get(sender)!);
      start = { ...to, x: x - to.w / 2, y: y - to.d / 2, z: 0, o: 0, host: sender };
    }
    const route = findRoute(start, to, targets, lines);
    const { min, max } = motionTokens.travel.duration;
    const duration = Math.min(max, Math.max(min, lengthOf(route) * SECONDS_PER_UNIT)) + (route.length - 2) * SECONDS_PER_STOP;
    const travel: Timing = { start: travelStart + index * messageGap, duration, ease: eases.travel };
    tracks.set(id, { from: start, to, position: travel, size: travel, opacity: { ...travel, duration: 0.12, ease: smooth }, lift: 0, route });
  });
  const failures = new Set(scene.entities.flatMap((e) => (e.kind === "block" && e.down ? [e.id] : [])));
  const failing: Timing = { start: afterMoves, duration: motionTokens.move.duration, ease: smooth };

  const changed = [...tracks.values()].filter(({ from: a, to: b }) => (Object.keys(a) as (keyof Pose)[]).some((k) => a[k] !== b[k]));
  const camera: Timing = { start: moveStart, duration: motionTokens.camera.duration, ease: eases.camera };
  const cameraMoves = (Object.keys(view) as (keyof View)[]).some((k) => view[k] !== from.view[k]);
  const duration = Math.max(
    0,
    cameraMoves ? end(camera) : 0,
    ...changed.map((t) => Math.max(end(t.position) + (t.route ? SQUASH : 0), end(t.size), end(t.opacity), t.from.off !== t.to.off ? end(failing) : 0)),
  );

  function at(now: number): Frame {
    const poses: Poses = new Map();
    for (const [id, track] of tracks) {
      const { from: a, to: b, lift, route } = track;
      const raw = progress(track.position, now);
      // A lifted block goes up, across, then down.
      const across = lift ? eases.move(clamp((raw - 0.2) / 0.6)) : eased(track.position, now);
      const size = eased(track.size, now);
      const on = route && raw < 1 ? along(route, across) : null;
      const settling = route ? progress({ start: end(track.position), duration: SQUASH }, now) : 1;
      const off = progress(failing, now);
      const shake = b.off > a.off && failures.has(id) ? Math.sin(off * Math.PI * 7) * (1 - off) * 0.12 : 0;
      poses.set(id, {
        x: (on ? on.x - b.w / 2 : lerp(a.x, b.x, raw === 1 ? 1 : across)) + shake,
        y: (on ? on.y - b.d / 2 : lerp(a.y, b.y, raw === 1 ? 1 : across)) - shake,
        z: lerp(a.z, b.z, raw === 1 ? 1 : across) + lift * Math.min(smooth(raw / 0.3), smooth((1 - raw) / 0.3)),
        w: lerp(a.w, b.w, size),
        d: lerp(a.d, b.d, size),
        h: lerp(a.h, b.h, size) * (settling < 1 ? 1 - 0.35 * Math.sin(settling * Math.PI) : 1),
        o: lerp(a.o, b.o, eased(track.opacity, now)),
        off: lerp(a.off, b.off, off),
        host: b.host,
      });
    }
    const p = eased(camera, now);
    const [f, v] = [from.view, view];
    return { poses, view: { x: lerp(f.x, v.x, p), y: lerp(f.y, v.y, p), w: lerp(f.w, v.w, p), h: lerp(f.h, v.h, p) } };
  }

  return { duration, at };
}
