import type { MetadataRoute } from "next";
import { extras } from "@/lib/extras";
import { lessonLinks, openSubjects } from "@/lib/lessons";
import { absolute } from "@/lib/site";

export const dynamic = "force-static";

const LAST_MODIFIED = new Date("2026-12-29T00:00:00.000Z");

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: absolute("/"), lastModified: LAST_MODIFIED, changeFrequency: "weekly", priority: 1.0 },
    ...openSubjects.map((subject) => ({
      url: absolute(`/${subject}`),
      lastModified: LAST_MODIFIED,
      changeFrequency: "weekly" as const,
      priority: 0.9,
    })),
    ...lessonLinks.map(({ path }) => ({
      url: absolute(path),
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    ...extras.flatMap(({ path, links }) => [
      {
        url: absolute(path),
        lastModified: LAST_MODIFIED,
        changeFrequency: "weekly" as const,
        priority: 0.85,
      },
      ...links.map(({ path }) => ({
        url: absolute(path),
        lastModified: LAST_MODIFIED,
        changeFrequency: "monthly" as const,
        priority: 0.75,
      })),
    ]),
  ];
}
