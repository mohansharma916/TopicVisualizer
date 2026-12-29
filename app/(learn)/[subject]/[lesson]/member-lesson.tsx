"use client";

import { useEffect, useState, type ReactNode } from "react";
import { LessonPlayer } from "@/components/player/lesson-player";
import { useUser } from "@/lib/backend";
import { lessonPath, type Lesson } from "@/lib/lesson";
import { Notes } from "./notes";
import styles from "./page.module.css";

type Props = {
  /** Its first steps, which everybody can see. */
  preview: Lesson;
  /** How many steps the whole lesson has. */
  total: number;
  next: { path: string; label: string };
  children: ReactNode;
};

/** A lesson that needs an account: the first steps for everybody, and the rest from our server for people who are signed in. */
export function MemberLesson({ preview, total, next, children }: Props) {
  const user = useUser();
  const [whole, setWhole] = useState<Lesson | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const path = lessonPath(preview);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let isCurrent = true;
    fetch(`/api/lessons${path}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`The lesson answered ${response.status}`))))
      .then(
        (lesson: Lesson) => isCurrent && setWhole(lesson),
        () => isCurrent && setHasFailed(true),
      );
    return () => void (isCurrent = false);
  }, [userId, path, tries]);

  const lesson = (user && whole) || preview;
  const state = lesson !== preview ? undefined : !user ? "signed-out" : hasFailed ? "failed" : "loading";
  return (
    <>
      <LessonPlayer
        lesson={lesson}
        next={next}
        rest={
          state && {
            total,
            state,
            retry: () => {
              setHasFailed(false);
              setTries(tries + 1);
            },
          }
        }
      />
      <article className={styles.notes}>
        <Notes lesson={lesson} />
        {children}
      </article>
    </>
  );
}
