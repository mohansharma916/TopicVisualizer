"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { findLessons } from "@/lib/search";
import { track } from "@/lib/track";
import { useLessons } from "@/lib/use-lessons";
import { LessonList } from "./lesson-list";
import styles from "./lesson-search.module.css";

const useShortcut = () =>
  useSyncExternalStore(
    () => () => {},
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"),
    () => "",
  );

/** A button that opens every lesson in a dialog, with a search box to narrow them down. */
export function LessonSearch() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const shortcut = useShortcut();
  const { lessons = [], message } = useLessons(isOpen);
  const results = findLessons(lessons, query);

  function open() {
    setQuery("");
    setIsOpen(true);
    dialog.current!.showModal();
  }
  const close = () => dialog.current!.close();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      if (dialog.current!.open) close();
      else open();
    }
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, []);

  /** Arrow keys move between the search box and the results; Enter in the box opens the first one. */
  function onKeyDown(event: ReactKeyboardEvent) {
    const stops = [...dialog.current!.querySelectorAll<HTMLElement>("input, a")];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown") stops[Math.min(at + 1, stops.length - 1)].focus();
    else if (event.key === "ArrowUp") stops[Math.max(at - 1, 0)].focus();
    else if (event.key === "Enter" && at === 0) stops[1]?.click();
    else return;
    event.preventDefault();
  }

  return (
    <>
      <button type="button" className={styles.open} onClick={open} aria-keyshortcuts="Meta+K Control+K">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M14 14l4 4M9 15A6 6 0 1 0 9 3a6 6 0 0 0 0 12Z" />
        </svg>
        <span className={styles.wide}>Find a lesson</span>
        <kbd aria-hidden="true">
          {shortcut}
        </kbd>
      </button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-label="Find a lesson"
        onClose={() => {
          if (query.trim()) track("Searched", { query: query.trim().slice(0, 80), results: results.length });
          setIsOpen(false);
        }}
        onClick={(event) => {
          if (event.target === dialog.current) close(); // the backdrop
        }}
        onKeyDown={onKeyDown}
      >
        {isOpen && (
          <div className={styles.content}>
            <div className={styles.top}>
              <input
                type="search"
                autoFocus
                aria-label="Search lessons"
                placeholder="Try “sorted” or “graph”"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <button type="button" onClick={close}>
                Close
              </button>
            </div>
            <p role="status" className={results.length > 0 ? styles.hidden : undefined}>
              {message ?? (results.length > 0 ? `${results.length} found` : `No lesson matches “${query}”. Try a shorter or simpler word.`)}
            </p>
            <LessonList lessons={results} onOpen={close} />
          </div>
        )}
      </dialog>
    </>
  );
}
