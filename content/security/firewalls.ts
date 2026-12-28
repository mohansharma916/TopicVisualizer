import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Tone } from "@/lib/scene";
import { counters, line, readNumber, spot } from "../kit";
import { note, table, theatre } from "../security";

type Source = "office" | "elsewhere";
export type Rule = { id: string; from: "anyone" | "office"; port: number | "any"; pass: boolean };
export const rules: Rule[] = [
  { id: "web", from: "anyone", port: 443, pass: true },
  { id: "admin", from: "office", port: 22, pass: true },
  { id: "rest", from: "anyone", port: "any", pass: false },
];

/** Goes through the list from the top. The first rule that fits decides, and its place in the list is returned as well. */
export function decide(from: Source, port: number, list = rules) {
  const at = list.findIndex((rule) => (rule.from === "anyone" || rule.from === from) && (rule.port === "any" || rule.port === port));
  // Nothing fits: the answer is no.
  return { at, pass: list[at]?.pass ?? false };
}

const draw = theatre(
  {
    visitor: { piece: "phone", place: [-11, 1], name: "visitor" },
    attacker: { piece: "phone", place: [-11, 10], name: "attacker", bad: true },
    gate: { piece: "gate", place: [-2, 5.5], name: "firewall" },
    web: { piece: "server", place: [6, 5.5], name: "web server" },
    data: { piece: "database", place: [13, 5.5], name: "database" },
  },
  [
    ["visitor", "gate"],
    ["attacker", "gate"],
    ["gate", "web"],
    ["web", "data"],
  ],
);

/** The firewall's list, with the rule that decides marked. */
const list = (at?: number, order = rules) =>
  table("rule", spot(-3.6, -9), order.map(({ id, from, port, pass }, i) => ({ id, cells: [from, String(port), pass ? "pass" : "stop"], tone: i === at ? (pass ? ("done" as const) : ("active" as const)) : undefined })));
const packet = (id: string, from: "visitor" | "attacker", text: string, hasPassed: boolean, tone?: Tone) =>
  note(id, hasPassed ? [2.6, 6] : from === "visitor" ? [-5, 4.4] : [-5.4, 8], text, { host: hasPassed ? "web" : "gate", from, tone });

const [web, admin, data] = [decide("elsewhere", 443), decide("elsewhere", 22), decide("elsewhere", 5432)];
const office = decide("office", 22);
const careless: Rule[] = [{ id: "all", from: "anyone", port: "any", pass: true }, ...rules];

