import { findLesson, needsAccount } from "@/lib/lessons";
import { readSession } from "@/lib/session";

/** A whole lesson. One that needs an account is only sent to somebody who has one. */
export async function GET(_request: Request, { params }: RouteContext<"/api/lessons/[subject]/[lesson]">) {
  const { subject, lesson: slug } = await params;
  const lesson = findLesson(subject, slug);
  const headers = { "Cache-Control": "private, no-store" };
  if (!lesson) return Response.json({ error: "No such lesson" }, { status: 404, headers });
  if (needsAccount(lesson)) {
    const { user, isUnsure } = await readSession();
    // When sign-in itself is down, people who have an account should not lose their lessons.
    if (!user && !isUnsure) return Response.json({ error: "Sign in first" }, { status: 401, headers });
  }
  return Response.json(lesson, { headers });
}
