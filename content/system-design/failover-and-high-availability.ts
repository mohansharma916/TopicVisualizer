import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { counters, line, readNumber } from "../kit";
import { machine, message, rightOf, traffic, type Place } from "../machines";

/** Allowed downtime per year in minutes for a target availability percentage (e.g. 99.9). */
export function allowedDowntimeMinutes(availabilityPct: number): number {
  const minutesPerYear = 365 * 24 * 60;
  return Math.round(minutesPerYear * ((100 - availabilityPct) / 100) * 10) / 10;
}

const places = {
  phone: [-9.5, 6.6],
  lb: [-3.5, 6.6],
  z1: [4.5, 1.8],
  z2: [4.5, 11.4],
} satisfies Record<string, Place>;

type Picture = {
  mode: "single" | "passive" | "active-active";
  z1Down?: boolean;
  standbyHot?: boolean;
  messages?: Entity[];
};

function draw({ mode, z1Down, standbyHot, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("phone", "phone", places.phone, "users"),
    ...machine("balancer", "lb", places.lb, "router / DNS"),
    ...machine("server", "z1", places.z1, z1Down ? "Zone A (down)" : "Zone A (primary)", {
      down: z1Down,
      tone: z1Down ? "active" : "done",
      nameBeside: true,
    }),
    line("phone", "lb"),
    line("lb", "z1", z1Down ? "muted" : "base"),
  ];

  if (mode !== "single") {
    entities.push(
      ...machine("server", "z2", places.z2, mode === "active-active" ? "Zone B (active)" : standbyHot ? "Zone B (new active)" : "Zone B (standby)", {
        tone: standbyHot || mode === "active-active" ? "done" : undefined,
        nameBeside: true,
      }),
      line("lb", "z2", mode === "passive" && !standbyHot ? "muted" : "base"),
    );
  }
  return { entities: [...entities, ...messages], focus: ["phone", "lb", "z1"] };
}

const steps: Step[] = [
  {
    title: "One zone is one point of failure",
    text: "Everything runs cleanly in Zone A until a power cut or bad fiber takes the whole building offline. With no second zone, 100% of users see errors until repairs finish.",
    scene: draw({ mode: "single", z1Down: true }),
    counters: counters({ Zones: 1, Status: "Outage" }),
  },
  {
    title: "Run a standby in Zone B (active-passive)",
    text: "Keep an identical backup running quietly in Zone B (active-passive). Zone A serves all traffic, while health checks watch it every few seconds.",
    callout: { kind: "idea", text: "Spread copies across separate power and network zones so one failure cannot take both out." },
    scene: draw({ mode: "passive" }),
    counters: counters({ "Zone A": "Serving 100%", "Zone B": "Standby" }),
    lines: [0, 1],
  },
  {
    title: "Zone A fails—failover shifts traffic",
    text: "Zone A stops answering health checks. The router flips traffic to Zone B. Failover finishes in seconds, saving hours of outage.",
    scene: draw({
      mode: "passive",
      z1Down: true,
      standbyHot: true,
      messages: [message("ok", "phone", rightOf(places.phone), { text: "ok", tone: "done", from: "lb", size: 0.78 })],
    }),
    counters: counters({ "Zone A": "Down", "Zone B": "Serving 100%" }),
    lines: [2, 3],
  },
  {
    title: "Active-active uses both zones all the time",
    text: "Instead of leaving Zone B idle, active-active sends 50% of traffic to each zone every day. If Zone A fails, Zone B is already warm and carries on with zero cold-start shock.",
    scene: draw({ mode: "active-active" }),
    counters: counters({ "Zone A": "50%", "Zone B": "50%" }),
    lines: [4],
  },
  {
    title: "What the “nines” of availability mean",
    text: "99.9% (“three nines”) allows 8.8 hours of downtime a year. 99.99% (“four nines”) allows just 52 minutes a year—requiring automatic failover rather than waking an engineer.",
    scene: draw({ mode: "active-active" }),
    counters: counters({ "99.9%": "8.8 hrs / yr", "99.99%": "52 min / yr" }),
  },
  {
    title: "What it costs: double capacity & tested switches",
    text: "For Zone B to survive losing Zone A, Zone B must already have enough servers for the full load—meaning 2× hardware cost. And an untested failover often fails on the day you need it.",
    callout: { kind: "cost", text: "You pay for spare capacity all year and must practice failovers regularly." },
    scene: draw({ mode: "active-active", z1Down: true }),
  },
  {
    title: "The whole idea",
    text: "Remove single points of failure by running across independent zones. Use active-passive or active-active failover with automated health checks, and test switching before a real outage.",
    scene: draw({ mode: "active-active" }),
  },
];