const steps: Step[] = [
  {
    title: "Every machine has many doors",
    text: "Your server answers on several numbered doors, called ports: 443 for the website, 22 for repairs, 5432 for the database. Programs of attackers knock on all of them, on every address in the world, day and night.",
    scene: draw({ without: ["gate", "visitor"], props: [line("attacker", "web"), note("knock-1", [2.4, 6.4], "port 22?", { host: "web", from: "attacker", tone: "active" })] }),
    counters: counters({ "Open to everybody": "443, 22, 5432" }),
  },
  {
    title: "Put somebody at the gate",
    text: "A firewall stands between the internet and your machines. For each packet, it looks at where it comes from and which port it wants, and compares that with a list of rules. Then it lets it pass, or drops it.",
    scene: draw({ props: list() }),
    counters: counters({ Rules: rules.length }),
    lines: [0],
  },
  {
    title: "The first rule that fits",
    text: "A visitor opens the website, on port 443. The firewall reads its list from the top. The first rule says: anyone, 443, pass. It fits, so the packet goes through, and the other rules are not even read.",
    scene: draw({ props: [...list(web.at), packet("visit", "visitor", "443", web.pass, "done")] }),
    counters: counters({ "Decided by rule": web.at + 1 }),
    lines: [0, 1, 2],
  },
  {
    title: "Not on the list? Then no",
    text: "The attacker wants the database, on port 5432. Rule 1 does not fit, and rule 2 does not either. The last rule fits everything, and says stop. The packet is dropped without an answer.",
    callout: { kind: "idea", text: "Do not list what is bad. List the few things you need, and stop all the rest." },
    scene: draw({ props: [...list(data.at), packet("knock-2", "attacker", "5432", data.pass, "active")] }),
    counters: counters({ "Decided by rule": data.at + 1 }),
    lines: [0, 1, 3],
  },
  {
    title: "Only from the office",
    text: "Port 22 is for repairs. You need it, but the rest of the world does not. So rule 2 lets it pass only from the address of your office. The attacker knocks from elsewhere, and falls through to the last rule.",
    scene: draw({ names: { visitor: "you, in the office" }, green: ["visitor"], props: [...list(office.at), packet("repair", "visitor", "22", office.pass, "done"), packet("knock-3", "attacker", "22", admin.pass, "active")] }),
    counters: counters({ "From the office": `rule ${office.at + 1}, pass`, "From elsewhere": `rule ${admin.at + 1}, stop` }),
    lines: [0, 1],
  },
  {
    title: "The order decides",
    text: "Something did not work, and somebody quickly put a rule on top: anyone, any, pass. Now it always fits first. The careful rules below are still there, but nobody reads them any more.",
    callout: { kind: "watch-out", text: "Such “only for a minute” rules stay for years. Give every rule a reason and a date." },
    scene: draw({ props: [...list(decide("elsewhere", 5432, careless).at, careless), packet("knock-2", "attacker", "5432", decide("elsewhere", 5432, careless).pass, "active")] }),
    counters: counters({ "Decided by rule": decide("elsewhere", 5432, careless).at + 1 }),
    lines: [0, 1],
  },
  {
    title: "Answers may come back",
    text: "Your server asks another site for something. The answer comes from outside, to a port that is on no list. The firewall remembers who started the conversation, and lets the answer in. Without that, nothing would work.",
    callout: { kind: "idea", text: "A firewall that remembers conversations is called stateful. Today nearly all are." },
    scene: draw({ without: ["attacker"], names: { visitor: "another site" }, props: [...list(), packet("reply", "visitor", "the answer", true, "done")] }),
    lines: [4],
  },
  {
    title: "It does not see what is inside",
    text: "The attacker uses the open door like everybody else: port 443, with an SQL injection in the search box. The rule says pass. For the firewall this is a visitor, and the content is encrypted anyway.",
    callout: { kind: "watch-out", text: "A firewall makes the target smaller. It does not repair the program behind the open door." },
    scene: draw({ props: [...list(web.at), packet("attack", "attacker", "443: ' OR …", web.pass, "active")] }),
    counters: counters({ "Decided by rule": web.at + 1 }),
    lines: [0, 1, 2],
  },
  {
    title: "And if somebody is already inside?",
    text: "One day the web server is taken over. If all machines trust each other behind the wall, everything is lost now. So put a second gate before the database. It lets in only the web server, and only on port 5432.",
    callout: { kind: "cost", text: "More walls mean more rules to look after. Start with what would hurt most." },
    scene: draw({ red: ["web"], green: ["data"], props: [...list(), note("inner", [9.6, 2], "5432 only", { tone: "done" })] }),
  },
  {
    title: "Look at what goes out, too",
    text: "A program that was taken over calls its owner to fetch orders, or to deliver what it has stolen. Your database never needs to call anybody. So stop what leaves as well, and write down what was stopped.",
    scene: draw({ red: ["web"], props: [...list(), note("out", [2.2, 6.2], "your data", { host: "gate", from: "web", tone: "active" })] }),
    lines: [3],
  },
  {
    title: "The whole idea",
    text: "A firewall compares each packet with a list, from the top, and the first rule that fits decides. Allow the few things you need, and stop the rest. What is behind an open door must protect itself.",
    scene: draw({ green: ["web", "data"], props: [...list(), packet("visit", "visitor", "443", true, "done"), packet("knock-2", "attacker", "5432", false, "active")] }),
  },
];

