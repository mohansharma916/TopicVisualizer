import type { MetadataRoute } from "next";
import { lessonLinks, openSubjects } from "@/lib/lessons";
import { absolute } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", ...openSubjects.map((subject) => `/${subject}`), ...lessonLinks.map(({ path }) => path)].map((path) => ({
    url: absolute(path),
  }));
}
