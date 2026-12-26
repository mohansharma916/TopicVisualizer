import type { BuildSteps, Layer, Lesson, Packet } from "@/lib/lesson";
import { counters } from "../kit";
import { phone, PHONE, RESOLVER, SERVER, story, type Network } from "../network";
import { dns, udpPacket, type DnsRecord } from "../packets";

const networkFor = (ending: string): Network => ({
  hosts: [
    { ...phone, place: [-10, 5] },
    { id: "resolver", name: "resolver", piece: "server", place: [-2.5, 5] },
    { id: "root", name: "root server", piece: "database", place: [6, -3] },
    { id: "ending", name: `.${ending} server`, piece: "database", place: [9, 5] },
    { id: "site", name: "site's server", piece: "database", place: [6, 13] },
  ],
  lines: [["phone", "resolver"], ["resolver", "root"], ["resolver", "ending"], ["resolver", "site"]],
});
const addresses: Record<string, string> = { phone: PHONE, resolver: RESOLVER, root: "198.51.100.1", ending: "198.51.100.20", site: "203.0.113.53" };
const DAY = 86_400;
const KEEP = 300;

/** Every message needed to find the address of a two-part name, when nobody remembers anything yet. */
export function lookup(name: string, answer: string): Packet[] {
  const ending = name.split(".")[1];
  const helper = `a.nic.${ending}`;
  const own = `ns1.${name}`;
  const found: DnsRecord = { name, type: "A", ttl: KEEP, data: answer };
  const referral = (zone: string, server: string, at: string) => ({
    authorities: [{ name: zone, type: "NS", ttl: 2 * DAY, data: server } as const],
    additional: [{ name: server, type: "A", ttl: 2 * DAY, data: at } as const],
  });
  let id = 300;
  const send = (at: number, from: string, to: string, info: string, short: string, layer: Layer): Packet => {
    const isQuestion = short === "?";
    const route = {
      from: addresses[from],
      to: addresses[to],
      fromPort: isQuestion ? (from === "phone" ? 51514 : 40233) : 53,
      toPort: isQuestion ? 53 : to === "phone" ? 51514 : 40233,
      id: id++,
      ttl: isQuestion ? 64 : 55,
    };
    return { from, to, at, short, info, layers: udpPacket(route, [layer]) };
  };
  const ask = { id: 41207, name };
  const search = { id: 9034, name };
  return [
    send(0, "phone", "resolver", `Address of ${name}?`, "?", dns({ ...ask, recursion: true })),
    send(5, "resolver", "root", `Address of ${name}?`, "?", dns(search)),
    send(11, "root", "resolver", `Ask the .${ending} server`, ".", dns({ ...search, response: true, ...referral(ending, helper, addresses.ending) })),
    send(17, "resolver", "ending", `Address of ${name}?`, "?", dns(search)),
    send(27, "ending", "resolver", "Ask the site's own server", "NS", dns({ ...search, response: true, ...referral(name, own, addresses.site) })),
    send(37, "resolver", "site", `Address of ${name}?`, "?", dns(search)),
    send(52, "site", "resolver", `It is ${answer}`, "IP", dns({ ...search, response: true, authoritative: true, answers: [found] })),
    send(67, "resolver", "phone", `It is ${answer}`, "IP", dns({ ...ask, recursion: true, response: true, canRecurse: true, answers: [found] })),
  ];
}

function run(name: string, answer: string, isOwn = false) {
  const ending = name.split(".")[1];
  const [ask, ask1, tell1, ask2, tell2, ask3, tell3, tell] = lookup(name, answer);
  const { step, steps, exchange } = story(networkFor(ending));
  const messages = (n: number, ms: number) => counters({ Packets: n, "So far": `${ms} ms` });
  step({
    title: isOwn ? `Where is ${name}?` : "A name is not an address",
    text: isOwn
      ? "Nothing is really asked: this page builds the packets itself, and the address at the end is made up. The names inside the bytes are yours."
      : `You type ${name}. But packets are sent to numbers, called IP addresses, and your phone does not know this one. Nobody has a list of all names. Who can help?`,
    active: "phone",
  });
  step(
    {
      title: "Ask one helper",
      text: "Your phone sends one small packet to a DNS resolver. Your internet provider usually runs one. The question is short: what is the address for this name?",
      active: "resolver",
      field: "Name",
      lines: [0],
      counters: messages(1, 5),
    },
    ask,
  );
  step({
    title: "Look inside the question",
    text: "The packet starts with a random question number. The answer must carry the same number, so your phone knows which question it belongs to, and strangers find it harder to send a false answer.",
    callout: { kind: "idea", text: "Below you see the real bytes. Choose any field." },
    field: "Question number",
    lines: [0],
    counters: messages(1, 5),
  });
  step(
    { title: "Start at the root", text: "The resolver has never heard of this name either. So it asks a root server. Every resolver knows the addresses of these from the start.", active: "root", lines: [2], counters: messages(2, 11) },
    ask1,
  );
  step(
    {
      title: "“I don't know, but ask them”",
      text: `The root server only knows who looks after each ending. It answers with the server for .${ending} and its address.`,
      callout: { kind: "idea", text: "Nobody knows everything. Each server knows who to ask next." },
      field: "Ask this server",
      lines: [3],
      counters: messages(3, 17),
    },
    tell1,
  );
  step({ title: `Ask the .${ending} server`, text: "The same question again, now to the next server.", active: "ending", lines: [2], counters: messages(4, 27) }, ask2);
  step(
    {
      title: "One step closer",
      text: `It does not have the address either. But it knows which server the owner of ${name} chose, because the owner entered it when buying the name.`,
      field: "Ask this server",
      lines: [3],
      counters: messages(5, 37),
    },
    tell2,
  );
  step({ title: "Ask the site's own server", text: `This server belongs to ${name}. Whatever it says about this name is final.`, active: "site", lines: [2], counters: messages(6, 52) }, ask3);
  step(
    { title: "The answer", text: `Here it is: ${answer}. The owner can change this address at any time, in this one place.`, field: "Address", lines: [4], counters: messages(7, 67) },
    tell3,
  );
  step(
    {
      title: "Back to your phone",
      text: `The resolver passes the answer on. Eight packets took 72 ms, and now your phone can connect.`,
      callout: { kind: "cost", text: `The answer says “keep for ${KEEP} seconds”. Until then a changed address may not reach everyone.` },
      field: "Keep for",
      lines: [5],
      counters: messages(8, 72),
    },
    tell,
  );
  if (!isOwn) {
    step({
      title: "Next time is much faster",
      text: "Your phone and the resolver both remember the answer. For five minutes your phone asks nobody. After that, others may have asked, and the resolver answers at once.",
      callout: { kind: "watch-out", text: "Wrong answers are remembered too. After a mistake, wait or clear the DNS cache." },
      quiet: true,
      active: "phone",
      lines: [1],
      counters: counters({ Packets: 0, Time: "0 ms" }),
    });
    step({
      title: "The whole idea",
      text: "Read a name from its end: the root knows the endings, the ending knows the site, and the site knows the address. The resolver does the walking, and everyone remembers answers for a while.",
      quiet: true,
    });
  }
  return { steps, exchange };
}

