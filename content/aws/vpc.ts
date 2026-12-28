import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Machine, Scene, Tone } from "@/lib/scene";
import { area, at, beside } from "../aws";
import { counters, line, readNumber, thousands } from "../kit";
import { machine, type Place } from "../machines";
import { note } from "../security";

/** How many addresses a block such as 10.0.1.0/24 has. AWS keeps five of every subnet for itself. */
export const addresses = (bits: number) => 2 ** (32 - bits);
export const usable = (bits: number) => addresses(bits) - 5;

const starts = ["internet", "web", "database"] as const;
type End = (typeof starts)[number];
const WEB_PORT = 443;
const DATA_PORT = 5432;

/** Whether a new connection gets through this network, and what decides. */
export function connect(from: End, to: End, port: number): { pass: boolean; by: "route" | "guard" | "nat" } {
  if (to === "internet") return { pass: true, by: from === "web" ? "route" : "nat" };
  if (from === "internet" && to === "database") return { pass: false, by: "route" };
  if (to === "web") return { pass: port === WEB_PORT, by: "guard" };
  return { pass: port === DATA_PORT, by: "guard" };
}

const places: Record<string, Place> = { internet: at(4.5, 18), gateway: at(4.5, 13.5), web: at(2, 8.2), nat: at(6.6, 8.2), database: at(2, 1.8) };
const near: Record<string, Place> = { internet: at(3.1, 20.4), gateway: at(2.4, 14.4), web: at(0.9, 10.4), nat: at(6.6, 10.4), database: at(2, 4) };

type Travels = { id: string; text: string; at: string; from: string; tone?: Tone };
type Picture = { subnets?: boolean; gateway?: boolean; nat?: boolean; guards?: boolean; red?: string[]; green?: string[]; sent?: Travels[]; extra?: Entity[] };

function draw({ subnets = true, gateway = true, nat, guards, red = [], green = [], sent = [], extra = [] }: Picture = {}): Scene {
  const look = (id: string) => ({ tone: red.includes(id) ? ("active" as const) : green.includes(id) ? ("done" as const) : undefined });
  const stand = (piece: Machine, id: string, name: string) => [...machine(piece, id, places[id], "", look(id)), beside(id, places[id], name)];
  return {
    entities: [
      ...(subnets
        ? [...area("private", [-0.5, 0], [9.5, 4.6], "private 10.0.2.0/24", "right"), ...area("public", [-0.5, 6.2], [9.5, 5], "public 10.0.1.0/24", "right")]
        : area("vpc", [-0.5, 0], [9.5, 11.2], "your VPC 10.0.0.0/16", "right")),
      ...stand("phone", "internet", "internet"),
      ...(gateway ? [...stand("router", "gateway", "internet gateway"), line("internet", "gateway"), line("gateway", "web")] : []),
      ...stand("server", "web", guards ? "web: port 443" : "web server"),
      ...stand("database", "database", guards ? "data: only from web" : "database"),
      line("web", "database"),
      ...(nat ? [...stand("router", "nat", "NAT gateway"), line("nat", "gateway"), line("database", "nat")] : []),
      ...sent.map(({ id, text, at: where, from, tone }) => note(id, near[where], text, { host: where, from, tone })),
      ...extra,
    ],
  };
}

