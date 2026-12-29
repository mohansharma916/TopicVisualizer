import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { DELETE as deleteAccount } from "@/app/api/account/route";
import { getMergedLessonLinks, findLessonWithBackend } from "@/lib/backend-lessons";
import { lessons } from "@/lib/lessons";
import { BACKEND_MIGRATION_PATH, buildBackendLessons, buildBackendMigrationSql, hiddenTexts, writeBackendMigration } from "@/scripts/generate-backend-migration";

describe("backend-stored lessons & migration", () => {
  test("validates all 50 backend lessons and keeps SQL migration in sync", () => {
    const built = buildBackendLessons();
    expect(built).toHaveLength(50);

    const bySubject = Object.groupBy(built, ({ lesson }) => lesson.subject);
    expect(bySubject.security).toHaveLength(26);
    expect(bySubject.aws).toHaveLength(8);
    expect(bySubject.ai).toHaveLength(8);
    expect(bySubject["system-design"]).toHaveLength(8);

    // Every bundled + backend title and seoTitle stays unique.
    const seoTitles = new Set(lessons.map((l) => l.seoTitle));
    for (const { lesson, preview } of built) {
      expect(seoTitles.has(lesson.seoTitle), lesson.seoTitle).toBe(false);
      seoTitles.add(lesson.seoTitle);
      expect(preview.steps.length).toBeLessThan(lesson.steps.length);
      expect(preview.notes).toEqual([]);
      for (const step of lesson.steps) expect(hiddenTexts(step.scene)).toEqual([]);
    }

    const expectedSql = process.env.GENERATE_MIGRATION === "1" ? writeBackendMigration() : buildBackendMigrationSql();
    expect(existsSync(BACKEND_MIGRATION_PATH)).toBe(true);
    expect(readFileSync(BACKEND_MIGRATION_PATH, "utf8")).toBe(expectedSql);
    expect(expectedSql).toContain("enable row level security");
    expect(expectedSql).toContain('create policy "open_read" on public.lesson_contents for select to anon');
  });

  test("backend-lessons gracefully uses bundled fallback when backend env is unset", async () => {
    const prevUrl = process.env.AMPLIFY_BACKEND_URL;
    const prevKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
    delete process.env.AMPLIFY_BACKEND_URL;
    delete process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
    try {
      const links = await getMergedLessonLinks();
      expect(links.length).toBe(lessons.length);
      const bundled = await findLessonWithBackend("algorithms", "binary-search");
      expect(bundled?.isBackend).toBe(false);
      expect(bundled?.lesson.slug).toBe("binary-search");
      const missing = await findLessonWithBackend("security", "uefi-secure-boot");
      expect(missing).toBeNull();
    } finally {
      if (prevUrl !== undefined) process.env.AMPLIFY_BACKEND_URL = prevUrl;
      if (prevKey !== undefined) process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY = prevKey;
    }
  });
});

describe("account & sign-in fixes", () => {
  test("DELETE /api/account checks same-origin via sec-fetch-site or Origin fallback", async () => {
    const crossSite = new Request("https://seehowitworks.knowyourviews.com/api/account", {
      method: "DELETE",
      headers: { "sec-fetch-site": "cross-site", origin: "https://evil.example" },
    });
    expect((await deleteAccount(crossSite)).status).toBe(403);

    const wrongOrigin = new Request("https://seehowitworks.knowyourviews.com/api/account", {
      method: "DELETE",
      headers: { origin: "https://evil.example" },
    });
    expect((await deleteAccount(wrongOrigin)).status).toBe(403);

    const noHeaders = new Request("https://seehowitworks.knowyourviews.com/api/account", {
      method: "DELETE",
    });
    expect((await deleteAccount(noHeaders)).status).toBe(403);
  });
});
