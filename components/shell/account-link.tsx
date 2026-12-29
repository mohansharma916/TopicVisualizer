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
  const href = user ? "/me" : isElsewhere ? signInPath(path) : "/account";
  const isCurrent = path === "/account" || path === "/me";
  return (
    <Link
      href={href}
      prefetch={false}
      className={styles.account}
      data-signed-in={user ? "true" : undefined}
      data-pending={user === undefined ? "true" : undefined}
      aria-current={isCurrent ? "page" : undefined}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="7" r="3.2" />
        <path d="M4.2 17c.8-3 3.1-4.5 5.8-4.5s5 1.5 5.8 4.5" />
      </svg>
      <span>{user ? "My page" : "Sign in"}</span>
    </Link>
  );
}
