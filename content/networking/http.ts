import type { BuildSteps, Lesson, Packet } from "@/lib/lesson";
import { connection, phoneToServer, story } from "../network";
import { http, textToHex } from "../packets";

const HOST = "shop.example";
const VERSION = "\"v7\"";
const pages: Record<string, { type: string; body: string }> = {
  "/": { type: "text/html", body: "<h1>The cup shop</h1>\n" },
  "/cups": { type: "text/html", body: "<h1>Blue cup: 9</h1>\n" },
  "/style.css": { type: "text/css", body: "h1 { color: blue }\n" },
};
const sizeOf = (body: string) => String(textToHex(body).length / 2);

/** What the server says to a GET, given the version the browser already has. */
export function respond(path: string, has?: string): { status: string; headers: Record<string, string>; body: string } {
  const page = pages[path];
  if (!page) return { status: "404 Not Found", headers: { "Content-Type": "text/plain", "Content-Length": "13" }, body: "No such page\n" };
  if (has === VERSION) return { status: "304 Not Modified", headers: { ETag: VERSION }, body: "" };
  return { status: "200 OK", headers: { "Content-Type": page.type, "Content-Length": sizeOf(page.body), ETag: VERSION }, body: page.body };
}

function talk() {
  const next = connection(80);
  let at = 0;
  const packet = (from: "phone" | "server", short: string, first: string, headers: Record<string, string>, body = ""): Packet => {
    const sent = { from, to: from === "phone" ? "server" : "phone", at, short, info: first.replace(" HTTP/1.1", "").replace("HTTP/1.1 ", ""), layers: next(from, [http(first, headers, body)]) };
    at += from === "phone" ? 40 : 30; // the way there and the server's work, or the way back
    return sent;
  };
  return {
    ask: (method: string, path: string, headers: Record<string, string> = {}, body = "") => packet("phone", method, `${method} ${path} HTTP/1.1`, { Host: HOST, ...headers }, body),
    answer: (status: string, headers: Record<string, string>, body = "") => packet("server", status.slice(0, 3), `HTTP/1.1 ${status}`, headers, body),
  };
}

function run() {
  const { step, steps, exchange } = story(phoneToServer);
  const { ask, answer } = talk();
  const reply = (path: string, has?: string) => {
    const { status, headers, body } = respond(path, has);
    return answer(status, headers, body);
  };
  const order = "cup=blue&count=2";

  step({
    title: "Connected. What now?",
    text: "Your phone has an open TCP connection to shop.example. Both sides can send bytes, but which bytes mean “give me the page about cups”? They need a common language.",
    active: "phone",
  });
  step(
    {
      title: "Ask with one line of text",
      text: "GET is what to do, /cups is the page, and HTTP/1.1 is the version of the language. You could type this yourself.",
      callout: { kind: "idea", text: "The request is plain text. Look for 47 45 54 in the bytes: that is GET." },
      active: "server",
      field: "Request line",
      lines: [0],
    },
    ask("GET", "/cups"),
  );
  step({
    title: "Headers add details",
    text: "Below the first line come headers, each a name and a value. Host says which site you want, because one server can hold many. An empty line says: that was all.",
    field: "Host",
    lines: [1, 2],
  });
  step(
    {
      title: "The answer starts with a number",
      text: "200 means that it worked. The headers say what is coming: a page, and how many bytes. After the empty line comes the page itself.",
      field: "Status line",
      lines: [3, 4],
    },
    reply("/cups"),
  );
  step(
    {
      title: "One page, many requests",
      text: "The page needs colours, so the browser asks for /style.css as well, over the same connection. Pictures, fonts and scripts each need a request too.",
      callout: { kind: "cost", text: "A real page often takes 50 requests or more." },
      field: "Content-Type",
      lines: [0, 3],
    },
    ask("GET", "/style.css"),
    reply("/style.css"),
  );
  step(
    {
      title: "Has it changed?",
      text: "You open the page again. The browser kept a copy, marked v7. It asks: only send it if it is no longer v7. The server says 304, not modified, and sends no page at all.",
      field: "Status line",
      lines: [0, 3],
    },
    ask("GET", "/cups", { "If-None-Match": VERSION }),
    reply("/cups", VERSION),
  );
  step(
    {
      title: "Ask for a page that is not there",
      text: "You type /cupz. The server has no such page and says 404. Numbers that start with 4 mean that the request was wrong. With 5, the server itself has a problem.",
      field: "Status line",
      lines: [3],
    },
    ask("GET", "/cupz"),
    reply("/cupz"),
  );
  step(
    {
      title: "Send something",
      text: "To order, the browser uses POST and puts your order in the body. The server says 201, created. With it comes a cookie: a small note that the browser must show from now on.",
      field: "Set-Cookie",
      lines: [0, 1, 2, 3],
    },
    ask("POST", "/orders", { "Content-Type": "application/x-www-form-urlencoded", "Content-Length": sizeOf(order) }, order),
    answer("201 Created", { "Set-Cookie": "visitor=k81", "Content-Length": "0" }),
  );
  step(
    {
      title: "The server forgets you",
      text: "HTTP remembers nothing between two requests. Only because the browser sends the cookie again does the server know that this is still you.",
      callout: { kind: "watch-out", text: "Who has your cookie is you, to the server. And here anyone on the way can read it." },
      field: "Cookie",
      active: "server",
      lines: [1],
    },
    ask("GET", "/orders", { Cookie: "visitor=k81" }),
  );
  step({
    title: "The whole idea",
    text: "One side asks: what to do, which page, some details. The other answers: a number, some details, the page. Each request stands alone. Everything on the web is built from this.",
    quiet: true,
    lines: [0, 3],
  });
  return { steps, exchange };
}

