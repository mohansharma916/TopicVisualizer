import { practicePath, practices } from "@/content/practice";
import { lessonPath, lessonQuestion, practiceQuestion, type Question } from "@/lib/lesson";
import { lessonLinks, lessons } from "@/lib/lessons";
import { readSession } from "@/lib/session";

export type Asked = Question & { id: string; lesson: { path: string; title: string } };

const all = new Map<string, Asked>([
  ...lessons.flatMap((lesson) =>
    lesson.questions.map(({ ask, options, answer, why }, i): [string, Asked] => {
      const id = lessonQuestion(lesson, i);
      return [id, { id, ask, options, answer, why, lesson: { path: lessonPath(lesson), title: lesson.title } }];
    }),
  ),
  ...practices.flatMap((practice) =>
    practice.questions.map(({ lesson, ...question }, i): [string, Asked] => {
      const id = practiceQuestion(practicePath(practice), i);
      return [id, { ...question, id, lesson: lessonLinks.find(({ path }) => path === lesson)! }];
    }),
  ),
]);

/** Questions by their names, `?ids=stack/0,practice-aws/3`, for people who are signed in: some belong to lessons that need an account. */
export async function GET(request: Request) {
  const { user } = await readSession();
  if (!user) return Response.json({ error: "Sign in first" }, { status: 401 });
  const ids = (new URL(request.url).searchParams.get("ids") ?? "").split(",").slice(0, 20);
  return Response.json(ids.flatMap((id) => all.get(id) ?? []), { headers: { "Cache-Control": "private, no-store" } });
}
