import { getMergedLessonLinks } from "@/lib/backend-lessons";

export const revalidate = 60;

/** The list behind the search box and the menu. They fetch it when they open, so that pages need not carry it. */
export async function GET() {
  return Response.json(await getMergedLessonLinks());
}
