import { fetchBackendFullLesson, fetchBackendSummary } from "@/lib/backend-lessons";
import { findLesson, needsAccount } from "@/lib/lessons";
import { readSession } from "@/lib/session";

/** A whole lesson. One that needs an account is only sent to somebody who has one. */
export async function GET(_request: Request, { params }: RouteContext<"/api/lessons/[subject]/[lesson]">) {
  const { subject, lesson: slug } = await params;
  const headers = { "Cache-Control": "private, no-store" };
  const bundled = findLesson(subject, slug);
  if (bundled) {
    if (needsAccount(bundled)) {
      const { user, isUnsure } = await readSession();
      // When sign-in itself is down, people who have an account should not lose their lessons.
      if (!user && !isUnsure) return Response.json({ error: "Sign in first" }, { status: 401, headers });
    }
    return Response.json(bundled, { headers });
  }

  const summary = await fetchBackendSummary(subject, slug);
  if (!summary) return Response.json({ error: "No such lesson" }, { status: 404, headers });
  if (Boolean(process.env.AMPLIFY_BACKEND_URL) && !summary.is_open) {
    const { user, isUnsure } = await readSession();
    if (!user && !isUnsure) return Response.json({ error: "Sign in first" }, { status: 401, headers });
  }
  const full = await fetchBackendFullLesson(subject, slug);
  if (!full) return Response.json({ error: "No such lesson" }, { status: 404, headers });
  return Response.json(full, { headers });
}
