import { beforeEach, expect, test, vi } from "vitest";
import sitemap from "@/app/sitemap";
import { cheatSheets, downtime, perSecond } from "@/content/cheatsheets";
import { comparisons } from "@/content/comparisons";
import { practices } from "@/content/practice";
import { world } from "@/content/world";
import { extras } from "@/lib/extras";
import { safePath } from "@/lib/backend";
import { PREVIEW } from "@/lib/lesson";
import { isOpen, lessonLinks, lessons, needsAccount, openSubjects, previewOf } from "@/lib/lessons";
import { mergeProgress, parseProgress, saveStep, unfinished } from "@/lib/progress";
import { frameScene } from "@/lib/scene";
import { findLessons } from "@/lib/search";
import { daysInARow } from "@/lib/streak";
import { subjectPages } from "@/lib/subjects";

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/track", () => ({ track }));

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
});
vi.stubGlobal("dispatchEvent", () => true);
const saved = () => parseProgress(store.get("progress") ?? null);

beforeEach(() => {
  store.clear();
  track.mockClear();
});

test("progress keeps the furthest step, and a finished lesson stays finished", () => {
  saveStep("/a", 1, 4);
  saveStep("/a", 0, 4);
  expect(saved().a).toMatchObject({ step: 0, furthest: 1, done: false });
  saveStep("/a", 3, 4);
  saveStep("/a", 0, 4);
  expect(saved().a).toMatchObject({ step: 0, furthest: 3, done: true });
  expect(track.mock.calls.map(([name]) => name)).toEqual([
    "Lesson started",
    "Step shown",
    "Step shown",
    "Step shown",
    "Lesson finished",
    "Step shown",
  ]);
});

test("the lesson to continue is the latest one not finished", () => {
  const at = (at: number, done = false) => ({ step: 1, furthest: 1, total: 4, done, at });
  expect(unfinished({ "/a": at(1), "/b": at(3), "/c": at(9, true) })?.[0]).toBe("/b");
  expect(unfinished({ "/c": at(9, true) })).toBeUndefined();
});

test("damaged saved progress is ignored", () => {
  for (const bad of [null, "", "{", "null", "3", "[]", '{"/a":null}', '{"/a":{"step":"2"}}']) {
    expect(parseProgress(bad), String(bad)).toEqual({});
  }
});

test("search matches the start of every word, titles first", () => {
  const titles = (query: string) => findLessons(lessonLinks, query).map(({ title }) => title);
  expect(titles("")).toHaveLength(lessons.length);
  expect(titles("  BINARY sea")[0]).toBe("Binary Search");
  expect(titles("merge")).toContain("Merge Sort");
  expect(titles("bfs")).toContain("Breadth-First Search");
  expect(titles("zebra")).toEqual([]);
});

test("every related lesson exists, is another lesson, and says why", () => {
  const paths = lessonLinks.map(({ path }) => path);
  lessons.forEach(({ related }, i) => {
    expect(related.length, paths[i]).toBeGreaterThan(0);
    for (const { path, why } of related) {
      expect(paths, paths[i]).toContain(path);
      expect(path).not.toBe(paths[i]);
      expect(why).not.toBe("");
    }
  });
});

test("every open subject has page text, and the sitemap lists every page once", () => {
  for (const subject of openSubjects) expect(subjectPages[subject], subject).toBeDefined();
  const paths = sitemap().map(({ url }) => new URL(url).pathname);
  expect(paths).toEqual(["/", ...openSubjects.map((s) => `/${s}`), ...lessonLinks.map(({ path }) => path), ...extras.flatMap(({ path, links }) => [path, ...links.map(({ path }) => path)])]);
  expect(new Set(paths).size).toBe(paths.length);
  for (const { path, seoTitle, description } of extras) {
    expect(seoTitle.length, path).toBeLessThanOrEqual(60);
    expect(description.length, path).toBeGreaterThanOrEqual(70);
    expect(description.length, path).toBeLessThanOrEqual(160);
  }
});

test("cheat sheets and comparisons link to real lessons, fill every column and have what search engines need", () => {
  const paths = lessonLinks.map(({ path }) => path);
  for (const { cover, compared = [], tables, seoTitle, description, slug } of [...cheatSheets, ...comparisons]) {
    for (const path of [cover, ...compared]) expect(paths).toContain(path);
    expect(seoTitle.length, slug).toBeLessThanOrEqual(60);
    expect(description.length, slug).toBeGreaterThanOrEqual(70);
    expect(description.length, slug).toBeLessThanOrEqual(160);
    for (const { columns, rows, title } of tables) {
      for (const row of rows) {
        expect(row, title).toHaveLength(columns.length);
        for (const cell of row) if (typeof cell !== "string") expect(paths, title).toContain(cell.path);
      }
    }
  }
});

