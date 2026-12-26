import { useSyncExternalStore } from "react";

const EVENT = "stepchange";

function subscribe(onChange: () => void) {
  addEventListener("hashchange", onChange);
  addEventListener(EVENT, onChange);
  return () => {
    removeEventListener("hashchange", onChange);
    removeEventListener(EVENT, onChange);
  };
}

/** The current step, kept in the address as #step-3 so any step can be linked to. Counted from 0. */
export function useStep(total: number) {
  const hash = useSyncExternalStore(subscribe, () => location.hash, () => "");
  const wanted = Number(/^#step-(\d+)$/.exec(hash)?.[1] ?? 1) - 1;
  return Math.min(Math.max(wanted, 0), total - 1);
}

export function goToStep(index: number) {
  // Replacing keeps the browser's Back button for leaving the lesson, not for undoing steps.
  history.replaceState(history.state, "", `#step-${index + 1}`);
  dispatchEvent(new Event(EVENT));
}
