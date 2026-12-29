"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./header.module.css";

export type Pillar = "topics" | "simulator" | "labs";

const pillars: { id: Pillar; path: string; name: string }[] = [
  { id: "topics", path: "/", name: "See Topics in Action" },
  { id: "simulator", path: "/simulator", name: "System Design Simulator" },
  { id: "labs", path: "/labs", name: "Server Labs" },
];

const drawerExtras = [
  { path: "/practice", name: "Practice" },
  { path: "/compare", name: "Compare" },
  { path: "/cheatsheets", name: "Cheat sheets" },
  { path: "/simulator/challenges", name: "Challenges" },
  { path: "/simulator/sandbox", name: "Free Sandbox" },
];

export function activePillar(pathname: string): Pillar {
  if (pathname.startsWith("/simulator")) return "simulator";
  if (pathname.startsWith("/labs")) return "labs";
  return "topics";
}

/** Three primary workspace modes in the header bar; inside the mobile drawer also surfaces key sub-pages. */
export function Tabs({ onOpen }: { onOpen?: () => void }) {
  const current = usePathname();
  const active = activePillar(current);
  return (
    <nav className={styles.tabs} aria-label="Main">
      {pillars.map((pillar) => (
        <Link
          key={pillar.id}
          href={pillar.path}
          onClick={onOpen}
          data-open={pillar.id === active || undefined}
          aria-current={pillar.path === current ? "page" : undefined}
        >
          {pillar.name}
        </Link>
      ))}
      {onOpen &&
        drawerExtras.map((item) => (
          <Link
            key={item.path}
            href={item.path}
            onClick={onOpen}
            data-open={current.startsWith(item.path) || undefined}
            aria-current={item.path === current ? "page" : undefined}
          >
            {item.name}
          </Link>
        ))}
    </nav>
  );
}
