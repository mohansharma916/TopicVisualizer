"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import styles from "./form.module.css";

const problems: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email address and password do not belong together.",
  EMAIL_NOT_VERIFIED: "Confirm your email address first. We have sent you the link again.",
  PASSWORD_TOO_SHORT: "The password needs at least 8 characters.",
  INVALID_EMAIL: "That is not an email address.",
  INVALID_TOKEN: "This link has been used already, or is too old. Ask for a new one.",
};
type Problem = { code?: string; status?: number } | null;
export const explain = (error: Problem) =>
  (error?.code && problems[error.code]) ||
  (error?.status === 429 ? "Too many tries. Wait a minute, then try again." : "That did not work. Check your connection and try again.");

/** A form that sends one thing, and says so when that fails. `onSend` gives back the problem, if there is one. */
export function Form({ button, onSend, children }: { button: string; onSend: (fields: Record<string, string>) => Promise<string | void>; children?: ReactNode }) {
  const [problem, setProblem] = useState<string>();
  const [isBusy, setIsBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsBusy(true);
    setProblem(undefined);
    try {
      setProblem((await onSend(Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>)) || undefined);
    } catch {
      setProblem(explain(null));
    }
    setIsBusy(false);
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      {children}
      <button type="submit" disabled={isBusy}>
        {isBusy ? "One moment" : button}
      </button>
      <p role="alert">{problem}</p>
    </form>
  );
}
