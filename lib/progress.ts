import { useSyncExternalStore } from "react";
import { track } from "./track";

type LessonProgress = { step: number; furthest: number; total: number; done: boolean; at: number };
export type Progress = Record<string, LessonProgress>;

const KEY = "progress";
export const PROGRESS_EVENT = "progresschange";
const NONE: Progress = {};

/** The last part of a lesson's address. It stays the same when a lesson moves to another subject. */
export const lessonId = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Two devices can disagree. A finished lesson stays finished, the furthest step wins, and the newest visit says where to continue. The same rule is in `save_progress` in the database. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  const merged = { ...a };
  for (const [id, theirs] of Object.entries(b)) {
    const ours = merged[id];
    merged[id] = ours
      ? { ...(theirs.at > ours.at ? theirs : ours), furthest: Math.max(ours.furthest, theirs.furthest), done: ours.done || theirs.done }
      : theirs;
  }
  return merged;
}

/** Reads saved progress, dropping anything that is not in the expected form. */
export function parseProgress(saved: string | null): Progress {
  try {
    const entries = Object.entries(JSON.parse(saved ?? "{}") as Record<string, Partial<LessonProgress> | null>);
    return entries
      .filter(([, p]) => p && [p.step, p.furthest, p.total, p.at].every(Number.isInteger))
      // It used to be kept by address, so a lesson that has moved can be in it twice.
      .reduce<Progress>((all, [path, p]) => mergeProgress(all, { [lessonId(path)]: p as LessonProgress }), {});
  } catch {
    return NONE;
  }
}

let lastSaved: string | null = null;
let lastProgress = NONE;

export function readProgress(): Progress {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // Storage can be blocked; lessons still work, without saved progress.
  }
  if (saved !== lastSaved) {
    lastSaved = saved;
    lastProgress = parseProgress(saved);
  }
  return lastProgress;
}

function subscribe(onChange: () => void) {
  addEventListener("storage", onChange); // another tab
  addEventListener(PROGRESS_EVENT, onChange);
  return () => {
    removeEventListener("storage", onChange);
    removeEventListener(PROGRESS_EVENT, onChange);
  };
}

/** Saved progress by `lessonId`. Empty on the server and until the page is ready. */
export const useProgress = () => useSyncExternalStore(subscribe, readProgress, () => NONE);

/** Replaces all saved progress. Gives back whether that worked. */
export function writeProgress(progress: Progress) {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    return false;
  }
  dispatchEvent(new Event(PROGRESS_EVENT));
  return true;
}

/** Records that the learner moved to a step, counted from 0. */
export function saveStep(path: string, step: number, total: number) {
  const progress = readProgress();
  const before = progress[lessonId(path)];
  const furthest = Math.max(step, before?.furthest ?? 0);
  const done = before?.done || step === total - 1;
  if (!writeProgress({ ...progress, [lessonId(path)]: { step, furthest, total, done, at: Date.now() } })) return;

  if (!before) track("Lesson started", { lesson: path });
  track("Step shown", { lesson: path, step: step + 1 });
  if (done && !before?.done) track("Lesson finished", { lesson: path });
}

/** The lesson the learner was last in the middle of, if any. */
export function unfinished(progress: Progress) {
  return Object.entries(progress)
    .filter(([, p]) => !p.done)
    .sort(([, a], [, b]) => b.at - a.at)[0];
}
