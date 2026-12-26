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
      {lessons.map((lesson) => (
        <Link key={lesson.slug} className={styles.lesson} href={lessonPath(lesson)}>
          Start with {lesson.title}
        </Link>
      ))}
    </main>
  );
}
