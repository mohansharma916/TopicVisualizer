import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { bars, counters, line, readNumber, thousands } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

const KM_PER_MS = 200; // light in glass fibre covers about 200 km each millisecond
const LOOKUP = 20;
const WORK = 30;

/** How long each part of a first visit takes, in milliseconds. */
export function journey(km: number) {
  const roundTrip = Math.round((km * 2) / KM_PER_MS);
  const travel = roundTrip * 3; // connect, agree on encryption, ask for the page
  return { roundTrip, lookup: LOOKUP, work: WORK, travel, total: LOOKUP + travel + WORK };
}

const places = { phone: [-8.5, 8.6], dns: [-1.5, 0], server: [2, 8.6], database: [9, 8.6] } satisfies Record<string, Place>;

function draw(messages: Entity[] = [], active?: keyof typeof places): Scene {
  const tone = (name: string) => (name === active ? "active" : undefined);
  return {
    entities: [
      ...machine("phone", "phone", places.phone, "your phone", { tone: tone("phone") }),
      ...machine("server", "dns", places.dns, "DNS resolver", { tone: tone("dns") }),
      ...machine("server", "server", places.server, "web server", { tone: tone("server") }),
      ...machine("database", "database", places.database, "database", { tone: tone("database") }),
      line("phone", "dns"),
      line("phone", "server"),
      line("server", "database"),
      ...messages,
    ],
  };
}

const atPhone = rightOf(places.phone);
const ms = (n: number) => `${thousands(n)} ms`;

function visit(km: number): Step[] {
  const { roundTrip, travel, total } = journey(km);
  const clock = (step: number, soFar: number) => counters({ "This part": ms(step), "So far": ms(soFar) });
  const connected = LOOKUP + roundTrip;
  const secured = connected + roundTrip;
  return [
    {
      title: "Ask for the address",
      text: "People use names, but computers find each other by number. That number is called an IP address. Your phone asks a DNS resolver, a kind of phone book, for the number of shop.example.",
      scene: draw([message("lookup", "dns", leftOf(places.dns), { text: "?", from: "phone" })], "dns"),
      counters: clock(0, 0),
      lines: [0],
    },
    {
      title: "The address comes back",
      text: "The resolver answers with 203.0.113.7. Often it knows the answer already. If not, it asks other DNS servers first. We count 20 ms here, because a resolver is usually close to you.",
      callout: { kind: "idea", text: "Your phone remembers the answer for a while, so the next visit skips this part." },
      scene: draw([message("lookup", "phone", atPhone, { text: "IP", tone: "done", from: "dns" })]),
      counters: clock(LOOKUP, LOOKUP),
      lines: [0],
    },
    {
      title: "Say hello to the server",
      text: "Now your phone knows where to go. It sends a short hello to that address, to open a TCP connection. No page has been asked for yet.",
      scene: draw([message("hello", "server", leftOf(places.server), { text: "hi", from: "phone" })], "server"),
      counters: clock(0, LOOKUP),
      lines: [1],
    },
    {
      title: "The server says hello back",
      text: `There and back is one round trip. The server is ${thousands(km)} km away, and signals in glass fibre cover about 200 km each millisecond. So this takes at least ${ms(roundTrip)}.`,
      callout: { kind: "idea", text: "Distance costs time. A faster server cannot remove it." },
      scene: draw([message("hello", "phone", atPhone, { text: "hi", tone: "done", from: "server" })]),
      counters: clock(roundTrip, connected),
      lines: [1],
    },
    {
      title: "Agree on a secret",
      text: "Another round trip sets up encryption, called TLS. The server proves who it is with a certificate, and both sides agree on a key. From here on, nobody on the way can read the messages.",
      scene: draw([message("key", "phone", atPhone, { text: "key", tone: "done", from: "server" })]),
      counters: clock(roundTrip, secured),
      lines: [2],
    },
    {
      title: "At last, ask for the page",
      text: "Now your phone sends the real request: GET, which means “please give me this page”. It has to cross the same distance again.",
      scene: draw([message("page", "server", leftOf(places.server), { text: "GET", from: "phone" })], "server"),
      counters: clock(0, secured),
      lines: [3],
    },
    {
      title: "The server does its work",
      text: "The page needs today's prices, so the server asks its database, waits for the answer and builds the page. We count 30 ms for all of this. The machines stand close together, so distance hardly matters here.",
      scene: draw([message("page", "database", leftOf(places.database), { text: "GET", from: "server" })], "database"),
      counters: clock(WORK, secured + WORK),
      lines: [4],
    },
    {
      title: "The page arrives",
      text: `The answer travels back and your phone draws the page. From tap to first content: ${ms(total)}. You made one tap, and the messages crossed the distance six times.`,
      scene: draw([message("page", "phone", atPhone, { text: "page", tone: "done", from: "database" })]),
      counters: clock(roundTrip, total),
      lines: [5],
    },
    {
      title: travel > WORK ? "Distance took most of the time" : "This server is close",
      text: `Three round trips took ${ms(travel)}. The server's own work took ${ms(WORK)}, and the address ${ms(LOOKUP)}. ${
        travel > WORK
          ? "To make this faster, move the server closer or make fewer trips."
          : "With so little distance, the work itself is what is left to improve."
      }`,
      callout: { kind: "cost", text: "Real networks are slower than this. Cables bend, and every machine on the way adds a little." },
      scene: {
        entities: bars([
          { name: "name", value: LOOKUP, label: ms(LOOKUP) },
          { name: "work", value: WORK, label: ms(WORK) },
          { name: "trips", value: travel, label: ms(travel) },
        ]),
      },
      counters: counters({ "Round trips": 3, Total: ms(total) }),
    },
  ];
}

