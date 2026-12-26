import type { Lesson, Step } from "@/lib/lesson";
import type { Tone } from "@/lib/scene";
import { counters, spot } from "../kit";
import { note, table, theatre } from "../security";

/** Turns the characters that mean something in HTML into harmless ones. */
export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (letter) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[letter]!);

const draw = theatre(
  {
    writer: { piece: "phone", place: [-9, 1], name: "Ben" },
    attacker: { piece: "phone", place: [-9, 8.5], name: "attacker", bad: true },
    shop: { piece: "server", place: [-1, 4.5], name: "shop" },
    visitor: { piece: "phone", place: [8.5, 4.5], name: "Ann" },
  },
  [
    ["writer", "shop"],
    ["attacker", "shop"],
    ["shop", "visitor"],
  ],
);

const SCRIPT = "<script>";
const SAFE = escapeHtml(SCRIPT);
const comments = (last?: { text: string; tone?: Tone }) =>
  table("comment", spot(-1.2, 9.2), [
    { id: "ben", cells: ["Ben", "Nice cups!"] },
    ...(last ? [{ id: "bad", cells: ["Zed", last.text], tone: last.tone }] : []),
  ]);
const page = (text: string, tone: Tone, id = "page") => note(id, [5.4, 5.8], text, { host: "visitor", from: "shop", tone });

const steps: Step[] = [
  {
    title: "Everyone may write a comment",
    text: "Under each product, customers can leave a comment. Ben writes “Nice cups!”. The shop stores it, and puts it into the page for everybody who comes later.",
    scene: draw({ without: ["attacker"], props: [...comments(), note("wrote", [-4.2, 3.6], "Nice cups!", { host: "shop", from: "writer" })] }),
    lines: [0],
  },
  {
    title: "The page is made of text",
    text: "A web page is one long text. Words between < and > are orders to the browser: make this bold, put a picture here, run this program. The shop glues Ben's comment right into that text.",
    scene: draw({ without: ["attacker"], props: [...comments(), page("Nice cups!", "done")] }),
    lines: [1],
  },
  {
    title: "A comment that is a program",
    text: "Now somebody called Zed writes a comment that starts with <script>. In a web page, this word means: what follows is a program, run it. The shop stores it like any other comment.",
    scene: draw({ props: [...comments({ text: SCRIPT, tone: "active" }), note("attack", [-4.2, 7.2], SCRIPT, { host: "shop", from: "attacker", tone: "active" })] }),
    lines: [0],
  },
  {
    title: "Ann's browser runs it",
    text: "Ann opens the page. Her browser finds an order to run a program, and does so. It cannot know that the shop never wrote it. It came from the shop, in the shop's page.",
    callout: { kind: "watch-out", text: "This is cross-site scripting, or XSS. The attack is stored, and hits every visitor." },
    scene: draw({ props: [...comments({ text: SCRIPT, tone: "active" }), page(SCRIPT, "active")] }),
    lines: [1],
  },
  {
    title: "It acts as Ann",
    text: "The program can do what Ann can do on this page: read her address, order something, change her email. It can also show a false login box. For the shop, all of it comes from Ann.",
    scene: draw({ props: [...comments({ text: SCRIPT, tone: "active" }), note("order", [2.2, 3.4], "order 50", { host: "shop", from: "visitor", tone: "active" })] }),
  },
  {
    title: "Show text as text",
    text: `The repair: before the comment goes into the page, replace the characters that give orders. < becomes ${escapeHtml("<")}. The browser shows that as a < on the screen, and does not obey it. This is called escaping.`,
    callout: { kind: "idea", text: "Nothing is forbidden, and nothing is deleted. It just stays text." },
    scene: draw({ props: [...comments({ text: SCRIPT }), page(SAFE, "done", "safe")] }),
    counters: counters({ Written: SCRIPT, "In the page": SAFE }),
    lines: [2],
  },
  {
    title: "Escape on the way out",
    text: "Store the comment just as it was written, and escape it when it goes into a page. Only there do you know what is needed: a page, a link and an email each have other rules.",
    callout: { kind: "idea", text: "React, Vue and most template languages do it for you, unless you turn it off." },
    scene: draw({ without: ["attacker"], props: [...comments({ text: SCRIPT }), page(SAFE, "done", "safe")] }),
    lines: [0, 2],
  },
  {
    title: "Build a second wall",
    text: "The shop can also send the browser a rule: run only programs from my own files. Then a <script> in the middle of the page is ignored, even if somebody forgot to escape once.",
    callout: { kind: "cost", text: "This rule is called a content security policy. Old pages often need changes first." },
    scene: draw({ props: [...comments({ text: SCRIPT }), note("rule", [2.4, 3.4], "rule", { host: "visitor", from: "shop", tone: "done" }), page(SCRIPT, "muted", "ignored")] }),
    lines: [3],
  },
  {
    title: "The whole idea",
    text: "A browser obeys everything in a page, whoever wrote it. So whatever comes from people must be put in as text and never as orders. Escape it where it goes out, and add a policy in case you forget.",
    scene: draw({ without: ["attacker"], props: [...comments({ text: SCRIPT }), page(SAFE, "done", "safe")] }),
  },
];

