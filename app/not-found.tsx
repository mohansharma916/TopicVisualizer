import Link from "next/link";
import styles from "./page.module.css";

export default function NotFound() {
  return (
    <main className={styles.main}>
      <h1>There is no page here</h1>
      <p>The address may be mistyped, or the page may have moved.</p>
      <Link className={styles.lesson} href="/">
        Go to the home page
      </Link>
    </main>
  );
}
