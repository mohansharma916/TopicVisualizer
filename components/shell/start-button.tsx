"use client";

import Link from "next/link";
import type { LessonLink } from "@/lib/lesson";
import { unfinished, useProgress } from "@/lib/progress";
import styles from "./start-button.module.css";

/** Offers the lesson the learner is in the middle of, or the next one they have not finished. */
export function StartButton({ lessons }: { lessons: LessonLink[] }) {
  const progress = useProgress();
  const [path, saved] = unfinished(progress) ?? [];
  const current = lessons.find((lesson) => lesson.path === path);
  const next = lessons.find((lesson) => !progress[lesson.path]?.done) ?? lessons[0];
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
