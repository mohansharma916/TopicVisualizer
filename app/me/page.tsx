import type { Metadata } from "next";
import { Me } from "./me";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "My page", robots: { index: false } };

export default function MyPage() {
  return (
    <main className={styles.main}>
      <h1>My page</h1>
      <Me />
    </main>
  );
}
