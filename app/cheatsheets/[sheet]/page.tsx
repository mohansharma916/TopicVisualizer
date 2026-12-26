import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/shell/json-ld";
import { cheatSheets, sheetPath } from "@/content/cheatsheets";
import { subjects } from "@/lib/lesson";
import { absolute, breadcrumbs, siteName } from "@/lib/site";
import styles from "./page.module.css";

export const dynamicParams = false;

export function generateStaticParams() {
  return cheatSheets.map(({ slug }) => ({ sheet: slug }));
}

async function sheetFrom(params: PageProps<"/cheatsheets/[sheet]">["params"]) {
  const { sheet } = await params;
  return cheatSheets.find(({ slug }) => slug === sheet) ?? notFound();
}

export async function generateMetadata({ params }: PageProps<"/cheatsheets/[sheet]">): Promise<Metadata> {
  const sheet = await sheetFrom(params);
  const { seoTitle: title, description } = sheet;
  const url = sheetPath(sheet);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { type: "article", siteName, url, title, description },
  };
}

export default async function CheatSheetPage({ params }: PageProps<"/cheatsheets/[sheet]">) {
  const sheet = await sheetFrom(params);
  const { title, description, intro, subject, tables } = sheet;
  const path = sheetPath(sheet);

  return (
    <main className={styles.main}>
      <JsonLd
        data={{
          "@type": "LearningResource",
          name: title,
          description,
          url: absolute(path),
          learningResourceType: "Cheat sheet",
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
    </main>
  );
}
