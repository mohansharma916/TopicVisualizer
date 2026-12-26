import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { lessonLinks } from "@/lib/lessons";
import { siteName } from "@/lib/site";
import { CourseMenu } from "./course";
import { LessonSearch } from "./lesson-search";
import { Tabs } from "./tabs";
import styles from "./header.module.css";

export function Header() {
  return (
    <header className={styles.header}>
      <CourseMenu lessons={lessonLinks} />
      <Link href="/" className={styles.name}>
        {siteName}
      </Link>
      <Tabs />
      <div className={styles.tools}>
        <LessonSearch lessons={lessonLinks} />
        <ThemeToggle />
      </div>
    </header>
  );
}
