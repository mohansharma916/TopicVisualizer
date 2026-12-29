"use client";

import Link from "next/link";
import { useState } from "react";
import { practiceQuestion, type Question } from "@/lib/lesson";
import { QuestionBox } from "./question-box";
import styles from "./quiz.module.css";

type Props = { questions: (Question & { lesson: { path: string; title: string } })[]; from: string };

/** Questions in a list, counting how many were right at the first try. */
export function Quiz({ questions, from }: Props) {
  const [{ tried, right }, setScore] = useState({ tried: 0, right: 0 });
  return (
    <>
      <ol className={styles.quiz}>
        {questions.map(({ lesson, ...question }, i) => (
          <li key={question.ask}>
            <QuestionBox
              question={question}
              id={practiceQuestion(from, i)}
              from={from}
              onFirstTry={(isRight) => setScore((score) => ({ tried: score.tried + 1, right: score.right + Number(isRight) }))}
            />
            <p>
              Lesson: <Link href={lesson.path}>{lesson.title}</Link>
            </p>
          </li>
        ))}
      </ol>
      <p role="status" className={styles.score}>
        {tried === 0 ? `${questions.length} questions` : `${right} of ${tried} right at the first try`}
        {tried === questions.length && ". That was the last one."}
      </p>
    </>
  );
}
