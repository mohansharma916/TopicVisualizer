import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { area, at } from "../aws";
import { count, counters, line, readNumber } from "../kit";
import { machine } from "../machines";

const letters = ["a", "b", "c"];

/** Shares servers out between zones as evenly as possible. */
export const spread = (servers: number, zones: number) => Array.from({ length: zones }, (_, i) => Math.floor(servers / zones) + (i < servers % zones ? 1 : 0));

/** How many servers to run, so that enough are left when a whole zone fails. */
export const toSurvive = (needed: number, zones: number) => (zones < 2 ? undefined : Math.ceil(needed / (zones - 1)) * zones);

type Zone = { server?: string; database?: "main" | "copy"; dark?: boolean; busy?: number };
type Picture = { zones: Zone[]; /** Customers and the load balancer in front. */ entry?: boolean; extra?: Entity[] };

function draw({ zones, entry = true, extra = [] }: Picture): Scene {
  const middle = (zones.length * 6.5 - 1.5) / 2;
  const entities: Entity[] = entry ? [...machine("phone", "phone", at(middle, 15.6), "customers"), ...machine("balancer", "balancer", at(middle, 11.6), "load balancer"), line("phone", "balancer")] : [];
  zones.forEach(({ server, database, dark, busy }, i) => {
    const x = i * 6.5;
    entities.push(...area(`zone${i}`, [x, 0], [5, 7.4], dark ? `zone ${letters[i]}: dark` : `zone ${letters[i]}`));
    if (server) {
      entities.push(...machine("server", `server${i}`, at(x + 2, 5.4), server, { down: dark, load: busy, nameBeside: true }));
      if (entry) entities.push(line("balancer", `server${i}`, dark ? "muted" : "base"));
    }
    if (database) entities.push(...machine("database", `data${i}`, at(x + 2, 1.6), database, { down: dark, tone: database === "main" ? "done" : undefined, nameBeside: true }));
  });
  if (zones.filter(({ database }) => database).length === 2) entities.push(line("data0", "data1"));
  return { entities: [...entities, ...extra] };
}

/** Three Regions far apart, and a customer near Mumbai, who goes to the copy in Ireland when Mumbai fails. */
const map = (failed = false): Scene => ({
  entities: (failed ? ["Ireland: copy", "Mumbai: dark", "São Paulo"] : ["Ireland", "Mumbai", "São Paulo"]).flatMap((name, i): Entity[] => [...area(`region${i}`, [i * 7, 0], [5, 5], name), ...machine("server", `region-server${i}`, at(i * 7 + 2.5, 2.5), "", { tone: i === (failed ? 0 : 1) ? "done" : undefined, down: failed && i === 1 })]).concat(machine("phone", "phone", at(9.5, 9), "customer in Pune"), line("phone", failed ? "region-server0" : "region-server1")),
});

const NEEDED = 6;