export const build: BuildSteps = ({ name }) => {
  const wanted = name.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{0,16}[a-z0-9])?\.[a-z]{2,10}$/.test(wanted)) return { error: "Use a name with two parts, such as example.org." };
  return run(wanted, "203.0.113.80", true);
};

export const lesson: Lesson = {
  subject: "protocols",
  slug: "dns",
  title: "DNS",
  seoTitle: "How DNS Works, Step by Step, with Real Packets",
  description:
    "Follow a DNS lookup from your phone to the root, the ending and the site's own server. Open every packet, see its bytes, and try a name of your own.",
  intro:
    "DNS turns a name such as shop.example into an IP address. No server knows all names. Your resolver asks a chain of servers, where each one knows who to ask next, and then everybody remembers the answer for a while.",
  code: [
    "phone asks resolver: address of the name?",
    "if remembered and still fresh: answer at once",
    "ask a server, beginning with the root",
    "  told “ask them”: ask that server next",
    "  told the address: remember it",
    "answer the phone",
  ],
  ...run("shop.example", SERVER),
  input: [{ name: "name", label: "A name with two parts", value: "wikipedia.org" }],
  questions: [
    {
      after: "Start at the root",
      ask: "Does the root server know the address of shop.example?",
      options: ["Yes, it knows every name", "No, and the search ends here", "No, but it knows who to ask next"],
      answer: 2,
      why: "It only knows who looks after each ending, such as .example.",
    },
    {
      after: "Back to your phone",
      ask: "You open the same site again a minute later. How many packets does DNS need?",
      options: ["None", "Two", "Eight"],
      answer: 0,
      why: "The answer said “keep for 300 seconds”, so your phone still knows it.",
    },
  ],
  notes: [
    {
      title: "Kinds of records",
      list: [
        "A: the IPv4 address of a name. AAAA: the IPv6 address.",
        "NS: the servers that are in charge of a name.",
        "CNAME: this name is another name for that one.",
        "MX: where to deliver email for this name.",
        "TXT: free text, often used to prove who owns a name.",
      ],
    },
    {
      title: "Why your change is not visible yet",
      paragraphs: [
        "Each answer says how long it may be kept. This is called its TTL, the time to live. If it is one day, some people will see your old address for up to one day after you change it.",
        "Before you move a site, lower the TTL to a few minutes, and do it at least one old TTL ahead of time.",
      ],
    },
    {
      title: "Who can see your questions?",
      paragraphs: [
        "Plain DNS is not encrypted. People on the same network can read which names you look up. DNS over HTTPS and DNS over TLS send the same questions through an encrypted connection. The resolver itself still sees them.",
      ],
    },
    {
      title: "Try it yourself",
      paragraphs: ["On a Mac or Linux, dig +trace shows the same walk with real servers. On Windows, use nslookup for a single question."],
      code: [{ language: "Terminal", source: "dig example.org\ndig +trace example.org" }],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "The packets follow the real format, but the servers and addresses are examples. Real answers from the root list several servers, and often carry signatures. The times are examples too.",
        "You see the packets as each sender makes them. Your router also changes your phone's address on the way out, which is called NAT.",
      ],
    },
  ],
  keywords: ["domain name system", "dns lookup", "resolver", "nameserver", "root server", "ttl", "a record", "ip address", "dig"],
  related: [
    { path: "/protocols/udp", why: "The simple protocol that carries these questions and answers." },
    { path: "/system-design/caching", why: "Why remembering answers makes everything faster, and when it goes wrong." },
  ],
};
