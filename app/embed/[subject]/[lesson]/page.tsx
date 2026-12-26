import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LessonPlayer } from "@/components/player/lesson-player";
import { lessonPath } from "@/lib/lesson";
import { findLesson, lessons } from "@/lib/lessons";
import { siteName } from "@/lib/site";
import styles from "./page.module.css";

type Props = PageProps<"/embed/[subject]/[lesson]">;

export const dynamicParams = false;

export const generateStaticParams = () => lessons.map(({ subject, slug }) => ({ subject, lesson: slug }));

async function lessonFrom({ params }: Props) {
  const { subject, lesson } = await params;
  return findLesson(subject, lesson) ?? notFound();
}

/** Search engines should show the full lesson, not this copy. */
export const generateMetadata = async (props: Props): Promise<Metadata> => ({ title: (await lessonFrom(props)).title, robots: { index: false } });

/** A lesson without anything around it, to be shown in a frame on another website. */
export default async function EmbedPage(props: Props) {
  const { subject, slug, title, seoTitle, description, intro, code, steps, exchange, questions, input } = await lessonFrom(props);
  return (
    <main className={styles.main}>
      <LessonPlayer
        lesson={{ subject, slug, title, seoTitle, description, intro, code, steps, exchange, questions, input }}
        next={{ path: lessonPath({ subject, slug }), label: `Read more on ${siteName}` }}
        embedded
      />
      <p>
        <a href={lessonPath({ subject, slug })} target="_blank">
          {title} on {siteName}
        </a>
      </p>
    </main>
  );
}
