"use client";

import { useEffect, useRef, useState } from "react";
import type { BuildSteps, Lesson } from "@/lib/lesson";
import type { Run } from "./lesson-player";
import styles from "./lesson-player.module.css";

type Props = { lesson: Pick<Lesson, "subject" | "slug">; fields: NonNullable<Lesson["input"]>; onRun: (run: Run | null) => void };

/** Sliders that change the numbers in every step of the lesson, while you drag. */
export function Sliders({ lesson: { subject, slug }, fields, onRun }: Props) {
  const start = Object.fromEntries(fields.map(({ name, value }) => [name, value]));
  const [values, setValues] = useState(start);
  const build = useRef<BuildSteps>(null);

  useEffect(() => {
    // Loaded ahead, so that the first drag already answers at once. If it fails, the first drag tries again.
    import(`@/content/${subject}/${slug}.ts`).then((file) => (build.current = file.build)).catch(() => {});
  }, [subject, slug]);

  async function change(next: typeof values) {
    setValues(next);
    build.current ??= (await import(`@/content/${subject}/${slug}.ts`)).build as BuildSteps;
    const result = build.current(next);
    if (!("error" in result)) onRun(result);
  }

  return (
    <div className={styles.own} role="group" aria-labelledby="sliders">
      <h2 id="sliders">Change the circuit</h2>
      {fields.map(({ name, label, range }) => (
        // Tied by id: a label around both would belong to the output, which comes first.
        <label key={name} htmlFor={`slider-${name}`} className={styles.slider}>
          <span>
            {label} <output>{`${values[name]} ${range!.unit}`}</output>
          </span>
          <input
            id={`slider-${name}`}
            type="range"
            {...{ min: range!.min, max: range!.max, step: range!.step }}
            value={values[name]}
            aria-valuetext={`${values[name]} ${range!.unit}`}
            onChange={(event) => change({ ...values, [name]: event.target.value })}
          />
        </label>
      ))}
      <button
        type="button"
        onClick={() => {
          setValues(start);
          onRun(null);
        }}
      >
        Reset
      </button>
    </div>
  );
}