const steps: Step[] = [
  {
    title: "One server in one building",
    text: "Your shop runs on one server, in one data centre. Then a digger cuts the power cable outside. The machine is fine, your program is fine, and the shop is gone. How do you live through that?",
    scene: draw({ zones: [{ server: "shop", dark: true }] }),
    counters: counters({ "Still running": "0 of 1" }),
  },
  {
    title: "First choose a Region",
    text: "AWS rents out machines in many parts of the world. Each part is a Region, such as Ireland or Mumbai. Choose one near your customers, because distance costs time. Sometimes the law decides: some data must stay in its country.",
    scene: map(),
    lines: [0],
  },
  {
    title: "Inside it are separate zones",
    text: "A Region has at least three Availability Zones. Each is one or more data centres, with its own power and its own network. They lie kilometres apart, so that one flood or fire does not reach two of them.",
    callout: { kind: "idea", text: "Far enough apart not to fail together, near enough to answer each other in a few milliseconds." },
    scene: draw({ zones: [{}, {}, {}], entry: false }),
    counters: counters({ "Zones in a Region": "3 or more", Apart: "up to 100 km" }),
    lines: [1],
  },
  {
    title: "The same server in two zones",
    text: "So run the shop twice, in zone a and in zone b, with a load balancer in front that shares out the customers. In AWS, one balancer works across zones, so it does not depend on a single building either.",
    scene: draw({ zones: [{ server: "shop" }, { server: "shop" }, {}] }),
    counters: counters({ "Still running": "2 of 2" }),
    lines: [1, 2],
  },
  {
    title: "The data must be there too",
    text: "A second server is no use without the orders. So the database gets a standby copy in another zone. An order counts as saved only when both have it. This makes each write a little slower, and nothing gets lost.",
    callout: { kind: "cost", text: "You pay for the standby all the time, and it answers no questions until it is needed." },
    scene: draw({ zones: [{ server: "shop", database: "main" }, { server: "shop", database: "copy" }, {}] }),
    lines: [3],
  },
  {
    title: "Zone a goes dark",
    text: "Now the digger comes again. The balancer notices that the server in zone a no longer answers, and sends everybody to zone b. There, the standby becomes the main database. Customers see a short pause, not a closed shop.",
    scene: draw({ zones: [{ server: "stopped", database: "copy", dark: true }, { server: "shop", database: "main" }, {}] }),
    counters: counters({ "Still running": "1 of 2" }),
    lines: [4, 5],
  },
  {
    title: "Are the others strong enough?",
    text: `Say you need ${NEEDED} servers at noon. With two zones, each one must be able to carry everything: that is ${toSurvive(NEEDED, 2)} servers. With three zones, two are left when one fails, and ${toSurvive(NEEDED, 3)} are enough. More zones make safety cheaper.`,
    scene: draw({ zones: letters.map(() => ({ server: "3 servers", busy: NEEDED / toSurvive(NEEDED, 3)! })) }),
    counters: counters({ "With 2 zones": toSurvive(NEEDED, 2)!, "With 3 zones": toSurvive(NEEDED, 3)! }),
    lines: [2],
  },
  {
    title: "And if a whole Region fails?",
    text: "That is rare, but it happens. For it, you need a copy in a second Region. It is far away, so the copy is made a moment later, and the last few orders may be missing. It costs much more, so ask first how long you could be closed.",
    callout: { kind: "watch-out", text: "Start with several zones. A second Region should cost less than being closed would." },
    scene: map(true),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "A Region is where in the world your shop runs. Zones are separate data centres inside it. Put servers and data into at least two of them, run enough to lose one, and a power cut is no longer your problem.",
    scene: draw({ zones: [{ server: "shop", database: "main" }, { server: "shop", database: "copy" }, { server: "shop" }] }),
  },
];

