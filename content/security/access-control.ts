import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Tone } from "@/lib/scene";
import { counters, spot } from "../kit";
import { note, table, theatre } from "../security";

type Role = "customer" | "helper";
export const people: Record<string, Role> = { Ann: "customer", Ben: "customer", Zoe: "helper" };
export const orders = [
  { id: "1001", owner: "Ann", item: "red shoes" },
  { id: "1002", owner: "Ben", item: "blue cup" },
  { id: "1003", owner: "Ann", item: "a lamp" },
];
type Order = (typeof orders)[number];

/** The whole check. Whatever no line allows is refused. */
export function mayRead(name: string, order: Order) {
  if (order.owner === name) return true;
  if (people[name] === "helper") return true;
  return false;
}

const draw = theatre(
  {
    ben: { piece: "phone", place: [-9, 5], name: "Ben" },
    shop: { piece: "server", place: [2, 5], name: "shop" },
  },
  [["ben", "shop"]],
);

/** All orders, with the one that was asked for marked. */
const list = (id?: string, tone?: Tone) => table("order", spot(7.4, -0.6), orders.map((order) => ({ id: order.id, cells: [order.id, order.owner, order.item], tone: order.id === id ? tone : undefined })));
const asks = (text: string, tone?: Tone) => note(`ask-${text}`, [-1.8, 5.8], text, { host: "shop", from: "ben", tone });
const shows = (order: Order, tone: Tone) => note(`show-${order.id}`, [-9, -1], order.item, { host: "ben", from: "shop", tone });

const [annOrder, benOrder] = orders;

