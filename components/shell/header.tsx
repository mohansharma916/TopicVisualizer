import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import styles from "./header.module.css";

export function Header() {
  return (
    <header className={styles.header}>
      <Link href="/">TopicVisualizer</Link>
      <ThemeToggle />
    </header>
  );
}
