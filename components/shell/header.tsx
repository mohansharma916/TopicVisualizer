import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { lessonLinks } from "@/lib/lessons";
import { siteName } from "@/lib/site";
import { LessonSearch } from "./lesson-search";
import styles from "./header.module.css";

export function Header() {
  return (
    <header className={styles.header}>
      <Link href="/">{siteName}</Link>
      <div className={styles.tools}>
        <LessonSearch lessons={lessonLinks} />
        <ThemeToggle />
      </div>
    </header>
  );
}
