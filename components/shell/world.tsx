"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Stage } from "@/components/scene/stage";
import type { Story } from "@/content/world";
import { subjects, type Subject } from "@/lib/lesson";
import styles from "./world.module.css";

const PAUSE = 1700;

export type Land = Story & { subject: Subject; count: number };

const query = "(prefers-reduced-motion: reduce)";
function onQuery(change: () => void) {
  const media = matchMedia(query);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

/**
 * The subjects as lands. Their stories play one after another, once around, and then stop.
 * The land someone points at plays instead. Waits to be asked if the visitor prefers less motion.
 */
export function World({ lands }: { lands: Land[] }) {
  // Before the first land and after the last one, every land is at rest.
  const [{ land, step }, setAt] = useState({ land: -1, step: 0 });
  const [held, setHeld] = useState(false);
  const [asked, setAsked] = useState<boolean>();
  const wantsStill = useSyncExternalStore(onQuery, () => matchMedia(query).matches, () => false);
  const playing = asked ?? !wantsStill;
  const isOver = land === lands.length;

  useEffect(() => {
    if (!playing || isOver) return;
    const timer = setTimeout(() => {
      if (step + 1 < (lands[land]?.scenes.length ?? 0)) setAt({ land, step: step + 1 });
      else setAt({ land: held ? land : land + 1, step: 0 });
    }, PAUSE);
    return () => clearTimeout(timer);
  }, [playing, isOver, held, land, step, lands]);

  const pointAt = (index: number) => {
    setHeld(true);
    if (playing && index !== land) setAt({ land: index, step: 0 });
  };
  const letGo = () => setHeld(false);

  function press() {
    if (isOver) setAt({ land: 0, step: 0 });
    setAsked(isOver || !playing);
  }

  return (
    <div className={styles.world}>
      <ul className={styles.lands}>
        {lands.map(({ subject, scenes, count }, i) => (
          <li key={subject} style={{ "--accent": `var(--${subject})` } as CSSProperties}>
            <Link
              href={`/${subject}`}
              data-playing={i === land || undefined}
              onPointerEnter={() => pointAt(i)}
              onPointerLeave={letGo}
              onFocus={() => pointAt(i)}
              onBlur={letGo}
            >
              <span className={styles.ground} aria-hidden="true">
                <Stage scene={scenes[i === land ? step : scenes.length - 1]} description="" picked={i === land && playing ? null : "traffic"} />
              </span>
              <span className={styles.sign}>
                <strong>{subjects[subject]}</strong> <span>{count} lessons</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className={styles.now}>
        <p>{lands[land]?.caption ?? "One idea from each subject. Choose a land to see its lessons."}</p>
        <button type="button" onClick={press}>
          {isOver ? "Play again" : playing ? "Pause" : "Play"}
        </button>
      </div>
    </div>
  );
}
