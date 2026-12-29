import type { Lesson } from "@/lib/lesson";
import { lessonTakeaway } from "@/lib/seo";
import styles from "./page.module.css";

/** A lesson as text: its takeaway, steps, Q&A and what there is to know beyond them. */
export function Notes({ lesson }: { lesson: Pick<Lesson, "title" | "intro" | "steps" | "notes" | "questions"> }) {
  const { title, steps, notes, questions } = lesson;
  const takeaway = lessonTakeaway(lesson);

  return (
    <>
      <aside className={styles.tldr} aria-labelledby="tldr-heading" data-tldr="">
        <h2 id="tldr-heading">Key takeaway</h2>
        <p>{takeaway}</p>
      </aside>
      <section>
        <h2>{title}, step by step</h2>
        <ol className={styles.steps}>
          {steps.map(({ title, text, callout }) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>
                {text} {callout?.text}
              </p>
            </li>
          ))}
        </ol>
      </section>
      {notes.map(({ title, paragraphs, list, code }) => (
        <section key={title}>
          <h2>{title}</h2>
          {paragraphs?.map((text) => <p key={text}>{text}</p>)}
          {list && (
            <ul>
              {list.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
          {code?.map(({ language, source }) => (
            <figure key={language}>
              <figcaption>{language}</figcaption>
              <pre tabIndex={0}>
                <code>{source}</code>
              </pre>
            </figure>
          ))}
        </section>
      ))}
      {questions.length > 0 && (
        <section aria-labelledby="qa-heading">
          <h2 id="qa-heading">Quick check Q&amp;A</h2>
          <dl className={styles.qa}>
            {questions.map((q) => (
              <div key={q.ask}>
                <dt>{q.ask}</dt>
                <dd>
                  <strong>{q.options[q.answer]}</strong> — {q.why}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}
