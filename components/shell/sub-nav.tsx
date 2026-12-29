"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { activePillar, type Pillar } from "./tabs";
import styles from "./sub-nav.module.css";

type SubLink = { path: string; label: string; badge?: string };

const menus: Record<Pillar, { label: string; links: SubLink[] }> = {
  topics: {
    label: "Topics navigation",
    links: [
      { path: "/", label: "All Topics" },
      { path: "/practice", label: "Practice" },
      { path: "/compare", label: "Compare" },
      { path: "/cheatsheets", label: "Cheat sheets" },
    ],
  },
  simulator: {
    label: "System Design Simulator navigation",
    links: [
      { path: "/simulator", label: "Overview" },
      { path: "/simulator/challenges", label: "Challenges", badge: "10" },
      { path: "/simulator/sandbox", label: "Free Sandbox" },
      { path: "/simulator/blueprints", label: "Blueprints" },
      { path: "/simulator/saved", label: "My Saved" },
    ],
  },
  labs: {
    label: "Server Labs navigation",
    links: [
      { path: "/labs", label: "Overview" },
      { path: "/labs#linux", label: "Linux & Nginx" },
      { path: "/labs#docker", label: "Docker" },
      { path: "/labs#kubernetes", label: "Kubernetes" },
    ],
  },
};

/** Contextual sub-navigation strip shown beneath the main 3-mode header bar. */
export function SubNav() {
  const path = usePathname();
  if (path.startsWith("/embed/") || path === "/playground") return null;
  const pillar = activePillar(path);
  const { label, links } = menus[pillar];

  const isCurrent = (linkPath: string) => {
    if (linkPath === "/" || linkPath === "/simulator" || linkPath === "/labs") return path === linkPath;
    if (linkPath.includes("#")) return false;
    return path.startsWith(linkPath);
  };

  return (
    <div className={styles.bar} data-pillar={pillar}>
      <nav aria-label={label} className={styles.nav}>
        {links.map((item) => (
          <Link
            key={item.path}
            href={item.path}
            className={styles.link}
            data-active={isCurrent(item.path) || undefined}
            aria-current={path === item.path ? "page" : undefined}
          >
            <span>{item.label}</span>
            {item.badge && <span className={styles.badge}>{item.badge}</span>}
          </Link>
        ))}
      </nav>
    </div>
  );
}
