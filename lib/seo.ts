import type { CheatSheet } from "@/content/cheatsheets";
import type { Practice } from "@/content/practice";
import { extras } from "./extras";
import { lessonPath, subjects, type Lesson, type Subject } from "./lesson";
import { lessons, needsAccount, openSubjects, previewOf } from "./lessons";
import { absolute, breadcrumbs, siteDescription, siteName } from "./site";
import { subjectPages } from "./subjects";

export const ORG_ID = absolute("/#organization");
export const WEBSITE_ID = absolute("/#website");

/** Direct 1-2 sentence AEO summary extracted for a lesson. */
export function lessonTakeaway(lesson: Pick<Lesson, "intro" | "steps">): string {
  const last = lesson.steps.at(-1);
  if (last && /whole idea/i.test(last.title)) return last.text;
  return lesson.intro;
}

/** ISO-8601 reading/interaction duration scaled to step count. */
export function estimatedDuration(stepCount: number): string {
  const minutes = Math.max(3, Math.round(stepCount * 0.7));
  return `PT${minutes}M`;
}

export function organizationSchema() {
  return {
    "@type": "EducationalOrganization",
    "@id": ORG_ID,
    name: siteName,
    url: absolute("/"),
    description: siteDescription,
    logo: {
      "@type": "ImageObject",
      url: absolute("/icon.svg"),
    },
  };
}

export function websiteSchema() {
  return {
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: siteName,
    url: absolute("/"),
    description: siteDescription,
    inLanguage: "en",
    publisher: { "@id": ORG_ID },
  };
}

export function homeGraphSchema() {
  return {
    "@graph": [
      organizationSchema(),
      websiteSchema(),
      {
        "@type": "ItemList",
        name: `${siteName} Computer Science & Engineering Courses`,
        numberOfItems: openSubjects.length,
        itemListElement: openSubjects.map((subject, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: subjects[subject],
          url: absolute(`/${subject}`),
        })),
      },
    ],
  };
}

export function courseSchema(subject: Subject, name: string, description: string, inSubject: Lesson[]) {
  const url = absolute(`/${subject}`);
  return {
    "@graph": [
      {
        "@type": "Course",
        "@id": `${url}#course`,
        name,
        description,
        url,
        inLanguage: "en",
        isAccessibleForFree: true,
        educationalLevel: "Beginner to Advanced",
        provider: { "@id": ORG_ID },
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
          category: "Free",
        },
        hasPart: inSubject.map((lesson) => ({
          "@type": "LearningResource",
          name: lesson.title,
          url: absolute(lessonPath(lesson)),
        })),
      },
      breadcrumbs([{ name, path: `/${subject}` }]),
    ],
  };
}

export function lessonGraphSchema(
  lesson: Omit<Lesson, "notes" | "related">,
  { isFree = true }: { isFree?: boolean } = {},
) {
  const path = lessonPath(lesson);
  const url = absolute(path);
  const subjectName = subjects[lesson.subject];
  const takeaway = lessonTakeaway(lesson);

  const learningResource = {
    "@type": "LearningResource",
    "@id": `${url}#resource`,
    name: lesson.title,
    headline: lesson.seoTitle,
    description: lesson.description,
    abstract: takeaway,
    url,
    mainEntityOfPage: url,
    learningResourceType: "Interactive lesson",
    educationalLevel: "Beginner to Intermediate",
    timeRequired: estimatedDuration(lesson.steps.length),
    teaches: lesson.title,
    keywords: lesson.keywords,
    inLanguage: "en",
    isPartOf: { "@id": `${absolute(`/${lesson.subject}`)}#course` },
    publisher: { "@id": ORG_ID },
    speakable: {
      "@type": "SpeakableSpecification",
      cssSelector: ["[data-tldr]", "h1"],
    },
    ...(isFree
      ? { isAccessibleForFree: true }
      : {
          isAccessibleForFree: false,
          hasPart: { "@type": "WebPageElement", isAccessibleForFree: false, cssSelector: ".needs-account" },
        }),
  };

  const howTo = {
    "@type": "HowTo",
    name: `How ${lesson.title} works, step by step`,
    description: lesson.description,
    totalTime: estimatedDuration(lesson.steps.length),
    step: lesson.steps.map((s, i) => ({
      "@type": "HowToStep",
      position: i + 1,
      name: s.title,
      text: s.callout ? `${s.text} ${s.callout.text}` : s.text,
      url: `${url}#step-${i + 1}`,
    })),
  };

  const faq = {
    "@type": "FAQPage",
    mainEntity: lesson.questions.map((q) => ({
      "@type": "Question",
      name: q.ask,
      acceptedAnswer: {
        "@type": "Answer",
        text: `${q.options[q.answer]}. ${q.why}`,
      },
    })),
  };

  return {
    "@graph": [
      learningResource,
      howTo,
      ...(lesson.questions.length > 0 ? [faq] : []),
      breadcrumbs([{ name: subjectName, path: `/${lesson.subject}` }, { name: lesson.title, path }]),
    ],
  };
}

