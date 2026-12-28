import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { bars, count, counters, letterSum, line, listing, readNames, readNumber } from "../kit";
import { leftOf, machine, message, rightOf, type Place } from "../machines";

export type RingNode = { id: string; pos: number; label: string };

/** Deterministic position 0..99 on the hash ring from a short key's letters. */
export const ringSlot = (name: string) => (letterSum(name) * 17) % 100;

/** Walks clockwise on a 0..99 ring (wrapping past 99 to 0) to pick the owning node. */
export function ringOwner(pos: number, nodes: RingNode[]): RingNode {
  const sorted = [...nodes].sort((a, b) => a.pos - b.pos);
  return sorted.find((n) => n.pos >= pos) ?? sorted[0];
}

/** How many keys change owners when switching between two sets of ring nodes. */
export function movedKeys(keys: string[], before: RingNode[], after: RingNode[]): string[] {
  return keys.filter((k) => {
    const pos = ringSlot(k);
    return ringOwner(pos, before).id !== ringOwner(pos, after).id;
  });
}

const CENTER: Place = [0, 7.5];
const RADIUS = 6.2;

/** Places a point around the ring by ring position 0..99 (0 at top, clockwise). */
function onRing(pos: number, scale = 1): Place {
  const angle = (pos / 100) * Math.PI * 2 - Math.PI / 2;
  return [CENTER[0] + Math.cos(angle) * RADIUS * scale, CENTER[1] + Math.sin(angle) * RADIUS * scale];
}

const baseNodes: RingNode[] = [
  { id: "s0", pos: 15, label: "S0 @15" },
  { id: "s1", pos: 50, label: "S1 @50" },
  { id: "s2", pos: 82, label: "S2 @82" },
];
const addedNode: RingNode = { id: "s3", pos: 65, label: "S3 @65" };
const fourNodes = [...baseNodes, addedNode];
const sampleKeys = ["Ann", "Ben", "Cat", "Dan", "Eve", "Jan", "Sam", "Zoe"];

type Picture = {
  nodes: RingNode[];
  keys: string[];
  highlightKey?: string;
  moved?: string[];
  downId?: string;
  keyPrefix?: string;
};

function drawRing({ nodes, keys, highlightKey, moved = [], downId, keyPrefix = "k-" }: Picture): Scene {
  const sorted = [...nodes].sort((a, b) => a.pos - b.pos);
  const entities: Entity[] = [];
  const activeNodes = sorted.filter((n) => n.id !== downId);

  sorted.forEach((n, i) => {
    const isDown = n.id === downId;
    entities.push(
      ...machine("database", n.id, onRing(n.pos), isDown ? `${n.label} (down)` : n.label, {
        down: isDown,
        tone: n.id === "s3" ? "done" : undefined,
      }),
    );
    const next = sorted[(i + 1) % sorted.length];
    entities.push(line(n.id, next.id, isDown ? "muted" : "base"));
  });

  // Place each key beside its owning machine (outward from the ring) so no key is ever hidden.
  const perOwner = new Map<string, number>();
  for (const name of keys) {
    const pos = ringSlot(name);
    const owner = ringOwner(pos, activeNodes);
    const idx = perOwner.get(owner.id) ?? 0;
    perOwner.set(owner.id, idx + 1);
    const ownerPlace = onRing(owner.pos);
    const keyPlace = owner.pos <= 50 ? rightOf(ownerPlace, idx, 2.1) : leftOf(ownerPlace, idx, 2.1);
    const tone: Tone | undefined =
      moved.includes(name) ? "active" : name === highlightKey ? "done" : undefined;
    entities.push(message(`${keyPrefix}${name}`, owner.id, keyPlace, { text: `${name}:${pos}`, tone, size: 0.78 }));
  }

  return { entities, focus: sorted.map((n) => n.id) };
}

const movedOnAdd = movedKeys(sampleKeys, baseNodes, fourNodes);
const movedOnFail = movedKeys(sampleKeys, fourNodes, fourNodes.filter((n) => n.id !== "s1"));

