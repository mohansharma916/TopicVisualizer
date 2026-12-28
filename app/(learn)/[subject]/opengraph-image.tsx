import { notFound } from "next/navigation";
import { subjects } from "@/lib/lesson";
import { coverScene, lessons, openSubjects } from "@/lib/lessons";
import { shareImage, shareSize } from "@/lib/share-image";

export const dynamic = "force-static";
export const alt = "A lesson scene drawn with isometric blocks";
export const size = shareSize;
export const contentType = "image/png";

export function generateStaticParams() {
  return openSubjects.map((subject) => ({ subject }));
}

export default async function Image({ params }: { params: Promise<{ subject: string }> }) {
  const { subject } = await params;
  const inSubject = lessons.filter((lesson) => lesson.subject === subject);
  if (inSubject.length === 0) notFound();
  return shareImage(subjects[inSubject[0].subject], "Animated lessons, step by step", coverScene(inSubject.at(-1)!));
}
