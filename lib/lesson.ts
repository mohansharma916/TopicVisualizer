import type { Scene } from "./scene";

export const subjects = {
  algorithms: "Algorithms",
  "system-design": "System Design",
  networking: "Networking",
  electronics: "Electronics",
  security: "Cybersecurity",
  ai: "AI and LLMs",
  aws: "AWS",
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
  /** How many packets of the lesson's exchange have been sent by now. */
  sent?: number;
  /** The packet field this step is about, by name. The inspector opens at it. */
  field?: string;
};

/** Part of a packet: its bytes, written as hex, and what they mean. */
export type Field = { name: string; hex: string; value: string; note?: string };
/** One protocol's share of a packet, such as its IPv4 header. */
export type Layer = { name: string; fields: Field[] };
export type Packet = {
  from: string;
  to: string;
  /** Others who receive it too. */
  also?: string[];
  /** Dropped on the way. */
  lost?: boolean;
  /** When it was sent, in milliseconds. */
  at: number;
  /** A few letters, written on the packet on the map. */
  short: string;
  info: string;
  layers: Layer[];
};
/** Everything that is sent in a lesson. The map, the packet table and the sequence view all show this one list. */
export type Exchange = { hosts: { id: string; name: string }[]; packets: Packet[] };

export type Note = {
  title: string;
  paragraphs?: string[];
  list?: string[];
  code?: { language: string; source: string }[];
};

/** A question with a few answers to choose from. `answer` counts from 0. */
export type Question = { ask: string; options: string[]; answer: number; why: string };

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
  exchange?: Exchange;
  /** Asked at the step with the title `after`. The step that follows shows the answer. */
  questions: (Question & { after: string })[];
  notes: Note[];
  /** Other words people search for. */
  keywords: string[];
  /** Lessons worth reading next, by address, and why. */
  related: { path: string; why: string }[];
  /** Fields for learners to try their own values. The lesson file must then export a `build` function. */
  input?: { name: string; label: string; value: string; /** Makes it a slider, which changes every step at once. The steps must stay the same in number. */ range?: { min: number; max: number; step: number; unit: string } }[];
  /** Has a system that can run by itself. The lesson file must then export it as `live`. */
  live?: true;
};

export type BuildSteps = (values: Record<string, string>) => { steps: Step[]; exchange?: Exchange } | { error: string };

/** A small system that keeps running while the learner stops and starts its machines. */
export type Live<State> = {
  /** Machines that can be stopped, by their id in the picture. */
  machines: { id: string; name: string }[];
  /** Seconds between two pictures. */
  every: number;
  start: State;
  next: (state: State, up: boolean[]) => State;
  /** The text should only change when something new happens, because screen readers read it out each time. */
  show: (state: State, up: boolean[]) => Step;
};

export const lessonPath = (lesson: Pick<Lesson, "subject" | "slug">) => `/${lesson.subject}/${lesson.slug}`;

/** The lesson alone, for showing inside another website. */
export const embedPath = (lesson: Pick<Lesson, "subject" | "slug">) => `/embed${lessonPath(lesson)}`;

/** What the search and the lists of lessons need. */
export type LessonLink = { path: string; title: string; subject: Subject; keywords: string[]; steps: number };

/** How many steps of a lesson everybody can see, when the rest needs an account. */
export const PREVIEW = 3;

/** Fixed names of questions: `stack/0` in a lesson, `practice-aws/3` on a practice page. */
export const lessonQuestion = ({ slug }: Pick<Lesson, "slug">, at: number) => `${slug}/${at}`;
export const practiceQuestion = (path: string, at: number) => `practice-${path.split("/").at(-1)}/${at}`;
