import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { siteName } from "@/lib/site";
import { AccountLink } from "./account-link";
import { CourseMenu } from "./course";
import { LessonSearch } from "./lesson-search";
import { Tabs } from "./tabs";
import styles from "./header.module.css";

export function Header() {
  return (
    <header className={styles.header}>
      <CourseMenu />
      <Link href="/" className={styles.name}>
        {siteName}
      </Link>
      <Tabs />
      <div className={styles.tools}>
        <LessonSearch />
        <ThemeToggle />
        <AccountLink />
      </div>
    </header>
  );
}