const steps: Step[] = [
  {
    title: "Everything stands in the street",
    text: "Your web server must be on the internet, so that customers reach it. But your database is there too, with all their orders. Within hours, strangers try passwords on it. It needs a place where nobody can even knock.",
    scene: {
      entities: [
        ...machine("phone", "internet", places.internet, "internet", { tone: "active", nameBeside: true }),
        ...machine("server", "web", places.web, "web server", { nameBeside: true }),
        ...machine("database", "database", at(7.5, 6), "database", { tone: "active", nameBeside: true }),
        line("internet", "web"),
        line("internet", "database"),
        note("knock", at(6.4, 8.6), "password?", { host: "database", from: "internet", tone: "active" }),
      ],
    },
  },
  {
    title: "A network of your own",
    text: `A VPC, or virtual private cloud, is a piece of AWS's network that belongs only to you. You choose its addresses, here 10.0.0.0/16, which is ${thousands(addresses(16))} of them. Without a door, nothing comes in and nothing goes out.`,
    scene: draw({ subnets: false, gateway: false }),
    counters: counters({ Addresses: thousands(addresses(16)) }),
    lines: [0],
  },
  {
    title: "Cut it into subnets",
    text: `A subnet is a part of the VPC, and lies in one zone. Ours have ${addresses(24)} addresses each, and AWS keeps five of them for itself. The web server goes into one, and the database into the other. So far, they differ only by name.`,
    scene: draw({ gateway: false }),
    counters: counters({ "In each subnet": addresses(24), "For you": usable(24) }),
    lines: [1],
  },
  {
    title: "Open one door",
    text: "An internet gateway joins the VPC to the internet. That alone changes nothing. Every subnet has a route table, a list that says which way packets go. We add one line for the first subnet: everything that is not inside goes to the gateway.",
    scene: draw({ green: ["gateway"], extra: [note("route", at(9.6, 13.6), "0.0.0.0/0: gateway", { tone: "done" })] }),
    lines: [2],
  },
  {
    title: "That line makes it public",
    text: "A public subnet is one whose route table leads to an internet gateway. There is no other switch. The web server also gets a public address, and now customers reach it.",
    callout: { kind: "idea", text: "Public or private is not a property of the server. It is a line in the route table." },
    scene: draw({ green: ["web", "gateway"], sent: [{ id: "visit", text: "port 443", at: "web", from: "internet", tone: "done" }] }),
    counters: counters({ "Way in": "yes" }),
    lines: [2],
  },
  {
    title: "Nobody can knock on the database",
    text: "The other subnet has no such line, and the database has no public address. A stranger's packet has nowhere to go. But inside the VPC, every subnet can reach the others, so the web server still gets its orders.",
    scene: draw({ green: ["database"], sent: [{ id: "knock", text: "password?", at: "gateway", from: "internet", tone: "active" }, { id: "query", text: "orders?", at: "database", from: "web", tone: "done" }] }),
    counters: counters({ "From the internet": "no way", "From the web server": "yes" }),
    lines: [3],
  },
  {
    title: "Out, but not in",
    text: "A server in the private subnet needs updates from the internet. For this there is the NAT gateway, which stands in the public subnet. It sends the question out under its own address and brings the answer back. Nobody can start a talk from outside.",
    callout: { kind: "cost", text: "You pay for a NAT gateway for every hour and every gigabyte, even at night." },
    scene: draw({ nat: true, green: ["nat"], sent: [{ id: "update", text: "updates?", at: "internet", from: "database", tone: "done" }] }),
    lines: [3, 4],
  },
  {
    title: "A guard at every machine",
    text: "A security group stands in front of each machine, and lists who may come to which port. It has only lines that allow. The web server takes port 443 from everybody. What is not on the list does not get in.",
    callout: { kind: "idea", text: "It remembers talks: the answer to an allowed question always gets back." },
    scene: draw({ guards: true, green: ["web"], sent: [{ id: "visit", text: "port 443", at: "web", from: "internet", tone: "done" }, { id: "repair", text: "port 22", at: "gateway", from: "internet", tone: "active" }] }),
    counters: counters({ "Port 443": "yes", "Port 22": "no" }),
    lines: [5],
  },
  {
    title: "Name the group, not the address",
    text: "Who may talk to the database? Servers come and go, and their addresses change. So the line says: port 5432, from everybody in the group “web”. A new web server joins the group, and may ask at once.",
    scene: draw({ guards: true, green: ["web", "database"], sent: [{ id: "query", text: "port 5432", at: "database", from: "web", tone: "done" }] }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "A VPC is your own network. What customers must reach goes into a public subnet, whose route table leads to the internet gateway. All the rest goes into private ones. Security groups then say who may talk to whom.",
    scene: draw({ nat: true, guards: true, green: ["web", "database"], sent: [{ id: "visit", text: "port 443", at: "web", from: "internet", tone: "done" }] }),
  },
];

const names: Record<End, string> = { internet: "the internet", web: "the web server", database: "the database" };

/** The learner opens a connection, and sees which part of the network lets it through or stops it. */
export const build: BuildSteps = (values) => {
  const [from, to] = [values.from, values.to].map((text) => starts.find((end) => end === text.trim().toLowerCase()));
  if (!from || !to) return { error: "From and to can be: internet, web or database." };
  if (from === to) return { error: "Choose two different ends." };
  const port = readNumber(values.port, "The port", 1, 65535);
  if (typeof port === "string") return { error: port };
  const { pass, by } = connect(from, to, port);
  const text = `port ${port}`;
  const stopsAt = pass ? to : by === "route" ? "gateway" : from === "internet" ? "gateway" : to === "web" ? "database" : "web";
  const why = {
    nat: "Its route table leads to the NAT gateway, which asks in its place. The answer comes back the same way, but nobody outside could have started this talk.",
    route: pass
      ? "The route table of the public subnet leads to the internet gateway, and the web server has a public address."
      : "The database has no public address, and no route leads from the gateway into the private subnet. The port does not matter.",
    guard:
      to === "web"
        ? `There is a route. The security group of the web server allows port ${WEB_PORT} from everybody, and nothing else. ${pass ? "It fits." : `This is port ${port}.`}`
        : `There is a route inside the VPC. The security group of the database allows port ${DATA_PORT} from the web group, and nothing else. ${pass ? "It fits." : `This is port ${port}.`}`,
  }[by];
  return {
    steps: [
      {
        title: `From ${names[from]}`,
        text: `A new connection from ${names[from]} to ${names[to]}, on port ${port}. Will it get through?`,
        scene: draw({ nat: true, guards: true }),
        counters: counters({ Port: port }),
      },
      {
        title: pass ? "It gets through" : by === "route" ? "There is no way" : "The guard says no",
        text: why,
        scene: draw({ nat: true, guards: true, green: pass ? [to] : [], red: pass ? [] : [to], sent: [{ id: "sent", text, at: stopsAt, from: stopsAt === from ? to : from, tone: pass ? "done" : "active" }] }),
        counters: counters({ Port: port, "Gets through": pass ? "yes" : "no" }),
        lines: by === "nat" ? [4] : by === "route" ? (pass ? [2] : [3]) : to === "web" ? [5] : [6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "aws",
  slug: "vpc",
  title: "VPC: A Network of Your Own",
  seoTitle: "AWS VPC, Subnets and Security Groups, Explained Visually",
  description: "Put a web server on the internet and hide its database. See what makes a subnet public, what a NAT gateway does, and which security group stops a packet.",
  intro:
    "A VPC is your own private network inside AWS. You cut it into subnets and decide which of them the internet can reach. A public subnet has a route to an internet gateway, and a private one has not. Security groups then decide which machines may talk to each other.",
  code: [
    "vpc 10.0.0.0/16",
    "  subnet public, subnet private",
    "  public:  everything else to the gateway",
    "  private: no route from the internet",
    "           out only through the NAT gateway",
    "guard of web:  443 from everybody",
    "guard of data: 5432 from the group web",
  ],
  steps,
  input: [
    { name: "from", label: "From: internet, web or database", value: "internet" },
    { name: "to", label: "To: internet, web or database", value: "database" },
    { name: "port", label: "Port", value: "5432" },
  ],
  questions: [
    {
      after: "Open one door",
      ask: "What makes a subnet public?",
      options: ["A switch called “public”", "A route to an internet gateway", "A web server inside it"],
      answer: 1,
      why: "The route table decides. Without a line that leads to the internet gateway, the subnet is private.",
    },
    {
      after: "Out, but not in",
      ask: "The web server's security group allows only port 443. Must you also allow its answers to go back?",
      options: ["No, it remembers the talk", "Yes, on every port", "Yes, on port 443"],
      answer: 0,
      why: "Security groups are stateful: the answer to an allowed request may always pass, whatever the other rules say.",
    },
  ],
  notes: [
    {
      title: "Reading an address block",
      list: [
        `10.0.0.0/16: the first 16 of 32 bits are fixed. 16 are free, which makes ${thousands(addresses(16))} addresses, from 10.0.0.0 to 10.0.255.255.`,
        `10.0.1.0/24: 8 bits are free, which makes ${addresses(24)}. AWS keeps the first four and the last one, so ${usable(24)} are left.`,
        `The smallest subnet is a /28, with ${addresses(28)} addresses and ${usable(28)} for you.`,
        "0.0.0.0/0: every address there is. In a route table, the most exact line wins, so this one is used when no other fits.",
      ],
    },
    {
      title: "Security group or network ACL?",
      list: [
        "A security group belongs to a machine. It has only lines that allow, and remembers talks.",
        "A network ACL belongs to a subnet. It has lines that allow and lines that deny, read in order, and it does not remember: answers need their own line.",
        "Most of the time, security groups are enough. Leave the network ACL open, as it is at the start, unless you must block an address.",
      ],
    },
    {
      title: "What a real network adds",
      list: [
        "Two zones or more, with a public and a private subnet in each.",
        "A load balancer in the public subnets. Then even the web servers can be private.",
        "VPC endpoints: a private way to services such as S3, without a NAT gateway.",
        "No open port 22. With Session Manager, you reach a server without opening any port to the internet.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "The database in a public subnet, “only for a moment”.",
        "Port 22 open to 0.0.0.0/0.",
        "A route to the gateway, but no public address on the machine. Then nothing works, and nothing says why.",
        "One NAT gateway in one zone for all of them. When that zone fails, the others cannot get out either.",
      ],
    },
  ],
  keywords: ["virtual private cloud", "subnet", "public subnet", "private subnet", "internet gateway", "nat gateway", "route table", "security group", "cidr", "network acl", "networking"],
  related: [
    { path: "/security/firewalls", why: "How a list of rules decides about each packet." },
    { path: "/aws/regions-and-zones", why: "Each subnet lies in one zone, so you need several." },
  ],
};
