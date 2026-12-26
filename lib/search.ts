import { subjects, type LessonLink } from "./lesson";

/** Lessons where every word of the query starts some word of the title, subject or keywords. Title matches come first. */
export function findLessons(lessons: LessonLink[], query: string): LessonLink[] {
  const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const wanted = words(query);
  const startsAll = (text: string) => wanted.every((want) => words(text).some((word) => word.startsWith(want)));
  const matches = lessons.filter((l) => startsAll([l.title, subjects[l.subject], ...l.keywords].join(" ")));
  return [...matches.filter((l) => startsAll(l.title)), ...matches.filter((l) => !startsAll(l.title))];
}
