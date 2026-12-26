"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type TouchEvent } from "react";
import { Schematic } from "@/components/scene/schematic";
import { Stage } from "@/components/scene/stage";
import { embedPath, lessonPath, subjects, type Exchange, type Lesson, type Question, type Step } from "@/lib/lesson";
import { saveStep } from "@/lib/progress";
import { Metric } from "./metric";
import { OwnValues } from "./own-values";
import { PacketPanel, SequenceView } from "./packets";
import { QuestionBox } from "./question-box";
import { Sliders } from "./sliders";
import { goToStep, useStep } from "./use-step";
import styles from "./lesson-player.module.css";

const calloutTitles = { idea: "Key idea", "watch-out": "Watch out", cost: "What it costs" };
const speeds = [1, 2, 0.5];
const SWIPE = 50;

/** Time to watch and read a step before Play moves on, in milliseconds. */
const readingTime = (step: Step, question?: Question) =>
  2000 + `${step.text} ${step.callout?.text ?? ""} ${question?.ask ?? ""} ${question?.options.join(" ") ?? ""}`.split(" ").length * 280;

/** Moves to a step and, for the lesson's own steps, remembers how far the learner got. */
function moveTo(step: number, total: number, saveAs: string | null) {
  goToStep(step);
  if (saveAs) saveStep(saveAs, step, total);
}

/** The steps of a lesson, or of the learner's own values. */
export type Run = { steps: Step[]; exchange?: Exchange };

type Props = {
  lesson: Omit<Lesson, "notes" | "related" | "keywords">;
  /** Where to go after the last step. */
  next: { path: string; label: string };
  /** Shown inside another website: links open a new tab, and no progress is saved. */
  embedded?: boolean;
};

