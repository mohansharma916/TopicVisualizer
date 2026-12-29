import { CoursePanel } from "@/components/shell/course";
import { getMergedLessonLinks } from "@/lib/backend-lessons";
import styles from "./layout.module.css";

export const revalidate = 60;

/** Outside of [subject], because Next.js builds a layout anew when its parameter changes, and open folders would close. */
export default async function CourseLayout({ children }: LayoutProps<"/">) {
  const links = await getMergedLessonLinks();
  const courseLessons = links.map(({ path, title, subject }) => ({ path, title, subject }));
  return (
    <div className={styles.course}>
      <CoursePanel lessons={courseLessons} />
      {children}
    </div>
  );
}