export const build: BuildSteps = ({ path }) => {
  const wanted = path.trim();
  if (!/^\/[\w./?=&-]{0,20}$/.test(wanted)) return { error: "Start with a slash, and use up to 20 letters, such as /cups." };
  const { step, steps, exchange } = story(phoneToServer);
  const { ask, answer } = talk();
  const { status, headers, body } = respond(wanted.split("?")[0]);
  const found = status.startsWith("200");
  step({ title: `Ask for ${wanted}`, text: `This small shop has three pages: ${Object.keys(pages).join(", ").replace(/, ([^,]*)$/, " and $1")}. Nothing leaves your device. This page builds the packets itself.`, active: "phone" });
  step({ title: "The request", text: `Your address is in the first line, letter by letter. The server's name is in the Host header.`, field: "Request line", lines: [0, 1, 2], active: "server" }, ask("GET", wanted));
  step(
    {
      title: `The answer: ${status}`,
      text: found ? `The page is there: ${sizeOf(body)} bytes after the empty line.` : "There is no such page. The server says so with the number, and sends a short text for people to read.",
      field: "Status line",
      lines: [3, 4],
    },
    answer(status, headers, body),
  );
  return { steps, exchange };
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "http",
  title: "HTTP",
  seoTitle: "How HTTP Works: Requests, Status Codes and Cookies",
  description:
    "Read real HTTP requests and answers line by line and byte by byte: GET, POST, headers, 200, 304, 404 and cookies. Then ask for a page of your own.",
  intro:
    "HTTP is how a browser asks for things and a server answers. A request names an action and a page. An answer starts with a number, such as 200 for success or 404 for not found. Each request stands alone, so cookies are needed to recognise you.",
  code: [
    "browser: action, page, version",
    "browser: headers, one on each line",
    "browser: empty line, then a body if needed",
    "server: version, number, headers",
    "server: empty line, then the page",
  ],
  ...run(),
  input: [{ name: "path", label: "Page to ask for", value: "/cups" }],
  questions: [
    {
      after: "One page, many requests",
      ask: "You open the same page again, and nothing has changed. What must the server send?",
      options: ["The whole page", "Half of it", "Only a short “not modified”"],
      answer: 2,
      why: "The browser kept a copy. It only needs to know that the copy is still good.",
    },
    {
      after: "Send something",
      ask: "You send another request. How does the server know that it is you again?",
      options: ["The browser shows the cookie", "It remembers your connection", "It asks for your name"],
      answer: 0,
      why: "HTTP remembers nothing, so the browser must send the note along every time.",
    },
  ],
  notes: [
    {
      title: "Actions you will meet",
      list: [
        "GET asks for something and changes nothing.",
        "POST sends something new, such as an order.",
        "PUT replaces something, and PATCH changes a part of it.",
        "DELETE removes something.",
        "HEAD is GET without the body: only the headers come back.",
      ],
    },
    {
      title: "Numbers in the answer",
      list: [
        "200 OK, 201 Created, 204 No Content: it worked.",
        "301 Moved Permanently, 302 Found: look over there instead.",
        "304 Not Modified: your copy is still good.",
        "400 Bad Request, 401 Unauthorized, 403 Forbidden, 404 Not Found, 429 Too Many Requests: something is wrong with the request.",
        "500 Internal Server Error, 503 Service Unavailable: the server has a problem.",
      ],
    },
    {
      title: "HTTP/2 and HTTP/3",
      paragraphs: [
        "The meaning is the same in all versions: actions, pages, headers and numbers. What changed is how they are sent. HTTP/2 packs headers into fewer bytes and sends many requests at the same time over one connection. HTTP/3 does the same on top of QUIC, so one lost packet no longer holds up all the others.",
      ],
    },
    {
      title: "Try it yourself",
      paragraphs: ["The option -v shows the request and the answer with all headers. Lines with > are sent, and lines with < are received."],
      code: [{ language: "Terminal", source: "curl -v http://example.com/" }],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "The bytes are real HTTP/1.1. The packets that open the connection and confirm the data are left out of the list. Browsers also send more headers than you see here, such as their name and the languages you read.",
      ],
    },
  ],
  keywords: ["hypertext transfer protocol", "get", "post", "status codes", "404", "304", "headers", "cookies", "etag", "request", "response"],
  related: [
    { path: "/networking/tls", why: "How the same messages are hidden from everyone on the way: the S in HTTPS." },
    { path: "/system-design/caching", why: "Keeping copies, and knowing when they are out of date." },
    { path: "/security/cross-site-request-forgery", why: "What can go wrong because browsers send cookies by themselves." },
  ],
};
