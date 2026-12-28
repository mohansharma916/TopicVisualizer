import { notFound } from "next/navigation";
import { practices } from "@/content/practice";
import { lessonPath, subjects } from "@/lib/lesson";
import { coverScene, lessons } from "@/lib/lessons";
import { shareImage, shareSize } from "@/lib/share-image";

export const dynamic = "force-static";
export const alt = "A lesson scene drawn with isometric blocks";
export const size = shareSize;
export const contentType = "image/png";

export const generateStaticParams = () => practices.map(({ subject }) => ({ subject }));

export default async function Image({ params }: { params: Promise<{ subject: string }> }) {
  const { subject: wanted } = await params;
  const { subject, questions } = practices.find(({ subject }) => subject === wanted) ?? notFound();
  const cover = lessons.find((lesson) => lessonPath(lesson) === questions[0].lesson)!;
  return shareImage(`${subjects[subject]} practice`, "Questions and challenges", coverScene(cover));
}
