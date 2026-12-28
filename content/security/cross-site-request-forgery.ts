import type { Lesson, Step } from "@/lib/lesson";
import { counters } from "../kit";
import { note, theatre } from "../security";

const draw = theatre(
  {
    browser: { piece: "phone", place: [-8, 5], name: "Ann's browser" },
    bank: { piece: "server", place: [6, 0], name: "bank" },
    other: { piece: "server", place: [6, 11], name: "funny pictures", bad: true },
  },
  [
    ["browser", "bank"],
    ["browser", "other"],
  ],
);

const cookie = note("cookie", [-11.6, 6.2], "cookie", { tone: "done" });
const toBank = (id: string, text: string, tone?: "active" | "done" | "muted", from = "browser") => note(id, [2, 1.4], text, { host: "bank", from, tone });
const beside = (id: string, text: string, tone?: "active" | "done") => note(id, [2, 3.8], text, { host: "bank", from: "browser", tone });
const forged = note("form", [-4.2, 7.6], "pay 500", { host: "browser", from: "other", tone: "active" });

const steps: Step[] = [
  {
    title: "Ann is logged in",
    text: "Ann logs in to her bank. The bank's server gives her browser a cookie, a note with a long secret number. From now on, whoever shows this cookie is Ann.",
    scene: draw({ without: ["other"], props: [note("cookie", [-11.6, 6.2], "cookie", { host: "browser", from: "bank", tone: "done" })] }),
    lines: [0],
  },
  {
    title: "The cookie goes along by itself",
    text: "Ann pays Ben 20. Her browser sends the order, and adds the cookie without being asked. It does this with everything it sends to the bank. That is what keeps her logged in.",
    scene: draw({ without: ["other"], props: [cookie, toBank("order", "pay 20"), beside("cookie-copy", "cookie", "done")] }),
    counters: counters({ "The bank sees": "Ann" }),
    lines: [1, 2],
  },
  {
    title: "Meanwhile, in another tab",
    text: "Later Ann opens a site with funny pictures. Hidden in its page is a form, already filled in: pay 500 to the attacker. And a line that sends it at once. Its address is the bank's.",
    scene: draw({ props: [cookie, forged] }),
  },
  {
    title: "Her browser sends it, with the cookie",
    text: "Sending a form to another site is allowed, and always has been. The browser sees that it goes to the bank, and adds the bank's cookie. The bank sees a proper order from Ann, and pays.",
    callout: { kind: "watch-out", text: "This is cross-site request forgery, or CSRF. Ann saw only funny pictures." },
    scene: draw({ props: [cookie, toBank("form", "pay 500", "active", "other"), beside("cookie-copy", "cookie", "done")] }),
    counters: counters({ "The bank sees": "Ann" }),
    lines: [1, 2],
  },
  {
    title: "Nobody stole anything",
    text: "The attacker never saw the cookie, and cannot read the bank's answer. They did not need to. The cookie proves which browser sent the order. It does not prove that Ann wanted it.",
    callout: { kind: "idea", text: "The bank must ask: did this order start on my own page?" },
    scene: draw({ props: [cookie] }),
  },
  {
    title: "Keep the cookie at home",
    text: "The bank can mark its cookie SameSite. Then the browser does not add it when a form comes from another site. The order arrives without a cookie, and the bank says no.",
    callout: { kind: "watch-out", text: "Not every browser does this by itself, so set the mark yourself." },
    scene: draw({ props: [cookie, toBank("form", "pay 500", "muted", "other")] }),
    counters: counters({ "The bank sees": "nobody" }),
    lines: [0, 3],
  },
  {
    title: "Add a secret to the form",
    text: "As a second wall, the bank puts a random number into its own form, the token. An order counts only if the number comes back. Other sites cannot read the bank's page, so they do not know it.",
    scene: draw({ props: [cookie, toBank("order", "pay 20 + 8f3a", "done"), beside("cookie-copy", "cookie", "done")] }),
    counters: counters({ "Token in the form": "8f3a", "Token expected": "8f3a" }),
    lines: [4, 5],
  },
  {
    title: "Looking must not change anything",
    text: "SameSite=Lax still sends the cookie when somebody follows a link. So a link must never pay, delete or change anything. Only forms may do that.",
    callout: { kind: "watch-out", text: "In HTTP words: GET only reads. Use POST to change something." },
    scene: draw({ props: [cookie, toBank("link", "GET /pay?500", "active", "other"), beside("cookie-copy", "cookie", "done")] }),
  },
  {
    title: "The whole idea",
    text: "Browsers add cookies on their own, whoever started the request. So a cookie alone must not be enough to change something. Mark it SameSite, ask for a token, and never change anything with GET.",
    scene: draw({ without: ["other"], props: [cookie, toBank("order", "pay 20 + 8f3a", "done"), beside("cookie-copy", "cookie", "done")] }),
  },
];

