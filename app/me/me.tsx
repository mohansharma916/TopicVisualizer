"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Asked } from "@/app/api/questions/route";
import { QuestionBox } from "@/components/player/question-box";
import { StartButton } from "@/components/shell/start-button";
import { backend, signInPath, today, useUser } from "@/lib/backend";
import { subjects } from "@/lib/lesson";
import { lessonId, useProgress } from "@/lib/progress";
import { daysInARow } from "@/lib/streak";
import { useLessons } from "@/lib/use-lessons";
import styles from "./page.module.css";

type Mine = { bookmarks: string[]; days: string[]; due: Asked[] };

async function load(): Promise<Mine> {
  const connection = await backend();
  const [bookmarks, days, due] = await Promise.all([
    connection.from("bookmarks").select("lesson").order("created_at", { ascending: false }),
    connection.from("study_days").select("day").order("day", { ascending: false }).limit(1000),
    // shortcut: ten at a time, the rest shows up at the next visit
    connection.from("answers").select("question").lte("due_at", new Date().toISOString()).order("due_at").limit(10),
  ]);
  const failed = [bookmarks, days, due].find(({ error }) => error);
  if (failed) throw failed.error;
  const ids = (due.data as { question: string }[]).map(({ question }) => question);
  const response = ids.length > 0 ? await fetch(`/api/questions?ids=${ids.join(",")}`) : undefined;
  return {
    bookmarks: (bookmarks.data as { lesson: string }[]).map(({ lesson }) => lesson),
    days: (days.data as { day: string }[]).map(({ day }) => day),
    due: response?.ok ? await response.json() : [],
  };
}

export function Me() {
  const user = useUser();
  const progress = useProgress();
  const { lessons, message } = useLessons(true);
  const [mine, setMine] = useState<Mine | "failed">();
  const id = user?.id;

  useEffect(() => {
    if (id) load().then(setMine, () => setMine("failed"));
  }, [id]);

  if (user === undefined) return <p role="status">One moment</p>;
  if (user === null)
    return (
      <p>
        <Link href={signInPath("/me")}>Sign in</Link> to see your lessons, bookmarks and questions here.
      </p>
    );
  if (!lessons) return <p role="status">{message}</p>;
  if (mine === "failed") return <p role="alert">Your page could not be loaded. Check your connection, then open it again.</p>;
  if (!mine) return <p role="status">One moment</p>;

  const row = daysInARow(mine.days, today());
  const groups = Object.entries(Object.groupBy(lessons, ({ subject }) => subject)).map(([subject, list]) => ({
    subject: subject as keyof typeof subjects,
    all: list!.length,
    done: list!.filter(({ path }) => progress[lessonId(path)]?.done).length,
  }));
  const kept = mine.bookmarks.flatMap((slug) => lessons.find(({ path }) => lessonId(path) === slug) ?? []);

  return (
    <>
      <p>{row > 1 ? `${row} days in a row.` : row === 1 ? "You have started. Come back tomorrow to make it two days in a row." : "Finish a step today to start a row of days."}</p>
      <StartButton lessons={lessons} />

      <section>
        <h2>Practise again</h2>
        {mine.due.length === 0 && <p>Nothing for today. Questions you get wrong come back here after a day.</p>}
        {mine.due.map(({ id, lesson, ...question }) => (
          <div key={id}>
            <QuestionBox question={question} id={id} from="/me" />
            <p>
              Lesson: <Link href={lesson.path}>{lesson.title}</Link>
            </p>
          </div>
        ))}
      </section>

      <section>
        <h2>Finished</h2>
        <ul className={styles.finished}>
          {groups.map(({ subject, all, done }) => (
            <li key={subject}>
              <Link href={`/${subject}`}>{subjects[subject]}</Link>
              <progress value={done} max={all} aria-label={`${subjects[subject]}: ${done} of ${all} finished`} />
              <span>
                {done} of {all}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Bookmarks</h2>
        {kept.length === 0 ? (
          <p>Press Bookmark on a lesson to find it here.</p>
        ) : (
          <ul>
            {kept.map(({ path, title }) => (
              <li key={path}>
                <Link href={path}>{title}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Link href="/account">Your account and data</Link>
    </>
  );
}
