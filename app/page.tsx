import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { JsonLd } from "@/components/shell/json-ld";
import { LessonStatus } from "@/components/shell/lesson-list";
import { StartButton } from "@/components/shell/start-button";
import { World } from "@/components/shell/world";
import { world } from "@/content/world";
import { getMergedLessonLinks } from "@/lib/backend-lessons";
import { extras } from "@/lib/extras";
import { subjects } from "@/lib/lesson";
import { openSubjects } from "@/lib/lessons";
import { homeGraphSchema } from "@/lib/seo";
import { siteDescription, siteName } from "@/lib/site";
import styles from "./page.module.css";

export const revalidate = 60;

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName,
    url: "/",
    title: `${siteName}: Learn Algorithms, Systems & AI Visually`,
    description: siteDescription,
  },
};

/** How many columns of the index a subject takes, so that every row is about seven lessons high. */
const columnsFor = (count: number) => (count > 14 ? 4 : count > 7 ? 2 : 1);

export default async function Home() {
  const allLinks = await getMergedLessonLinks();
  const groups = openSubjects.map((subject) => ({ subject, links: allLinks.filter((lesson) => lesson.subject === subject) }));
  return (
    <main className={styles.main}>
      <JsonLd data={homeGraphSchema()} />
      <section className={styles.hero}>
        <div className={styles.words}>
          <h1>See how it works</h1>
          <p>Free lessons that show technical ideas as moving pictures. Pick a land and step inside.</p>
          <StartButton lessons={allLinks} />
        </div>
        <World lands={groups.map(({ subject, links }) => ({ ...world[subject], subject, count: links.length }))} />
      </section>
      <section className={styles.index}>
        <h2>All {allLinks.length} lessons</h2>
        <div className={styles.groups}>
          {groups.map(({ subject, links }) => (
            <div key={subject} data-columns={columnsFor(links.length)} style={{ "--accent": `var(--${subject})` } as CSSProperties}>
              <h3>
                <Link href={`/${subject}`}>{subjects[subject]}</Link>
              </h3>
              <ol>
                {links.map(({ path, title }) => (
                  <li key={path}>
                    {/* All of them are on screen at once: fetching every lesson ahead would cost too much. */}
                    <Link href={path} prefetch={false}>
                      {title}
                    </Link>{" "}
                    <LessonStatus path={path} />
                  </li>
                ))}
              </ol>
            </div>
          ))}
          <div data-columns={1}>
            <h3>Test yourself and look things up</h3>
            <ul>
              {extras.map(({ path, title }) => (
                <li key={path}>
                  <Link href={path}>{title}</Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
