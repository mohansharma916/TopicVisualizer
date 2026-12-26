import Link from "next/link";
import { sheetPath, type CheatSheet } from "@/content/cheatsheets";
import styles from "./sheet-links.module.css";

/** Links to cheat sheets, each with what is on it. */
export function SheetLinks({ sheets }: { sheets: CheatSheet[] }) {
  if (sheets.length === 0) return null;
  return (
    <section className={styles.sheets}>
      <h2>Cheat sheets</h2>
      <ul>
        {sheets.map((sheet) => (
          <li key={sheet.slug}>
            <Link href={sheetPath(sheet)}>{sheet.title}</Link>
            <p>{sheet.description}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
