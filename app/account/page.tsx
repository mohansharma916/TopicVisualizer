import type { Metadata } from "next";
import { Suspense } from "react";
import { Account } from "./account";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default function AccountPage() {
  return (
    <main className={styles.main}>
      <Suspense>
        <Account />
      </Suspense>
    </main>
  );
}
