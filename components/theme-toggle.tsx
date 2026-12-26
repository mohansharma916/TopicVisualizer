"use client";

import styles from "./theme-toggle.module.css";

function toggleTheme() {
  const root = document.documentElement;
  const current =
    root.dataset.theme ??
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const next = current === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  try {
    localStorage.setItem("theme", next);
  } catch {
    // Storage can be blocked; the theme still changes for this visit.
  }
}

export function ThemeToggle() {
  return (
    <button type="button" className={styles.toggle} aria-label="Switch theme" onClick={toggleTheme}>
      <span>Switch </span>theme
    </button>
  );
}
