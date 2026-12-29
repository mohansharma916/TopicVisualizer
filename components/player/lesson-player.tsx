"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import { Stage } from "@/components/scene/stage";
import { embedPath, lessonPath, lessonQuestion, PREVIEW, subjects, type Exchange, type Lesson, type Live, type Question, type Step } from "@/lib/lesson";
import { signInPath } from "@/lib/backend";
import { saveStep } from "@/lib/progress";
import { track } from "@/lib/track";
import { Bookmark } from "./bookmark";
import { Metric } from "./metric";
import { OwnValues } from "./own-values";
import { Parts, Switches, type Piece } from "./parts";
import { QuestionBox } from "./question-box";
import { ReportMistake } from "./report-mistake";
import { Sliders } from "./sliders";
import { Timeline } from "./timeline";
import { goToStep, useStep } from "./use-step";
import styles from "./lesson-player.module.css";

// Each is for one subject only, so the other lessons do not download it.
const Schematic = dynamic(() => import("@/components/scene/schematic").then((file) => file.Schematic));
const PacketPanel = dynamic(() => import("./packets").then((file) => file.PacketPanel));
const SequenceView = dynamic(() => import("./packets").then((file) => file.SequenceView));

const calloutTitles = { idea: "Key idea", "watch-out": "Watch out", cost: "What it costs" };
const speeds = [1, 2, 0.5];
const SWIPE = 50;

/** Time to read a step without hurry, in milliseconds. Play waits half of it, and 0.5× all of it. */
const readingTime = (step: Step, question?: Question) =>
  2000 + `${step.text} ${step.callout?.text ?? ""} ${question?.ask ?? ""} ${question?.options.join(" ") ?? ""}`.split(" ").length * 280;

/** Moves to a step and, for the lesson's own steps, remembers how far the learner got. */
function moveTo(step: number, total: number, saveAs: string | null) {
  goToStep(step);
  if (saveAs) saveStep(saveAs, step, total);
}

/** The steps of a lesson, or of the learner's own values. */
export type Run = { steps: Step[]; exchange?: Exchange };

/** The lesson's system while it runs, and which of its machines are up. */
type System = { live: Live<unknown>; state: unknown; up: boolean[] };
const fresh = (live: Live<unknown>): System => ({ live, state: live.start, up: live.machines.map(() => true) });

type Props = {
  lesson: Omit<Lesson, "notes" | "related" | "keywords">;
  /** Where to go after the last step. */
  next: { path: string; label: string };
  /** The lesson has more steps than these, for people with an account. */
  rest?: { total: number; state: "signed-out" | "loading" | "failed"; retry?: () => void };
  /** Shown inside another website: links open a new tab, and no progress is saved. */
  embedded?: boolean;
};

/** Stands after the last step that everybody can see. */
function Gate({ rest: { total, state }, path }: { rest: NonNullable<Props["rest"]>; path: string }) {
  useEffect(() => {
    if (state === "signed-out") track("Asked to sign in", { lesson: path });
  }, [state, path]);
  return (
    <p className="needs-account" role="status">
      {state === "loading"
        ? "Loading the other steps."
        : state === "failed"
          ? "The other steps could not be loaded."
          : `${total - PREVIEW} more steps. They are free, and need an account.`}
    </p>
  );
}

