"use client";

import Link from "next/link";
import type { LessonLink } from "@/lib/lesson";
import { lessonId, unfinished, useProgress } from "@/lib/progress";
import styles from "./start-button.module.css";

/** Offers the lesson the learner is in the middle of, or the next one they have not finished. */
export function StartButton({ lessons }: { lessons: LessonLink[] }) {
  const progress = useProgress();
  const [id, saved] = unfinished(progress) ?? [];
  const current = lessons.find((lesson) => lessonId(lesson.path) === id);
  const next = lessons.find((lesson) => !progress[lessonId(lesson.path)]?.done) ?? lessons[0];
  return current && saved ? (
    <Link className={styles.start} href={`${current.path}#step-${saved.step + 1}`}>
      Continue {current.title}
    </Link>
  ) : (
    <Link className={styles.start} href={next.path}>
      Start with {next.title}
    </Link>
  );
}
