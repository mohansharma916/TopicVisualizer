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
  "system-design": {
    seoTitle: "Learn System Design Visually, Step by Step",
    description:
      "Free animated lessons on how large sites work: requests, load balancing, caching, replication, sharding and queues. Break things and see what happens.",
    intro:
      "System design is about making many machines work as one. In these lessons you follow messages between phones, servers and databases, and see what happens when there are too many of them or when a machine stops. New to this? Take them in order.",
  },
};
