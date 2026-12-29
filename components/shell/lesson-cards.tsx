import Link from "next/link";
import { Picture } from "@/components/scene/picture";
import { lessonPath, type Lesson } from "@/lib/lesson";
import { coverScene, needsAccount } from "@/lib/lessons";
import { LessonStatus } from "./lesson-list";
import styles from "./lesson-cards.module.css";

/** Lessons as pictures with a title and a one-sentence summary. */
export function LessonCards({ lessons }: { lessons: Lesson[] }) {
  return (
    <ol className={styles.cards}>
      {lessons.map((lesson) => {
        const path = lessonPath(lesson);
        return (
          <li key={path}>
            <div className={styles.picture}>
              <Picture scene={coverScene(lesson)} />
            </div>
            <h3>
              <Link href={path}>{lesson.title}</Link>
            </h3>
            <p>{lesson.intro.split(". ")[0]}.</p>
            <p className={styles.status}>
              <LessonStatus path={path} />
              {needsAccount(lesson) && <span className={styles.account}>Free account</span>}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
