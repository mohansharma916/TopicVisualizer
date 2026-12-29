import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/shell/json-ld";
import { LessonCards } from "@/components/shell/lesson-cards";
import { FinishedCount } from "@/components/shell/lesson-list";
import { SheetLinks } from "@/components/shell/sheet-links";
import { fetchBackendSummaries, summaryToLink } from "@/lib/backend-lessons";
import { extrasOf } from "@/lib/extras";
import { lessonPath, subjects } from "@/lib/lesson";
import { isOpen, lessonLinks, lessons, openSubjects } from "@/lib/lessons";
import { courseSchema } from "@/lib/seo";
import { siteName } from "@/lib/site";
import { subjectPages } from "@/lib/subjects";
import styles from "./page.module.css";

export const dynamicParams = false;
export const revalidate = 60;

export function generateStaticParams() {
  return openSubjects.map((subject) => ({ subject }));
}

async function subjectFrom(params: PageProps<"/[subject]">["params"]) {
  const { subject: wanted } = await params;
  const subject = openSubjects.find((subject) => subject === wanted) ?? notFound();
  return { subject, name: subjects[subject], path: `/${subject}`, ...subjectPages[subject]! };
}

export async function generateMetadata({ params }: PageProps<"/[subject]">): Promise<Metadata> {
  const { name, seoTitle, description, path } = await subjectFrom(params);
  return {
    title: { absolute: seoTitle },
    description,
    keywords: [name, `${name} visual lessons`, `${name} explained`, siteName],
    alternates: { canonical: path },
    openGraph: { type: "website", siteName, url: path, title: seoTitle, description },
    twitter: { card: "summary_large_image", title: seoTitle, description },
  };
}

export default async function SubjectPage({ params }: PageProps<"/[subject]">) {
  const { subject, name, description, intro } = await subjectFrom(params);
  const bundled = lessons.filter((lesson) => lesson.subject === subject);
  const backendRows = await fetchBackendSummaries(subject);
  const seen = new Set(bundled.map((lesson) => lesson.slug));
  const extraRows = backendRows.filter((row) => !seen.has(row.slug));
  const inSubject = [...bundled, ...extraRows.map((row) => row.preview)];
  const inSubjectLinks = [
    ...lessonLinks.filter((link) => link.subject === subject),
    ...extraRows.map(summaryToLink),
  ];
  const unlockedPaths = [
    ...bundled.filter(isOpen).map((lesson) => lessonPath(lesson)),
    ...extraRows.filter((row) => row.is_open).map((row) => lessonPath(row)),
  ];

  return (
    <main className={styles.main}>
      <JsonLd data={courseSchema(subject, name, description, inSubject)} />
      <div>
        <nav aria-label="Breadcrumb" className={styles.trail}>
          <Link href="/">Home</Link>
        </nav>
        <h1>{name}</h1>
      </div>
      <p className={styles.intro}>{intro}</p>
      <div className={styles.heading}>
        <h2>{inSubject.length} lessons</h2>
        <FinishedCount lessons={inSubjectLinks} />
      </div>
      <LessonCards lessons={inSubject} unlockedPaths={unlockedPaths} />
      {extrasOf(subject).map((extra) => (
        <SheetLinks key={extra.title} {...extra} />
      ))}
    </main>
  );
}