export function LessonPlayer({ lesson, next: nextPage, rest, embedded = false }: Props) {
  const path = lessonPath(lesson);
  const [own, setOwn] = useState<Run | null>(null);
  const { steps, exchange } = own ?? lesson;
  // Sliders change the numbers of the same lesson. Own values in a form make a different run.
  const hasSliders = Boolean(lesson.input?.[0].range);
  const isOtherRun = own !== null && !hasSliders;
  const saveAs = isOtherRun || embedded || rest ? null : path;
  const index = useStep(embedded ? embedPath(lesson) : path, steps.length);
  const [system, setSystem] = useState<System | null>(null);
  const step = useMemo(() => (system ? system.live.show(system.state, system.up) : steps[index]), [system, steps, index]);
  // The answers belong to the lesson's own numbers.
  const question = own || system ? undefined : lesson.questions.find(({ after }) => after === step.title);
  const isLast = index === steps.length - 1;
  const total = rest?.total ?? steps.length;
  const isAtGate = isLast && rest !== undefined;

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [replays, setReplays] = useState(0);
  const [isSecondView, setIsSecondView] = useState(false);
  const secondView = exchange ? "Sequence" : lesson.subject === "electronics" ? "Schematic" : null;
  const [isTuning, setIsTuning] = useState(false);
  const [picked, setPicked] = useState<Piece | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  function go(to: number) {
    setPlaying(false);
    setSystem(null);
    setIsTuning(false);
    if (to >= 0 && to < steps.length) moveTo(to, steps.length, saveAs);
  }
  const next = () => go(isLast ? 0 : index + 1);
  const replay = () => {
    if (system) setSystem(fresh(system.live));
    else if (index > 0) setReplays((n) => n + 1);
  };
  function togglePlay() {
    // Moving at once shows that the button worked: the first wait would be several seconds long.
    if (!playing) track("Played", { lesson: path });
    if (!playing && !system) moveTo(isLast ? 0 : index + 1, steps.length, saveAs);
    setPlaying(!playing && (system !== null || index !== steps.length - 2));
  }
  async function runLive() {
    try {
      const { live } = await import(`@/content/${lesson.subject}/${lesson.slug}.ts`);
      track("Live opened", { lesson: path });
      setPicked(null);
      setSystem(fresh(live));
      setPlaying(true);
    } catch {
      // Not loaded, for example without a connection. The steps stay, and the button can be pressed again.
    }
  }
  const wait = readingTime(steps[index], question) / 2 / speed;
  const flip = (which: number) => system && setSystem({ ...system, up: system.up.map((isUp, i) => (i === which ? !isUp : isUp)) });

  useEffect(() => {
    if (!playing) return;
    const timer = system
      ? setTimeout(() => setSystem({ ...system, state: system.live.next(system.state, system.up) }), (system.live.every * 1000) / speed)
      : setTimeout(() => {
          moveTo(index + 1, steps.length, saveAs);
          if (index + 1 === steps.length - 1) setPlaying(false);
        }, wait);
    const pause = () => setPlaying(false);
    document.addEventListener("visibilitychange", pause);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [playing, index, speed, steps, saveAs, wait, system]);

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

  function pick(piece: Piece) {
    track("Part picked", { lesson: path, part: piece });
    setPicked(piece === picked ? null : piece);
  }
  const minutes = Math.ceil((lesson.steps.reduce((sum, step) => sum + readingTime(step), 0) / 60_000) * (total / lesson.steps.length));
  /** What a number was one step ago, if it has changed. */
  const before = (label: string, value: string) => {
    if (system) return;
    const was = steps[index - 1]?.counters?.find((counter) => counter.label === label)?.value;
    return was === value ? undefined : was;
  };

  function show(run: Run | null) {
    setPlaying(false);
    setSystem(null);
    setOwn(run);
    if (run) track("Own values run", { lesson: path });
    goToStep(0);
  }

  const views = lesson.live
    ? [
        { name: "Steps", isShown: !system, open: () => go(index) },
        { name: "Live", isShown: system !== null, open: runLive },
      ]
    : secondView
      ? [
          { name: exchange ? "Map" : "Parts", isShown: !isSecondView, open: () => setIsSecondView(false) },
          { name: secondView, isShown: isSecondView, open: () => setIsSecondView(true) },
        ]
      : [];

  return (
    <section className={styles.player} data-subject={lesson.subject} aria-label={`${lesson.title}, interactive lesson`}>
      <div className={styles.column}>
        <div className={styles.heading}>
          <div>
            {!embedded && (
              <nav aria-label="Breadcrumb" className={styles.trail}>
                <Link href={`/${lesson.subject}`}>{subjects[lesson.subject]}</Link>
              </nav>
            )}
            <h1>{lesson.title}</h1>
          </div>
          <ul className={styles.facts} aria-label="This lesson">
            <li>{minutes} min</li>
            <li>{total} steps</li>
            {!rest && <li>{lesson.questions.length === 1 ? "1 question" : `${lesson.questions.length} questions`}</li>}
          </ul>
        </div>
        <p className={styles.intro}>{lesson.intro}</p>
        <div className={styles.scene} data-tiles={steps.some(({ counters }) => counters) || undefined}>
          <div className={styles.over}>
            <dl className={styles.tiles}>
              {step.counters?.map(({ label, value }) => {
                const was = before(label, value);
                return (
                  <div key={label} data-changed={was !== undefined || undefined}>
                    <dt>{label}</dt>
                    <dd>
                      <Metric value={value} />
                    </dd>
                    {was !== undefined && <dd className={styles.was}>was {was}</dd>}
                  </div>
                );
              })}
            </dl>
            {views.length > 0 && (
              <div className={styles.views} role="group" aria-label="View">
                {views.map(({ name, isShown, open }) => (
                  <button key={name} type="button" aria-pressed={isShown} onClick={isShown ? undefined : open}>
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div
            className={styles.stage}
            data-flat={isSecondView || undefined}
            onTouchStart={(e) => {
              // Two fingers means zooming, not swiping.
              touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
            }}
            onTouchEnd={onTouchEnd}
            // A shortcut for the mouse: the buttons below the picture do the same.
            onClick={(event) => {
              if (system) {
                const id = (event.target as Element).closest<SVGElement>("[data-id]")?.dataset.id;
                return flip(system.live.machines.findIndex((machine) => machine.id === id));
              }
              const piece = (event.target as Element).closest<SVGElement>("[data-piece]")?.dataset.piece;
              if (piece) pick(piece as Piece);
              else setPicked(null);
            }}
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
                picked={picked}
              />
            )}
          </div>
          <div className={styles.under}>
            {system && <Switches machines={system.live.machines} up={system.up} onSwitch={flip} />}
            {!system && !(isSecondView && exchange) && <Parts scene={step.scene} picked={picked} onPick={pick} />}
            <div className={styles.tools}>
              <button type="button" onClick={togglePlay} className={styles.play}>
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d={playing ? "M3 2h3.5v12H3zM9.5 2H13v12H9.5z" : "M3 1.5v13L14 8z"} />
                </svg>
                <span>{playing ? "Pause" : "Play"}</span>
                {playing && !system && <i key={`${index} ${speed}`} style={{ animationDuration: `${wait}ms` }} />}
              </button>
              <button type="button" onClick={replay} disabled={index === 0 && !system}>
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M8 2a6 6 0 1 1-5.6 3.9l1.9.7A4 4 0 1 0 8 4v2.5L3.8 3.2 8 0z" />
                </svg>
                <span>Replay</span>
              </button>
              <button type="button" onClick={() => setSpeed(speeds[(speeds.indexOf(speed) + 1) % speeds.length])}>
                <span>Speed </span>
                {speed}×
              </button>
            </div>
          </div>
        </div>

        <Timeline steps={steps} index={index} onGo={go} />

        {exchange && <PacketPanel exchange={exchange} sent={step.sent!} field={step.field} />}

        {lesson.input &&
          (hasSliders ? (
            <Sliders lesson={lesson} fields={lesson.input} onRun={tune} />
          ) : (
            <OwnValues lesson={lesson} fields={lesson.input} isOwn={own !== null} onRun={show} />
          ))}
      </div>

      <div className={styles.column}>
        <div className={styles.step}>
          <div className={styles.explanation} aria-live="polite">
            <p className={styles.position}>
              {system ? "Running live" : `Step ${index + 1} of ${total}`}
            </p>
            <h2>{step.title}</h2>
            <p>{step.text}</p>
            {step.callout && (
              <p className={styles.callout} data-kind={step.callout.kind}>
                <strong>{calloutTitles[step.callout.kind]}</strong> {step.callout.text}
              </p>
            )}
            {isAtGate && <Gate rest={rest} path={path} />}
            {isLast && !rest && !isOtherRun && !system && (
              <Link href={nextPage.path} target={embedded ? "_blank" : undefined} className={styles.after}>
                {nextPage.label}
              </Link>
            )}
          </div>

          <div className={styles.controls}>
            {system ? (
              <button type="button" onClick={() => go(index)} className={styles.primary}>
                Return to step {index + 1}
              </button>
            ) : (
              <>
                <button type="button" onClick={() => go(index - 1)} disabled={index === 0}>
                  Back
                </button>
                {isAtGate && rest.state === "signed-out" ? (
                  // In another website: the lesson on ours, because signing in does not work inside a frame.
                  <Link href={embedded ? path : signInPath(path)} target={embedded ? "_blank" : undefined} className={styles.primary}>
                    {embedded ? "See the whole lesson" : "Sign in or create an account"}
                  </Link>
                ) : isAtGate && rest.state === "failed" ? (
                  <button type="button" onClick={rest.retry} className={styles.primary}>
                    Try again
                  </button>
                ) : (
                  <button type="button" onClick={next} className={styles.primary}>
                    {isLast ? "Start again" : `Next: ${steps[index + 1].title}`}
                  </button>
                )}
              </>
            )}
          </div>
          <p className={styles.keys}>
            <kbd>←</kbd> <kbd>→</kbd> step <kbd>R</kbd> replay <kbd>Space</kbd> play
          </p>
        </div>

        <div className={styles.details}>
          {question && <QuestionBox key={question.ask} question={question} id={lessonQuestion(lesson, lesson.questions.indexOf(question))} from={path} />}
          <ol className={styles.code} aria-label="Pseudocode">
            {lesson.code.map((line, i) => (
              <li key={i} aria-current={step.lines?.includes(i) || undefined}>
                <code>{line}</code>
              </li>
            ))}
          </ol>
          {!embedded && <Bookmark lesson={lesson.slug} />}
          {!embedded && process.env.AMPLIFY_BACKEND_URL && <ReportMistake key={`${path} ${index}`} path={path} step={index + 1} />}
        </div>
      </div>
    </section>
  );
}