const steps: Step[] = [
  {
    title: "Modulo sharding breaks when growing",
    text: "In basic sharding, we pick a machine with hash mod 3. Going from 3 machines to 4 changes the remainder for almost every key—forcing roughly 75% of all data to copy across machines.",
    scene: {
      entities: bars([
        { name: "mod", value: 75, label: "75% move" },
        { name: "ring", value: 25, label: "25% move" },
      ]),
    },
    counters: counters({ "hash % 3 -> 4": "75% move" }),
  },
  {
    title: "Bend the hash range into a ring",
    text: "Instead of dividing by the machine count, imagine all hash numbers from 0 to 99 arranged in a circle. Every machine and every user key gets a spot on this ring.",
    callout: { kind: "idea", text: "The ring size stays fixed (0–99) even when machines come and go." },
    scene: drawRing({ nodes: baseNodes, keys: [] }),
    counters: counters({ "Ring range": "0 to 99", Machines: 3 }),
    lines: [0],
  },
  {
    title: "Walk clockwise to find your owner",
    text: `Ann hashes to ${ringSlot("Ann")}. Start at ${ringSlot("Ann")} on the ring and walk clockwise until you meet the first machine: ${ringOwner(ringSlot("Ann"), baseNodes).label}.`,
    scene: drawRing({ nodes: baseNodes, keys: ["Ann"], highlightKey: "Ann" }),
    counters: counters({ "Ann slot": ringSlot("Ann"), Owner: ringOwner(ringSlot("Ann"), baseNodes).label }),
    lines: [1, 2],
  },
  {
    title: "Wrap past the end of the ring",
    text: `Zoe hashes to ${ringSlot("Zoe")}. Walking clockwise past 99 wraps back around 0 to reach ${ringOwner(ringSlot("Zoe"), baseNodes).label}. Every user now has a home.`,
    scene: drawRing({ nodes: baseNodes, keys: sampleKeys, highlightKey: "Zoe" }),
    counters: counters({ Keys: sampleKeys.length, Machines: 3 }),
    lines: [1, 2],
  },
  {
    title: "Add a fourth machine",
    text: "Traffic grows, so we add S3 at position 65 between S1 (50) and S2 (82). S3 only takes over keys in the slice from 51 to 65. Nobody else moves!",
    scene: drawRing({ nodes: fourNodes, keys: sampleKeys, moved: movedOnAdd }),
    counters: counters({ Moved: `${movedOnAdd.length} of ${sampleKeys.length}`, Unchanged: `${sampleKeys.length - movedOnAdd.length}` }),
    lines: [3, 4],
  },
  {
    title: "Removing a machine stays local too",
    text: `If S1 stops, only ${listing(movedOnFail)} move clockwise to S3. Keys owned by S0, S2 and S3 never budge.`,
    callout: { kind: "idea", text: "Adding or losing one machine among N moves only about 1/N of the keys." },
    scene: drawRing({ nodes: fourNodes, keys: sampleKeys, moved: movedOnFail, downId: "s1" }),
    counters: counters({ "Down node": "S1", Moved: `${movedOnFail.length} of ${sampleKeys.length}` }),
    lines: [3, 4],
  },
  {
    title: "What it costs: uneven slices",
    text: "With only a few points on the ring, one machine can own a huge gap by bad luck. Real systems give each physical machine many spots on the ring—called virtual nodes—to even out the slices.",
    callout: { kind: "cost", text: "Virtual nodes smooth out hot spots at the cost of a slightly larger routing table." },
    scene: drawRing({
      nodes: [
        { id: "v0", pos: 10, label: "S0" },
        { id: "v1", pos: 25, label: "S1" },
        { id: "v2", pos: 40, label: "S2" },
        { id: "v3", pos: 55, label: "S0 v2" },
        { id: "v4", pos: 72, label: "S1 v2" },
        { id: "v5", pos: 88, label: "S2 v2" },
      ],
      keys: sampleKeys,
      keyPrefix: "vk-",
    }),
    counters: counters({ "Physical machines": 3, "Ring spots": 6 }),
  },
  {
    title: "The whole idea",
    text: "Map both keys and machines onto a fixed ring. Walk clockwise to find the owner. When machines join or fail, only one slice moves—and virtual nodes keep the slices balanced.",
    scene: drawRing({ nodes: fourNodes, keys: sampleKeys }),
  },
];