export const lesson: Lesson = {
  subject: "security",
  slug: "cross-site-request-forgery",
  title: "Cross-Site Request Forgery",
  seoTitle: "CSRF Explained: Cross-Site Request Forgery, Animated",
  description:
    "How can a page with funny pictures move money at your bank? See why cookies make it possible, and how SameSite and tokens prevent it.",
  intro:
    "Cross-site request forgery, or CSRF, makes your browser send an order to a site where you are logged in, although you never wanted to. It works because browsers add cookies by themselves. SameSite cookies and tokens prevent it.",
  code: [
    "bank: set cookie, SameSite=Lax",
    "browser: add the bank's cookie to each request",
    "careless bank: cookie is right? then pay",
    "careful bank: no cookie? then refuse",
    "careful bank: form has the token? or refuse",
    "both are right: pay",
  ],
  steps,
  questions: [
    {
      after: "Meanwhile, in another tab",
      ask: "The hidden form goes to the bank. What does Ann's browser add to it?",
      options: ["The bank's cookie", "Ann's password", "Nothing"],
      answer: 0,
      why: "The browser looks at where a request goes. Without a special mark, it does not care where it started.",
    },
    {
      after: "Keep the cookie at home",
      ask: "The bank adds a random number to its own form. Why can the other site not use it as well?",
      options: ["It is too long to type", "It cannot read the bank's page", "The browser hides all numbers"],
      answer: 1,
      why: "A page may send forms to other sites, but the browser does not let it read their pages.",
    },
  ],
  notes: [
    {
      title: "What to do, in order",
      list: [
        "Use what your framework offers. Django, Rails, Laravel and many others check a token in every form.",
        "Mark login cookies SameSite=Lax or Strict, and also Secure and HttpOnly.",
        "Let the server look at the headers Sec-Fetch-Site and Origin. Browsers fill them in, and a page cannot change them.",
        "For very important actions, such as a new password, ask for the old one again.",
      ],
      code: [
        {
          language: "HTTP",
          source: `Set-Cookie: session=…; Path=/; Secure; HttpOnly; SameSite=Lax`,
        },
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Changing something with a link, such as /delete?id=7.",
        "Thinking that POST alone is enough. A hidden form can send POST.",
        "Trusting other parts of your own domain too much. To SameSite, blog.shop.example and shop.example are the same site.",
        "Forgetting the login form. An attacker can log Ann in to the attacker's own account, and see what she does there.",
      ],
    },
    {
      title: "CSRF or XSS?",
      paragraphs: [
        "With CSRF, the attacker can only send orders blindly. With cross-site scripting, a program runs inside the bank's own page. It can read everything there, including the token. So a token does not help against XSS, and both holes must be closed.",
      ],
    },
  ],
  keywords: ["csrf", "xsrf", "samesite", "cookie", "token", "session", "owasp", "web security"],
  related: [
    { path: "/security/sessions", why: "What the number in the cookie is, and how it is kept safe." },
    { path: "/networking/http", why: "Where the cookie comes from, and why the web needs it." },
    { path: "/security/cross-site-scripting", why: "What happens when the attack runs inside the page itself." },
  ],
};
