import { useEffect, useState } from "react";
import type { LessonLink } from "./lesson";

let list: Promise<LessonLink[]> | undefined;

function load() {
  list ??= fetch("/lessons.json").then((response) => {
    if (!response.ok) throw new Error(`The list of lessons answered ${response.status}`);
    return response.json();
  });
  // Do not keep a failure: the next time it opens, it tries again.
  list.catch(() => (list = undefined));
  return list;
}

/** Every lesson, fetched once, the first time that somebody needs it. */
export function useLessons(isNeeded: boolean) {
  const [lessons, setLessons] = useState<LessonLink[]>();
  const [hasFailed, setHasFailed] = useState(false);
  useEffect(() => {
    if (!isNeeded || lessons) return;
    load().then(
      (all) => {
        setLessons(all);
        setHasFailed(false);
      },
      () => setHasFailed(true),
    );
  }, [isNeeded, lessons]);
  return { lessons, message: lessons ? undefined : hasFailed ? "The lessons could not be loaded. Close this and try again." : "Loading the lessons" };
}