const steps: Step[] = [
  {
    title: "Ben looks at his order",
    text: "Ben has logged in with his password and his second factor. He opens his order, and sees his blue cup. In the address stands its number: shop.example/order/1002. What if he changes it?",
    scene: draw({ props: [...list(benOrder.id, "done"), asks("order 1002"), shows(benOrder, "done")] }),
    counters: counters({ "Logged in as": "Ben", "Order belongs to": "Ben" }),
    lines: [0, 1],
  },
  {
    title: "One digit further",
    text: "He types 1001, and sees Ann's order, with her name, her address and what she bought. No password was guessed, and nothing was broken into. The shop simply answered.",
    scene: draw({ props: [...list(annOrder.id, "active"), asks("order 1001", "active"), shows(annOrder, "active")] }),
    counters: counters({ "Logged in as": "Ben", "Order belongs to": "Ann" }),
    lines: [0, 1],
  },
  {
    title: "Two different questions",
    text: "The shop asked: who are you? It forgot to ask: are you allowed to see this? The first is authentication, the second is authorisation, or access control. A login answers only the first one.",
    callout: { kind: "watch-out", text: "This is the most common serious mistake on websites, first in the OWASP Top 10 of 2025." },
    scene: draw({ red: ["shop"], props: list(annOrder.id, "active") }),
    lines: [1],
  },
  {
    title: "Hiding the link is no check",
    text: "“But there is no link to order 1001 on Ben's page!” That does not matter. Anybody can type an address, and a program can go through all the numbers in an hour. The same goes for a hidden page for staff.",
    scene: draw({ props: [...list(), asks("/staff/orders", "active")] }),
  },
  {
    title: "Ask before every answer",
    text: "So before the server shows anything, it compares the owner with the person who is logged in. 1001 belongs to Ann, and this is Ben. The answer is: there is no such page.",
    callout: { kind: "idea", text: "Ask on the server, for every single thing, every time." },
    scene: draw({ green: ["shop"], props: [...list(annOrder.id, "muted"), asks("order 1001", "active")] }),
    counters: counters({ "Logged in as": "Ben", "Order belongs to": "Ann", Answer: "404" }),
    lines: [2, 3, 6],
  },
  {
    title: "Or ask only for his own",
    text: "Better still, the check becomes part of the question to the database: the order with number 1001 that belongs to Ben. There is none. Asking and checking are now one step, so nothing can slip in between.",
    scene: draw({ green: ["shop"], props: [note("query", [2, 11], "number = 1001 and owner = Ben", { tone: "done" }), ...list().map((block) => ({ ...block, tone: "muted" as const }))] }),
    counters: counters({ Found: `0 of ${orders.length}` }),
    lines: [3],
  },
  {
    title: "And numbers nobody can guess?",
    text: "With /order/f81d4fae in place of 1001, Ben cannot count upwards any more. That is a good second wall. But addresses are passed on, land in histories and in log files. It does not replace the check.",
    scene: draw({ props: [...list(), asks("order f81d…", "active")] }),
  },
  {
    title: "Some may see more",
    text: "Zoe helps customers, so she must see every order. Give her a role, and give the role only what the work needs: read orders, but not change prices. If somebody steals her login, they can do only that.",
    callout: { kind: "idea", text: "This is called least privilege: as little as possible, as much as needed." },
    scene: draw({ names: { ben: "Zoe, helper" }, green: ["ben"], props: [...list(annOrder.id, "done"), asks("order 1001", "done")] }),
    counters: counters({ "Logged in as": "Zoe", Role: "helper" }),
    lines: [4, 5],
  },
  {
    title: "Never ask the visitor",
    text: "Ben sends something extra: role = helper. If the shop believes what comes from his browser, he has just promoted himself. Who somebody is and what they may do must come from the server's own list.",
    callout: { kind: "watch-out", text: "Watch forms as well: do not save a field only because it was sent." },
    scene: draw({ props: [...list(), asks("role = helper", "active")] }),
  },
  {
    title: "No is the normal answer",
    text: "Next month somebody adds a page and forgets the check. If everything is open unless forbidden, that page is a hole. If everything is closed unless allowed, it shows nothing, and somebody notices at once.",
    scene: draw({ green: ["shop"], props: [...list().map((block) => ({ ...block, tone: "muted" as const })), asks("/new-page", "active")] }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "Knowing who somebody is does not say what they may do. Ask on the server, before every answer: does this belong to them, or does their role allow it? If nothing says yes, the answer is no.",
    scene: draw({ green: ["ben", "shop"], props: [...list(benOrder.id, "done"), shows(benOrder, "done")] }),
  },
];

/** The learner asks for an order as somebody, at a careless shop and at a careful one. */
export const build: BuildSteps = (values) => {
  const name = Object.keys(people).find((person) => person.toLowerCase() === values.who.trim().toLowerCase());
  if (!name) return { error: `Log in as ${Object.keys(people).slice(0, -1).join(", ")} or Zoe.` };
  const order = orders.find(({ id }) => id === values.order.trim());
  if (!order) return { error: "There are three orders: 1001, 1002 and 1003. Choose one of them." };
  const isAllowed = mayRead(name, order);
  const names = { ben: people[name] === "helper" ? `${name}, helper` : name };
  const ask = asks(`order ${order.id}`, isAllowed ? "done" : "active");
  const facts = { "Logged in as": name, "Order belongs to": order.owner };
  return {
    steps: [
      {
        title: "The careless shop",
        text: `It sees that ${name} is logged in, and shows order ${order.id}: ${order.item}, for ${order.owner}. ${isAllowed ? "This time, no harm is done." : `${name} should never have seen this.`}`,
        scene: draw({ names, red: isAllowed ? [] : ["shop"], props: [...list(order.id, isAllowed ? "done" : "active"), ask, shows(order, isAllowed ? "done" : "active")] }),
        counters: counters(facts),
        lines: [0, 1],
      },
      {
        title: "The careful shop",
        text:
          order.owner === name
            ? `The order belongs to ${name}, so ${name} may see it.`
            : isAllowed
              ? `The order belongs to ${order.owner}. But ${name} is a helper, and helpers may read every order.`
              : `The order belongs to ${order.owner}, and ${name} has no role that allows more. So the shop says that there is no such page.`,
        scene: draw({ names, green: ["shop"], props: [...list(order.id, isAllowed ? "done" : "muted"), ask, ...(isAllowed ? [shows(order, "done")] : [])] }),
        counters: counters({ ...facts, Answer: isAllowed ? "200" : "404" }),
        lines: order.owner === name ? [2, 3] : isAllowed ? [4, 5] : [6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "access-control",
  title: "Access Control",
  seoTitle: "Broken Access Control and IDOR, Explained Visually",
  description:
    "Change one digit in the address and see a stranger's order. Learn why a login is not enough, and which check belongs before every answer.",
  intro:
    "Access control decides what somebody may see and do after they have logged in. It is broken when a site knows who you are, but forgets to ask whether this page, order or button is meant for you. The check belongs on the server, before every answer.",
  code: [
    "careless: logged in?",
    "  then show the order with this number",
    "careful: find the order",
    "  owner is the person logged in? show it",
    "  the role on our own list allows it?",
    "    show it",
    "  otherwise: 404, no such page",
  ],
  steps,
  input: [
    { name: "who", label: "Log in as Ann, Ben or Zoe", value: "Ann" },
    { name: "order", label: "Order, 1001 to 1003", value: "1002" },
  ],
  questions: [
    {
      after: "Ben looks at his order",
      ask: "Ben is logged in, and changes 1002 to 1001 in the address. The shop only checks that he is logged in. What does he see?",
      options: ["Ann's order", "His own order again", "A login page"],
      answer: 0,
      why: "He is logged in, so the only question the shop asks is answered with yes.",
    },
    {
      after: "Two different questions",
      ask: "The shop removes all links to other people's orders. Is the hole closed?",
      options: ["Yes, nobody can find them now", "Yes, if the numbers are long", "No, anybody can type an address"],
      answer: 2,
      why: "A page without a link still answers when somebody asks for it.",
    },
  ],
  notes: [
    {
      title: "The check in a program",
      paragraphs: ["The owner is part of the question to the database, and comes from the session, never from the address or a form."],
      code: [
        {
          language: "Python",
          source: `@app.get("/order/<int:number>")
@login_required
def show_order(number):
    order = db.execute(
        "SELECT * FROM orders WHERE id = ? AND owner = ?",
        (number, session["user"])).fetchone()
    if order is None:
        abort(404)
    return render_template("order.html", order=order)`,
        },
      ],
    },
    {
      title: "Words you will meet",
      list: [
        "IDOR, insecure direct object reference: the hole from this lesson, where a number in the address leads to somebody else's data. For programs that talk to each other, it is called BOLA.",
        "RBAC, role-based access control: rights belong to roles, and people have roles.",
        "Least privilege: nobody has more rights than their work needs.",
        "Privilege escalation: somebody gets more rights than they were given, as Ben tried with role = helper.",
        "403 or 404? 403 says “not for you”, and so gives away that the page exists. 404 does not.",
      ],
    },
    {
      title: "How to test it",
      list: [
        "Make two accounts. Open every address of the first one while you are logged in as the second.",
        "Do the same without logging in at all.",
        "Try more than looking: change, delete, download, and the addresses that only your app uses.",
        "Write these as automatic tests. They are short, and they find the page that somebody adds next month.",
        "Do this only on your own site, or where the owner has allowed it.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "The page is protected, but the picture or the PDF on it is not.",
        "Looking is checked, and deleting is not.",
        "The check runs in the browser, where the visitor can switch it off.",
        "People keep their rights when they change jobs or leave.",
      ],
    },
  ],
  keywords: ["idor", "bola", "authorization", "authentication", "permissions", "roles", "rbac", "least privilege", "owasp", "admin"],
  related: [
    { path: "/security/sessions", why: "How the shop knows that this is Ben." },
    { path: "/security/sql-injection", why: "Another way to see what is not yours, through the question itself." },
  ],
};
