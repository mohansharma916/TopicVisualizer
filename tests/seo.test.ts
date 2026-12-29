import { describe, expect, test } from "vitest";
import manifest from "@/app/manifest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { GET as getLlmsFull } from "@/app/llms-full.txt/route";
import { GET as getLlmsIndex } from "@/app/llms.txt/route";
import { practices } from "@/content/practice";
import { lessons, openSubjects } from "@/lib/lessons";
import {
  buildLlmsFull,
  buildLlmsIndex,
  courseSchema,
  homeGraphSchema,
  lessonGraphSchema,
  lessonTakeaway,
  practiceGraphSchema,
} from "@/lib/seo";
import { siteName, siteUrl } from "@/lib/site";

describe("SEO & AEO configuration", () => {
  test("robots allows main site & AI search bots while blocking embed, playground and api", () => {
    const rules = robots();
    expect(rules.sitemap).toBe(new URL("/sitemap.xml", siteUrl).href);
    const list = Array.isArray(rules.rules) ? rules.rules : [rules.rules];
    expect(list.length).toBeGreaterThanOrEqual(2);
    for (const rule of list) {
      expect(rule.allow).toBe("/");
      expect(rule.disallow).toEqual(expect.arrayContaining(["/api/", "/embed/", "/playground", "/account", "/me"]));
    }
  });

  test("manifest provides core PWA and site branding fields", () => {
    const m = manifest();
    expect(m.name).toBe(siteName);
    expect(m.start_url).toBe("/");
    expect(m.icons?.length).toBeGreaterThan(0);
  });

  test("sitemap assigns valid metadata to every URL", () => {
    const entries = sitemap();
    expect(entries.length).toBeGreaterThan(lessons.length);
    for (const entry of entries) {
      expect(entry.url.startsWith(siteUrl.origin)).toBe(true);
      expect(entry.lastModified).toBeInstanceOf(Date);
      expect(entry.priority).toBeGreaterThan(0);
      expect(entry.priority).toBeLessThanOrEqual(1);
    }
  });

  test("llms.txt and llms-full.txt routes serve complete plain-text markdown cleanly", async () => {
    const indexRes = getLlmsIndex();
    expect(indexRes.status).toBe(200);
    expect(indexRes.headers.get("content-type")).toContain("text/plain");
    const indexBody = await indexRes.text();
    expect(indexBody).toContain(`# ${siteName}`);
    for (const subject of openSubjects) expect(indexBody).toContain(`/${subject}`);

    const fullRes = getLlmsFull();
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get("content-type")).toContain("text/plain");
    const fullBody = await fullRes.text();
    expect(fullBody).not.toMatch(/<svg\b[^>]*>|<html|<body/i);
    expect(fullBody).toContain("Q&A:");
    expect(buildLlmsIndex().length).toBeGreaterThan(1_000);
    expect(buildLlmsFull().length).toBeGreaterThan(50_000);
  });

  test("schema builders produce valid Schema.org graphs for home, courses, lessons, and practice", () => {
    const home = homeGraphSchema();
    expect(home["@graph"]).toHaveLength(3);
    expect(JSON.stringify(home)).not.toContain("undefined");

    const sampleSubject = openSubjects[0];
    const subjectLessons = lessons.filter((l) => l.subject === sampleSubject);
    const course = courseSchema(sampleSubject, "Course Name", "Course description", subjectLessons);
    expect(course["@graph"][0]["@type"]).toBe("Course");

    for (const lesson of lessons) {
      const takeaway = lessonTakeaway(lesson);
      expect(takeaway.length).toBeGreaterThan(20);
      const graph = lessonGraphSchema(lesson);
      const types = graph["@graph"].map((node) => node["@type"]);
      expect(types).toEqual(expect.arrayContaining(["LearningResource", "HowTo", "FAQPage", "BreadcrumbList"]));
      expect(JSON.parse(JSON.stringify(graph))).toEqual(graph);
    }

    for (const practice of practices) {
      const graph = practiceGraphSchema(practice, `/practice/${practice.subject}`, `${practice.subject} practice`);
      expect(graph["@graph"].map((n) => n["@type"])).toContain("FAQPage");
    }
  });
});
