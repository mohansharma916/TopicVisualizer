import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LessonPlayer } from "@/components/player/lesson-player";
import { lessonPath } from "@/lib/lesson";
import { findLesson, lessons } from "@/lib/lessons";
import { siteUrl } from "@/lib/site";
import styles from "./page.module.css";

export const dynamicParams = false;

export function generateStaticParams() {
  return lessons.map(({ subject, slug }) => ({ subject, lesson: slug }));
}

async function lessonFrom(params: PageProps<"/[subject]/[lesson]">["params"]) {
  const { subject, lesson } = await params;
  return findLesson(subject, lesson) ?? notFound();
}

export async function generateMetadata({ params }: PageProps<"/[subject]/[lesson]">): Promise<Metadata> {
  const lesson = await lessonFrom(params);
  const url = lessonPath(lesson);
  return {
    title: { absolute: lesson.seoTitle },
    description: lesson.description,
    alternates: { canonical: url },
    openGraph: { type: "article", url, title: lesson.seoTitle, description: lesson.description },
    twitter: { card: "summary_large_image" },
  };
}

export default async function LessonPage({ params }: PageProps<"/[subject]/[lesson]">) {
  const { notes, ...lesson } = await lessonFrom(params);
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "LearningResource",
    name: lesson.title,
    description: lesson.description,
    url: new URL(lessonPath(lesson), siteUrl).href,
    learningResourceType: "Interactive lesson",
    teaches: lesson.title,
    inLanguage: "en",
    isAccessibleForFree: true,
  };

  return (
    <main className={styles.main}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }}
      />
      <LessonPlayer lesson={lesson} />
      <article className={styles.notes}>
        <section>
          <h2>{lesson.title}, step by step</h2>
          <ol className={styles.steps}>
            {lesson.steps.map(({ title, text, callout }) => (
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
      </article>
    </main>
  );
}
