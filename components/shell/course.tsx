"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { subjects, type LessonLink, type Subject } from "@/lib/lesson";
import { lessonId, useProgress } from "@/lib/progress";
import { useLessons } from "@/lib/use-lessons";
import { Tabs } from "./tabs";
import styles from "./course.module.css";

/** Every page with the course panel carries these for every lesson, so there is nothing more in them than it shows. */
export type CourseLesson = Pick<LessonLink, "path" | "title" | "subject">;
type Props = { lessons: CourseLesson[]; onOpen?: () => void };

function Folder({ subject, lessons, onOpen }: Props & { subject: Subject }) {
  const path = usePathname();
  const progress = useProgress();
  const isCurrent = path.split("/")[1] === subject;
  const [isOpen, setIsOpen] = useState(isCurrent);
  // Going to a lesson in another subject opens its folder. The learner may still close it.
  const [wasCurrent, setWasCurrent] = useState(isCurrent);
  if (isCurrent !== wasCurrent) {
    setWasCurrent(isCurrent);
    if (isCurrent) setIsOpen(true);
  }
  const done = lessons.filter((lesson) => progress[lessonId(lesson.path)]?.done).length;

  return (
    <details className={styles.folder} data-subject={subject} open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary>
        <span className={styles.name}>{subjects[subject]}</span>
        <span className={styles.count} aria-label={`${done} of ${lessons.length} finished`} role="img">
          {done}/{lessons.length}
        </span>
      </summary>
      {/* Only while it is open: a page need not hold the links of every subject, which the home page lists. */}
      {isOpen && (
        <ul>
          {lessons.map((lesson) => {
            const { done, furthest = 0, total = 1 } = progress[lessonId(lesson.path)] ?? {};
            return (
              <li key={lesson.path}>
                <Link href={lesson.path} onClick={onOpen} aria-current={lesson.path === path ? "page" : undefined}>
                  <span
                    className={styles.mark}
                    data-done={done || undefined}
                    style={{ "--share": furthest / Math.max(1, total - 1) } as React.CSSProperties}
                    aria-hidden="true"
                  />
                  {lesson.title}
                  {done && <span className={styles.hidden}> (finished)</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}

/** Every lesson in folders, one for each subject, with the learner's progress. */
function Course({ lessons, onOpen }: Props) {
  const progress = useProgress();
  const done = lessons.filter(({ path }) => progress[lessonId(path)]?.done).length;
  return (
    <>
      <div className={styles.folders}>
        {[...new Set(lessons.map(({ subject }) => subject))].map((subject) => (
          <Folder key={subject} subject={subject} lessons={lessons.filter((lesson) => lesson.subject === subject)} onOpen={onOpen} />
        ))}
      </div>
      <div className={styles.progress}>
        <label htmlFor={onOpen ? "progress-menu" : "progress-panel"}>Your progress</label>
        <span>
          {done} of {lessons.length}
        </span>
        <progress id={onOpen ? "progress-menu" : "progress-panel"} value={done} max={lessons.length} />
      </div>
    </>
  );
}

/** The course beside a lesson, on screens with room for it. It can be folded away. */
export function CoursePanel({ lessons }: { lessons: CourseLesson[] }) {
  const [isShown, setIsShown] = useState(true);
  return (
    <nav className={styles.panel} aria-label="Course" data-folded={!isShown || undefined}>
      <div className={styles.top}>
        {isShown && <strong>{lessons.length} lessons</strong>}
        <button type="button" aria-expanded={isShown} aria-label={isShown ? "Hide the lessons" : "Show the lessons"} onClick={() => setIsShown(!isShown)}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d={isShown ? "M12 5l-5 5 5 5" : "M8 5l5 5-5 5"} />
          </svg>
        </button>
      </div>
      {isShown && <Course lessons={lessons} />}
    </nav>
  );
}

/** The same course behind a menu button, for smaller screens. */
export function CourseMenu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const { lessons, message } = useLessons(isOpen);
  const close = () => dialog.current!.close();

  return (
    <>
      <button
        type="button"
        className={styles.menu}
        aria-label="Menu"
        onClick={() => {
          setIsOpen(true);
          dialog.current!.showModal();
        }}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3 5h14M3 10h14M3 15h14" />
        </svg>
      </button>
      <dialog
        ref={dialog}
        className={styles.drawer}
        aria-label="Menu"
        onClose={() => setIsOpen(false)}
        onClick={(event) => {
          if (event.target === dialog.current) close(); // the backdrop
        }}
      >
        {isOpen && (
          <div className={styles.inside}>
            <button type="button" onClick={close}>
              Close
            </button>
            <Tabs onOpen={close} />
            {lessons ? <Course lessons={lessons} onOpen={close} /> : <p role="status">{message}</p>}
          </div>
        )}
      </dialog>
    </>
  );
}
