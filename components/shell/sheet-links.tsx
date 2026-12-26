import Link from "next/link";
import styles from "./sheet-links.module.css";

type Props = { /** Left out where the page itself has it as its title. */ title?: string; links: { path: string; title: string; description: string }[] };

/** Links to pages beside the lessons, each with what is on it. */
export function SheetLinks({ title, links }: Props) {
  if (links.length === 0) return null;
  return (
    <section className={styles.sheets}>
      {title && <h2>{title}</h2>}
      <ul>
        {links.map(({ path, title, description }) => (
          <li key={path}>
            <Link href={path}>{title}</Link>
            <p>{description}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
