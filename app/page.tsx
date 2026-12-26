import { ThemeToggle } from "@/components/theme-toggle";
import styles from "./page.module.css";

export default function Home() {
  return (
    <main className={styles.main}>
      <h1>TopicVisualizer</h1>
      <p>
        Algorithms, system design, protocols and electronics, explained one
        moving picture at a time. The first lesson is being built.
      </p>
      <ThemeToggle />
    </main>
  );
}
