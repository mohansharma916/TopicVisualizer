import type { Subject } from "./lesson";

type SubjectPage = { seoTitle: string; description: string; intro: string };

/** Text for each subject's own page. A subject needs this before its first lesson is published. */
export const subjectPages: Partial<Record<Subject, SubjectPage>> = {
  algorithms: {
    seoTitle: "Learn Algorithms Visually, Step by Step",
    description:
      "Free animated lessons on searching, sorting, linked lists, trees and graphs. Move one step at a time, try your own numbers and read the code.",
    intro:
      "An algorithm is a recipe for solving a problem. These lessons run the real thing and show every move it makes, so you can see why it works before you read the code. New to this? Take them in order.",
  },
};
