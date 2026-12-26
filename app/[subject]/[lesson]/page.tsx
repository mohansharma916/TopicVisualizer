import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LessonPlayer } from "@/components/player/lesson-player";
import { JsonLd } from "@/components/shell/json-ld";
import { FinishedCount, LessonList } from "@/components/shell/lesson-list";
import { extrasOf } from "@/lib/extras";
import { embedPath, lessonPath, subjects } from "@/lib/lesson";
import { findLesson, lessonLinks, lessons } from "@/lib/lessons";
import { absolute, breadcrumbs, siteName } from "@/lib/site";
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
    openGraph: { type: "article", siteName, url, title: lesson.seoTitle, description: lesson.description },
  };
}

export default async function LessonPage({ params }: PageProps<"/[subject]/[lesson]">) {
  const { notes, related, keywords, ...lesson } = await lessonFrom(params);
  const path = lessonPath(lesson);
  const subject = subjects[lesson.subject];
  const siblings = lessonLinks.filter((link) => link.subject === lesson.subject);
  const at = siblings.findIndex((link) => link.path === path);
  const [previous, next] = [siblings[at - 1], siblings[at + 1]];
  // The practice page, and comparisons with this lesson.
  const extras = extrasOf(lesson.subject).flatMap(({ title, links }) =>
    links.filter(({ compared }) => title === "Practice" || compared?.includes(path)),
  );
  const structuredData = {
    "@type": "LearningResource",
    name: lesson.title,
    description: lesson.description,
    url: absolute(path),
    learningResourceType: "Interactive lesson",
    teaches: lesson.title,
    keywords,
    inLanguage: "en",
    isAccessibleForFree: true,
  };

  return (
    <main className={styles.main}>
      <JsonLd data={structuredData} />
      <JsonLd data={breadcrumbs([{ name: subject, path: `/${lesson.subject}` }, { name: lesson.title, path }])} />
      <nav className={styles.sidebar} aria-label={`${subject} lessons`}>
        <LessonList lessons={siblings} />
        <FinishedCount lessons={siblings} />
      </nav>
      <LessonPlayer
        key={path}
        lesson={lesson}
        next={
          next
            ? { path: next.path, label: `Next lesson: ${next.title}` }
            : { path: `/${lesson.subject}`, label: `See all ${subject} lessons` }
        }
      />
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
        <section>
          <h2>Where to go next</h2>
          <ul className={styles.related}>
            {related.map((link) => (
              <li key={link.path}>
                <Link href={link.path}>{lessonLinks.find(({ path }) => path === link.path)!.title}</Link>
                <p>{link.why}</p>
              </li>
            ))}
            {extras.map((link) => (
              <li key={link.path}>
                <Link href={link.path}>{link.title}</Link>
                <p>{link.description}</p>
              </li>
            ))}
          </ul>
          <nav className={styles.neighbours} aria-label="Previous and next lesson">
            {previous && <Link href={previous.path}>Previous lesson: {previous.title}</Link>}
            {next && <Link href={next.path}>Next lesson: {next.title}</Link>}
          </nav>
        </section>
        <section>
          <h2>Show this lesson on your site</h2>
          <p>Teachers and writers are welcome to use it. Copy this line into your page:</p>
          <pre tabIndex={0}>
            <code>{`<iframe src="${absolute(embedPath(lesson))}" title="${lesson.title}" width="100%" height="760" style="border:0" loading="lazy"></iframe>`}</code>
          </pre>
        </section>
      </article>
    </main>
  );
}