export const lesson: Lesson = {
  subject: "security",
  slug: "cross-site-scripting",
  title: "Cross-Site Scripting",
  seoTitle: "Cross-Site Scripting (XSS) Explained With Animations",
  description:
    "How can a comment take over the page for every visitor? Follow it from the attacker to Ann's browser, then see how escaping stops it.",
  intro:
    "Cross-site scripting, or XSS, happens when text from one visitor runs as a program in another visitor's browser. It is prevented by escaping: showing text as text, so that the browser never takes it as an order.",
  code: [
    "save the comment as it was written",
    'careless: page = "<p>" + comment + "</p>"',
    'careful: page = "<p>" + escape(comment) + "</p>"',
    "send the page, with a rule on allowed scripts",
  ],
  steps,
  questions: [
    {
      after: "A comment that is a program",
      ask: "Ann opens the page with this comment. What does her browser do?",
      options: ["It shows the comment", "It runs the program", "It asks her first"],
      answer: 1,
      why: "The browser cannot tell the shop's own programs from one that came in with a comment.",
    },
    {
      after: "It acts as Ann",
      ask: "What should the shop do with < in a comment?",
      options: ["Forbid it", "Delete the whole comment", "Show it as an ordinary character"],
      answer: 2,
      why: "People may want to write 2 < 3. It only must not work as an order.",
    },
  ],
  notes: [
    {
      title: "Three kinds",
      list: [
        "Stored: the text is saved, and hits everyone who opens the page, as in this lesson.",
        "Reflected: the text is in a link, for example in a search, and the page repeats it. It hits whoever follows the link.",
        "In the browser only: a script of the page itself takes text from the address and writes it into the page.",
      ],
    },
    {
      title: "Wrong and right in code",
      code: [
        {
          language: "JavaScript",
          source: `// Wrong: the text is read as HTML
box.innerHTML = comment;

// Right: the text stays text
box.textContent = comment;`,
        },
        {
          language: "React",
          source: `// Right: React escapes it
<p>{comment}</p>

// Wrong, unless the HTML was cleaned before
<p dangerouslySetInnerHTML={{ __html: comment }} />`,
        },
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Searching for the word script. There are many other ways to run a program, for example an image with an error handler.",
        "Links from visitors. An address that starts with javascript: runs a program. Allow only http and https.",
        "Allowing some HTML, and cleaning it with rules of your own. Use a library made for it, such as DOMPurify.",
        "Login cookies that scripts can read. Mark them HttpOnly. The program can still act as Ann, but cannot take the cookie away.",
      ],
    },
  ],
  keywords: ["xss", "script", "escaping", "content security policy", "csp", "innerhtml", "owasp", "web security", "injection"],
  related: [
    { path: "/security/cross-site-request-forgery", why: "Another attack that uses Ann's login, without a program in the page." },
    { path: "/security/sql-injection", why: "The same mistake, made with a database." },
  ],
};
