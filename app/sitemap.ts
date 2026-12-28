import type { MetadataRoute } from "next";
import { extras } from "@/lib/extras";
import { lessonLinks, openSubjects } from "@/lib/lessons";
import { absolute } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    "/",
    ...openSubjects.map((subject) => `/${subject}`),
    ...lessonLinks.map(({ path }) => path),
    ...extras.flatMap(({ path, links }) => [path, ...links.map(({ path }) => path)]),
  ];
  return paths.map((path) => ({ url: absolute(path) }));
}
