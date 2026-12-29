import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LessonPlayer } from "@/components/player/lesson-player";
import { findLessonWithBackend } from "@/lib/backend-lessons";
import { lessonPath } from "@/lib/lesson";
import { previewOf } from "@/lib/lessons";
import { siteName } from "@/lib/site";
import styles from "./page.module.css";

type Props = PageProps<"/embed/[subject]/[lesson]">;

// shortcut: made on the first visit and then kept, because Amplify allows 400 KB of routes and every page made at build time takes three. Do the same for the share images when about 70 more lessons are added.
export const generateStaticParams = () => [];

async function lessonFrom({ params }: Props) {
  const { subject, lesson } = await params;
  return (await findLessonWithBackend(subject, lesson)) ?? notFound();
}

/** Search engines should show the full lesson, not this copy. */
export const generateMetadata = async (props: Props): Promise<Metadata> => ({ title: (await lessonFrom(props)).lesson.title, robots: { index: false } });

/** A lesson without anything around it, to be shown in a frame on another website. */
export default async function EmbedPage(props: Props) {
  const resolved = await lessonFrom(props);
  const lesson = resolved.lesson;
  const isPreview = Boolean(process.env.AMPLIFY_BACKEND_URL) && !resolved.isOpen;
  const shown = isPreview ? (resolved.isBackend ? resolved.preview : previewOf(lesson)) : lesson;
  const { subject, slug, title, seoTitle, description, intro, code, steps, exchange, questions, input } = shown;
  return (
    <main className={styles.main}>
      <LessonPlayer
        lesson={{ subject, slug, title, seoTitle, description, intro, code, steps, exchange, questions, input }}
        next={{ path: lessonPath({ subject, slug }), label: `Read more on ${siteName}` }}
        // Inside another website nobody is signed in: the browser keeps our cookie from it.
        rest={isPreview ? { total: resolved.totalSteps, state: "signed-out" } : undefined}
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
