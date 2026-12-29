import { defaultChainCredentialsProvider } from "@aws-amplifygen3/auth-js/server";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { lessonPath, lessonQuestion, type Lesson, type LessonLink, type Question, type Subject } from "./lesson";
import { findLesson, isOpen, lessonLinks, previewOf } from "./lessons";
import type { Scene } from "./scene";

export type BackendLessonRow = {
  subject: Subject;
  slug: string;
  title: string;
  seo_title: string;
  description: string;
  intro: string;
  keywords: string[];
  steps_count: number;
  cover_scene: Scene;
  is_open: boolean;
  position: number;
  preview: Lesson;
};

export type ResolvedLesson = {
  lesson: Lesson;
  isBackend: boolean;
  isOpen: boolean;
  totalSteps: number;
  preview: Lesson;
};

export type ResolvedQuestion = Question & { id: string; lesson: { path: string; title: string } };

const QUERY_TIMEOUT_MS = 2500;
const SUMMARY_COLUMNS = "subject, slug, title, seo_title, description, intro, keywords, steps_count, cover_scene, is_open, position, preview";

const envConfig = () => {
  const url = process.env.AMPLIFY_BACKEND_URL;
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  return url ? { url, key } : null;
};

const timedFetch: typeof fetch = (input, init) => {
  const signal = init?.signal ?? AbortSignal.timeout(QUERY_TIMEOUT_MS);
  return fetch(input, { ...init, signal, cache: "no-store" });
};

let anon: ReturnType<typeof createClient> | undefined;
let anonUrl = "";
function anonClient() {
  const cfg = envConfig();
  if (!cfg?.key) return null;
  if (!anon || anonUrl !== `${cfg.url}|${cfg.key}`) {
    anonUrl = `${cfg.url}|${cfg.key}`;
    anon = createClient(cfg.url, cfg.key, {
      db: { timeout: QUERY_TIMEOUT_MS, retry: false },
      global: { fetch: timedFetch },
    });
  }
  return anon;
}

let service: ReturnType<typeof createClient> | undefined;
let serviceUrl = "";
function serviceClient() {
  const cfg = envConfig();
  if (!cfg) return null;
  if (!service || serviceUrl !== cfg.url) {
    serviceUrl = cfg.url;
    service = createClient(cfg.url, {
      awsCredentialsProvider: defaultChainCredentialsProvider("backend-lessons"),
      db: { timeout: QUERY_TIMEOUT_MS, retry: false },
      global: { fetch: timedFetch },
    });
  }
  return service;
}

/** Public catalog summaries stored in Postgres (`lesson_summaries`). Returns `[]` offline or when unconfigured. */
export async function fetchBackendSummaries(subject?: Subject): Promise<BackendLessonRow[]> {
  const client = anonClient();
  if (!client) return [];
  try {
    let query = client.from("lesson_summaries").select(SUMMARY_COLUMNS).order("position", { ascending: true }).order("slug", { ascending: true });
    if (subject) query = query.eq("subject", subject);
    const { data, error } = await query;
    if (error || !Array.isArray(data)) return [];
    return data as BackendLessonRow[];
  } catch {
    return [];
  }
}

/** Single lesson catalog summary from Postgres. */
export async function fetchBackendSummary(subject: string, slug: string): Promise<BackendLessonRow | null> {
  const client = anonClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from("lesson_summaries")
      .select(SUMMARY_COLUMNS)
      .eq("subject", subject)
      .eq("slug", slug)
      .maybeSingle();
    if (error || !data) return null;
    return data as BackendLessonRow;
  } catch {
    return null;
  }
}

/** Full lesson payload from `lesson_contents`. Only call for open lessons or after verifying the session. */
export async function fetchBackendFullLesson(subject: string, slug: string): Promise<Lesson | null> {
  const client = serviceClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from("lesson_contents")
      .select("payload")
      .eq("subject", subject)
      .eq("slug", slug)
      .maybeSingle();
    if (error || !data || typeof data !== "object" || !("payload" in data)) return null;
    return (data as { payload: Lesson }).payload;
  } catch {
    return null;
  }
}

/** Resolves a due practice/review question from backend lessons once the user session is verified. */
export async function fetchBackendQuestion(id: string): Promise<ResolvedQuestion | null> {
  const client = serviceClient();
  if (!client) return null;
  const slash = id.lastIndexOf("/");
  if (slash <= 0) return null;
  const slug = id.slice(0, slash);
  const index = Number(id.slice(slash + 1));
  if (!Number.isInteger(index) || index < 0) return null;
  try {
    const { data, error } = await client.from("lesson_contents").select("payload").eq("slug", slug).maybeSingle();
    if (error || !data || typeof data !== "object" || !("payload" in data)) return null;
    const lesson = (data as { payload: Lesson }).payload;
    const question = lesson.questions[index];
    if (!question) return null;
    const resolvedId = lessonQuestion(lesson, index);
    if (resolvedId !== id) return null;
    return {
      id,
      ask: question.ask,
      options: question.options,
      answer: question.answer,
      why: question.why,
      lesson: { path: lessonPath(lesson), title: lesson.title },
    };
  } catch {
    return null;
  }
}

export const summaryToLink = (row: BackendLessonRow): LessonLink => ({
  path: lessonPath(row),
  title: row.title,
  subject: row.subject,
  keywords: row.keywords,
  steps: row.steps_count,
});

/** Bundled catalog merged with backend-stored lesson summaries, deduplicated by path. */
export async function getMergedLessonLinks(): Promise<LessonLink[]> {
  const rows = await fetchBackendSummaries();
  if (rows.length === 0) return lessonLinks;
  const seen = new Set(lessonLinks.map((link) => link.path));
  const extra = rows.map(summaryToLink).filter((link) => !seen.has(link.path));
  return [...lessonLinks, ...extra];
}

/** Looks up a bundled lesson first, falling back to backend lesson storage. */
export async function findLessonWithBackend(subject: string, slug: string): Promise<ResolvedLesson | null> {
  const bundled = findLesson(subject, slug);
  if (bundled) {
    return {
      lesson: bundled,
      isBackend: false,
      isOpen: isOpen(bundled),
      totalSteps: bundled.steps.length,
      preview: previewOf(bundled),
    };
  }
  const summary = await fetchBackendSummary(subject, slug);
  if (!summary) return null;
  const full = summary.is_open ? await fetchBackendFullLesson(subject, slug) : null;
  return {
    lesson: full ?? summary.preview,
    isBackend: true,
    isOpen: summary.is_open,
    totalSteps: summary.steps_count,
    preview: summary.preview,
  };
}
