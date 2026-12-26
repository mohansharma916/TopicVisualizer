"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Stage } from "@/components/scene/stage";
import type { LessonLink } from "@/lib/lesson";
import { unfinished, useProgress } from "@/lib/progress";
import type { Scene } from "@/lib/scene";
import styles from "./hero.module.css";

const PAUSE = 1900;

/** Plays a few scenes once, then stops. Waits to be asked if the visitor prefers less motion. */
export function HeroScene({ scenes, description }: { scenes: Scene[]; description: string }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const isLast = index === scenes.length - 1;

  useEffect(() => {
    if (!playing || isLast) return;
    const asked = index > 0;
    if (!asked && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(() => setIndex(index + 1), PAUSE);
    return () => clearTimeout(timer);
  }, [playing, index, isLast]);

  function press() {
    if (isLast) setIndex(0);
    setPlaying(isLast || !playing);
  }

  return (
    <div className={styles.scene}>
      <Stage scene={scenes[index]} description={description} />
      <button type="button" onClick={press}>
        {isLast ? "Play again" : playing ? "Pause" : "Play"}
      </button>
    </div>
  );
}

/** Offers the lesson the learner is in the middle of, or the next one they have not finished. */
export function StartButton({ lessons }: { lessons: LessonLink[] }) {
  const progress = useProgress();
  const [path, saved] = unfinished(progress) ?? [];
  const current = lessons.find((lesson) => lesson.path === path);
  const next = lessons.find((lesson) => !progress[lesson.path]?.done) ?? lessons[0];
  return current && saved ? (
    <Link className={styles.start} href={`${current.path}#step-${saved.step + 1}`}>
      Continue {current.title}
    </Link>
  ) : (
    <Link className={styles.start} href={next.path}>
      Start with {next.title}
    </Link>
  );
}
