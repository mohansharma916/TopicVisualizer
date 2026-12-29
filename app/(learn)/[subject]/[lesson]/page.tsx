import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LessonPlayer } from "@/components/player/lesson-player";
import { JsonLd } from "@/components/shell/json-ld";
import { extrasOf } from "@/lib/extras";
import { embedPath, lessonPath, subjects } from "@/lib/lesson";
import { findLesson, isOpen, lessonLinks, lessons, needsAccount, previewOf } from "@/lib/lessons";
import { lessonGraphSchema } from "@/lib/seo";
import { absolute, siteName } from "@/lib/site";
import { MemberLesson } from "./member-lesson";
import { Notes } from "./notes";
import styles from "./page.module.css";

/** Only the open ones are made ahead. The others are made at their first visit, which keeps the deployment small. */
export function generateStaticParams() {
  return lessons.filter(isOpen).map(({ subject, slug }) => ({ subject, lesson: slug }));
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
    keywords: lesson.keywords,
    alternates: { canonical: url },
    openGraph: {
      type: "article",
      siteName,
      url,
      title: lesson.seoTitle,
      description: lesson.description,
      section: subjects[lesson.subject],
      tags: lesson.keywords,
    },
    twitter: {
      card: "summary_large_image",
      title: lesson.seoTitle,
      description: lesson.description,
    },
  };
}

export default async function LessonPage({ params }: PageProps<"/[subject]/[lesson]">) {
  const whole = await lessonFrom(params);
  const { related, keywords, ...lesson } = whole;
  const path = lessonPath(lesson);
  const subject = subjects[lesson.subject];
  const siblings = lessonLinks.filter((link) => link.subject === lesson.subject);
  const at = siblings.findIndex((link) => link.path === path);
  const [previous, next] = [siblings[at - 1], siblings[at + 1]];
  // The practice page, and comparisons with this lesson.
  const extras = extrasOf(lesson.subject).flatMap(({ title, links }) =>
    links.filter(({ compared }) => title === "Practice" || compared?.includes(path)),
  );
  const locked = needsAccount(whole);
  const schemaData = lessonGraphSchema(locked ? previewOf(whole) : { ...whole, keywords }, { isFree: !locked });

  const after = next
    ? { path: next.path, label: `Next lesson: ${next.title}` }
    : { path: `/${lesson.subject}`, label: `See all ${subject} lessons` };
  const rest = (
    <>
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
    </>
  );

  return (
    <main className={styles.main}>
      <JsonLd data={schemaData} />
      <nav aria-label="Breadcrumb" className={styles.trail}>
        <Link href="/">Home</Link>
        <span aria-hidden="true"> / </span>
        <Link href={`/${lesson.subject}`}>{subject}</Link>
      </nav>
      {locked ? (
        <MemberLesson key={path} preview={previewOf(whole)} total={whole.steps.length} next={after}>
          {rest}
        </MemberLesson>
      ) : (
        <>
          <LessonPlayer key={path} lesson={lesson} next={after} />
          <article className={styles.notes}>
            <Notes lesson={whole} />
            {rest}
          </article>
        </>
      )}
    </main>
  );
}
