import { beforeEach, expect, test, vi } from "vitest";
import sitemap from "@/app/sitemap";
import { lessonLinks, lessons, openSubjects } from "@/lib/lessons";
import { parseProgress, saveStep, unfinished } from "@/lib/progress";
import { findLessons } from "@/lib/search";
import { subjectPages } from "@/lib/subjects";

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@vercel/analytics", () => ({ track }));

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
  expect(saved()["/a"]).toMatchObject({ step: 0, furthest: 1, done: false });
  saveStep("/a", 3, 4);
  saveStep("/a", 0, 4);
  expect(saved()["/a"]).toMatchObject({ step: 0, furthest: 3, done: true });
  expect(track.mock.calls.map(([name]) => name)).toEqual([
    "Lesson started",
    "Step reached",
    "Step reached",
    "Lesson finished",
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
  expect(paths).toEqual(["/", ...openSubjects.map((s) => `/${s}`), ...lessonLinks.map(({ path }) => path)]);
  expect(new Set(paths).size).toBe(paths.length);
});
