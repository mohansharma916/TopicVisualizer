import { CoursePanel } from "@/components/shell/course";
import { lessonLinks } from "@/lib/lessons";
import styles from "./layout.module.css";

// shortcut: every lesson page carries the title of every lesson, fetch them like the menu does when there are more than about 600
const courseLessons = lessonLinks.map(({ path, title, subject }) => ({ path, title, subject }));

/** Outside of [subject], because Next.js builds a layout anew when its parameter changes, and open folders would close. */
export default function CourseLayout({ children }: LayoutProps<"/">) {
  return (
    <div className={styles.course}>
      <CoursePanel lessons={courseLessons} />
      {children}
    </div>
  );
}
