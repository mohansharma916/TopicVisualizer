import Link from "next/link";
import { lessonPath } from "@/lib/lesson";
import { lessons } from "@/lib/lessons";
import styles from "./page.module.css";

export default function Home() {
  return (
    <main className={styles.main}>
      <h1>See how it works</h1>
      <p>
        Algorithms, system design, protocols and electronics, explained one
        moving picture at a time.
      </p>
      <ul className={styles.lessons}>
        {lessons.map((lesson) => (
          <li key={lesson.slug}>
            <Link className={styles.lesson} href={lessonPath(lesson)}>
              {lesson.title}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
