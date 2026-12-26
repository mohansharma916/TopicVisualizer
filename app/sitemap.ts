import type { MetadataRoute } from "next";
import { extrasOf } from "@/lib/extras";
import { lessonLinks, openSubjects } from "@/lib/lessons";
import { absolute } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    "/",
    ...openSubjects.map((subject) => `/${subject}`),
    ...lessonLinks.map(({ path }) => path),
    ...extrasOf().flatMap(({ links }) => links.map(({ path }) => path)),
  ];
  return paths.map((path) => ({ url: absolute(path) }));
}
