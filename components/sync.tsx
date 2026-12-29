"use client";

import { useEffect } from "react";
import { pull, push, useUser } from "@/lib/backend";
import { PROGRESS_EVENT } from "@/lib/progress";

const EVERY = 30_000;

/** Keeps progress in the account while somebody is signed in. Seldom, so that the database can sleep in between. */
export function Sync() {
  const id = useUser()?.id;
  useEffect(() => {
    if (!id) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(timer);
      timer = undefined;
      push().catch(() => {}); // It stays in this browser, and is sent with the next change.
    };
    const onProgress = () => (timer ??= setTimeout(save, EVERY));
    const onHide = () => document.visibilityState === "hidden" && save();
    pull()
      .catch(() => {})
      .then(() => addEventListener(PROGRESS_EVENT, onProgress));
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearTimeout(timer);
      removeEventListener(PROGRESS_EVENT, onProgress);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [id]);
  return null;
}
