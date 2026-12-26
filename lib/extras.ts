import { cheatSheets, sheetPath, type CheatSheet } from "@/content/cheatsheets";
import { comparisons } from "@/content/comparisons";
import { practicePath, practices } from "@/content/practice";
import { subjects, type Subject } from "./lesson";

const sheetLink = (sheet: CheatSheet) => ({ ...sheet, path: sheetPath(sheet) });

/** The pages beside the lessons, by kind, with what a link to them needs. */
const extras: { title: string; links: { path: string; title: string; description: string; subject: Subject; compared?: string[] }[] }[] = [
  { title: "Practice", links: practices.map((practice) => ({ ...practice, path: practicePath(practice), title: `${subjects[practice.subject]} practice` })) },
  { title: "Compare", links: comparisons.map(sheetLink) },
  { title: "Cheat sheets", links: cheatSheets.map(sheetLink) },
];

/** All of them, or those of one subject. */
export const extrasOf = (subject?: Subject) =>
  extras.map(({ title, links }) => ({ title, links: links.filter((link) => !subject || link.subject === subject) }));
