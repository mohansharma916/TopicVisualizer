import type { Scene } from "./scene";

export const subjects = {
  algorithms: "Algorithms",
  "system-design": "System Design",
  protocols: "Protocols",
  electronics: "Electronics",
};
export type Subject = keyof typeof subjects;

export type Step = {
  title: string;
  text: string;
  callout?: { kind: "idea" | "watch-out" | "cost"; text: string };
  scene: Scene;
  /** Lines of the lesson's pseudocode this step is running, counted from 0. */
  lines?: number[];
  counters?: { label: string; value: string }[];
};

export type Note = {
  title: string;
  paragraphs?: string[];
  list?: string[];
  code?: { language: string; source: string }[];
};

/** Plain data only: lessons are passed from the server to the browser. */
export type Lesson = {
  subject: Subject;
  slug: string;
  title: string;
  /** For search results: page title and description. */
  seoTitle: string;
  description: string;
  /** Answers the lesson's main question straight away. */
  intro: string;
  code: string[];
  steps: Step[];
  notes: Note[];
  /** Fields for learners to try their own values. The lesson file must then export a `build` function. */
  input?: { name: string; label: string; value: string }[];
};

export type BuildSteps = (values: Record<string, string>) => { steps: Step[] } | { error: string };

export const lessonPath = (lesson: Pick<Lesson, "subject" | "slug">) => `/${lesson.subject}/${lesson.slug}`;
