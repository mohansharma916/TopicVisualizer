"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./header.module.css";

const tabs = [
  { path: "/", name: "Learn" },
  { path: "/practice", name: "Practice" },
  { path: "/compare", name: "Compare" },
  { path: "/cheatsheets", name: "Cheat sheets" },
  { path: "/pro", name: "PRO Features", pro: true },
];

/** The main parts of the site. Every page that is not in another part belongs to Learn. */
export function Tabs({ onOpen }: { onOpen?: () => void }) {
  const current = usePathname();
  const open = tabs.slice(1).find(({ path }) => current.startsWith(path)) ?? tabs[0];
  return (
    <nav className={styles.tabs} aria-label="Main">
      {tabs.map((tab) => (
        <Link
          key={tab.path}
          href={tab.path}
          onClick={onOpen}
          data-open={tab === open || undefined}
          data-pro={tab.pro || undefined}
          aria-current={tab.path === current ? "page" : undefined}
        >
          {tab.name}
        </Link>
      ))}
    </nav>
  );
}
