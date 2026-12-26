import { track } from "@vercel/analytics";
import { useSyncExternalStore } from "react";

type LessonProgress = { step: number; furthest: number; total: number; done: boolean; at: number };
export type Progress = Record<string, LessonProgress>;

const KEY = "progress";
const EVENT = "progresschange";
const NONE: Progress = {};

/** Reads saved progress, dropping anything that is not in the expected form. */
export function parseProgress(saved: string | null): Progress {
  try {
    const entries = Object.entries(JSON.parse(saved ?? "{}") as Record<string, Partial<LessonProgress> | null>);
    return Object.fromEntries(
      entries.filter(([, p]) => p && [p.step, p.furthest, p.total, p.at].every(Number.isInteger)),
    ) as Progress;
  } catch {
    return NONE;
  }
}

let lastSaved: string | null = null;
let lastProgress = NONE;

function read(): Progress {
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
  addEventListener(EVENT, onChange);
  return () => {
    removeEventListener("storage", onChange);
    removeEventListener(EVENT, onChange);
  };
}

/** Saved progress by lesson address. Empty on the server and until the page is ready. */
export const useProgress = () => useSyncExternalStore(subscribe, read, () => NONE);

/** Records that the learner moved to a step, counted from 0. */
export function saveStep(path: string, step: number, total: number) {
  const progress = read();
  const before = progress[path];
  const furthest = Math.max(step, before?.furthest ?? 0);
  const done = before?.done || step === total - 1;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...progress, [path]: { step, furthest, total, done, at: Date.now() } }));
  } catch {
    return;
  }
  dispatchEvent(new Event(EVENT));

  // Counts only, no names or ids. Sent only on Vercel, where the analytics script is loaded.
  if (!before) track("Lesson started", { lesson: path });
  if (furthest > (before?.furthest ?? 0)) track("Step reached", { lesson: path, step: furthest + 1 });
  if (done && !before?.done) track("Lesson finished", { lesson: path });
}

/** The lesson the learner was last in the middle of, if any. */
export function unfinished(progress: Progress) {
  return Object.entries(progress)
    .filter(([, p]) => !p.done)
    .sort(([, a], [, b]) => b.at - a.at)[0];
}