/** The learner spreads servers over zones, and then one zone fails. */
export const build: BuildSteps = (values) => {
  const zones = readNumber(values.zones, "Zones", 1, 3);
  const servers = readNumber(values.servers, "Servers", 1, 30);
  const needed = readNumber(values.needed, "Servers you need", 1, 20);
  if (typeof zones === "string") return { error: zones };
  if (typeof servers === "string") return { error: servers };
  if (typeof needed === "string") return { error: needed };
  if (servers < zones) return { error: `${count(servers, "server")} cannot stand in ${zones} zones. Use at least ${zones}.` };
  const shares = spread(servers, zones);
  const left = servers - shares[0];
  const [before, after] = [needed / servers, left ? needed / left : 0];
  const goal = toSurvive(needed, zones);
  const busy = (share: number) => `${Math.round(share * 100)}%`;
  return {
    steps: [
      {
        title: `${count(servers, "server")} in ${count(zones, "zone")}`,
        text: `They are shared out as evenly as possible: ${shares.join(", ")}. You need ${needed}, so ${before > 1 ? "there are too few even on a good day." : `each is ${busy(before)} busy.`}`,
        scene: draw({ zones: shares.map((n) => ({ server: count(n, "server"), busy: before })) }),
        counters: counters({ Running: servers, Needed: needed }),
        lines: [1, 2],
      },
      {
        title: "Zone a fails",
        text: !left ? "All your servers were in this one zone. The shop is closed until its power comes back." : `${count(left, "server")} ${left === 1 ? "is" : "are"} left, and you need ${needed}. ${after > 1 ? "That is not enough. Customers wait, and many give up." : `Each is now ${busy(after)} busy. The shop stays open.`}`,
        scene: draw({ zones: shares.map((n, i) => (i === 0 ? { server: "stopped", dark: true } : { server: count(n, "server"), busy: after })) }),
        counters: counters({ Running: left, Needed: needed }),
        lines: [4],
      },
      {
        title: "How many would be right?",
        text: goal === undefined ? "With a single zone, no number of servers is enough. Use at least two zones." : `If one of ${zones} zones fails, the other ${zones === 2 ? "one has" : `${zones - 1} have`} to carry all the work. For ${needed}, that takes ${goal} servers in all, ${goal / zones} in each zone. You have ${servers}.`,
        scene: draw({ zones: shares.map(() => ({ server: goal === undefined ? "?" : count(goal / zones, "server") })) }),
        counters: counters({ "You have": servers, "To survive": goal ?? "never" }),
        lines: [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "aws",
  slug: "regions-and-zones",
  title: "Regions and Availability Zones",
  seoTitle: "AWS Regions and Availability Zones, Explained Visually",
  description: "Cut the power to a data centre and keep your shop open. See what AWS Regions and Availability Zones are, and how many servers you need to lose one.",
  intro:
    "An AWS Region is a part of the world where AWS has data centres. Each Region is divided into at least three Availability Zones, which are separate data centres with their own power and network. If you run your servers and data in several zones, one of them can fail and your site stays open.",
  code: [
    "region = near the customers, allowed by law",
    "zones  = at least two zones of this region",
    "in each zone: enough servers to lose a zone",
    "database: main in one, standby in another",
    "when a zone fails:",
    "  use the other zones, standby becomes main",
    "when a region fails: a copy in another one",
  ],
  steps,
  input: [
    { name: "zones", label: "Zones, 1 to 3", value: "3" },
    { name: "servers", label: "Servers, 1 to 30", value: "6" },
    { name: "needed", label: "Servers you need", value: "5" },
  ],
  questions: [
    {
      after: "Inside it are separate zones",
      ask: "You run two servers in the same zone. The power there fails. What is left?",
      options: ["One server", "Nothing", "Both, a bit slower"],
      answer: 1,
      why: "Two servers in one zone share its power and its network. They protect you from a broken machine, not from a broken zone.",
    },
    {
      after: "Zone a goes dark",
      ask: "You need 6 servers at noon, and must be able to lose a zone. How many do you run in three zones?",
      options: ["6", "9", "18"],
      answer: 1,
      why: "When one zone fails, the other two must have 6 between them. So 3 in each zone, and 9 in all.",
    },
  ],
  notes: [
    {
      title: "Words you will meet",
      list: [
        "Region: a part of the world with its own name, such as eu-west-1 for Ireland or ap-south-1 for Mumbai.",
        "Availability Zone, or AZ: one or more data centres of a Region. Its name is the Region's name and a letter, such as eu-west-1a.",
        "Multi-AZ: something that runs in several zones, for example a database with a standby copy.",
        "Zone ID: a name such as euw1-az1. In older accounts, zone a can be a different building for each customer. The zone ID means the same place for everybody.",
      ],
    },
    {
      title: "What works where?",
      list: [
        "In one zone: a virtual server (EC2), its disk (EBS), a subnet.",
        "Across the zones of a Region: S3, DynamoDB, Lambda, load balancers. AWS spreads these for you.",
        "In the whole world: IAM, the network names of Route 53, the CloudFront content network.",
      ],
    },
    {
      title: "How to choose a Region",
      list: [
        "Law and contracts: may the data leave the country?",
        "Distance: most of your customers should be near.",
        "Services: new ones do not start in every Region at once.",
        "Price: the same machine costs more in some Regions than in others.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Servers in two zones, and the only database in one of them.",
        "Two zones, each just strong enough for half of the customers. When one fails, the other one falls over too.",
        "Never trying it. Switch a zone off yourself, on a quiet day, and watch.",
        "Forgetting that traffic between zones and between Regions costs money.",
      ],
    },
  ],
  keywords: ["availability zone", "az", "multi-az", "region", "data center", "high availability", "disaster recovery", "failover", "amazon web services", "cloud"],
  related: [
    { path: "/aws/auto-scaling", why: "Let AWS replace the servers that a zone took with it." },
    { path: "/system-design/replication", why: "How a standby copy of a database keeps up with the main one." },
  ],
};
