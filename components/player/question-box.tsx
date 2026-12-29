"use client";

import { useId, useState } from "react";
import type { Question } from "@/lib/lesson";
import { saveAnswer } from "@/lib/backend";
import { track } from "@/lib/track";
import styles from "./question-box.module.css";

type Props = {
  question: Question;
  /** Its fixed name, to ask it again later: the lesson or page, and its place there. New questions go to the end of a list. */
  id: string;
  /** The page it is on, for counting how often questions are answered. */
  from: string;
  onFirstTry?: (isRight: boolean) => void;
};

/** A question the learner may answer, and try again as often as they like. */
export function QuestionBox({ question: { ask, options, answer, why }, id: name, from, onFirstTry }: Props) {
  const [chosen, setChosen] = useState<number | null>(null);
  const isRight = chosen === answer;
  const id = useId();

  function choose(option: number) {
    track("Question answered", { page: from, question: ask, answer: options[option], right: option === answer, first: chosen === null });
    if (chosen === null) {
      saveAnswer(name, option === answer);
      onFirstTry?.(option === answer);
    }
    setChosen(option);
  }

  return (
    <section className={styles.question} aria-labelledby={id}>
      <h3 id={id}>{ask}</h3>
      <div className={styles.options}>
        {options.map((option, i) => (
          <button key={option} type="button" aria-pressed={chosen === i} data-right={chosen === i ? isRight : undefined} onClick={() => choose(i)}>
            {option}
          </button>
        ))}
      </div>
      <p role="status">
        {chosen !== null && (
          <>
            <strong>{isRight ? "Right." : "Not quite."}</strong> {isRight ? why : "Try another answer."}
          </>
        )}
      </p>
    </section>
  );
}
