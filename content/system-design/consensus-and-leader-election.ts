import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

/** Majority needed for quorum among `total` cluster nodes. */
export const quorumOf = (total: number) => Math.floor(total / 2) + 1;
export const canElectLeader = (total: number, alive: number) => alive >= quorumOf(total);

const places = {
  n0: [-7, 2],
  n1: [0, 11],
  n2: [7, 2],
  n3: [0, 2],
  n4: [7, 11],
} satisfies Record<string, Place>;

const threeIds = ["n0", "n1", "n2"] as const;

type Picture = {
  leader?: ("n0" | "n1" | "n2")[];
  down?: ("n0" | "n1" | "n2")[];
  cut?: boolean;
  messages?: Entity[];
  labels?: Partial<Record<"n0" | "n1" | "n2", string>>;
};

function drawThree({ leader = [], down = [], cut, messages = [], labels = {} }: Picture): Scene {
  const entities: Entity[] = threeIds.flatMap((id, i) => {
    const isDown = down.includes(id);
    const isLeader = leader.includes(id);
    const name = labels[id] ?? (isDown ? `node ${i + 1} (down)` : isLeader ? `node ${i + 1} (leader)` : `node ${i + 1}`);
    const tone: Tone | undefined = leader.length > 1 && isLeader ? "active" : isLeader ? "done" : undefined;
    return machine("database", id, places[id], name, { down: isDown, tone });
  });
  entities.push(
    line("n0", "n1", cut ? "muted" : "base"),
    line("n1", "n2", cut ? "muted" : "base"),
    line("n0", "n2", cut ? "muted" : "base"),
  );
  return { entities: [...entities, ...messages], focus: ["n0", "n1", "n2"] };
}

const steps: Step[] = [
  {
    title: "Two leaders spell disaster (split-brain)",
    text: "When a primary database stops answering, replicas must pick a new leader. If two nodes both declare themselves leader at the same time, they accept conflicting writes and corrupt data.",
    callout: { kind: "watch-out", text: "Two leaders accepting different writes at once is called split-brain." },
    scene: drawThree({ leader: ["n0", "n2"], cut: true, labels: { n0: "leader?!", n2: "leader?!" } }),
    counters: counters({ Leaders: "2 (Split-brain!)" }),
  },
  {
    title: "Require a majority vote (quorum)",
    text: "In a 3-node cluster, a candidate can only become leader if at least 2 of 3 nodes vote yes (more than half). Two separate sides can never both have a majority at once!",
    callout: { kind: "idea", text: "Out of N nodes, a quorum is floor(N / 2) + 1. Only one side can ever reach it." },
    scene: drawThree({
      leader: ["n1"],
      messages: [
        message("v0", "n1", leftOf(places.n1), { text: "vote", tone: "done", from: "n0", size: 0.78 }),
        message("v2", "n1", rightOf(places.n1), { text: "vote", tone: "done", from: "n2", size: 0.78 }),
      ],
    }),
    counters: counters({ Nodes: 3, "Quorum needed": 2 }),
    lines: [0, 1],
  },
  {
    title: "Node 1 times out and starts term 2",
    text: "Suppose node 1 misses heartbeats from the old leader. Node 2 waits a random bit, bumps the election term to 2, votes for itself, and asks nodes 1 and 3 for their votes.",
    scene: drawThree({
      down: ["n0"],
      messages: [
        message("ask2", "n2", leftOf(places.n2), { text: "term 2?", tone: "base", from: "n1", size: 0.78 }),
      ],
    }),
    counters: counters({ Term: 2, "Votes so far": "1 (self)" }),
    lines: [2, 3],
  },
  {
    title: "2 of 3 votes elect the new leader",
    text: "Node 3 has not voted in term 2 yet and its log is up to date, so it votes yes. With 2 of 3 votes (quorum!), node 2 becomes leader and sends heartbeats.",
    scene: drawThree({
      down: ["n0"],
      leader: ["n1"],
      messages: [
        message("hb", "n2", leftOf(places.n2), { text: "ok", tone: "done", from: "n1", size: 0.78 }),
      ],
    }),
    counters: counters({ Votes: "2 of 3", Leader: "Node 2" }),
    lines: [4, 5],
  },
  {
    title: "An isolated minority steps down",
    text: "Node 1 was on the far side of a network cut and only reaches itself (1 of 3). Because 1 is less than quorum (2), it refuses to act as leader and cannot split the brain.",
    scene: drawThree({
      leader: ["n1"],
      cut: true,
      labels: { n0: "isolated (1/3)", n1: "leader (2/3)", n2: "follower" },
    }),
    counters: counters({ "Side A": "1/3 (blocked)", "Side B": "2/3 (active)" }),
    lines: [4, 5],
  },
  {
    title: "What it costs: odd counts and majority alive",
    text: "If 2 of 3 nodes crash, the last 1 cannot form a quorum (2), so writes stop until another node returns. That is why consensus clusters run odd sizes like 3 or 5.",
    callout: { kind: "cost", text: "3 nodes survive 1 failure; 5 nodes survive 2. Adding an even 4th node does not survive any extra failures." },
    scene: drawThree({ down: ["n0", "n2"], labels: { n1: "stalled (1/3)" } }),
    counters: counters({ Alive: "1 of 3", "Can elect": "No (need 2)" }),
  },
  {
    title: "The whole idea",
    text: "Use numbered terms and majority quorums (floor(N/2) + 1) so at most one leader can ever win an election. Majority sides carry on; isolated minorities step back.",
    scene: drawThree({ leader: ["n1"] }),
  },
];

