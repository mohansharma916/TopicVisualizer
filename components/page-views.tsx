"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { track } from "@/lib/track";

/** Records which pages are opened, for how long they are looked at, and errors on them. */
export function PageViews() {
  const path = usePathname();

  useEffect(() => {
    let since: number | null = Date.now();
    function count() {
      const seconds = since === null ? 0 : Math.round((Date.now() - since) / 1000);
      since = null;
      if (seconds > 0) track("Time on page", { page: path, seconds });
    }
    const onChange = () => (document.visibilityState === "hidden" ? count() : (since = Date.now()));
    // Before the first `track`, which sends everything on this same event: closing the page is often the last we hear.
    document.addEventListener("visibilitychange", onChange);
    track("Page viewed");
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      count();
    };
  }, [path]);

  useEffect(() => {
    const onError = ({ message }: ErrorEvent) => track("Error", { message: message.slice(0, 200) });
    addEventListener("error", onError);
    return () => removeEventListener("error", onError);
  }, []);

  return null;
}
