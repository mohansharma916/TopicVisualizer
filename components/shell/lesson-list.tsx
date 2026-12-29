"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { subjects, type LessonLink } from "@/lib/lesson";
import { lessonId, useProgress } from "@/lib/progress";
import styles from "./lesson-list.module.css";

/** "Finished", "Step 4 of 11", or nothing if the lesson has not been started. */
export function LessonStatus({ path }: { path: string }) {
  const lesson = useProgress()[lessonId(path)];
  if (!lesson) return null;
  return <span className={styles.status}>{lesson.done ? "Finished" : `Step ${lesson.step + 1} of ${lesson.total}`}</span>;
}

/** Links to lessons, grouped by subject, with the learner's progress. */
export function LessonList({ lessons, onOpen }: { lessons: LessonLink[]; onOpen?: () => void }) {
  const current = usePathname();
  const groups = [...new Set(lessons.map((lesson) => lesson.subject))];
  return groups.map((subject) => (
    <div key={subject} className={styles.group}>
      <p className={styles.subject}>
        {subjects[subject]}
      </p>
      <ul>
        {lessons
          .filter((lesson) => lesson.subject === subject)
          .map(({ path, title }) => (
            <li key={path}>
              <Link href={path} onClick={onOpen} aria-current={path === current ? "page" : undefined}>
                {title}
                <LessonStatus path={path} />
              </Link>
            </li>
          ))}
      </ul>
    </div>
  ));
}

export function FinishedCount({ lessons }: { lessons: LessonLink[] }) {
  const progress = useProgress();
  const finished = lessons.filter(({ path }) => progress[lessonId(path)]?.done).length;
  return (
    <p className={styles.finished}>
      {finished} of {lessons.length} finished
    </p>
  );
}
