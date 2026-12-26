import { cubicBezier } from "motion";
import { motionTokens } from "./motion";
import { frameScene, restPoses, type Pose, type Poses, type Scene, type View } from "./scene";

export type Frame = { poses: Poses; view: View };

type Timing = { start: number; duration: number; ease: (p: number) => number };
type Track = { from: Pose; to: Pose; position: Timing; size: Timing; opacity: Timing; lift: number };

const curve = (token: { ease: [number, number, number, number] }) => cubicBezier(...token.ease);
const eases = {
  enter: curve(motionTokens.enter),
  exit: curve(motionTokens.exit),
  move: curve(motionTokens.move),
  camera: curve(motionTokens.camera),
};

const OVERLAP = 0.7; // the next phase starts when the last one is 70% done
const STAGGER = 0.06;
const MAX_STAGGER = 0.6;
const LIFT_GAP = 0.25;
const LIFT_TIME = 1.6;

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n));
const lerp = (a: number, b: number, p: number) => (p === 1 ? b : a + (b - a) * p);
const end = (t: Timing) => t.start + t.duration;
const progress = (t: Timing, now: number) => clamp((now - t.start) / t.duration);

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

/**
 * Works out how to get from what is on screen now to a new scene.
 * Order: old things leave, the camera and staying things move, blocks grow, new things appear.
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
  const blocks = staying.filter(([id]) => kinds.get(id) === "block").map(([, track]) => track);
  // Shrinking happens during the move and growing after it, so the smaller height is the one to clear.
  const tallest = Math.max(0, ...blocks.map((t) => Math.min(t.from.h, t.to.h)));
  for (const track of blocks) {
    const [dx, dy] = [track.to.x - track.from.x, track.to.y - track.from.y];
    if (dx === 0 && dy === 0) continue;
    if (!blocks.some((other) => other !== track && collide(track, other))) continue;
    track.lift = (tallest + LIFT_GAP) * ((dx || dy) > 0 ? 1 : 2);
    track.position = { ...move, duration: move.duration * LIFT_TIME };
  }

  const movedUntil = Math.max(moveStart, ...staying.filter(([, t]) => moves(t.from, t.to)).map(([, t]) => end(t.position)));
  const afterMoves = moveStart + (movedUntil - moveStart) * OVERLAP;
  const growStart = blocks.some((t) => t.lift > 0) ? movedUntil : afterMoves;
  for (const [id, track] of staying) {
    // Growing marks a block as important, so it waits until the pointer has arrived.
    if (kinds.get(id) === "block" && track.to.h > track.from.h) track.size = { ...move, start: growStart };
    tracks.set(id, track);
  }

  const entering = [...targets].filter(([id]) => !from.poses.has(id));
  const gap = Math.min(STAGGER, MAX_STAGGER / Math.max(1, entering.length));
  entering.forEach(([id, to], index) => {
    const enter: Timing = { start: afterMoves + index * gap, duration: motionTokens.enter.duration, ease: eases.enter };
    // Growing past full size is a nice pop for blocks; opacity and arrows must not overshoot.
    const fade: Timing = { ...enter, ease: smooth };
    tracks.set(id, { from: { ...to, h: 0, o: 0 }, to, position: enter, size: enter, opacity: fade, lift: 0 });
  });

  const changed = [...tracks.values()].filter(({ from: a, to: b }) => (Object.keys(a) as (keyof Pose)[]).some((k) => a[k] !== b[k]));
  const camera: Timing = { start: moveStart, duration: motionTokens.camera.duration, ease: eases.camera };
  const cameraMoves = (Object.keys(view) as (keyof View)[]).some((k) => view[k] !== from.view[k]);
  const duration = Math.max(
    0,
    cameraMoves ? end(camera) : 0,
    ...changed.map((t) => Math.max(end(t.position), end(t.size), end(t.opacity))),
  );

  function at(now: number): Frame {
    const poses: Poses = new Map();
    for (const [id, track] of tracks) {
      const { from: a, to: b, lift } = track;
      const raw = progress(track.position, now);
      // A lifted block goes up, across, then down.
      const across = lift ? eases.move(clamp((raw - 0.2) / 0.6)) : eased(track.position, now);
      const size = eased(track.size, now);
      poses.set(id, {
        x: lerp(a.x, b.x, raw === 1 ? 1 : across),
        y: lerp(a.y, b.y, raw === 1 ? 1 : across),
        z: lerp(a.z, b.z, raw === 1 ? 1 : across) + lift * Math.min(smooth(raw / 0.3), smooth((1 - raw) / 0.3)),
        w: lerp(a.w, b.w, size),
        d: lerp(a.d, b.d, size),
        h: lerp(a.h, b.h, size),
        o: lerp(a.o, b.o, eased(track.opacity, now)),
      });
    }
    const p = eased(camera, now);
    const [f, v] = [from.view, view];
    return { poses, view: { x: lerp(f.x, v.x, p), y: lerp(f.y, v.y, p), w: lerp(f.w, v.w, p), h: lerp(f.h, v.h, p) } };
  }

  return { duration, at };
}
