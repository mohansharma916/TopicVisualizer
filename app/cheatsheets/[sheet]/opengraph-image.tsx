import { notFound } from "next/navigation";
import { cheatSheets } from "@/content/cheatsheets";
import { lessonPath } from "@/lib/lesson";
import { coverScene, lessons } from "@/lib/lessons";
import { shareImage, shareSize } from "@/lib/share-image";

export const dynamic = "force-static";
export const alt = "A lesson scene drawn with isometric blocks";
export const size = shareSize;
export const contentType = "image/png";

export function generateStaticParams() {
  return cheatSheets.map(({ slug }) => ({ sheet: slug }));
}

export default async function Image({ params }: { params: Promise<{ sheet: string }> }) {
  const { sheet: wanted } = await params;
  const sheet = cheatSheets.find(({ slug }) => slug === wanted) ?? notFound();
  return shareImage(sheet.title, "Everything on one page", coverScene(lessons.find((lesson) => lessonPath(lesson) === sheet.cover)!));
}
