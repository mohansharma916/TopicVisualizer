import { lesson as binarySearch } from "@/content/algorithms/binary-search";
import { lesson as binaryTreeTraversal } from "@/content/algorithms/binary-tree-traversal";
import { lesson as breadthFirstSearch } from "@/content/algorithms/breadth-first-search";
import { lesson as linkedList } from "@/content/algorithms/linked-list";
import { lesson as mergeSort } from "@/content/algorithms/merge-sort";
import { lesson as twoPointers } from "@/content/algorithms/two-pointers";
import type { Lesson } from "./lesson";

/** Every published lesson, in teaching order. */
export const lessons: Lesson[] = [
  binarySearch,
  twoPointers,
  linkedList,
  mergeSort,
  binaryTreeTraversal,
  breadthFirstSearch,
];

export const findLesson = (subject: string, slug: string) =>
  lessons.find((lesson) => lesson.subject === subject && lesson.slug === slug);