const KM = 5600;

export const build: BuildSteps = ({ km }) => {
  const distance = readNumber(km, "The distance", 1, 20_000);
  if (typeof distance === "string") return { error: distance };
  return {
    steps: [
      {
        title: `A server ${thousands(distance)} km away`,
        text: "Same visit, different distance. Watch how much of the time is spent on the way.",
        scene: draw(),
      },
      ...visit(distance),
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "how-a-request-travels",
  title: "How a Request Travels",
  seoTitle: "What Happens When You Open a Website, Step by Step",
  description:
    "Follow one web request from your phone to a server and back: DNS, TCP, TLS and the database, with the time each part takes. Set your own distance.",
  intro:
    "When you open a page, your phone looks up the site's address, connects to the server, sets up encryption and only then asks for the page. Each of these needs a trip to the server and back, so distance often matters more than server speed.",
  code: [
    "address = ask DNS for shop.example",
    "connection = connect to address",
    "agree on a secret key",
    "send \"GET the page\"",
    "server asks its database, builds the page",
    "show the page",
  ],
  steps: [
    {
      title: "You open a page",
      text: `You tap a link to shop.example. The page lives on a server ${thousands(KM)} km away, about as far as London is from New York. What has to happen before you see it?`,
      scene: draw([], "phone"),
    },
    ...visit(KM),
    {
      title: "The whole idea",
      text: "Look up the address, connect, agree on a key, ask, wait for the work, receive. Most of it is waiting for messages to cross the distance. Fast sites make fewer trips and keep the trips short.",
      scene: draw([message("page", "phone", atPhone, { text: "page", tone: "done" })]),
    },
  ],
  input: [{ name: "km", label: "Distance to the server, in km", value: "300" }],
  questions: [
    {
      after: "Say hello to the server",
      ask: "The server is 5,600 km away, and signals cover 200 km each millisecond. How long is one round trip, at the least?",
      options: ["28 ms", "56 ms", "560 ms"],
      answer: 1,
      why: "There and back is 11,200 km. Divided by 200, that is 56 ms.",
    },
    {
      after: "The page arrives",
      ask: "Which part took the most time?",
      options: ["The server's work", "Finding the address", "Crossing the distance"],
      answer: 2,
      why: "The messages crossed 5,600 km six times. That took 168 ms of 218.",
    },
  ],
  notes: [
    {
      title: "What each part is called",
      list: [
        "DNS (Domain Name System) turns a name such as shop.example into an IP address.",
        "TCP opens a reliable connection. Its hello and answer are called SYN and SYN-ACK.",
        "TLS encrypts the connection. It is the S in HTTPS. Version 1.3 needs one round trip, and the older 1.2 needs two.",
        "HTTP is the language of the request and the answer: GET asks for a page, and 200 OK means it worked.",
      ],
    },
    {
      title: "How sites make this faster",
      list: [
        "Reuse the connection. The second request skips the address, the hello and the key.",
        "Move content closer. A CDN keeps copies of pages and images in many cities.",
        "Combine trips. HTTP/3 connects and sets up encryption in a single round trip.",
        "Send less. A large page needs more round trips, because a new connection starts slowly and speeds up.",
      ],
    },
    {
      title: "How we counted",
      paragraphs: [
        "The travel time is the best possible: light in glass fibre covers about 200 km each millisecond, in a straight line. The 20 ms for DNS and the 30 ms of server work are examples. Yours will differ.",
        "To see real numbers, open your browser's developer tools, choose Network, and click on a request to see its timing.",
      ],
    },
  ],
  keywords: ["what happens when you type a url", "dns", "tcp", "tls", "https", "http", "latency", "network", "browser"],
  related: [
    { path: "/networking/dns", why: "The first part of this trip, up close: who the resolver asks, and what the packets say." },
    { path: "/networking/tls", why: "How two machines agree on a key while everyone is listening." },
    { path: "/system-design/caching", why: "The best way to skip a long trip is to keep the answer nearby." },
    { path: "/system-design/load-balancing", why: "What happens when many people ask at the same time." },
  ],
};