test("every open subject has a practice page whose questions have an answer and a lesson", () => {
  expect(practices.map(({ subject }) => subject)).toEqual(openSubjects);
  const paths = lessonLinks.map(({ path }) => path);
  for (const { subject, seoTitle, description, questions, challenges } of practices) {
    expect(seoTitle.length, subject).toBeLessThanOrEqual(60);
    expect(description.length, subject).toBeGreaterThanOrEqual(70);
    expect(description.length, subject).toBeLessThanOrEqual(160);
    for (const { ask, options, answer, lesson } of questions) {
      expect(options[answer], ask).toBeDefined();
      expect(paths, ask).toContain(lesson);
    }
    for (const { title, lesson } of challenges) expect(paths, title).toContain(lesson);
  }
});

test("calculated numbers on the cheat sheets", () => {
  const year = 365 * 24 * 60;
  expect([99, 99.9, 99.99, 99.999].map((p) => downtime(p, year))).toEqual(["3.65 days", "8.76 hours", "52.6 minutes", "5.26 minutes"]);
  expect([99.9, 99.99].map((p) => downtime(p, 30 * 24 * 60))).toEqual(["43.2 minutes", "4.32 minutes"]);
  expect(downtime(99.999, 24 * 60)).toBe("0.864 seconds");
  expect([1_000_000, 100_000_000].map(perSecond)).toEqual(["12", "1,200"]);
  expect([1000, 1_000_000].map((n) => Math.floor(n * Math.log10(2)) + 1)).toEqual([302, 301_030]);
});

test("every picture on the home page has the same frame, so the lands fit together", () => {
  const views = Object.values(world).flatMap(({ scenes }) => scenes.map((scene) => JSON.stringify(frameScene(scene))));
  expect(new Set(views).size).toBe(1);
});

test("about a third of every subject is open, starting with its first lesson", () => {
  for (const subject of openSubjects) {
    const inSubject = lessons.filter((lesson) => lesson.subject === subject);
    const share = inSubject.filter(isOpen).length / inSubject.length;
    expect(share, subject).toBeGreaterThanOrEqual(0.3);
    expect(share, subject).toBeLessThan(0.45); // rounded up, which shows in the small subjects
    expect(isOpen(inSubject[0]), subject).toBe(true);
  }
});

test("a preview holds nothing of the steps that need an account", () => {
  for (const lesson of lessons) {
    const preview = JSON.stringify(previewOf(lesson));
    for (const { text } of lesson.steps.slice(PREVIEW)) expect(preview, lesson.slug).not.toContain(JSON.stringify(text));
  }
});

test("without a backend nobody is locked out", () => {
  expect(lessons.some(needsAccount)).toBe(false);
  vi.stubEnv("AMPLIFY_BACKEND_URL", "https://backend.example");
  expect(lessons.filter(needsAccount)).toEqual(lessons.filter((lesson) => !isOpen(lesson)));
  vi.unstubAllEnvs();
});

test("signing in only leads back to this site", () => {
  expect(safePath("/aws/ecs")).toBe("/aws/ecs");
  for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)"]) expect(safePath(bad), String(bad)).toBe("/");
});

test("two devices: finished stays finished, the furthest step wins, the newest visit says where to continue", () => {
  const at = (step: number, furthest: number, at: number, done = false) => ({ step, furthest, total: 9, done, at });
  const laptop = { stack: at(2, 8, 100, true), queue: at(4, 4, 300), heap: at(1, 1, 5) };
  const phone = { stack: at(3, 3, 200), queue: at(1, 6, 100), trie: at(2, 2, 7) };
  const both = { stack: at(3, 8, 200, true), queue: at(4, 6, 300), heap: at(1, 1, 5), trie: at(2, 2, 7) };
  expect(mergeProgress(laptop, phone)).toEqual(both);
  expect(mergeProgress(phone, laptop)).toEqual(both);
  expect(mergeProgress(both, both)).toEqual(both);
});

test("progress from before a lesson moved to another subject is kept", () => {
  const old = { step: 5, furthest: 5, total: 9, done: false, at: 1 };
  store.set("progress", JSON.stringify({ "/protocols/tcp": old, "/networking/tcp": { ...old, step: 1, furthest: 1, at: 2 } }));
  expect(saved()).toEqual({ tcp: { ...old, step: 1, at: 2 } });
  expect(new Set(lessons.map(({ slug }) => slug)).size, "progress is kept by the last part of the address").toBe(lessons.length);
});

test("days in a row", () => {
  expect(daysInARow([], "2027-01-01")).toBe(0);
  expect(daysInARow(["2027-01-01"], "2027-01-01")).toBe(1);
  expect(daysInARow(["2027-01-01", "2026-12-31", "2026-12-30", "2026-12-28"], "2027-01-01")).toBe(3);
  expect(daysInARow(["2026-12-31", "2026-12-30"], "2027-01-01"), "today can still come").toBe(2);
  expect(daysInARow(["2026-12-30"], "2027-01-01")).toBe(0);
});
