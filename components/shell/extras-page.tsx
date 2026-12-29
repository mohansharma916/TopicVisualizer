import type { Metadata } from "next";
import { extras } from "@/lib/extras";
import { absolute, breadcrumbs, siteName } from "@/lib/site";
import { JsonLd } from "./json-ld";
import { SheetLinks } from "./sheet-links";
import styles from "./sheet-page.module.css";

const find = (path: string) => extras.find((kind) => kind.path === path)!;

export function extrasMetadata(path: string): Metadata {
  const { seoTitle: title, description } = find(path);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    // Setting openGraph here leaves out the picture of the home page, so it is named again.
    openGraph: { type: "website", siteName, url: path, title, description, images: "/opengraph-image" },
    twitter: { card: "summary_large_image", title, description, images: "/opengraph-image" },
  };
}

/** Every page of one kind, such as all cheat sheets, by subject. */
export function ExtrasPage({ path }: { path: string }) {
  const { title, intro, description, links } = find(path);
  return (
    <main className={styles.main}>
      <JsonLd
        data={{
          "@type": "CollectionPage",
          name: title,
          description,
          url: absolute(path),
          hasPart: links.map((link) => ({ "@type": "LearningResource", name: link.title, url: absolute(link.path) })),
        }}
      />
      <JsonLd data={breadcrumbs([{ name: title, path }])} />
      <h1>{title}</h1>
      <p className={styles.intro}>{intro}</p>
      <SheetLinks links={links} />
    </main>
  );
}
