import { CoursePanel } from "@/components/shell/course";
import { lessonLinks } from "@/lib/lessons";
import styles from "./layout.module.css";

/** Outside of [subject], because Next.js builds a layout anew when its parameter changes, and open folders would close. */
export default function CourseLayout({ children }: LayoutProps<"/">) {
  return (
    <div className={styles.course}>
      <CoursePanel lessons={lessonLinks} />
      {children}
    </div>
  );
}
