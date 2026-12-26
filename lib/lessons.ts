import { lesson as binarySearch } from "@/content/algorithms/binary-search";
import type { Lesson } from "./lesson";

/** Every published lesson, in teaching order. */
export const lessons: Lesson[] = [binarySearch];

export const findLesson = (subject: string, slug: string) =>
  lessons.find((lesson) => lesson.subject === subject && lesson.slug === slug);