export const build: BuildSteps = (values) => {
  const newSpot = readNumber(values.newSpot, "New machine position", 1, 99);
  if (typeof newSpot === "string") return { error: newSpot };
  if (baseNodes.some((n) => n.pos === newSpot)) {
    return { error: `Position ${newSpot} is already taken by another machine. Choose a different number.` };
  }
  const names = readNames(values.names, 2, 6);
  if (typeof names === "string") return { error: names };

  const customAdded: RingNode = { id: "s3", pos: newSpot, label: `S3 @${newSpot}` };
  const customFour = [...baseNodes, customAdded];
  const moved = movedKeys(names, baseNodes, customFour);

  return {
    steps: [
      {
        title: `${count(names.length, "key")} on 3 machines`,
        text: `Each name hashes onto 0–99 and walks clockwise to S0 (15), S1 (50), or S2 (82).`,
        scene: drawRing({ nodes: baseNodes, keys: names }),
        counters: counters({ Keys: names.length, Machines: 3 }),
        lines: [1, 2],
      },
      {
        title: `Add S3 at position ${newSpot}`,
        text:
          moved.length === 0
            ? `S3 lands at ${newSpot}, and none of your keys happen to fall in its slice—0 moved!`
            : `S3 lands at ${newSpot}. Only ${listing(moved)} (${moved.length} of ${names.length}) move to S3; the rest stay put.`,
        scene: drawRing({ nodes: customFour, keys: names, moved }),
        counters: counters({ Moved: `${moved.length} of ${names.length}`, Stayed: `${names.length - moved.length}` }),
        lines: [3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "consistent-hashing",
  title: "Consistent Hashing",
  seoTitle: "Consistent Hashing Explained With Animations",
  description:
    "See how a hash ring keeps almost all data in place when servers join or fail, and how virtual nodes prevent uneven hot spots.",
  intro:
    "Consistent hashing maps both keys and machines onto a circular ring of numbers. Walking clockwise picks each key's owner, so adding or losing a machine moves only its small slice instead of reshuffling the whole cluster.",
  code: [
    "ring = sorted machine positions on 0..99",
    "owner(key):",
    "  pos = hash(key) mod 100",
    "  return first machine with spot >= pos",
    "  // or wrap around to ring[0]",
  ],
  steps,
  input: [
    { name: "names", label: "Names, 2 to 6 short words", value: "Ann, Ben, Cat, Dan, Eve, Zoe" },
    { name: "newSpot", label: "New machine position, 1 to 99", value: "65" },
  ],
  questions: [
    {
      after: "Bend the hash range into a ring",
      ask: "Machines sit at 15, 50 and 82. A key hashes to 29. Where does it live?",
      options: ["Machine at 15", "Machine at 50", "Machine at 82"],
      answer: 1,
      why: "Start at 29 and walk clockwise. The first machine you meet is at 50.",
    },
    {
      after: "Add a fourth machine",
      ask: "Why do far fewer keys move than with hash mod N?",
      options: [
        "Only keys inside the new machine's slice change owner",
        "Consistent hashing never stores data on disk",
        "It copies every key to all four machines",
      ],
      answer: 0,
      why: "The ring size does not change, so every key outside the new machine's arc keeps pointing to the same neighbor.",
    },
  ],
  notes: [
    {
      title: "Where consistent hashing is used",
      list: [
        "Distributed caches (Memcached / Redis clusters) so adding a cache box does not trigger a 75% cache miss storm.",
        "Distributed databases (Dynamo-style stores, Cassandra) to partition keys smoothly across nodes.",
        "Load balancers sending sticky requests for the same key to the same backend.",
      ],
    },
    {
      title: "Why virtual nodes matter",
      paragraphs: [
        "If each physical server appears only once on the ring, random gaps can give one machine twice as much data as another. Assigning 100–200 virtual positions per server makes every machine own nearly the exact same share, and lets stronger machines take more virtual spots.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using too few virtual nodes on small clusters, causing lopsided memory or CPU load.",
        "Forgetting replication: consistent hashing alone moves keys when a node dies, so replicate each key to the next R clockwise nodes too.",
      ],
    },
  ],
  keywords: ["hash ring", "virtual nodes", "vnodes", "consistent hash", "sharding", "rebalance", "cache cluster"],
  related: [
    { path: "/system-design/sharding", why: "See the 75% reshuffle problem that consistent hashing solves." },
    { path: "/system-design/load-balancing", why: "Another place where picking machines fairly matters." },
  ],
};
