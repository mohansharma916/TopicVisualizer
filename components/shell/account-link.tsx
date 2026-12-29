"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signInPath, useUser } from "@/lib/backend";
import styles from "./header.module.css";

/** To the account page. After signing in there, people come back to where they were. */
export function AccountLink() {
  const path = usePathname();
  const user = useUser();
  if (!process.env.AMPLIFY_BACKEND_URL) return null;
  const isElsewhere = path !== "/account" && path !== "/";
  return (
    <Link href={user ? "/me" : isElsewhere ? signInPath(path) : "/account"} prefetch={false} className={styles.account}>
      {user ? "My page" : "Sign in"}
    </Link>
  );
}
