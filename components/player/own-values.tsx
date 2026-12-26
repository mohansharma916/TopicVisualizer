"use client";

import { useState, type FormEvent } from "react";
import type { BuildSteps, Lesson } from "@/lib/lesson";
import type { Run } from "./lesson-player";
import styles from "./lesson-player.module.css";

type Props = {
  lesson: Pick<Lesson, "subject" | "slug">;
  fields: NonNullable<Lesson["input"]>;
  isOwn: boolean;
  onRun: (run: Run | null) => void;
};

/** Lets learners run the lesson's algorithm on their own values. */
export function OwnValues({ lesson, fields, isOwn, onRun }: Props) {
  const [error, setError] = useState<string | null>(null);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    let build: BuildSteps;
    try {
      // The algorithm is only downloaded by learners who use it.
      ({ build } = await import(`@/content/${lesson.subject}/${lesson.slug}.ts`));
    } catch {
      setError("This could not be loaded. Check your connection and try again.");
      return;
    }
    const result = build(values);
    if ("error" in result) {
      setError(result.error);
    } else {
      setError(null);
      onRun(result);
    }
  }

  return (
    <form className={styles.own} onSubmit={run} aria-labelledby="own-values">
      <h2 id="own-values">Try your own</h2>
      {fields.map(({ name, label, value }) => (
        <label key={name}>
          {label}
          <input name={name} defaultValue={value} autoComplete="off" aria-describedby={error ? "own-error" : undefined} />
        </label>
      ))}
      <button type="submit">Show the steps</button>
      {isOwn && (
        <button type="button" onClick={() => onRun(null)}>
          Return to the lesson
        </button>
      )}
      <p id="own-error" role="alert">
        {error}
      </p>
    </form>
  );
}
