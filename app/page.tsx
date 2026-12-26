import type { Metadata } from "next";
import Link from "next/link";
import { HeroScene, StartButton } from "@/components/shell/hero";
import { JsonLd } from "@/components/shell/json-ld";
import { LessonCards } from "@/components/shell/lesson-cards";
import { SheetLinks } from "@/components/shell/sheet-links";
import { lesson as binarySearch } from "@/content/algorithms/binary-search";
import { listing } from "@/content/kit";
import { extrasOf } from "@/lib/extras";
import { subjects, type Subject } from "@/lib/lesson";
import { lessonLinks, lessons, openSubjects } from "@/lib/lessons";
import { absolute, siteName } from "@/lib/site";
import styles from "./page.module.css";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const coming = (Object.keys(subjects) as Subject[]).filter((subject) => !openSubjects.includes(subject));

export default function Home() {
  return (
    <main className={styles.main}>
      <JsonLd data={{ "@type": "WebSite", name: siteName, url: absolute("/") }} />
      <section className={styles.hero}>
        <div className={styles.words}>
          <h1>See how it works</h1>
          <p>
            Free lessons that show technical ideas as moving pictures. Go one step at a time, forwards or back, and
            try them on your own numbers.
          </p>
          <StartButton lessons={lessonLinks} />
        </div>
        <HeroScene
          scenes={binarySearch.steps.slice(2, 7).map((step) => step.scene)}
          description="A binary search finds 31 among nine sorted numbers in three looks, ruling out half of what is left each time."
        />
      </section>
      {openSubjects.map((subject) => (
        <section key={subject} className={styles.subject}>
          <h2>
            <Link href={`/${subject}`}>{subjects[subject]}</Link>
          </h2>
          <LessonCards lessons={lessons.filter((lesson) => lesson.subject === subject)} />
        </section>
      ))}
      {extrasOf().map((extra) => (
        <SheetLinks key={extra.title} {...extra} />
      ))}
      {coming.length > 0 && <p className={styles.coming}>Coming next: {listing(coming.map((subject) => subjects[subject]))}.</p>}
    </main>
  );
}