export const build: BuildSteps = (values) => {
  const nines = readNumber(values.nines, "Nines (2 to 5)", 2, 5);
  const outageMin = readNumber(values.outageMin, "Failover time in minutes", 0, 120);
  if (typeof nines === "string") return { error: nines };
  if (typeof outageMin === "string") return { error: outageMin };

  const targetPct = Number((100 - 10 ** (2 - nines)).toFixed(4));
  const budget = allowedDowntimeMinutes(targetPct);
  const fits = outageMin <= budget;

  return {
    steps: [
      {
        title: `${targetPct}% allows ${budget} min/year`,
        text: `Hitting ${nines} nines (${targetPct}%) leaves an annual downtime budget of ${budget} minutes across the entire year.`,
        scene: draw({ mode: "active-active" }),
        counters: counters({ Target: `${targetPct}%`, "Yearly budget": `${budget} min` }),
        lines: [4],
      },
      {
        title: fits ? `${outageMin} min incident fits budget` : `${outageMin} min blows the yearly budget!`,
        text: fits
          ? `A ${outageMin}-minute failover stays within your ${budget}-minute yearly budget (${Math.max(0, Math.round((budget - outageMin) * 10) / 10)} min left).`
          : `A ${outageMin}-minute manual outage exceeds your ${budget}-minute yearly budget! Automatic failover is required.`,
        scene: draw({ mode: "passive", z1Down: true, standbyHot: true }),
        counters: counters({ Outage: `${outageMin} min`, Budget: `${budget} min`, Met: fits ? "Yes" : "No" }),
        lines: [2, 3],
      },
    ],
  };
};

// Keep `traffic` import clean if unused.
void traffic;

export const lesson: Lesson = {
  subject: "system-design",
  slug: "failover-and-high-availability",
  title: "Failover & High Availability",
  seoTitle: "Failover & High Availability Explained Visually",
  description:
    "Compare active-passive and active-active failover across zones, understand 99.9% vs 99.99% availability nines, and avoid single points of failure.",
  intro:
    "High availability keeps a service running even when servers, power or whole data center zones fail. By keeping a standby or second active zone ready and shifting traffic automatically, outages shrink from hours to seconds.",
  code: [
    "healthy = zones passing health_check()",
    "if primary not in healthy:",
    "  promote(standby)",
    "  route_traffic(standby)",
    "// active-active shares load all the time",
  ],
  steps,
  input: [
    { name: "nines", label: "Target nines, 2 to 5 (e.g. 4 = 99.99%)", value: "4" },
    { name: "outageMin", label: "One failover duration in min, 0 to 120", value: "5" },
  ],
  questions: [
    {
      after: "Zone A fails—failover shifts traffic",
      ask: "Why do many teams prefer active-active over cold active-passive failover?",
      options: [
        "Both zones are constantly tested with real traffic and warm caches",
        "Active-active needs only one server",
        "Cold standbys cannot run databases",
      ],
      answer: 0,
      why: "A standby that never takes traffic can hide broken configs or cold caches until the worst moment during an emergency.",
    },
    {
      after: "What the “nines” of availability mean",
      ask: "Roughly how much total downtime per year does 99.99% (“four nines”) allow?",
      options: ["About 3.6 days", "About 8.8 hours", "About 52 minutes"],
      answer: 2,
      why: "0.01% of 525,600 minutes in a year is ~52.6 minutes.",
    },
  ],
  notes: [
    {
      title: "Availability math for chained parts",
      paragraphs: [
        "If your API is 99.9% and your database is 99.9% and a payment dependency is 99.9%, all three must work together: 0.999 × 0.999 × 0.999 = 99.7% (over 26 hours of downtime a year!).",
      ],
    },
    {
      title: "RTO vs. RPO",
      list: [
        "RTO (Recovery Time Objective): how fast the system must be back up after a failure.",
        "RPO (Recovery Point Objective): how many seconds/minutes of recent writes you can afford to lose.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Sharing one DNS provider or one database between “redundant” zones—making it a hidden single point of failure.",
        "Never testing failover drills (chaos testing) in production.",
      ],
    },
  ],
  keywords: ["high availability", "failover", "active active", "active passive", "four nines", "rto", "rpo", "single point of failure"],
  related: [
    { path: "/system-design/load-balancing", why: "How health checks detect failed machines at the server level." },
    { path: "/system-design/replication", why: "Keeping standby databases up to date across zones." },
  ],
};