export function practiceGraphSchema(practice: Practice, path: string, title: string) {
  const { subject, description, questions } = practice;
  const url = absolute(path);
  return {
    "@graph": [
      {
        "@type": "LearningResource",
        name: title,
        description,
        url,
        learningResourceType: "Practice problems",
        inLanguage: "en",
        isAccessibleForFree: true,
        publisher: { "@id": ORG_ID },
        isPartOf: { "@id": `${absolute(`/${subject}`)}#course` },
      },
      ...(questions.length > 0
        ? [
            {
              "@type": "FAQPage",
              mainEntity: questions.map((q) => ({
                "@type": "Question",
                name: q.ask,
                acceptedAnswer: {
                  "@type": "Answer",
                  text: `${q.options[q.answer]}. ${q.why}`,
                },
              })),
            },
          ]
        : []),
      breadcrumbs([{ name: subjects[subject], path: `/${subject}` }, { name: title, path }]),
    ],
  };
}

export function sheetGraphSchema(sheet: CheatSheet, path: string) {
  const { title, description, subject, compared } = sheet;
  return {
    "@graph": [
      {
        "@type": "LearningResource",
        name: title,
        description,
        url: absolute(path),
        learningResourceType: compared ? "Comparison" : "Cheat sheet",
        inLanguage: "en",
        isAccessibleForFree: true,
        publisher: { "@id": ORG_ID },
        isPartOf: { "@id": `${absolute(`/${subject}`)}#course` },
      },
      breadcrumbs([{ name: subjects[subject], path: `/${subject}` }, { name: title, path }]),
    ],
  };
}

/** Concise Markdown index following the llms.txt specification for AI answer engines. */
export function buildLlmsIndex(): string {
  const lines: string[] = [
    `# ${siteName}`,
    "",
    `> ${siteDescription}`,
    "",
    `Canonical domain: ${absolute("/")}`,
    `Full text corpus: ${absolute("/llms-full.txt")}`,
    `XML Sitemap: ${absolute("/sitemap.xml")}`,
    "",
    "## Subjects",
    ...openSubjects.map((subject) => {
      const count = lessons.filter((l) => l.subject === subject).length;
      const page = subjectPages[subject];
      return `- [${subjects[subject]} (${count} lessons)](${absolute(`/${subject}`)}): ${page?.description ?? ""}`;
    }),
    "",
    "## Reference & Practice",
    ...extras.flatMap((group) => [
      `### ${group.title}`,
      ...group.links.map((l) => `- [${l.title}](${absolute(l.path)}): ${l.description}`),
    ]),
    "",
    "## All Interactive Lessons",
    ...openSubjects.flatMap((subject) => [
      `### ${subjects[subject]}`,
      ...lessons
        .filter((l) => l.subject === subject)
        .map((l) => `- [${l.title}](${absolute(lessonPath(l))}): ${l.description}`),
      "",
    ]),
  ];
  return lines.join("\n");
}

/** Clean full-content Markdown export for AI search & retrieval pipelines (zero SVG/HTML boilerplate). */
export function buildLlmsFull(): string {
  const chunks: string[] = [
    `# ${siteName} — Full Curriculum Reference`,
    "",
    `> ${siteDescription}`,
    "",
  ];

  for (const subject of openSubjects) {
    chunks.push(`## Subject: ${subjects[subject]} (${absolute(`/${subject}`)})`, "");
    const page = subjectPages[subject];
    if (page) chunks.push(page.intro, "");

    for (const rawLesson of lessons.filter((l) => l.subject === subject)) {
      const lesson = needsAccount(rawLesson) ? previewOf(rawLesson) : rawLesson;
      const url = absolute(lessonPath(lesson));
      chunks.push(
        `### ${lesson.title}`,
        `- URL: ${url}`,
        `- Summary: ${lesson.intro}`,
        `- Key takeaway: ${lessonTakeaway(lesson)}`,
        `- Keywords: ${lesson.keywords.join(", ")}`,
        "",
        "Steps:",
        ...lesson.steps.map((s, i) => `${i + 1}. **${s.title}**: ${s.text}${s.callout ? ` (${s.callout.text})` : ""}`),
        "",
      );
      if (lesson.questions.length > 0) {
        chunks.push(
          "Q&A:",
          ...lesson.questions.map((q) => `- Q: ${q.ask} A: ${q.options[q.answer]} — ${q.why}`),
          "",
        );
      }
    }
  }
  return chunks.join("\n");
}
