import { notFound } from "next/navigation";
import { findLessonWithBackend } from "@/lib/backend-lessons";
import { subjects } from "@/lib/lesson";
import { coverScene, lessons } from "@/lib/lessons";
import { shareImage, shareSize } from "@/lib/share-image";

export const alt = "A lesson scene drawn with isometric blocks";
export const size = shareSize;
export const contentType = "image/png";

export function generateStaticParams() {
  return lessons.map(({ subject, slug }) => ({ subject, lesson: slug }));
}

export default async function Image({ params }: { params: Promise<{ subject: string; lesson: string }> }) {
  const { subject, lesson: slug } = await params;
  const resolved = await findLessonWithBackend(subject, slug);
  if (!resolved) notFound();
  const { lesson } = resolved;
  return shareImage(lesson.title, `${subjects[lesson.subject]}, step by step`, coverScene(lesson));
}
