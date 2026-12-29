"use client";

import { useEffect, useState } from "react";
import { backend, useUser } from "@/lib/backend";
import { track } from "@/lib/track";
import styles from "./lesson-player.module.css";

/** Keeps a lesson for later, for people with an account. */
export function Bookmark({ lesson }: { lesson: string }) {
  const id = useUser()?.id;
  const [isKept, setIsKept] = useState<boolean>();

  useEffect(() => {
    if (!id) return;
    let isCurrent = true;
    backend()
      .then((connection) => connection.from("bookmarks").select("lesson").eq("lesson", lesson))
      .then(({ data }) => isCurrent && data && setIsKept(data.length > 0))
      .catch(() => {}); // Without an answer there is no button.
    return () => void (isCurrent = false);
  }, [id, lesson]);

  if (!id || isKept === undefined) return null;
  async function change() {
    const table = (await backend()).from("bookmarks");
    const { error } = isKept ? await table.delete().eq("lesson", lesson) : await table.insert({ lesson });
    if (error) return; // The button says what is saved, so that nobody leaves too early.
    setIsKept(!isKept);
    track(isKept ? "Bookmark removed" : "Bookmarked", { lesson });
  }
  return (
    <button type="button" aria-pressed={isKept} onClick={change} className={styles.bookmark}>
      {isKept ? "Bookmarked" : "Bookmark"}
    </button>
  );
}
