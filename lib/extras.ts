import { cheatSheets, sheetPath, type CheatSheet } from "@/content/cheatsheets";
import { comparisons } from "@/content/comparisons";
import { practicePath, practices } from "@/content/practice";
import { subjects, type Subject } from "./lesson";

const sheetLink = (sheet: CheatSheet) => ({ ...sheet, path: sheetPath(sheet) });

type Extra = { path: string; title: string; description: string; subject: Subject; compared?: string[] };
type Kind = { path: string; title: string; seoTitle: string; description: string; intro: string; links: Extra[] };

/** The pages beside the lessons, by kind. Each kind has a page that lists them, with a tab in the header. */
export const extras: Kind[] = [
  {
    path: "/practice",
    title: "Practice",
    seoTitle: "Practice Questions for Algorithms, Systems and Networks",
    description:
      "Short questions on algorithms, system design, protocols, electronics and security. Answer one, see why, and go back to the lesson that shows it.",
    intro: "Check what stayed with you. Every question tells you why its answer is right, and which lesson shows it.",
    links: practices.map((practice) => ({ ...practice, path: practicePath(practice), title: `${subjects[practice.subject]} practice` })),
  },
  {
    path: "/compare",
    title: "Compare",
    seoTitle: "Technical Ideas Compared Side by Side",
    description: "Two ideas that are easy to mix up, side by side: what each one does, what it costs and when to choose it. With moving lessons for both.",
    intro: "Two ideas that are easy to mix up, side by side: what each does, what it costs, and when to choose it.",
    links: comparisons.map(sheetLink),
  },
  {
    path: "/cheatsheets",
    title: "Cheat sheets",
    seoTitle: "Cheat Sheets for Algorithms, Systems and Electronics",
    description: "One-page tables to look things up in, for algorithms, system design, protocols, electronics and security. Free, and easy to print.",
    intro: "One page each, for looking things up. They print well too.",
    links: cheatSheets.map(sheetLink),
  },
];

/** All of them, or those of one subject. */
export const extrasOf = (subject?: Subject) =>
  extras.map(({ title, links }) => ({ title, links: links.filter((link) => !subject || link.subject === subject) }));
