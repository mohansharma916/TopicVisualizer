import { notFound } from "next/navigation";
import { subjects } from "@/lib/lesson";
import { coverScene, findLesson, lessons } from "@/lib/lessons";
import { shareImage, shareSize } from "@/lib/share-image";

export const dynamic = "force-static";
export const alt = "A lesson scene drawn with isometric blocks";
export const size = shareSize;
export const contentType = "image/png";

export function generateStaticParams() {
  return lessons.map(({ subject, slug }) => ({ subject, lesson: slug }));
}

export default async function Image({ params }: { params: Promise<{ subject: string; lesson: string }> }) {
  const { subject, lesson: slug } = await params;
  const lesson = findLesson(subject, slug) ?? notFound();
  return shareImage(lesson.title, `${subjects[lesson.subject]}, step by step`, coverScene(lesson));
}