/** The learner's own packet goes down the list, one rule at a time. */
export const build: BuildSteps = (values) => {
  const port = readNumber(values.port, "The port", 1, 65_535);
  if (typeof port === "string") return { error: port };
  const place = values.from.trim().toLowerCase();
  if (place !== "office" && place !== "elsewhere") return { error: "Type office or elsewhere, for where the packet comes from." };
  const { at, pass } = decide(place, port);
  const isOffice = place === "office";
  const who = isOffice ? "visitor" : "attacker";
  const names = { visitor: "you, in the office" };
  return {
    steps: rules.slice(0, at + 1).map((rule, i): Step => {
      const isIt = i === at;
      const wrong = rule.port !== "any" && rule.port !== port ? `This packet wants port ${port}, not ${rule.port}.` : "The port is right, but it does not come from the office.";
      return {
        title: isIt ? `Rule ${i + 1} fits: ${pass ? "pass" : "stop"}` : `Rule ${i + 1} does not fit`,
        text: `Rule ${i + 1} says: ${rule.from}, ${rule.port === "any" ? "any port" : `port ${rule.port}`}, ${rule.pass ? "pass" : "stop"}. ${isIt ? (pass ? "It fits, so the packet goes through." : "It fits everything that is left, so the packet is dropped.") : `${wrong} Read the next one.`}`,
        scene: draw({ names, green: isOffice ? ["visitor"] : [], without: isOffice ? ["attacker"] : ["visitor"], props: [...(isIt ? list(i) : list().map((block) => (block.id.startsWith(`rule-${rule.id}-`) ? { ...block, tone: "muted" as const } : block))), packet("own", who, String(port), isIt && pass, isIt ? (pass ? "done" : "active") : undefined)] }),
        counters: counters({ From: place, Port: port, Rule: `${i + 1} of ${rules.length}` }),
        lines: isIt ? [0, 1, pass ? 2 : 3] : [0, 1],
      };
    }),
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "firewalls",
  title: "Firewalls",
  seoTitle: "How a Firewall Works: Ports and Rules, Animated",
  description:
    "Watch a firewall compare packets with its rules, one by one. Send your own to any port, and see what a firewall cannot protect you from.",
  intro:
    "A firewall stands between two networks and decides which packets may pass. It compares each one with a list of rules, from the top, and the first rule that fits decides. A good list allows the few things you need and stops everything else.",
  code: [
    "for each new packet, read rules from the top:",
    "  sender and port fit? then this rule decides",
    "    pass: let it through",
    "    stop: drop it, and write that down",
    "answers to what we started: let them in",
  ],
  steps,
  input: [
    { name: "port", label: "Port, 1 to 65,535", value: "22" },
    { name: "from", label: "From: office or elsewhere", value: "elsewhere" },
  ],
  questions: [
    {
      after: "The first rule that fits",
      ask: "A packet comes from outside for port 5432. Rule 1 is for 443, rule 2 for the office and 22. What happens?",
      options: ["It passes, because no rule forbids it", "The last rule stops it", "The firewall asks you"],
      answer: 1,
      why: "The last rule fits every packet that no other rule wanted, and it says stop.",
    },
    {
      after: "Answers may come back",
      ask: "An attack is hidden in the search box of your website. The website is on port 443. Will the firewall stop it?",
      options: ["No, 443 is allowed", "Yes, it is an attack", "Yes, if it comes from outside"],
      answer: 0,
      why: "It looks at sender and port. Both are the same as for any visitor.",
    },
  ],
  notes: [
    {
      title: "The same rules on a real server",
      paragraphs: ["On many Linux servers, ufw is the simplest way to write them. 203.0.113.7 stands for the address of your office. Allow your own way in before you switch it on, or you lock yourself out."],
      code: [
        {
          language: "Shell",
          source: `ufw default deny incoming\nufw allow 443/tcp\nufw allow from 203.0.113.7 to any port 22 proto tcp\nufw enable\nufw status numbered`,
        },
      ],
    },
    {
      title: "Kinds of firewalls",
      list: [
        "In your router at home: nothing gets in that nobody inside has asked for.",
        "On each machine: Windows, macOS and Linux all have one. It also protects from others in the same network.",
        "At a cloud provider: called security groups or network rules. The same idea, set up on a web page.",
        "A web application firewall, or WAF: it opens the requests to your site and looks for known attacks. A good second wall, but attackers find ways around it.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "A database that is open to the whole internet, because it was easier that way while testing.",
        "Trusting everybody who is inside. In a zero trust network, each request must prove who it is, wherever it comes from.",
        "Rules only for IPv4, while the server also has an IPv6 address.",
        "Nobody reads what was stopped. It often shows an attack hours earlier.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "The decisions in the pictures come from a small firewall that reads the three rules, and the tests check it. In most firewalls the first rule that fits decides, as here. A few, such as pf, let the last one decide, so check the manual of yours.",
      ],
    },
  ],
  keywords: ["firewall", "port", "packet filter", "stateful", "ufw", "iptables", "waf", "zero trust", "network security", "dmz", "security group"],
  related: [
    { path: "/networking/tcp", why: "What ports are, and how a conversation starts." },
    { path: "/security/rate-limiting", why: "What to do with too many packets for the door that must stay open." },
  ],
};
