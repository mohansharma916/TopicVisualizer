import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Quiz } from "@/components/player/quiz";
import { JsonLd } from "@/components/shell/json-ld";
import { practicePath, practices } from "@/content/practice";
import { subjects } from "@/lib/lesson";
import { lessonLinks } from "@/lib/lessons";
import { absolute, breadcrumbs, siteName } from "@/lib/site";
import styles from "./page.module.css";

type Props = PageProps<"/practice/[subject]">;

export const dynamicParams = false;

export const generateStaticParams = () => practices.map(({ subject }) => ({ subject }));

async function practiceFrom({ params }: Props) {
  const { subject: wanted } = await params;
  return practices.find(({ subject }) => subject === wanted) ?? notFound();
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const practice = await practiceFrom(props);
  const { seoTitle: title, description } = practice;
  const url = practicePath(practice);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { type: "article", siteName, url, title, description },
  };
}

export default async function PracticePage(props: Props) {
  const practice = await practiceFrom(props);
  const { subject, description, intro, questions, challenges } = practice;
  const path = practicePath(practice);
  const title = `${subjects[subject]} practice`;
  const lessonAt = (path: string) => lessonLinks.find((link) => link.path === path)!;

  return (
    <main className={styles.main}>
      <JsonLd
        data={{
          "@type": "LearningResource",
          name: title,
          description,
          url: absolute(path),
          learningResourceType: "Practice problems",
          inLanguage: "en",
          isAccessibleForFree: true,
        }}
      />
      <JsonLd data={breadcrumbs([{ name: subjects[subject], path: `/${subject}` }, { name: title, path }])} />
      <div>
        <nav aria-label="Breadcrumb" className={styles.trail}>
          <Link href={`/${subject}`}>{subjects[subject]}</Link>
        </nav>
        <h1>{title}</h1>
      </div>
      <p className={styles.intro}>{intro}</p>
      <section>
        <h2>Quick questions</h2>
        <Quiz questions={questions.map((question) => ({ ...question, lesson: lessonAt(question.lesson) }))} from={path} />
      </section>
      <section>
        <h2>Challenges</h2>
        {challenges.map(({ title, task, given, solution, code, lesson }) => (
          <article key={title} className={styles.challenge}>
            <h3>{title}</h3>
            <p>{task}</p>
            {given && (
              <pre tabIndex={0}>
                <code>{given}</code>
              </pre>
            )}
            <details>
              <summary>Show a solution</summary>
              {solution.map((text) => (
                <p key={text}>{text}</p>
              ))}
              {code && (
                <pre tabIndex={0}>
                  <code>{code}</code>
                </pre>
              )}
              <p>
                Lesson: <Link href={lesson}>{lessonAt(lesson).title}</Link>
              </p>
            </details>
          </article>
        ))}
      </section>
    </main>
  );
}
