import type { MetadataRoute } from "next";
import { cheatSheets, sheetPath } from "@/content/cheatsheets";
import { lessonLinks, openSubjects } from "@/lib/lessons";
import { absolute } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    "/",
    ...openSubjects.map((subject) => `/${subject}`),
    ...lessonLinks.map(({ path }) => path),
    ...cheatSheets.map(sheetPath),
  ];
  return paths.map((path) => ({ url: absolute(path) }));
}
