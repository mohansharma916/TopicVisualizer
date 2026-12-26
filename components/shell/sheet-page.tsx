import type { Metadata } from "next";
import Link from "next/link";
import { sheetPath, type CheatSheet } from "@/content/cheatsheets";
import { lessonPath, subjects } from "@/lib/lesson";
import { lessons } from "@/lib/lessons";
import { absolute, breadcrumbs, siteName } from "@/lib/site";
import { JsonLd } from "./json-ld";
import { LessonCards } from "./lesson-cards";
import styles from "./sheet-page.module.css";

export function sheetMetadata(sheet: CheatSheet): Metadata {
  const { seoTitle: title, description } = sheet;
  const url = sheetPath(sheet);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { type: "article", siteName, url, title, description },
  };
}

/** A cheat sheet or a comparison: tables with a short text. */
export function SheetPage({ sheet }: { sheet: CheatSheet }) {
  const { title, description, intro, subject, tables, compared } = sheet;
  const path = sheetPath(sheet);

  return (
    <main className={styles.main}>
      <JsonLd
        data={{
          "@type": "LearningResource",
          name: title,
          description,
          url: absolute(path),
          learningResourceType: compared ? "Comparison" : "Cheat sheet",
          inLanguage: "en",
          isAccessibleForFree: true,
        }}
      />
      <JsonLd data={breadcrumbs([{ name: subjects[subject], path: `/${subject}` }, { name: title, path }])} />
      <div>
        <nav aria-label="Breadcrumb" className={styles.trail}>
          <Link href={`/${subject}`}>{subjects[subject]}</Link>
        </nav>
        <h1>{title}</h1>
      </div>
      <p className={styles.intro}>{intro}</p>
      {tables.map(({ title, intro, columns, rows, note }, i) => (
        <section key={title}>
          <h2 id={`table-${i + 1}`}>{title}</h2>
          {intro && <p>{intro}</p>}
          {/* Can be scrolled sideways on a phone, so it can also be reached with the keyboard. */}
          <div className={styles.table} role="region" aria-labelledby={`table-${i + 1}`} tabIndex={0}>
            <table aria-labelledby={`table-${i + 1}`}>
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column} scope="col">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((cells, row) => (
                  <tr key={row}>
                    {cells.map((cell, column) => {
                      const content = typeof cell === "string" ? cell : <Link href={cell.path}>{cell.text}</Link>;
                      return column === 0 ? (
                        <th key={column} scope="row">
                          {content}
                        </th>
                      ) : (
                        <td key={column}>{content}</td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {note && <p>{note}</p>}
        </section>
      ))}
      {compared && (
        <section>
          <h2>See them move</h2>
          <LessonCards lessons={compared.map((path) => lessons.find((lesson) => lessonPath(lesson) === path)!)} />
        </section>
      )}
    </main>
  );
}