export const build: BuildSteps = (values) => {
  const nodes = readNumber(values.nodes, "Cluster nodes", 3, 7);
  const down = readNumber(values.down, "Failed nodes", 0, 6);
  if (typeof nodes === "string") return { error: nodes };
  if (typeof down === "string") return { error: down };
  if (down > nodes) return { error: "Failed nodes cannot be more than cluster nodes." };

  const alive = nodes - down;
  const need = quorumOf(nodes);
  const ok = canElectLeader(nodes, alive);

  return {
    steps: [
      {
        title: `${nodes} nodes need ${need} for quorum`,
        text: `A ${count(nodes, "node")} cluster requires floor(${nodes}/2) + 1 = ${need} agreeing nodes to elect a leader or commit a write.`,
        scene: drawThree({ leader: ["n1"], labels: { n0: `${nodes} total`, n1: `need ${need}`, n2: "quorum" } }),
        counters: counters({ Nodes: nodes, Quorum: need }),
        lines: [0, 1],
      },
      {
        title: ok ? `${alive} alive — leader elected!` : `${alive} alive — cluster paused`,
        text: ok
          ? `With ${down} down, ${alive} nodes remain—at least ${need}, so consensus succeeds and the cluster stays healthy.`
          : `With ${down} down, only ${alive} nodes remain—fewer than ${need}. The cluster refuses writes rather than risk split-brain.`,
        scene: drawThree({
          leader: ok ? ["n1"] : [],
          down: down > 0 ? (down >= 2 ? ["n0", "n2"] : ["n0"]) : [],
          labels: ok ? undefined : { n1: `only ${alive} (need ${need})` },
        }),
        counters: counters({ Alive: `${alive} of ${nodes}`, "Quorum met": ok ? "Yes" : "No" }),
        lines: [4, 5],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "consensus-and-leader-election",
  title: "Consensus & Leader Election",
  seoTitle: "Consensus & Leader Election Explained Visually",
  description:
    "See how distributed clusters avoid split-brain using Raft-style numbered terms and majority quorums when nodes crash or networks split.",
  intro:
    "Consensus lets a group of machines agree on one leader and one order of updates even when nodes crash or networks split. By requiring a majority vote (quorum), at most one side can ever lead.",
  code: [
    "quorum = floor(N / 2) + 1",
    "// only 1 side can hold >= quorum",
    "on leader_timeout:",
    "  term += 1; vote_self()",
    "  if votes >= quorum: become_leader()",
    "  else: stay_follower()",
  ],
  steps,
  input: [
    { name: "nodes", label: "Cluster nodes, 3 to 7", value: "5" },
    { name: "down", label: "Failed nodes, 0 to 6", value: "2" },
  ],
  questions: [
    {
      after: "Require a majority vote (quorum)",
      ask: "How many failures can a 5-node consensus cluster tolerate while still electing a leader?",
      options: ["1 failure", "2 failures", "4 failures"],
      answer: 1,
      why: "Quorum for 5 nodes is floor(5/2) + 1 = 3, so up to 2 nodes can fail.",
    },
    {
      after: "An isolated minority steps down",
      ask: "Why are consensus clusters almost always sized as odd numbers (3, 5, 7) instead of even (4)?",
      options: [
        "Even numbers cannot vote in software",
        "4 nodes need quorum 3 and still tolerate only 1 failure—same as 3 nodes",
        "3 nodes are faster than 2 nodes on one machine",
      ],
      answer: 1,
      why: "Going from 3 to 4 costs another machine without surviving an extra failure (quorum jumps from 2 to 3).",
    },
  ],
  notes: [
    {
      title: "Where consensus powers real systems",
      list: [
        "etcd (Kubernetes state), ZooKeeper, Consul: cluster metadata and leader locks.",
        "Raft / Paxos storage engines (CockroachDB, TiKV, Kafka KRaft): agreeing on every replicated log entry.",
      ],
    },
    {
      title: "Why randomized timeouts matter",
      paragraphs: [
        "If two followers time out at the exact same millisecond, they can split the votes endlessly. Giving each node a slightly different random election timeout breaks ties cleanly in one round.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Running a 2-node “cluster”—quorum of 2 is 2, so losing either node stops everything (worse availability than 1 node!).",
        "Spreading 3 nodes across 2 data centers: whichever DC holds 1 node goes down if the link breaks, and if the 2-node DC fails, the 1-node DC cannot elect either (use 3 zones).",
      ],
    },
  ],
  keywords: ["raft", "paxos", "quorum", "leader election", "split brain", "consensus", "etcd", "distributed systems"],
  related: [
    { path: "/system-design/cap-theorem", why: "Consensus systems choose CP—pausing minorities instead of allowing split-brain." },
    { path: "/system-design/replication", why: "Why choosing a single clear primary matters for writes." },
  ],
};