export function LessonPlayer({ lesson, next: nextPage, embedded = false }: Props) {
  const path = lessonPath(lesson);
  const [own, setOwn] = useState<Run | null>(null);
  const { steps, exchange } = own ?? lesson;
  // Sliders change the numbers of the same lesson. Own values in a form make a different run.
  const hasSliders = Boolean(lesson.input?.[0].range);
  const isOtherRun = own !== null && !hasSliders;
  const saveAs = isOtherRun || embedded ? null : path;
  const index = useStep(embedded ? embedPath(lesson) : path, steps.length);
  const step = steps[index];
  // The answers belong to the lesson's own numbers.
  const question = own ? undefined : lesson.questions.find(({ after }) => after === step.title);
  const isLast = index === steps.length - 1;

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [replays, setReplays] = useState(0);
  const [isSecondView, setIsSecondView] = useState(false);
  const secondView = exchange ? "Sequence" : lesson.subject === "electronics" ? "Schematic" : null;
  const [isTuning, setIsTuning] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);

  function go(to: number) {
    setPlaying(false);
    setIsTuning(false);
    if (to >= 0 && to < steps.length) moveTo(to, steps.length, saveAs);
  }
  const next = () => go(isLast ? 0 : index + 1);
  const replay = () => {
    if (index > 0) setReplays((n) => n + 1);
  };
  function togglePlay() {
    if (!playing && isLast) goToStep(0);
    setPlaying(!playing);
  }

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      moveTo(index + 1, steps.length, saveAs);
      if (index + 1 === steps.length - 1) setPlaying(false);
    }, readingTime(steps[index], question) / speed);
    const pause = () => setPlaying(false);
    document.addEventListener("visibilitychange", pause);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [playing, index, speed, steps, saveAs, question]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || target.closest("input, select, textarea, dialog, pre")) return;
      if (event.key === "ArrowRight") go(index + 1);
      else if (event.key === "ArrowLeft") go(index - 1);
      else if (event.key === "r" || event.key === "R") replay();
      // On a focused control, Space already means "press this".
      else if (event.key === " " && !target.closest("button, a, summary")) togglePlay();
      else return;
      event.preventDefault();
    }
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  });

  function onTouchEnd(event: TouchEvent) {
    if (!touch.current) return;
    const { clientX, clientY } = event.changedTouches[0];
    const [dx, dy] = [clientX - touch.current.x, clientY - touch.current.y];
    touch.current = null;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy) * 1.5) go(index + (dx < 0 ? 1 : -1));
  }

  function tune(run: Run | null) {
    setPlaying(false);
    setIsTuning(true);
    setOwn(run);
  }

  function show(run: Run | null) {
    setPlaying(false);
    setOwn(run);
    goToStep(0);
  }

  return (
    <section className={styles.player} data-subject={lesson.subject} aria-label={`${lesson.title}, interactive lesson`}>
      <div className={styles.column}>
        {!embedded && (
          <nav aria-label="Breadcrumb" className={styles.trail}>
            <Link href={`/${lesson.subject}`}>{subjects[lesson.subject]}</Link>
          </nav>
        )}
        <div className={styles.heading}>
          <h1>{lesson.title}</h1>
          {secondView && (
            <div className={styles.views} role="group" aria-label="View">
              <button type="button" aria-pressed={!isSecondView} onClick={() => setIsSecondView(false)}>
                {exchange ? "Map" : "Parts"}
              </button>
              <button type="button" aria-pressed={isSecondView} onClick={() => setIsSecondView(true)}>
                {secondView}
              </button>
            </div>
          )}
        </div>
        <p className={styles.intro}>{lesson.intro}</p>
        <div
          className={styles.stage}
          onTouchStart={(e) => {
            // Two fingers means zooming, not swiping.
            touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
          }}
          onTouchEnd={onTouchEnd}
        >
          {isSecondView && secondView === "Schematic" ? (
            <Schematic scene={step.scene} description={`${step.title}. ${step.text}`} />
          ) : isSecondView && exchange ? (
            <SequenceView key={replays} exchange={exchange} sent={step.sent!} />
          ) : (
            <Stage
              key={replays}
              scene={step.scene}
              from={replays > 0 ? steps[index - 1]?.scene : undefined}
              description={`${step.title}. ${step.text}`}
              speed={speed}
              instant={isTuning}
            />
          )}
        </div>

        <div className={styles.bar}>
          <button type="button" onClick={togglePlay} className={styles.play}>
            {playing ? "Pause" : "Play"}
          </button>
          <ol>
            {steps.map(({ title }, i) => (
              <li key={i}>
                <a
                  href={`#step-${i + 1}`}
                  title={title}
                  aria-label={`Step ${i + 1}: ${title}`}
                  aria-current={i === index ? "step" : undefined}
                  data-passed={i <= index || undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    go(i);
                  }}
                />
              </li>
            ))}
          </ol>
          <button type="button" onClick={replay} disabled={index === 0}>
            Replay
          </button>
          <button type="button" onClick={() => setSpeed(speeds[(speeds.indexOf(speed) + 1) % speeds.length])}>
            Speed {speed}×
          </button>
        </div>

        {exchange && <PacketPanel exchange={exchange} sent={step.sent!} field={step.field} />}

        {lesson.input &&
          (hasSliders ? (
            <Sliders lesson={lesson} fields={lesson.input} onRun={tune} />
          ) : (
            <OwnValues lesson={lesson} fields={lesson.input} isOwn={own !== null} onRun={show} />
          ))}
      </div>

      <div className={styles.column}>
        <div className={styles.explanation} aria-live="polite">
          <p className={styles.position}>
            Step {index + 1} of {steps.length}
          </p>
          <h2>{step.title}</h2>
          <p>{step.text}</p>
          {step.callout && (
            <p className={styles.callout} data-kind={step.callout.kind}>
              <strong>{calloutTitles[step.callout.kind]}</strong> {step.callout.text}
            </p>
          )}
          {isLast && !isOtherRun && (
            <Link href={nextPage.path} target={embedded ? "_blank" : undefined} className={styles.after}>
              {nextPage.label}
            </Link>
          )}
        </div>

        <div className={styles.controls}>
          <button type="button" onClick={() => go(index - 1)} disabled={index === 0}>
            Back
          </button>
          <button type="button" onClick={next} className={styles.primary}>
            {isLast ? "Start again" : "Next"}
          </button>
        </div>

        <div className={styles.details}>
          {question && <QuestionBox key={question.ask} question={question} from={path} />}
          {step.counters && (
            <dl className={styles.counters}>
              {step.counters.map(({ label, value }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    <Metric value={value} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <ol className={styles.code} aria-label="Pseudocode">
            {lesson.code.map((line, i) => (
              <li key={i} aria-current={step.lines?.includes(i) || undefined}>
                <code>{line}</code>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
